// Os três defeitos de posse que se veem na tela, contados como o medidor da tela 3D conta, a cada partida inteira.
#pragma once
#include <algorithm>
#include <array>
#include <cmath>
#include <vector>

#include "wfe/match.hpp"

namespace wfe {

struct PossessionFaults {
  double minutes = 0;
  double still = 0;      // condução de 4 toques ou mais que não sai do lugar
  double stillFree = 0;  // ... sem nenhum rival a menos de 3 m
  double runs = 0;       // conduções de 4 toques ou mais
  double advance = 0;    // metros ganhos por elas, somados
  double loose = 0;      // bola a mais de 1,8 m de quem conduz, entre dois toques dele
  double uncut = 0;      // bola rasteira que passa a até 1,2 m de um rival e segue
  double per90(double n) const { return n * 90.0 / minutes; }
};

inline void countPossessionFaults(Match& m, PossessionFaults& out) {
  constexpr std::size_t kAll = 2 * kOnPitch;
  std::int64_t touchTick = -1, sampled = 0, ticks = 0;
  int holder = -1, touches = 0;
  bool struck = false, broken = false;
  double far = 0, high = 0;
  std::array<double, kAll> near;
  near.fill(9);
  std::vector<Vec3> path;     // até o último toque
  std::vector<Vec3> pending;  // depois dele
  double rival = 99, pendingRival = 99;
  const auto closeRun = [&] {
    if (touches >= 4 && holder % kOnPitch != 0 && !path.empty()) {
      double walked = 0;
      for (std::size_t k = 1; k < path.size(); ++k) walked += lengthXY(path[k] - path[k - 1]);
      const double net = lengthXY(path.back() - path.front());
      ++out.runs, out.advance += net;
      if (net < walked * 0.6 || net < 2) ++out.still, out.stillFree += rival >= 3;
    }
    path.clear(), pending.clear();
    rival = pendingRival = 99, touches = 0;
  };
  while (!m.finished()) {
    const std::int64_t last = m.play().lastTick;
    const Vec3 before = m.ball().vel;
    m.step();
    ++ticks;
    const Play& p = m.play();
    if (p.phase != Phase::Play) broken = true;
    if (p.lastTeam < 0) continue;
    const int who = p.lastTeam * kOnPitch + p.lastPlayer;
    if (p.lastTick != last || who != holder) {
      const std::int64_t gap = m.tick() - touchTick;
      if (!broken && struck && gap <= 400) {
        bool cut = false;
        for (std::size_t k = 0; k < kAll; ++k) cut = cut || (static_cast<int>(k) != who && near[k] < 1.2);
        out.uncut += cut;
      }
      if (!broken && who == holder && gap <= 300 && high <= 1 && far > 1.8) ++out.loose;
      if (who != holder || gap >= 150) closeRun();
      path.insert(path.end(), pending.begin(), pending.end());
      pending.clear();
      rival = std::min(rival, pendingRival), pendingRival = 99;
      holder = who, touchTick = m.tick(), ++touches;
      struck = lengthXY(m.ball().vel) >= 5 && lengthXY(m.ball().vel - before) >= 4 && m.ball().pos.z < 1.0;
      broken = p.phase != Phase::Play;
      far = high = 0;
      near.fill(9);
      sampled = 0;
    }
    const Vec3 ball = m.ball().pos, me = m.player(p.lastTeam, p.lastPlayer).pos;
    far = std::max(far, lengthXY(ball - me)), high = std::max(high, ball.z);
    for (int i = 0; i < kOnPitch; ++i) {
      const Runner& r = m.player(1 - p.lastTeam, i);
      if (!r.active) continue;
      pendingRival = std::min(pendingRival, lengthXY(r.pos - me));
      double& d = near[static_cast<std::size_t>((1 - p.lastTeam) * kOnPitch + i)];
      if (i > 0 && ball.z <= 0.6 && m.tick() - touchTick >= 6) d = std::min(d, lengthXY(r.pos - ball));
    }
    if (sampled++ % 4 == 0) pending.push_back(me);
  }
  closeRun();
  out.minutes += static_cast<double>(ticks) / (60.0 * kTickHz);
}

}  // namespace wfe
