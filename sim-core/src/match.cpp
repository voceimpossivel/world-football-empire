#include "wfe/match.hpp"

#include <algorithm>
#include <bit>
#include <stdexcept>
#include <tuple>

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

}  // namespace

Match::Match(MatchConfig cfg, std::array<TeamSheet, 2> sheets)
    : cfg_(cfg), sheets_(std::move(sheets)), rng_(cfg.seed) {
  if (cfg_.halfSeconds <= 0 || cfg_.pitchLength <= 0 || cfg_.pitchWidth <= 0 || cfg_.maxSubs < 0)
    throw std::invalid_argument("invalid match config");
  for (int t = 0; t < 2; ++t) {
    if (sheets_[t].roster.size() < kOnPitch) throw std::invalid_argument("roster needs 11 players");
    for (const PlayerSpec& p : sheets_[t].roster)
      if (!(p.maxSpeed > 0 && p.accel > 0 && p.stamina >= 0 && p.stamina <= 1))
        throw std::invalid_argument("invalid player attributes");
    used_[t].assign(sheets_[t].roster.size(), false);
    for (int i = 0; i < kOnPitch; ++i) {
      field_[t][i].roster = i;
      field_[t][i].pos = anchor(t, i);
      used_[t][static_cast<std::size_t>(i)] = true;
    }
  }
  events_.push_back({0, "match_started", -1, 0, ""});
}

bool Match::submit(const Command& c) {
  if (c.team < 0 || c.team > 1 || c.receivedTick < tick_ || c.receivedTick >= totalTicks()) return false;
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

void Match::mixHash() {
  auto mix = [&](std::uint64_t v) {
    for (int i = 0; i < 8; ++i) {
      hash_ ^= (v >> (8 * i)) & 0xff;
      hash_ *= 0x100000001b3ULL;
    }
  };
  auto mixv = [&](const Vec3& v) {
    mix(std::bit_cast<std::uint64_t>(v.x));
    mix(std::bit_cast<std::uint64_t>(v.y));
    mix(std::bit_cast<std::uint64_t>(v.z));
  };
  mix(static_cast<std::uint64_t>(tick_));
  mix(rng_.state());
  mixv(ball_.pos);
  mixv(ball_.vel);
  mixv(ball_.spin);
  for (const auto& team : field_)
    for (const Runner& r : team) {
      mixv(r.pos);
      mixv(r.vel);
      mix(std::bit_cast<std::uint64_t>(r.energy));
      mix(static_cast<std::uint64_t>(r.roster));
    }
}

void Match::step() {
  if (finished()) return;
  applyDue();
  if (cfg_.ballMachine && tick_ % (10 * kTickHz) == 0) {
    ball_ = Ball{};
    ball_.vel = {rng_.range(-22, 22), rng_.range(-14, 14), rng_.range(0, 12)};
    ball_.spin = {rng_.range(-20, 20), rng_.range(-20, 20), rng_.range(-40, 40)};
  }
  movePlayers();
  for (int i = 0; i < 4; ++i) stepBall(ball_, cfg_.surface, kAir, kDt / 4);
  ++tick_;
  if (tick_ == totalTicks() / 2) events_.push_back({tick_, "half_time", -1, 0, ""});
  if (tick_ % kDecisionPeriod == 0) mixHash();
  if (finished()) events_.push_back({tick_, "full_time", -1, 0, ""});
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
