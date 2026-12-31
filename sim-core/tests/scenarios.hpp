#pragma once
// Partidas de referência. Cada ambiente precisa reproduzir todas, ponto a ponto.
#include <string>
#include <vector>

#include "../tools/squad.hpp"
#include "wfe/match.hpp"

struct Scenario {
  std::string name;
  wfe::MatchConfig cfg;
  std::array<wfe::TeamSheet, 2> sheets;
  std::vector<wfe::Command> commands;
};

inline wfe::PlayerSpec player(double maxSpeed, double accel, double stamina) {
  wfe::PlayerSpec p;
  p.maxSpeed = maxSpeed;
  p.accel = accel;
  p.stamina = stamina;
  return p;
}

inline std::vector<Scenario> scenarios() {
  using namespace wfe;
  using C = CommandType;
  const auto plain = [](double v, double a, double s) {
    TeamSheet t;
    for (int i = 0; i < 18; ++i) t.roster.push_back(player(v + 0.13 * i, a + 0.07 * i, s + 0.017 * i));
    return t;
  };
  std::vector<Scenario> out;
  {  // 90 minutos com treinadores ativos, inclusive ordens inválidas
    Scenario s{"full_90", {}, {plain(7.1, 3.7, 0.6), plain(6.9, 3.9, 0.55)}, {}};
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
    Scenario s{"u13_wet", {}, {plain(4.3, 2.1, 0.3), plain(4.6, 2.3, 0.35)}, {{777, 1, 1, C::SetFormation, 2, 0}, {779, 0, 1, C::SetIntensity, 95, 0}}};
    s.cfg.seed = 0xffffffffffffffffULL;
    s.cfg.pitchLength = 67.3;
    s.cfg.pitchWidth = 46.1;
    s.cfg.halfSeconds = 601;  // fim fora do período da trilha
    s.cfg.surface = kWetGrass;
    out.push_back(s);
  }
  {  // elencos com atributos variados e treinadores nas duas pontas do ajuste
    Scenario s{"skills_90", {}, {squad(1, 0.75), squad(2, 0.5)}, {{100, 0, 1, C::SetIntensity, 100, 0}, {100, 1, 1, C::SetLine, 0, 0}, {150000, 1, 2, C::Substitute, 10, 17}}};
    s.cfg.seed = 7;
    out.push_back(s);
  }
  {  // moral, cansaço de entrada e casa cheia
    Scenario s{"conditions_45", {}, {squad(5, 0.55), squad(6, 0.7)}, {{60000, 1, 1, C::Substitute, 9, 14}}};
    s.cfg.seed = 31;
    s.cfg.halfSeconds = 1350;
    s.cfg.crowd = 0.9;
    for (PlayerSpec& p : s.sheets[0].roster) p.morale = 0.7;
    for (std::size_t i = 0; i < s.sheets[1].roster.size(); ++i) s.sheets[1].roster[i].morale = -0.45, s.sheets[1].roster[i].condition = 0.6 + 0.02 * static_cast<double>(i);
    out.push_back(s);
  }
  {  // árbitro de vídeo, com revisões
    Scenario s{"video_90", {}, {squad(18, 0.6), squad(19, 0.6)}, {}};
    s.cfg.seed = 9;
    s.cfg.var = true;
    out.push_back(s);
  }
  {  // mata-mata empatado: prorrogação e pênaltis
    Scenario s{"knockout", {}, {squad(18, 0.6), squad(19, 0.6)}, {{30000, 1, 1, C::Substitute, 9, 14}, {40000, 0, 1, C::SetLine, 80, 0, When::Losing}, {40000, 0, 2, C::SetLine, 30, 0, When::Winning}, {60000, 1, 2, C::SetIntensity, 80, 0, When::Losing}}};
    s.cfg.seed = 2;
    s.cfg.halfSeconds = 900;
    s.cfg.extraTime = s.cfg.shootout = true;
    out.push_back(s);
  }
  {  // sintético, duas trocas no apito inicial
    Scenario s{"synthetic_short", {}, {plain(8, 4, 0.6), plain(8, 4, 0.6)}, {{0, 0, 1, C::Substitute, 9, 12}, {0, 1, 1, C::Substitute, 9, 12}}};
    s.cfg.seed = 0;
    s.cfg.halfSeconds = 120;
    s.cfg.surface = kSynthetic;
    out.push_back(s);
  }
  return out;
}
