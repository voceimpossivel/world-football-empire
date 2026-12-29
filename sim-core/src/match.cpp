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
  if (cfg_.halfSeconds <= 0 || cfg_.pitchLength < 45 || cfg_.pitchWidth < 42 || cfg_.maxSubs < 0)
    throw std::invalid_argument("invalid match config");
  for (int t = 0; t < 2; ++t) {
    if (sheets_[t].roster.size() < kOnPitch) throw std::invalid_argument("roster needs 11 players");
    for (const PlayerSpec& p : sheets_[t].roster)
    {
      bool ok = std::isfinite(p.maxSpeed) && std::isfinite(p.accel) && p.maxSpeed > 0 && p.accel > 0 && p.height >= 1.2 && p.height <= 2.3;
      for (double v : {p.stamina, p.strength, p.passing, p.dribbling, p.finishing, p.tackling, p.positioning, p.goalkeeping, p.composure})
        ok = ok && v >= 0 && v <= 1;  // NaN falha aqui
      if (!ok) throw std::invalid_argument("invalid player attributes");
    }
    used_[t].assign(sheets_[t].roster.size(), false);
    stats_[t].assign(sheets_[t].roster.size(), {});
    for (int i = 0; i < kOnPitch; ++i) {
      field_[t][i].roster = i;
      used_[t][static_cast<std::size_t>(i)] = true;
    }
  }
  emit("match_started", -1, "");
  play_.firstKickOff = static_cast<int>(rng_.next() >> 63);  // a moeda do árbitro
  startHalf(play_.firstKickOff);
  Hash h;
  h.word(kStateFormat);
  h.word(kRulesVersion);
  visitSetup(HashVisitor{h});
  hash_ = setupHash_ = h.value();
  sealSafePoint();
}

bool Match::submit(const Command& c) {
  if (c.team < 0 || c.team > 1 || c.receivedTick < acceptFrom_ || c.receivedTick >= totalTicks()) return false;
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
      if (subs_[c.team] >= cfg_.maxSubs) return "no_substitutions_left";
      if (c.b < 0 || c.b >= static_cast<int>(roster.size()) || used_[c.team][static_cast<std::size_t>(c.b)])
        return "player_in_unavailable";
      for (Runner& r : field_[c.team]) {
        if (r.roster != c.a || !r.active) continue;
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

void Match::emit(const char* type, int team, std::string detail) { events_.push_back({tick_, type, team, 0, std::move(detail)}); }

std::string Match::who(int team, int i) const {
  const auto cm = [](double v) { return std::to_string(static_cast<int>(v * 100.0)); };
  return "player=" + std::to_string(field_[team][i].roster) + " x=" + cm(ball_.pos.x) + " y=" + cm(ball_.pos.y);
}

void Match::makeSubstitutions() {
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
      const int in = r.nextRoster;
      r = Runner{};
      r.roster = in;
      r.pos = r.target = {0, -halfW(), 0};  // entra pela lateral, no meio-campo
    }
}

// Cada equipe em seu campo; o intervalo não ocupa ticks.
void Match::startHalf(int kickOffTeam) {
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
      r.offside = false;
      if (tick_ > 0) r.energy = std::min(1.0, r.energy + 0.05);
      Vec3 p = own(t, anchor(t, i, false));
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
  for (int t = 0; t < 2; ++t) {
    auto& tac = self.tactics_[t];
    v.integer({"tactics", t, -1, "formation"}, tac.formation);
    v.integer({"tactics", t, -1, "line"}, tac.line);
    v.integer({"tactics", t, -1, "width"}, tac.width);
    v.integer({"tactics", t, -1, "intensity"}, tac.intensity);
    v.integer({"subs", t}, self.subs_[t]);
    v.integer({"score", t}, self.score_[t]);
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
      vec("player", t, i, kTarget, r.target);
      v.real({"player", t, i, "effort"}, r.effort);
      v.real({"player", t, i, "arrive"}, r.arrive);
      v.integer({"player", t, i, "busy_until"}, r.busyUntil);
      v.integer({"player", t, i, "down_until"}, r.downUntil);
      v.integer({"player", t, i, "offside"}, r.offside);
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
  need(m.tick_ >= 0 && m.tick_ <= m.totalTicks() && m.tick_ % kDecisionPeriod == 0, "bad tick");
  for (int t = 0; t < 2; ++t) {
    const Tactics& k = m.tactics_[t];
    need(static_cast<int>(k.formation) >= 0 && static_cast<int>(k.formation) <= 2 && pct(k.line) && pct(k.width) && pct(k.intensity), "bad tactics");
    need(m.subs_[t] >= 0 && m.subs_[t] <= m.cfg_.maxSubs, "bad substitutions");
    for (const Runner& p : m.field_[t])
      need(p.roster >= 0 && p.roster < static_cast<int>(m.sheets_[t].roster.size()) && p.energy >= 0 && p.energy <= 1, "bad player");
    for (const Runner& p : m.field_[t])
      need(p.nextRoster >= -1 && p.nextRoster < static_cast<int>(m.sheets_[t].roster.size()) && p.yellows >= 0 && p.yellows <= 2, "bad player");
    need(m.score_[t] >= 0 && m.possessionTicks_[t] >= 0, "bad score");
  }
  {
    const Play& p = m.play_;
    const auto within = [](int v, int lo, int hi) { return v >= lo && v <= hi; };
    const auto someone = [&](int team, int i) { return (team == -1 && i == -1) || (within(team, 0, 1) && within(i, 0, kOnPitch - 1)); };
    need(within(static_cast<int>(p.phase), 0, 2) && within(static_cast<int>(p.restart), 0, 6) && within(p.team, 0, 1) && within(p.taker, 0, kOnPitch - 1) &&
         within(p.possession, 0, 1) && within(p.firstKickOff, 0, 1), "bad phase");
    need(someone(p.lastTeam, p.lastPlayer) && someone(p.barredTeam, p.barredPlayer) && someone(p.passTeam, p.passPlayer) &&
         someone(p.assistTeam, p.assistPlayer) && within(p.assistTo, -1, kOnPitch - 1) && someone(p.shotTeam, p.shotPlayer) && someone(p.parryTeam, p.parryPlayer), "bad reference");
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
  m.acceptFrom_ = std::max<std::int64_t>(0, m.tick_ - kDecisionPeriod);
  m.events_.clear();
  m.sealedEvents_ = 0;
  m.track_.clear();
  return m;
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
  if (tick_ % kDecisionPeriod == 0) decideMovement();
  movePlayers();
  if (play_.phase == Phase::Play) moveBall();
  else updateRestart();
  acceptFrom_ = ++tick_;
#ifdef WFE_TEST_DRIFT_TICK  // só no executável de teste que imita um motor divergente
  if (tick_ == WFE_TEST_DRIFT_TICK) field_[1][6].pos.x = std::nextafter(field_[1][6].pos.x, 1e9);
#endif
  if (tick_ == totalTicks() / 2) {
    endPass(-1, -1);
    resolveDecision("end", -1);
    emit("half_time", -1, "");
    startHalf(1 - play_.firstKickOff);
  }
  if (finished()) {
    endPass(-1, -1);
    resolveDecision("end", -1);
    emit("full_time", -1, "");
  }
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
  return o;
}

}  // namespace wfe
