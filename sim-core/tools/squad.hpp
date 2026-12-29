#pragma once
// Elenco fictício para testes e laboratório: atributos em torno de um nível, com perfil por posição.
#include "wfe/match.hpp"

inline wfe::TeamSheet squad(std::uint64_t seed, double level) {
  using wfe::clamp;
  wfe::Rng r(seed * 7919 + 17);
  wfe::TeamSheet t;
  for (int i = 0; i < 18; ++i) {
    const int slot = i < 11 ? i : (i == 11 ? 0 : i - 10);
    const bool gk = slot == 0, back = slot >= 1 && slot <= 4, mid = slot >= 5 && slot <= 8, forward = slot >= 9;
    const auto a = [&](double shift) { return clamp(level + shift + 0.08 * r.gauss(), 0.05, 0.99); };
    wfe::PlayerSpec p;
    p.maxSpeed = 8.3 + 0.35 * r.gauss() + (forward ? 0.2 : 0) - (gk ? 0.6 : 0);
    p.accel = 4.6 + 0.3 * r.gauss();
    p.stamina = a(mid ? 0.1 : 0);
    p.strength = a(back ? 0.05 : 0);
    p.passing = a(mid ? 0.08 : (gk ? -0.15 : 0));
    p.dribbling = a(forward || mid ? 0.05 : -0.1);
    p.finishing = a(forward ? 0.12 : (mid ? 0 : -0.25));
    p.tackling = a(back ? 0.1 : (forward ? -0.25 : 0));
    p.positioning = a(0);
    p.goalkeeping = gk ? a(0.08) : 0.1;
    p.composure = a(0);
    p.height = 1.81 + 0.06 * r.gauss() + (gk ? 0.07 : 0);
    t.roster.push_back(p);
  }
  return t;
}
