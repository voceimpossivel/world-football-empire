#include "wfe/match.hpp"

#include <algorithm>
#include <bit>
#include <cmath>
#include <stdexcept>
#include <tuple>
#include <type_traits>
#include <utility>

namespace wfe {
namespace {

bool pct(int v) { return v >= 0 && v <= 100; }

void put16(std::vector<std::uint8_t>& o, double v, double scale) {
  const auto q = static_cast<std::uint16_t>(static_cast<std::int16_t>(clamp(v * scale, -32767.0, 32767.0)));
  o.push_back(static_cast<std::uint8_t>(q & 0xff));
  o.push_back(static_cast<std::uint8_t>(q >> 8));
}

// Caminho de um campo sem alocar: o hash ignora o nome, a inspeção o monta.
struct Name {
  const char* group;
  int team{-1}, index{-1};
  const char* leaf{nullptr};
  std::string str() const {
    std::string s = group;
    if (team >= 0) s += "[" + std::to_string(team) + "]";
    if (index >= 0) s += "[" + std::to_string(index) + "]";
    if (leaf) s += std::string(".") + leaf;
    return s;
  }
};

struct HashVisitor {
  Hash& h;
  void real(const Name&, double v) { h.word(std::bit_cast<std::uint64_t>(v)); }
  template <class T> void integer(const Name&, const T& v) { h.word(static_cast<std::uint64_t>(v)); }
};
struct ListVisitor {
  std::vector<StateField>& out;
  void real(const Name& n, double v) { out.push_back({n.str(), std::bit_cast<std::uint64_t>(v), true}); }
  template <class T> void integer(const Name& n, const T& v) { out.push_back({n.str(), static_cast<std::uint64_t>(v), false}); }
};
struct ByteVisitor {
  std::vector<std::uint8_t>& out;
  void real(const Name& n, double v) { integer(n, std::bit_cast<std::uint64_t>(v)); }
  template <class T> void integer(const Name&, const T& x) {
    const auto v = static_cast<std::uint64_t>(x);
    for (int i = 0; i < 8; ++i) out.push_back(static_cast<std::uint8_t>(v >> (8 * i)));
  }
};
struct Reader {
  const std::vector<std::uint8_t>& in;
  std::size_t at{0};
  std::uint64_t word() {
    if (in.size() - at < 8) throw std::invalid_argument("invalid checkpoint: truncated");
    std::uint64_t v = 0;
    for (int i = 0; i < 8; ++i) v |= static_cast<std::uint64_t>(in[at++]) << (8 * i);
    return v;
  }
};
struct LoadVisitor {
  Reader& r;
  void real(const Name&, double& v) {
    v = std::bit_cast<double>(r.word());
    if (!std::isfinite(v)) throw std::invalid_argument("invalid checkpoint: not finite");
  }
  template <class T> void integer(const Name&, T& v) { v = static_cast<T>(r.word()); }
};
// Condições do jogo, na escala dos atributos (0 a 1). Uma equipe 0,1 melhor em tudo já é bem superior.
constexpr std::int64_t kLastOrder = 4LL * 3600 * kTickHz;  // nenhuma partida chega a quatro horas
constexpr double kRest[4] = {0.0, 0.05, 0.03, 0.01};           // fôlego recuperado antes de cada tempo
constexpr double kTeamDay = 0.035, kPlayerDay = 0.05;  // desvio do dia da equipe e do dia de cada um
// O elenco vale o que vale contra quem está do outro lado: só parte da distância até o nível de uma primeira divisão chega ao campo.
// Sem isto a Série A com elencos reais saía com 4,8 gols por jogo; bench/league-lab.ts mede.
constexpr double kTop = 0.70, kGap = 0.68;        // nível de uma primeira divisão e quanto da diferença conta
constexpr double kCraft = 0.3;                    // quanto da distância até esse nível a técnica dos dois recupera
constexpr double kField = 0.57, kKeeper = 0.86;   // o que esse nível vale em campo e no gol
// Finalizar e defender o gol são ofício de um só: a diferença conta mais que a dos outros atributos.
constexpr double kSpecial = 0.15, kStriker = 0.76;
constexpr double kPace = 8.3, kBurst = 4.3, kFast = 0.5;  // velocidade e aceleração médias, e quanto da diferença conta
constexpr double kMorale = 0.04;   // moral máxima, sobre a cabeça
constexpr double kCrowd = 0.015;   // casa cheia: ajuda o mandante e pesa no visitante
constexpr double kEase = 0.015;    // por gol de vantagem além do primeiro
constexpr double kStrain = 4e-4;  // risco por segundo correndo no limite
constexpr double kMoodFade = 1.0 / (10 * 60 * 10);  // o ânimo de um lance passa em cerca de 10 minutos
constexpr std::uint64_t kCheckpointMagic = 0x3154504b43454657ULL;  // "WFECKPT1"

std::uint64_t checksum(const std::vector<std::uint8_t>& b, std::size_t n) {
  Hash h;
  for (std::size_t i = 0; i < n; ++i) h.byte(b[i]);
  return h.value();
}

void requireSoundFloatingPoint() {
  if (const auto why = floatingPointProblem(); !why.empty()) throw std::runtime_error("nondeterministic floating point: " + std::string(why));
}

}  // namespace

Match::Match(MatchConfig cfg, std::array<TeamSheet, 2> sheets)
    : cfg_(cfg), sheets_(std::move(sheets)), rng_(cfg.seed) {
  requireSoundFloatingPoint();
  // NaN e infinito passam por comparações comuns e têm bits diferentes em cada CPU.
  for (double v : {cfg_.pitchLength, cfg_.pitchWidth, cfg_.surface.restitution, cfg_.surface.bounceFriction, cfg_.surface.rollDecel})
    if (!std::isfinite(v)) throw std::invalid_argument("invalid match config");
  // Menor que isto não comporta duas áreas e a meta.
  if (cfg_.halfSeconds <= 0 || cfg_.pitchLength < 45 || cfg_.pitchWidth < 42 || cfg_.maxSubs < 0 || !(cfg_.crowd >= -1 && cfg_.crowd <= 1) || cfg_.aggregate[0] < 0 || cfg_.aggregate[1] < 0)
    throw std::invalid_argument("invalid match config");
  for (int t = 0; t < 2; ++t) {
    if (sheets_[t].roster.size() < kOnPitch) throw std::invalid_argument("roster needs 11 players");
    for (const PlayerSpec& p : sheets_[t].roster)
    {
      bool ok = std::isfinite(p.maxSpeed) && std::isfinite(p.accel) && p.maxSpeed > 0 && p.accel > 0 && p.height >= 1.2 && p.height <= 2.3 && p.foot >= -1 && p.foot <= 1;
      for (double v : {p.stamina, p.strength, p.passing, p.dribbling, p.finishing, p.tackling, p.positioning, p.goalkeeping, p.composure})
        ok = ok && v >= 0 && v <= 1;  // NaN falha aqui
      ok = ok && p.condition >= 0 && p.condition <= 1 && p.morale >= -1 && p.morale <= 1;
      if (!ok) throw std::invalid_argument("invalid player attributes");
    }
    used_[t].assign(sheets_[t].roster.size(), false);
    stats_[t].assign(sheets_[t].roster.size(), {});
    for (int i = 0; i < kOnPitch; ++i) {
      field_[t][i].roster = i;
      field_[t][i].energy = sheets_[t].roster[static_cast<std::size_t>(i)].condition;
      used_[t][static_cast<std::size_t>(i)] = true;
    }
  }
  periodEnd_ = periodTicks();
  emit("match_started", -1, "");
  play_.firstKickOff = static_cast<int>(rng_.next() >> 63);  // a moeda do árbitro
  // O dia de cada um: parte é da equipe toda, parte é só dele. Sorteio próprio, para não depender do que vem antes.
  Rng luck(cfg_.seed ^ 0x9e3779b97f4a7c15ULL);
  for (int t = 0; t < 2; ++t) {
    const double team = kTeamDay * clamp(luck.gauss(), -2.5, 2.5);
    for (std::size_t i = 0; i < sheets_[t].roster.size(); ++i) {
      const double own = clamp(luck.gauss(), -2.5, 2.5);
      day_[t].push_back(team + kPlayerDay * own);
    }
  }
  updateLive();
  startHalf(play_.firstKickOff);
  Hash h;
  h.word(kStateFormat);
  h.word(kRulesVersion);
  visitSetup(HashVisitor{h});
  hash_ = setupHash_ = h.value();
  sealSafePoint();
}

// O dia, a moral e a torcida não mexem no placar: mudam a precisão, a leitura e a calma com que cada um joga.
void Match::updateLive() {
  // Entre dois times fracos sobra espaço e tempo: a técnica dos dois cai menos que a leitura, a marcação e o goleiro.
  // Vale igual para os dois lados, então não muda quem é o favorito.
  double level = 0, counted = 0;
  for (const auto& sheet : sheets_)
    for (std::size_t i = 1; i < std::min<std::size_t>(sheet.roster.size(), kOnPitch); ++i) {
      const PlayerSpec& b = sheet.roster[i];
      level += 0.25 * (b.passing + b.dribbling + b.strength + b.composure), counted += 1;
    }
  const double room = kCraft * std::max(0.0, kTop - level / std::max(1.0, counted));
  for (int t = 0; t < 2; ++t) {
    const double crowd = (t == 0 ? 1.0 : -1.0) * cfg_.crowd;
    const auto& base = sheets_[t].roster;
    live_[t].resize(base.size());
    // Quem já goleia administra o jogo.
    const double ease = kEase * std::max(0, score_[t] - score_[1 - t] - 1);
    for (std::size_t i = 0; i < base.size(); ++i) {
      const PlayerSpec& b = base[i];
      const double morale = clamp(b.morale + mood_[t], -1.0, 1.0);
      const double head = kMorale * morale + kCrowd * crowd;  // cabeça: calma, leitura, vontade
      const double hand = day_[t][i] + 0.6 * head - ease;     // execução
      PlayerSpec& p = live_[t][i];
      p = b;
      const auto shift = [](double v, double by) { return clamp(kField + kGap * (v - kTop) + by, 0.0, 1.0); };
      p.maxSpeed = kPace + kFast * (b.maxSpeed - kPace);
      p.accel = kBurst + kFast * (b.accel - kBurst);
      p.strength = shift(b.strength + room, 0);
      p.passing = shift(b.passing + room, hand);
      p.dribbling = shift(b.dribbling + room, hand);
      p.finishing = shift(b.finishing, hand + kSpecial * (b.finishing - kStriker));
      p.tackling = shift(b.tackling, hand);
      p.goalkeeping = b.goalkeeping > 0.3 ? shift(b.goalkeeping, hand + kKeeper - kField + 0.5 * room + kSpecial * (b.goalkeeping - kTop)) : b.goalkeeping;
      p.positioning = shift(b.positioning, day_[t][i] + head - ease);
      p.composure = shift(b.composure + room, day_[t][i] + 1.6 * head);
      p.stamina = shift(b.stamina, head);
    }
  }
}

bool Match::submit(const Command& c) {
  if (c.team < 0 || c.team > 1 || c.receivedTick < acceptFrom_ || c.receivedTick >= kLastOrder) return false;
  auto& seen = seen_[c.team];
  if (std::find(seen.begin(), seen.end(), c.seq) != seen.end()) return false;
  seen.push_back(c.seq);
  queue_.push_back(c);
  return true;
}

void Match::applyDue() {
  if (tick_ % kDecisionPeriod != 0) return;
  std::vector<Command> due;
  std::erase_if(queue_, [&](const Command& c) {
    if (c.receivedTick >= tick_) return false;
    due.push_back(c);
    return true;
  });
  // Ordem por (equipe, sequência): a ordem de chegada entre rivais não importa.
  std::sort(due.begin(), due.end(), [](const Command& x, const Command& y) {
    return std::tie(x.team, x.seq) < std::tie(y.team, y.seq);
  });
  for (const Command& c : due) {
    if (!holds(c.team, c.when)) {
      events_.push_back({tick_, "command_skipped", c.team, c.seq, ""});
      continue;
    }
    const std::string why = apply(c);
    events_.push_back({tick_, why.empty() ? "command_applied" : "command_rejected", c.team, c.seq, why});
  }
}

std::string Match::apply(const Command& c) {
  Tactics& t = tactics_[c.team];
  switch (c.type) {
    case CommandType::SetFormation:
      if (c.a < 0 || c.a > 2) return "unknown_formation";
      t.formation = static_cast<Formation>(c.a);
      return "";
    case CommandType::SetLine:
      if (!pct(c.a)) return "out_of_range";
      t.line = c.a;
      return "";
    case CommandType::SetWidth:
      if (!pct(c.a)) return "out_of_range";
      t.width = c.a;
      return "";
    case CommandType::SetIntensity:
      if (!pct(c.a)) return "out_of_range";
      t.intensity = c.a;
      return "";
    case CommandType::Substitute: {
      const auto& roster = sheets_[c.team].roster;
      if (subs_[c.team] >= cfg_.maxSubs + (period_ >= 2 ? 1 : 0)) return "no_substitutions_left";
      if (c.b < 0 || c.b >= static_cast<int>(roster.size()) || used_[c.team][static_cast<std::size_t>(c.b)])
        return "player_in_unavailable";
      for (Runner& r : field_[c.team]) {
        if (r.roster != c.a || !r.active) continue;
        // O goleiro só sai por outro goleiro: sem ele, um jogador de linha iria ao gol.
        if (&r == &field_[c.team][0]) {
          const PlayerSpec& in = roster[static_cast<std::size_t>(c.b)];
          if (!(in.goalkeeping > 0.3 && in.goalkeeping > in.passing)) return "goalkeeper_needed";
        }
        if (r.nextRoster >= 0) return "substitution_pending";
        r.nextRoster = c.b;  // acontece na próxima bola parada
        used_[c.team][static_cast<std::size_t>(c.b)] = true;
        ++subs_[c.team];
        return "";
      }
      return "player_out_not_on_pitch";
    }
  }
  return "unknown_command";
}

void Match::emit(const char* type, int team, std::string detail) {
  // Nos pênaltis, chutes e defesas não são lances do jogo: cada cobrança tem o próprio registro.
  if (period_ == 4 && std::string(type).rfind("shootout", 0) != 0 && std::string(type) != "full_time") return;
  events_.push_back({tick_, type, team, 0, std::move(detail)});
}

std::string Match::who(int team, int i) const {
  const auto cm = [](double v) { return std::to_string(static_cast<int>(v * 100.0)); };
  return "player=" + std::to_string(field_[team][i].roster) + " x=" + cm(ball_.pos.x) + " y=" + cm(ball_.pos.y);
}

bool Match::holds(int team, When when) const {
  const int lead = score_[team] - score_[1 - team];
  int more = 0;
  for (int i = 0; i < kOnPitch; ++i) more += field_[team][i].active - field_[1 - team][i].active;
  switch (when) {
    case When::Always: return true;
    case When::Losing: return lead < 0;
    case When::Drawing: return lead == 0;
    case When::Winning: return lead > 0;
    case When::LosingByTwo: return lead <= -2;
    case When::WinningByTwo: return lead >= 2;
    case When::FewerPlayers: return more < 0;
    case When::MorePlayers: return more > 0;
  }
  return false;
}

// Acaso de cada atleta em cada instante, fora do sorteio principal: observar o risco não muda o resto da partida.
double Match::fate(int t, int i) const {
  Rng r(cfg_.seed ^ (static_cast<std::uint64_t>(tick_ * 64 + t * kOnPitch + i) * 0xD6E8FEB86659FD93ULL));
  return r.unit();
}

void Match::injure(int t, int i, const char* kind) {
  Runner& r = field_[t][i];
  if (r.hurt || !r.active || period_ == 4) return;
  r.hurt = true;
  r.downUntil = std::max(r.downUntil, tick_ + 3 * kTickHz);
  loseTime(30);
  emit("injury", t, "player=" + std::to_string(r.roster) + " kind=" + kind);
}

// Distensão: vem de correr no limite, e muito mais de correr no limite cansado.
void Match::strains() {
  for (int t = 0; t < 2; ++t)
    for (int i = 0; i < kOnPitch; ++i) {
      const Runner& r = field_[t][i];
      const double load = lengthXY(r.vel) / spec(t, i).maxSpeed;
      if (!r.active || load < 0.7) continue;
      const double tired = 1.0 - r.energy;
      if (fate(t, i) < kStrain * load * load * (0.3 + 2.5 * tired * tired)) injure(t, i, "strain");
    }
}

// O reserva que mais serve à vaga de quem sai; -1 se não há.
int Match::reserveFor(int t, int i) const {
  const auto& roster = sheets_[t].roster;
  const double depth = anchor(t, i, false).x;
  int best = -1;
  double top = -1;
  for (int k = kOnPitch; k < static_cast<int>(roster.size()); ++k) {
    if (used_[t][static_cast<std::size_t>(k)]) continue;
    const PlayerSpec& p = roster[static_cast<std::size_t>(k)];
    const bool keeper = p.goalkeeping > 0.3 && p.goalkeeping > p.passing;
    double fit = p.positioning + p.stamina;
    if (i == 0) fit += 4 * p.goalkeeping;
    else if (depth < -halfL() * 0.45) fit += 2 * p.tackling + p.strength;
    else if (depth < -halfL() * 0.1) fit += 2 * p.passing + p.dribbling;
    else fit += 2 * p.finishing + p.dribbling;
    if (i != 0 && keeper) fit *= 0.1;
    if (fit > top) top = fit, best = k;
  }
  return best;
}

// Sem goleiro, um jogador de linha, o mais adiantado, vai para o gol.
void Match::coverGoal(int t) {
  for (int j = kOnPitch - 1; j > 0; --j)
    if (field_[t][j].active) {
      std::swap(field_[t][0], field_[t][j]);
      emit("outfield_goalkeeper", t, "player=" + std::to_string(field_[t][0].roster));
      return;
    }
}

void Match::makeSubstitutions() {
  // Machucado sai na primeira parada: troca se ainda há troca e reserva; senão, a equipe fica com um a menos.
  for (int t = 0; t < 2; ++t)
    for (int i = 0; i < kOnPitch; ++i) {
      Runner& r = field_[t][i];
      if (!r.hurt || !r.active || r.nextRoster >= 0) continue;
      const int in = subs_[t] < cfg_.maxSubs + (period_ >= 2 ? 1 : 0) ? reserveFor(t, i) : -1;
      if (in >= 0) {
        r.nextRoster = in;
        used_[t][static_cast<std::size_t>(in)] = true;
        ++subs_[t];
        continue;
      }
      r.active = r.owed = false;
      r.vel = {};
      emit("withdrawn", t, "player=" + std::to_string(r.roster));
      if (i == 0) coverGoal(t);
    }
  for (int t = 0; t < 2; ++t)
    for (Runner& r : field_[t]) {
      if (r.nextRoster < 0) continue;
      if (!r.active) {  // expulso antes da troca: o reserva e a substituição voltam a valer
        used_[t][static_cast<std::size_t>(r.nextRoster)] = false;
        --subs_[t];
        r.nextRoster = -1;
        continue;
      }
      emit("substitution", t, "out=" + std::to_string(r.roster) + " in=" + std::to_string(r.nextRoster));
      loseTime(15);
      const int in = r.nextRoster;
      r = Runner{};
      r.roster = in;
      r.energy = sheets_[t].roster[static_cast<std::size_t>(in)].condition;
      r.pos = r.target = {0, -halfW(), 0};  // entra pela lateral, no meio-campo
    }
}

// Cada equipe em seu campo; o intervalo não ocupa ticks.
void Match::startHalf(int kickOffTeam) {
  showOwed();
  makeSubstitutions();
  ball_ = Ball{};
  const int first = play_.firstKickOff;
  play_ = Play{};
  play_.firstKickOff = first;
  play_.possession = kickOffTeam;
  for (int t = 0; t < 2; ++t)
    for (int i = 0; i < kOnPitch; ++i) {
      Runner& r = field_[t][i];
      if (!r.active) continue;
      r.vel = {};
      r.busyUntil = r.downUntil = tick_;
      r.energy = std::min(1.0, r.energy + kRest[period_]);
      Vec3 p = anchor(t, i, false);
      p.x = std::min(p.x, -1.0);
      r.pos = r.target = own(t, p);
      r.pos.z = r.target.z = 0;
    }
  beginRestart(Restart::KickOff, kickOffTeam, {}, 2.0);
}

template <class V>
void Match::visitSetup(V&& v) const {
  v.integer({"seed"}, cfg_.seed);
  v.real({"pitch", -1, -1, "length"}, cfg_.pitchLength);
  v.real({"pitch", -1, -1, "width"}, cfg_.pitchWidth);
  v.integer({"half_seconds"}, static_cast<std::uint64_t>(cfg_.halfSeconds));
  v.integer({"max_subs"}, static_cast<std::uint64_t>(cfg_.maxSubs));
  v.real({"surface", -1, -1, "restitution"}, cfg_.surface.restitution);
  v.real({"surface", -1, -1, "bounce_friction"}, cfg_.surface.bounceFriction);
  v.real({"surface", -1, -1, "roll_decel"}, cfg_.surface.rollDecel);
  v.real({"crowd"}, cfg_.crowd);
  v.integer({"var"}, cfg_.var);
  v.integer({"extra_time"}, cfg_.extraTime);
  v.integer({"shootout"}, cfg_.shootout);
  for (int t = 0; t < 2; ++t) v.integer({"aggregate", t}, cfg_.aggregate[t]);
  for (int t = 0; t < 2; ++t) {
    const auto& roster = sheets_[t].roster;
    v.integer({"roster", t, -1, "size"}, roster.size());
    for (int i = 0; i < static_cast<int>(roster.size()); ++i) {
      const PlayerSpec& p = roster[static_cast<std::size_t>(i)];
      v.real({"roster", t, i, "max_speed"}, p.maxSpeed);
      v.real({"roster", t, i, "accel"}, p.accel);
      v.real({"roster", t, i, "stamina"}, p.stamina);
      v.real({"roster", t, i, "strength"}, p.strength);
      v.real({"roster", t, i, "passing"}, p.passing);
      v.real({"roster", t, i, "dribbling"}, p.dribbling);
      v.real({"roster", t, i, "finishing"}, p.finishing);
      v.real({"roster", t, i, "tackling"}, p.tackling);
      v.real({"roster", t, i, "positioning"}, p.positioning);
      v.real({"roster", t, i, "goalkeeping"}, p.goalkeeping);
      v.real({"roster", t, i, "composure"}, p.composure);
      v.real({"roster", t, i, "height"}, p.height);
      v.real({"roster", t, i, "foot"}, p.foot);
      v.real({"roster", t, i, "morale"}, p.morale);
      v.real({"roster", t, i, "condition"}, p.condition);
    }
  }
}

// Self é Match para carregar e const Match para ler; a lista de campos é a mesma nos dois sentidos.
template <class Self, class V>
void Match::visitState(Self& self, V&& v) {
  constexpr bool loading = !std::is_const_v<Self>;
  v.integer({"tick"}, self.tick_);
  std::uint64_t rng = self.rng_.state();
  v.integer({"rng"}, rng);
  if constexpr (loading) self.rng_ = Rng(rng);
  const auto vec = [&](const char* g, int t, int i, std::array<const char*, 3> n, auto& p) {
    v.real({g, t, i, n[0]}, p.x);
    v.real({g, t, i, n[1]}, p.y);
    v.real({g, t, i, n[2]}, p.z);
  };
  constexpr std::array<const char*, 3> kPos{"pos.x", "pos.y", "pos.z"}, kVel{"vel.x", "vel.y", "vel.z"}, kSpin{"spin.x", "spin.y", "spin.z"};
  vec("ball", -1, -1, kPos, self.ball_.pos);
  vec("ball", -1, -1, kVel, self.ball_.vel);
  vec("ball", -1, -1, kSpin, self.ball_.spin);
  constexpr std::array<const char*, 3> kSpot{"spot.x", "spot.y", "spot.z"}, kTarget{"target.x", "target.y", "target.z"};
  auto& play = self.play_;
  v.integer({"play", -1, -1, "phase"}, play.phase);
  v.integer({"play", -1, -1, "restart"}, play.restart);
  v.integer({"play", -1, -1, "team"}, play.team);
  v.integer({"play", -1, -1, "taker"}, play.taker);
  vec("play", -1, -1, kSpot, play.spot);
  v.integer({"play", -1, -1, "ready_tick"}, play.readyTick);
  v.integer({"play", -1, -1, "possession"}, play.possession);
  v.integer({"play", -1, -1, "last_team"}, play.lastTeam);
  v.integer({"play", -1, -1, "last_player"}, play.lastPlayer);
  v.integer({"play", -1, -1, "last_deliberate"}, play.lastDeliberate);
  v.integer({"play", -1, -1, "last_by_foot"}, play.lastByFoot);
  v.integer({"play", -1, -1, "last_tick"}, play.lastTick);
  v.integer({"play", -1, -1, "barred_team"}, play.barredTeam);
  v.integer({"play", -1, -1, "barred_player"}, play.barredPlayer);
  v.integer({"play", -1, -1, "pass_team"}, play.passTeam);
  v.integer({"play", -1, -1, "pass_player"}, play.passPlayer);
  v.integer({"play", -1, -1, "assist_team"}, play.assistTeam);
  v.integer({"play", -1, -1, "assist_player"}, play.assistPlayer);
  v.integer({"play", -1, -1, "assist_to"}, play.assistTo);
  v.integer({"play", -1, -1, "shot_team"}, play.shotTeam);
  v.integer({"play", -1, -1, "shot_player"}, play.shotPlayer);
  v.integer({"play", -1, -1, "parry_team"}, play.parryTeam);
  v.integer({"play", -1, -1, "parry_player"}, play.parryPlayer);
  v.integer({"play", -1, -1, "shot_tick"}, play.shotTick);
  v.real({"play", -1, -1, "shot_read"}, play.shotRead);
  v.integer({"play", -1, -1, "first_kick_off"}, play.firstKickOff);
  v.integer({"play", -1, -1, "offside_tick"}, play.offsideTick);
  v.real({"play", -1, -1, "offside_line"}, play.offsideLine);
  v.integer({"play", -1, -1, "advantage_team"}, play.advantageTeam);
  v.integer({"play", -1, -1, "advantage_until"}, play.advantageUntil);
  vec("advantage", -1, -1, kSpot, play.advantageSpot);
  v.integer({"period"}, self.period_);
  v.integer({"period_end"}, self.periodEnd_);
  v.integer({"lost"}, self.lost_);
  v.integer({"announced"}, self.announced_);
  v.integer({"kicker"}, self.kicker_);
  auto& d = play.doubt;
  v.integer({"doubt", -1, -1, "kind"}, d.kind);
  v.integer({"doubt", -1, -1, "real"}, d.real);
  v.integer({"doubt", -1, -1, "raised"}, d.raised);
  v.integer({"doubt", -1, -1, "team"}, d.team);
  v.integer({"doubt", -1, -1, "player"}, d.player);
  v.integer({"doubt", -1, -1, "victim"}, d.victim);
  v.integer({"doubt", -1, -1, "tick"}, d.tick);
  vec("doubt", -1, -1, kSpot, d.spot);
  v.real({"doubt", -1, -1, "x"}, d.x);
  v.real({"doubt", -1, -1, "line"}, d.line);
  auto& w = play.review;
  v.integer({"review", -1, -1, "kind"}, w.kind);
  v.integer({"review", -1, -1, "team"}, w.team);
  v.integer({"review", -1, -1, "player"}, w.player);
  v.integer({"review", -1, -1, "victim"}, w.victim);
  v.integer({"review", -1, -1, "tick"}, w.tick);
  v.integer({"review", -1, -1, "own_goal"}, w.ownGoal);
  v.integer({"review", -1, -1, "changed"}, w.changed);
  v.integer({"review", -1, -1, "foul"}, w.foul);
  v.integer({"review", -1, -1, "penalty"}, w.penalty);
  v.integer({"review", -1, -1, "card"}, w.card);
  v.integer({"review", -1, -1, "reason"}, w.reason);
  vec("review", -1, -1, kSpot, w.spot);
  for (int t = 0; t < 2; ++t) {
    auto& tac = self.tactics_[t];
    v.integer({"tactics", t, -1, "formation"}, tac.formation);
    v.integer({"tactics", t, -1, "line"}, tac.line);
    v.integer({"tactics", t, -1, "width"}, tac.width);
    v.integer({"tactics", t, -1, "intensity"}, tac.intensity);
    v.integer({"subs", t}, self.subs_[t]);
    v.integer({"score", t}, self.score_[t]);
    v.integer({"regular", t}, self.regular_[t]);
    v.integer({"shootout_goals", t}, self.shootoutGoals_[t]);
    v.integer({"shootout_kicks", t}, self.shootoutKicks_[t]);
    v.real({"mood", t}, self.mood_[t]);
    v.integer({"possession_ticks", t}, self.possessionTicks_[t]);
    for (std::size_t i = 0; i < self.used_[t].size(); ++i) {
      std::uint64_t used = self.used_[t][i];
      v.integer({"used", t, static_cast<int>(i)}, used);
      if constexpr (loading) self.used_[t][i] = used != 0;
    }
    for (int i = 0; i < kOnPitch; ++i) {
      auto& r = self.field_[t][i];
      v.integer({"player", t, i, "roster"}, r.roster);
      vec("player", t, i, kPos, r.pos);
      vec("player", t, i, kVel, r.vel);
      v.real({"player", t, i, "energy"}, r.energy);
      v.integer({"player", t, i, "next_roster"}, r.nextRoster);
      v.integer({"player", t, i, "active"}, r.active);
      v.integer({"player", t, i, "yellows"}, r.yellows);
      v.integer({"player", t, i, "owed"}, r.owed);
      v.integer({"player", t, i, "hurt"}, r.hurt);
      vec("player", t, i, kTarget, r.target);
      v.real({"player", t, i, "effort"}, r.effort);
      v.real({"player", t, i, "arrive"}, r.arrive);
      v.integer({"player", t, i, "busy_until"}, r.busyUntil);
      v.integer({"player", t, i, "down_until"}, r.downUntil);
      v.integer({"player", t, i, "offside"}, r.offside);
      v.integer({"player", t, i, "offside_real"}, r.offsideReal);
      v.integer({"player", t, i, "offside_close"}, r.offsideClose);
      v.real({"player", t, i, "offside_x"}, r.offsideX);
    }
    for (int i = 0; i < static_cast<int>(self.stats_[t].size()); ++i) {
      auto& s = self.stats_[t][static_cast<std::size_t>(i)];
      v.integer({"stats", t, i, "passes"}, s.passes);
      v.integer({"stats", t, i, "completed"}, s.completed);
      v.integer({"stats", t, i, "shots"}, s.shots);
      v.integer({"stats", t, i, "on_target"}, s.onTarget);
      v.integer({"stats", t, i, "goals"}, s.goals);
      v.integer({"stats", t, i, "assists"}, s.assists);
      v.integer({"stats", t, i, "tackles"}, s.tackles);
      v.integer({"stats", t, i, "tackles_won"}, s.tacklesWon);
      v.integer({"stats", t, i, "interceptions"}, s.interceptions);
      v.integer({"stats", t, i, "fouls"}, s.fouls);
      v.integer({"stats", t, i, "saves"}, s.saves);
      v.integer({"stats", t, i, "touches"}, s.touches);
      v.real({"stats", t, i, "distance"}, s.distance);
    }
  }
}

std::vector<StateField> Match::state() const {
  std::vector<StateField> o;
  visitState(*this, ListVisitor{o});
  return o;
}
std::vector<StateField> Match::setup() const {
  std::vector<StateField> o;
  visitSetup(ListVisitor{o});
  return o;
}
std::vector<std::uint8_t> Match::canonicalState() const {
  std::vector<std::uint8_t> o;
  visitState(*this, ByteVisitor{o});
  return o;
}

std::vector<std::uint8_t> Match::checkpoint() const {
  if (tick_ % kDecisionPeriod != 0) throw std::logic_error("checkpoint outside a safe point");
  std::vector<std::uint8_t> o;
  ByteVisitor w{o};
  for (std::uint64_t v : {kCheckpointMagic, std::uint64_t{kStateFormat}, std::uint64_t{kRulesVersion}, setupHash_, hash_}) w.integer({""}, v);
  visitState(*this, w);
  w.integer({""}, checksum(o, o.size()));
  return o;
}

Match Match::restore(MatchConfig cfg, std::array<TeamSheet, 2> sheets, const std::vector<std::uint8_t>& b) {
  const auto need = [](bool ok, const char* why) { if (!ok) throw std::invalid_argument(std::string("invalid checkpoint: ") + why); };
  Reader r{b};
  need(b.size() >= 48, "truncated");
  need(r.word() == kCheckpointMagic, "not a checkpoint");
  Reader tail{b, b.size() - 8};
  need(tail.word() == checksum(b, b.size() - 8), "checksum mismatch");
  need(r.word() == kStateFormat, "other state format");
  need(r.word() == kRulesVersion, "other rules version");
  Match m(cfg, std::move(sheets));
  need(r.word() == m.setupHash_, "other match");
  m.hash_ = r.word();
  visitState(m, LoadVisitor{r});
  need(r.at == b.size() - 8, "wrong size");
  // A soma já barra corrupção; isto barra um estado que o próprio motor não poderia ter escrito.
  need(m.period_ >= 0 && m.period_ <= 4 && m.periodEnd_ >= m.tick_ && m.periodEnd_ <= m.tick_ + 3600LL * kTickHz * 2 && m.periodEnd_ % kDecisionPeriod == 0 && m.lost_ >= 0 && m.kicker_ >= 0 && m.kicker_ <= 1, "bad period");
  need(m.tick_ >= 0 && m.tick_ <= m.totalTicks() && m.tick_ % kDecisionPeriod == 0, "bad tick");
  for (int t = 0; t < 2; ++t) {
    const Tactics& k = m.tactics_[t];
    need(static_cast<int>(k.formation) >= 0 && static_cast<int>(k.formation) <= 2 && pct(k.line) && pct(k.width) && pct(k.intensity), "bad tactics");
    need(m.subs_[t] >= 0 && m.subs_[t] <= m.cfg_.maxSubs + 1, "bad substitutions");
    for (const Runner& p : m.field_[t])
      need(p.roster >= 0 && p.roster < static_cast<int>(m.sheets_[t].roster.size()) && p.energy >= 0 && p.energy <= 1, "bad player");
    for (const Runner& p : m.field_[t])
      need(p.nextRoster >= -1 && p.nextRoster < static_cast<int>(m.sheets_[t].roster.size()) && p.yellows >= 0 && p.yellows <= 2, "bad player");
    need(m.shootoutGoals_[t] >= 0 && m.shootoutGoals_[t] <= m.shootoutKicks_[t], "bad shootout");
    need(m.regular_[t] >= 0 && m.regular_[t] <= m.score_[t], "bad score");
    need(m.score_[t] >= 0 && m.possessionTicks_[t] >= 0, "bad score");
  }
  {
    const Play& p = m.play_;
    const auto within = [](int v, int lo, int hi) { return v >= lo && v <= hi; };
    const auto someone = [&](int team, int i) { return (team == -1 && i == -1) || (within(team, 0, 1) && within(i, 0, kOnPitch - 1)); };
    need(within(static_cast<int>(p.phase), 0, 4) && within(p.advantageTeam, -1, 1) && within(static_cast<int>(p.restart), 0, 6) && within(p.team, 0, 1) && within(p.taker, 0, kOnPitch - 1) &&
         within(p.possession, 0, 1) && within(p.firstKickOff, 0, 1), "bad phase");
    need(someone(p.lastTeam, p.lastPlayer) && someone(p.barredTeam, p.barredPlayer) && someone(p.passTeam, p.passPlayer) &&
         someone(p.assistTeam, p.assistPlayer) && within(p.assistTo, -1, kOnPitch - 1) && someone(p.shotTeam, p.shotPlayer) && someone(p.parryTeam, p.parryPlayer), "bad reference");
    const Doubt& d = p.doubt;
    const Review& w = p.review;
    need(within(static_cast<int>(d.kind), 0, 2) && someone(d.team, d.player) && (d.kind == DoubtKind::None) == (d.team == -1) && within(d.victim, -1, 255) &&
         d.tick >= 0 && d.tick <= m.tick_ && p.offsideTick >= 0 && p.offsideTick <= m.tick_, "bad doubt");
    need(within(static_cast<int>(w.kind), 0, 3) && someone(w.team, w.player) && (w.kind == ReviewKind::None) == (w.team == -1) && within(w.victim, -1, kOnPitch - 1) &&
         (w.kind == ReviewKind::None) == (p.phase != Phase::Review) && ((w.kind == ReviewKind::Penalty || w.kind == ReviewKind::RedCard) == (w.victim >= 0)) &&
         w.tick >= 0 && w.tick <= m.tick_ && within(w.card, 0, 2) && within(w.reason, 0, 1), "bad review");
    need(w.kind != ReviewKind::Goal || !w.changed || d.kind != DoubtKind::None, "bad review");
  }
  need(std::equal(b.begin() + 40, b.end() - 8, m.canonicalState().begin()), "not canonical");
  for (const StateField& f : m.state()) need(!f.real || std::fabs(std::bit_cast<double>(f.bits)) < 1e6, "value out of range");
  const auto placed = [&](Vec3 p, Vec3 v) { return std::fabs(p.x) < m.halfL() + 60 && std::fabs(p.y) < m.halfW() + 60 && std::fabs(p.z) < 200 && lengthXY(v) < 100 && std::fabs(v.z) < 100; };
  need(placed(m.ball_.pos, m.ball_.vel) && placed(m.play_.spot, {}), "ball out of range");
  const auto soon = [&](std::int64_t when) { return when >= 0 && when <= m.tick_ + 300 * kTickHz; };
  need(soon(m.play_.readyTick) && soon(m.play_.lastTick) && soon(m.play_.shotTick), "bad deadline");
  for (const auto& side : m.field_) {
    std::array<bool, 256> seen{};
    for (const Runner& p : side) {
      need(placed(p.pos, p.vel) && soon(p.busyUntil) && soon(p.downUntil), "player out of range");
      need(p.roster < 256 && !std::exchange(seen[static_cast<std::size_t>(p.roster)], true), "repeated player");
    }
  }
  need(m.play_.phase != Phase::Play || m.play_.lastTeam >= 0, "bad last touch");
  need(m.play_.phase != Phase::KeeperHolds || m.field_[m.play_.team][m.play_.taker].active, "bad holder");
  for (double v : m.mood_) need(v >= -1 && v <= 1, "bad mood");
  m.updateLive();
  m.acceptFrom_ = std::max<std::int64_t>(0, m.tick_ - kDecisionPeriod);
  m.events_.clear();
  m.sealedEvents_ = 0;
  m.track_.clear();
  return m;
}

// Tempo perdido com gols, trocas, cartões, pênaltis e revisões, anunciado no último minuto.
void Match::announceStoppage() {
  announced_ = true;
  const std::int64_t unit = (periodTicks() >= 600 * kTickHz ? 60 : 1) * kTickHz;
  const std::int64_t most = periodTicks() / 4 / unit * unit;
  const std::int64_t extra = std::min(most, (lost_ + unit / 2) / unit * unit);
  lost_ = 0;
  if (extra == 0) return;
  periodEnd_ += extra;
  emit("stoppage_time", -1, "seconds=" + std::to_string(extra / kTickHz));
}

void Match::endPeriod() {
  if (period_ < 4) {
    // Revisão, pênalti e bola a caminho do gol se resolvem antes do apito.
    const bool pending = play_.phase == Phase::Review || (play_.phase == Phase::Restart && play_.restart == Restart::Penalty) ||
                         (play_.phase == Phase::Play && play_.shotTeam >= 0 && tick_ - play_.shotTick < 2 * kTickHz);
    if (pending) { periodEnd_ += kTickHz; return; }
    if (lost_ >= 30 * kTickHz) {  // perdido já nos acréscimos
      periodEnd_ += lost_ / kTickHz * kTickHz;
      emit("stoppage_time", -1, "seconds=" + std::to_string(lost_ / kTickHz));  // o que se soma é sempre anunciado
      lost_ = 0;
      return;
    }
  } else if (play_.phase != Phase::Over) {
    periodEnd_ += 10 * kTickHz;
    return;
  }
  endPass(-1, -1);
  resolveDecision("end", -1);
  const bool tied = score_[0] + cfg_.aggregate[0] == score_[1] + cfg_.aggregate[1];
  if (period_ == 1) regular_ = score_;
  const bool extra = period_ == 1 && tied && cfg_.extraTime;
  if (period_ == 0 || period_ == 2 || extra) {
    ++period_;
    announced_ = false;
    lost_ = 0;
    periodEnd_ = tick_ + periodTicks();
    emit(period_ == 1 ? "half_time" : period_ == 2 ? "extra_time" : "extra_half_time", -1, "");
    return startHalf(period_ % 2 == 0 ? play_.firstKickOff : 1 - play_.firstKickOff);
  }
  showOwed();
  if (period_ < 4 && tied && cfg_.shootout) {
    emit("shootout_started", -1, "");
    period_ = 4;
    for (auto& side : field_)
      for (Runner& r : side) r.vel = {}, r.busyUntil = r.downUntil = tick_;
    play_.firstKickOff = static_cast<int>(rng_.next() >> 63);  // outra moeda: quem cobra primeiro
    return nextKick();
  }
  emit("full_time", -1, period_ == 4 ? "penalties=" + std::to_string(shootoutGoals_[0]) + "-" + std::to_string(shootoutGoals_[1]) : "");
}

// Os melhores cobram primeiro. Quem tem mais gente em campo deixa os excedentes de fora (regra 10).
std::vector<int> Match::kickers(int team) const {
  std::vector<int> all;
  std::size_t n = kOnPitch;
  for (int t = 0; t < 2; ++t) {
    std::size_t here = 0;
    for (const Runner& r : field_[t]) here += r.active;
    n = std::min(n, here);
  }
  for (int i = 0; i < kOnPitch; ++i)
    if (field_[team][i].active) all.push_back(i);
  const auto skill = [&](int i) { return 100 * spec(team, i).finishing + 40 * spec(team, i).composure; };
  std::sort(all.begin(), all.end(), [&](int a, int b) { return skill(a) != skill(b) ? skill(a) > skill(b) : a < b; });
  all.resize(std::max<std::size_t>(n, 1), 0);
  return all;
}

void Match::nextKick() {
  const int done = shootoutKicks_[0] + shootoutKicks_[1];
  kicker_ = done % 2 == 0 ? play_.firstKickOff : 1 - play_.firstKickOff;
  beginRestart(Restart::Penalty, kicker_, {halfL() - kPenaltySpot, 0, 0}, 15);
  const std::vector<int> who = kickers(kicker_);
  play_.taker = who[static_cast<std::size_t>(shootoutKicks_[kicker_]) % who.size()];
  // Quem cobra e o goleiro já esperam perto; a caminhada do meio-campo não muda nada.
  field_[kicker_][play_.taker].pos = {halfL() - kPenaltySpot - 4, 0, 0};
  if (play_.taker != 0) field_[kicker_][0].pos = {halfL() - kBoxDepth, kBoxHalf + 3, 0};
  field_[1 - kicker_][0].pos = {halfL() - 0.2, 0, 0};
  periodEnd_ = tick_ + 45 * kTickHz;
  periodEnd_ += (kDecisionPeriod - periodEnd_ % kDecisionPeriod) % kDecisionPeriod;
}

void Match::kickDone(bool goal) {
  const int t = kicker_;
  ++shootoutKicks_[t];
  shootoutGoals_[t] += goal;
  emit(goal ? "shootout_goal" : "shootout_miss", t, "player=" + std::to_string(field_[t][play_.taker].roster));
  // Acaba quando o outro já não alcança nas cinco primeiras, ou depois delas com cobranças iguais.
  const auto left = [&](int k) { return std::max(0, 5 - shootoutKicks_[k]); };
  const bool even = shootoutKicks_[0] == shootoutKicks_[1];
  const bool sudden = shootoutKicks_[0] >= 5 && shootoutKicks_[1] >= 5;
  const int lead = shootoutGoals_[0] - shootoutGoals_[1];
  const bool won = sudden ? even && lead != 0 : lead > left(1) || -lead > left(0);
  if (!won) return nextKick();
  play_.phase = Phase::Over;
  ball_.vel = ball_.spin = {};
}

void Match::sealSafePoint() {
  Hash h(hash_);
  for (; sealedEvents_ < events_.size(); ++sealedEvents_) {
    const Event& e = events_[sealedEvents_];
    h.word(static_cast<std::uint64_t>(e.tick));
    h.text(e.type);
    h.word(static_cast<std::uint64_t>(static_cast<std::int64_t>(e.team)));
    h.word(e.seq);
    h.text(e.detail);
  }
  visitState(*this, HashVisitor{h});
  hash_ = h.value();
  if (tick_ % kTrackPeriod == 0) track_.push_back(hash_);
}

void Match::step() {
  if (finished()) return;
  // O programa hospedeiro pode trocar o modo da CPU no meio da partida.
  if (tick_ % kDecisionPeriod == 0) requireSoundFloatingPoint();
  applyDue();
  if (tick_ % kDecisionPeriod == 0) {
    for (double& v : mood_) v -= v * kMoodFade;
    updateLive();
    if (tick_ % kTickHz == 0 && play_.phase == Phase::Play) strains();
    decideMovement();
  }
  movePlayers();
  if (play_.phase == Phase::Play) moveBall();
  else updateRestart();
  if (play_.advantageTeam >= 0) {
    const bool gone = play_.phase != Phase::Play || (play_.lastTeam != play_.advantageTeam && play_.lastDeliberate);
    if (tick_ >= play_.advantageUntil) play_.advantageTeam = -1;
    else if (gone && play_.phase != Phase::Restart && play_.phase != Phase::Review) beginRestart(Restart::DirectFreeKick, play_.advantageTeam, play_.advantageSpot, 28);
  }
  if (period_ == 4 && play_.phase != Phase::Restart && play_.phase != Phase::Over) {
    const std::int64_t flight = tick_ - play_.shotTick;
    if (play_.phase == Phase::KeeperHolds || flight > 4 * kTickHz || (flight > 10 && own(kicker_, ball_.vel).x < 0.5)) kickDone(false);
  }
  acceptFrom_ = ++tick_;
#ifdef WFE_TEST_DRIFT_TICK  // só no executável de teste que imita um motor divergente
  if (tick_ == WFE_TEST_DRIFT_TICK) field_[1][6].pos.x = std::nextafter(field_[1][6].pos.x, 1e9);
#endif
  if (!announced_ && period_ < 4 && tick_ == periodEnd_ - std::min<std::int64_t>(60 * kTickHz, periodTicks() / 2)) announceStoppage();
  if (tick_ == periodEnd_) endPeriod();
  // O último tick é sempre ponto seguro: a duração é múltipla de um segundo.
  if (tick_ % kDecisionPeriod == 0) sealSafePoint();
}

std::vector<std::uint8_t> Match::snapshot() const {
  std::vector<std::uint8_t> o;
  o.reserve(256);
  for (int i = 0; i < 4; ++i) o.push_back(static_cast<std::uint8_t>(static_cast<std::uint64_t>(tick_) >> (8 * i)));
  for (double v : {ball_.pos.x, ball_.pos.y, ball_.pos.z}) put16(o, v, 100);
  for (double v : {ball_.vel.x, ball_.vel.y, ball_.vel.z}) put16(o, v, 100);
  for (const auto& team : field_)
    for (const Runner& r : team) {
      o.push_back(static_cast<std::uint8_t>(r.roster));
      put16(o, r.pos.x, 100);
      put16(o, r.pos.y, 100);
      put16(o, r.vel.x, 100);
      put16(o, r.vel.y, 100);
    }
  for (int t = 0; t < 2; ++t) o.push_back(static_cast<std::uint8_t>(std::min(score_[t], 255)));
  o.push_back(static_cast<std::uint8_t>(play_.phase));
  o.push_back(static_cast<std::uint8_t>(play_.restart));
  std::uint32_t active = 0;
  for (int t = 0; t < 2; ++t)
    for (int i = 0; i < kOnPitch; ++i) active |= static_cast<std::uint32_t>(field_[t][i].active) << (t * kOnPitch + i);
  for (int i = 0; i < 3; ++i) o.push_back(static_cast<std::uint8_t>(active >> (8 * i)));
  // Quem tem a bola, quem a tocou por último e o tique desse toque: a tela não precisa adivinhar pela distância.
  const auto seat = [](int t, int i) { return static_cast<std::uint8_t>(t < 0 || i < 0 ? 255 : t * kOnPitch + i); };
  const bool still = play_.phase == Phase::Restart || play_.phase == Phase::KeeperHolds;
  o.push_back(still ? seat(play_.team, play_.taker) : play_.phase == Phase::Play && ballControlled() ? seat(play_.lastTeam, play_.lastPlayer) : seat(-1, -1));
  o.push_back(seat(play_.lastTeam, play_.lastPlayer));
  o.push_back(static_cast<std::uint8_t>(play_.lastTick));
  // Quem está no chão: carrinho, falta sofrida, defesa ou pancada.
  std::uint32_t down = 0;
  for (int t = 0; t < 2; ++t)
    for (int i = 0; i < kOnPitch; ++i) down |= static_cast<std::uint32_t>(field_[t][i].active && tick_ < field_[t][i].downUntil) << (t * kOnPitch + i);
  for (int i = 0; i < 3; ++i) o.push_back(static_cast<std::uint8_t>(down >> (8 * i)));
  return o;
}

}  // namespace wfe
