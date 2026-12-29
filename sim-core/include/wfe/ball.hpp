#pragma once
#include "wfe/math.hpp"

namespace wfe {

struct Surface {
  double restitution;    // fração da velocidade vertical devolvida no quique
  double bounceFriction; // fração da velocidade horizontal perdida no quique
  double rollDecel;      // desaceleração de rolamento, m/s^2
};
// Valores iniciais de projeto; a calibração com dados reais pertence à etapa 15.
inline constexpr Surface kDryGrass{0.60, 0.18, 0.90};
inline constexpr Surface kWetGrass{0.52, 0.10, 0.60};
inline constexpr Surface kSynthetic{0.66, 0.15, 0.75};

struct AirModel {
  double drag;    // k em a = -k |v| v
  double magnus;  // k em a = k (w x v)
};
// k_drag = 0.5 * rho * Cd * A / m, com rho 1.2, Cd 0.25, raio 0.11 m, massa 0.43 kg.
inline constexpr AirModel kAir{0.01326, 0.0045};
inline constexpr double kGravity = 9.81;
inline constexpr double kBallRadius = 0.11;

struct Ball {
  Vec3 pos{0, 0, kBallRadius};
  Vec3 vel{};
  Vec3 spin{};  // rad/s
};

// Avança a bola; retorna true se quicou neste passo.
bool stepBall(Ball& b, const Surface& s, const AirModel& air, double dt);

}  // namespace wfe
