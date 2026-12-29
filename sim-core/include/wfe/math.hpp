#pragma once
// Matemática determinística. Regra: só + - * / e sqrt, que o IEEE 754 exige
// corretamente arredondados. sin, cos, exp e pow da libm são proibidos aqui,
// porque variam entre bibliotecas e quebrariam o replay.
#include <cmath>
#include <cstdint>

namespace wfe {

struct Vec3 {
  double x{0}, y{0}, z{0};
  constexpr Vec3 operator+(Vec3 o) const { return {x + o.x, y + o.y, z + o.z}; }
  constexpr Vec3 operator-(Vec3 o) const { return {x - o.x, y - o.y, z - o.z}; }
  constexpr Vec3 operator*(double s) const { return {x * s, y * s, z * s}; }
};

constexpr Vec3 cross(Vec3 a, Vec3 b) {
  return {a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x};
}
inline double length(Vec3 a) { return std::sqrt(a.x * a.x + a.y * a.y + a.z * a.z); }
inline double lengthXY(Vec3 a) { return std::sqrt(a.x * a.x + a.y * a.y); }
constexpr double dotXY(Vec3 a, Vec3 b) { return a.x * b.x + a.y * b.y; }
constexpr Vec3 flat(Vec3 a) { return {a.x, a.y, 0}; }
inline Vec3 unitXY(Vec3 a, Vec3 fallback) {
  const double l = lengthXY(a);
  return l > 1e-9 ? Vec3{a.x / l, a.y / l, 0} : fallback;
}
constexpr double clamp(double v, double lo, double hi) { return v < lo ? lo : (v > hi ? hi : v); }

// Gira no plano por um ângulo pequeno sem seno nem cosseno: t = tan(ângulo / 2).
constexpr Vec3 turnXY(Vec3 v, double angle) {
  const double t = angle * 0.5, d = 1.0 / (1.0 + t * t), c = (1.0 - t * t) * d, s = 2.0 * t * d;
  return {v.x * c - v.y * s, v.x * s + v.y * c, v.z};
}
// e^x por (1 + x/64)^64: só multiplicação, igual em toda plataforma. Serve para |x| até uns 3.
constexpr double expApprox(double x) {
  double r = 1.0 + x / 64.0;
  for (int i = 0; i < 6; ++i) r *= r;
  return r;
}

// SplitMix64: inteiro puro, idêntico em qualquer plataforma.
class Rng {
 public:
  explicit Rng(std::uint64_t seed) : s_(seed) {}
  std::uint64_t next() {
    std::uint64_t z = (s_ += 0x9E3779B97F4A7C15ULL);
    z = (z ^ (z >> 30)) * 0xBF58476D1CE4E5B9ULL;
    z = (z ^ (z >> 27)) * 0x94D049BB133111EBULL;
    return z ^ (z >> 31);
  }
  double unit() { return static_cast<double>(next() >> 11) * (1.0 / 9007199254740992.0); }
  double range(double lo, double hi) { return lo + (hi - lo) * unit(); }
  // Aproxima uma normal padrão com a soma de quatro uniformes; nunca passa de 3,5 desvios.
  double gauss() {
    const double a = unit(), b = unit(), c = unit(), d = unit();
    return (a + b + c + d - 2.0) * 1.7320508075688772;
  }
  std::uint64_t state() const { return s_; }

 private:
  std::uint64_t s_;
};

}  // namespace wfe
