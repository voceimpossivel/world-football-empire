#include "wfe/ball.hpp"

namespace wfe {

bool stepBall(Ball& b, const Surface& s, const AirModel& air, double dt) {
  const bool rolling = b.pos.z <= kBallRadius && b.vel.z == 0.0;
  if (rolling) {
    const double v = length(b.vel);
    if (v == 0.0) return false;
    const double nv = v - (s.rollDecel + air.drag * v * v) * dt;
    if (nv <= 0.0) {
      b.vel = {};
      return false;
    }
    const Vec3 nvel = b.vel * (nv / v);
    b.pos = b.pos + (b.vel + nvel) * (0.5 * dt);
    b.pos.z = kBallRadius;
    b.vel = nvel;
    return false;
  }

  const double v = length(b.vel);
  Vec3 a = b.vel * (-air.drag * v) + cross(b.spin, b.vel) * air.magnus;
  a.z -= kGravity;
  b.pos = b.pos + b.vel * dt + a * (0.5 * dt * dt);
  b.vel = b.vel + a * dt;

  if (b.pos.z < kBallRadius && b.vel.z < 0.0) {
    b.pos.z = kBallRadius;
    b.vel.z = -b.vel.z * s.restitution;
    b.vel.x *= 1.0 - s.bounceFriction;
    b.vel.y *= 1.0 - s.bounceFriction;
    b.spin = b.spin * 0.5;
    if (b.vel.z < 0.35) b.vel.z = 0.0;  // passa a rolar
    return true;
  }
  return false;
}

}  // namespace wfe
