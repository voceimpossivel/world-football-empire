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
constexpr double clamp(double v, double lo, double hi) { return v < lo ? lo : (v > hi ? hi : v); }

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
  std::uint64_t state() const { return s_; }

 private:
  std::uint64_t s_;
};

}  // namespace wfe
