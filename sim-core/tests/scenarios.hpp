#pragma once
// Partidas de referência. Cada ambiente precisa reproduzir todas, ponto a ponto.
#include <string>
#include <vector>

#include "wfe/match.hpp"

struct Scenario {
  std::string name;
  wfe::MatchConfig cfg;
  std::array<wfe::TeamSheet, 2> sheets;
  std::vector<wfe::Command> commands;
};

inline std::vector<Scenario> scenarios() {
  using namespace wfe;
  using C = CommandType;
  const auto squad = [](double v, double a, double s) {
    TeamSheet t;
    for (int i = 0; i < 18; ++i) t.roster.push_back({v + 0.13 * i, a + 0.07 * i, s + 0.017 * i});
    return t;
  };
  std::vector<Scenario> out;
  {  // 90 minutos com treinadores ativos, inclusive ordens inválidas
    Scenario s{"full_90", {}, {squad(7.1, 3.7, 0.6), squad(6.9, 3.9, 0.55)}, {}};
    s.cfg.seed = 20261229;
    Rng r(99);
    for (std::uint32_t i = 1; i <= 300; ++i) {
      const auto pick = [&r](int n) { return static_cast<int>(r.next() % static_cast<std::uint64_t>(n)); };
      const int type = pick(5);
      Command c{static_cast<std::int64_t>(i) * 890, static_cast<int>(i % 2), i, static_cast<C>(type), 0, 0};
      c.a = type == 0 ? pick(4) : (type == 4 ? pick(18) : pick(110));
      c.b = type == 4 ? pick(19) : 0;
      s.commands.push_back(c);
    }
    out.push_back(s);
  }
  {  // sub-13: campo reduzido, tempo curto, gramado molhado
    Scenario s{"u13_wet", {}, {squad(4.3, 2.1, 0.3), squad(4.6, 2.3, 0.35)}, {{777, 1, 1, C::SetFormation, 2, 0}, {779, 0, 1, C::SetIntensity, 95, 0}}};
    s.cfg.seed = 0xffffffffffffffffULL;
    s.cfg.pitchLength = 67.3;
    s.cfg.pitchWidth = 46.1;
    s.cfg.halfSeconds = 601;  // fim fora do período da trilha
    s.cfg.surface = kWetGrass;
    out.push_back(s);
  }
  {  // sintético, bola parada até o fim: caminho de velocidade zero
    Scenario s{"synthetic_still_ball", {}, {squad(8, 4, 0.6), squad(8, 4, 0.6)}, {{0, 0, 1, C::Substitute, 9, 12}, {0, 1, 1, C::Substitute, 9, 12}}};
    s.cfg.seed = 0;
    s.cfg.halfSeconds = 120;
    s.cfg.surface = kSynthetic;
    s.cfg.ballMachine = false;
    out.push_back(s);
  }
  return out;
}
