#include "wfe/match.hpp"

#include <algorithm>
#include <bit>
#include <cmath>
#include <stdexcept>
#include <tuple>
#include <type_traits>

namespace wfe {
namespace {

struct Slot { double x, y; };  // x: 0 próprio gol .. 1 gol rival; y: -0.5 .. 0.5
constexpr Slot kFormations[3][kOnPitch] = {
    {{.04, 0}, {.22, -.36}, {.18, -.13}, {.18, .13}, {.22, .36}, {.45, -.36}, {.42, -.12}, {.42, .12}, {.45, .36}, {.68, -.12}, {.68, .12}},
    {{.04, 0}, {.22, -.36}, {.18, -.13}, {.18, .13}, {.22, .36}, {.38, 0}, {.48, -.20}, {.48, .20}, {.70, -.36}, {.74, 0}, {.70, .36}},
    {{.04, 0}, {.18, -.22}, {.16, 0}, {.18, .22}, {.45, -.42}, {.40, -.16}, {.38, 0}, {.40, .16}, {.45, .42}, {.68, -.12}, {.68, .12}},
};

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
  if (cfg_.halfSeconds <= 0 || cfg_.pitchLength <= 0 || cfg_.pitchWidth <= 0 || cfg_.maxSubs < 0)
    throw std::invalid_argument("invalid match config");
  for (int t = 0; t < 2; ++t) {
    if (sheets_[t].roster.size() < kOnPitch) throw std::invalid_argument("roster needs 11 players");
    for (const PlayerSpec& p : sheets_[t].roster)
      if (!(std::isfinite(p.maxSpeed) && std::isfinite(p.accel) && p.maxSpeed > 0 && p.accel > 0 && p.stamina >= 0 && p.stamina <= 1))
        throw std::invalid_argument("invalid player attributes");
    used_[t].assign(sheets_[t].roster.size(), false);
    for (int i = 0; i < kOnPitch; ++i) {
      field_[t][i].roster = i;
      field_[t][i].pos = anchor(t, i);
      used_[t][static_cast<std::size_t>(i)] = true;
    }
  }
  events_.push_back({0, "match_started", -1, 0, ""});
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
        if (r.roster != c.a) continue;
        r.roster = c.b;
        r.energy = 1.0;
        r.vel = {};
        // Entra pela linha lateral, no meio-campo.
        r.pos = {0, -cfg_.pitchWidth / 2, 0};
        used_[c.team][static_cast<std::size_t>(c.b)] = true;
        ++subs_[c.team];
        return "";
      }
      return "player_out_not_on_pitch";
    }
  }
  return "unknown_command";
}

Vec3 Match::anchor(int team, int slot) const {
  const Tactics& t = tactics_[team];
  const Slot s = kFormations[static_cast<int>(t.formation)][slot];
  const double push = slot == 0 ? 0.0 : (t.line - 50) * 0.002;
  const double x = (s.x + push - 0.5) * cfg_.pitchLength;
  const double y = s.y * cfg_.pitchWidth * (0.7 + 0.006 * t.width);
  return team == 0 ? Vec3{x, y, 0} : Vec3{-x, -y, 0};
}

void Match::movePlayers() {
  for (int t = 0; t < 2; ++t) {
    const double effort = 0.35 + 0.0045 * tactics_[t].intensity;
    for (int i = 0; i < kOnPitch; ++i) {
      Runner& r = field_[t][i];
      const PlayerSpec& p = sheets_[t].roster[static_cast<std::size_t>(r.roster)];
      // O bloco desliza com a bola; decisões reais entram na etapa 21.
      Vec3 target = anchor(t, i);
      if (i != 0) target = target + Vec3{ball_.pos.x * 0.25, ball_.pos.y * 0.25, 0};
      const Vec3 d = target - r.pos;
      const double dist = length(d);
      const double top = p.maxSpeed * effort * (0.6 + 0.4 * r.energy);
      // Freia a tempo de parar no alvo: v^2 = 2 a d.
      const double want = std::min(top, std::sqrt(2.0 * p.accel * dist));
      const Vec3 dv = (dist > 1e-6 ? d * (want / dist) : Vec3{}) - r.vel;
      const double mag = length(dv);
      const double maxDv = p.accel * kDt;
      r.vel = r.vel + (mag > maxDv ? dv * (maxDv / mag) : dv);
      r.pos = r.pos + r.vel * kDt;
      const double load = length(r.vel) / p.maxSpeed;
      r.energy = clamp(r.energy - load * load * kDt * 0.0009 * (1.5 - p.stamina), 0.0, 1.0);
    }
  }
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
  v.integer({"ball_machine"}, cfg_.ballMachine);
  for (int t = 0; t < 2; ++t) {
    const auto& roster = sheets_[t].roster;
    v.integer({"roster", t, -1, "size"}, roster.size());
    for (int i = 0; i < static_cast<int>(roster.size()); ++i) {
      const PlayerSpec& p = roster[static_cast<std::size_t>(i)];
      v.real({"roster", t, i, "max_speed"}, p.maxSpeed);
      v.real({"roster", t, i, "accel"}, p.accel);
      v.real({"roster", t, i, "stamina"}, p.stamina);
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
  for (int t = 0; t < 2; ++t) {
    auto& tac = self.tactics_[t];
    v.integer({"tactics", t, -1, "formation"}, tac.formation);
    v.integer({"tactics", t, -1, "line"}, tac.line);
    v.integer({"tactics", t, -1, "width"}, tac.width);
    v.integer({"tactics", t, -1, "intensity"}, tac.intensity);
    v.integer({"subs", t}, self.subs_[t]);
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
  }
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
  if (cfg_.ballMachine && tick_ % (10 * kTickHz) == 0) {
    ball_ = Ball{};
    ball_.vel = {rng_.range(-22, 22), rng_.range(-14, 14), rng_.range(0, 12)};
    ball_.spin = {rng_.range(-20, 20), rng_.range(-20, 20), rng_.range(-40, 40)};
  }
  movePlayers();
  for (int i = 0; i < 4; ++i) stepBall(ball_, cfg_.surface, kAir, kDt / 4);
  acceptFrom_ = ++tick_;
#ifdef WFE_TEST_DRIFT_TICK  // só no executável de teste que imita um motor divergente
  if (tick_ == WFE_TEST_DRIFT_TICK) field_[1][6].pos.x = std::nextafter(field_[1][6].pos.x, 1e9);
#endif
  if (tick_ == totalTicks() / 2) events_.push_back({tick_, "half_time", -1, 0, ""});
  if (finished()) events_.push_back({tick_, "full_time", -1, 0, ""});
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
  return o;
}

}  // namespace wfe
