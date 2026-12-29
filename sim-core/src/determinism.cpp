#include "wfe/determinism.hpp"

namespace wfe {
namespace {
// Mesma forma das contas do núcleo; se o compilador puder fundir, funde aqui também.
double mulAdd(double a, double b, double c) { return a * b + c; }
}  // namespace

std::string_view floatingPointProblem() {
  // volatile obriga a conta a acontecer agora, nesta CPU, e não na compilação.
  volatile double one = 1.0, tiny = 0x1p-60;
  volatile double up = one + tiny, down = one - tiny;
  if (up != 1.0 || down != 1.0) return "rounding mode is not nearest";

  volatile double smallest = std::numeric_limits<double>::min(), sub = std::numeric_limits<double>::denorm_min();
  volatile double half = smallest * 0.5, twice = sub * 2.0;
  if (half == 0.0 || twice == 0.0) return "subnormal numbers are flushed to zero";

  // Exato: 1 - 2^-54. Em dois passos arredonda para 1 e a soma dá zero.
  volatile double a = 1.0 + 0x1p-27, b = 1.0 - 0x1p-27, c = -1.0;
  volatile double r = mulAdd(a, b, c);
  if (r != 0.0) return "multiply-add is fused";
  return {};
}

std::string engineBuild() {
#if defined(__clang__)
  std::string s = "clang-" + std::to_string(__clang_major__) + "." + std::to_string(__clang_minor__);
#elif defined(__GNUC__)
  std::string s = "gcc-" + std::to_string(__GNUC__) + "." + std::to_string(__GNUC_MINOR__);
#elif defined(_MSC_VER)
  std::string s = "msvc-" + std::to_string(_MSC_VER);
#else
  std::string s = "unknown";
#endif
#if defined(__x86_64__) || defined(_M_X64)
  s += " x86_64";
#elif defined(__aarch64__) || defined(_M_ARM64)
  s += " arm64";
#else
  s += " other";
#endif
#if defined(_WIN32)
  s += " windows";
#elif defined(__APPLE__)
  s += " macos";
#elif defined(__linux__)
  s += " linux";
#endif
  return s;
}

}  // namespace wfe
