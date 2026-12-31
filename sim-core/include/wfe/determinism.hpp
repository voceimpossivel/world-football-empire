#pragma once
// Travas de determinismo. Quem compila o núcleo com opções que mudam a aritmética
// deve falhar aqui, e não descobrir meses depois que um replay divergiu.
#include <cfloat>
#include <cstdint>
#include <limits>
#include <string>
#include <string_view>

#if defined(__FAST_MATH__) || defined(_M_FP_FAST)
#error "sim-core exige ponto flutuante estrito: remova -ffast-math ou /fp:fast"
#endif
static_assert(std::numeric_limits<double>::is_iec559, "sim-core exige IEEE 754");
#if defined(FLT_EVAL_METHOD) && FLT_EVAL_METHOD != 0
#error "sim-core exige double sem precisao extra (x87 nao serve)"
#endif

namespace wfe {

// Versão do programa: muda a cada entrega do núcleo.
inline constexpr const char* kEngineVersion = "0.16.0";
// Regras esportivas: muda quando a mesma entrada passa a dar outra partida.
inline constexpr std::uint32_t kRulesVersion = 14;
// Conteúdo e ordem do estado canônico: muda quando o hash passa a cobrir outra coisa.
// 1: só bola, posições, fadiga e sorteio. 2: estado esportivo, configuração e eventos.
// 3: fase do jogo, placar, intenções, cartões e estatísticas; hash por palavra.
inline constexpr std::uint32_t kStateFormat = 5;

// Compilador e arquitetura, para investigar divergências. Não entra no hash.
std::string engineBuild();

// Confere a CPU e a compilação em execução: arredondamento ao mais próximo, números
// subnormais preservados e multiplicação-soma sem fusão. Vazio se tudo certo.
std::string_view floatingPointProblem();

// FNV-1a de 64 bits, com passo próprio para palavras. Detecta divergência; não é proteção criptográfica.
class Hash {
 public:
  explicit Hash(std::uint64_t h = 0xcbf29ce484222325ULL) : h_(h) {}
  void byte(std::uint8_t b) { h_ = (h_ ^ b) * 0x100000001b3ULL; }
  // Palavra inteira de uma vez: xor, multiplicação ímpar e dobra são invertíveis, então um bit diferente
  // sempre muda o valor. Oito vezes menos contas do que byte a byte, que dominava o custo da partida.
  void word(std::uint64_t v) {
    h_ = (h_ ^ v) * 0x9e3779b97f4a7c15ULL;
    h_ ^= h_ >> 32;
  }
  void text(std::string_view s) {
    word(s.size());
    for (char c : s) byte(static_cast<std::uint8_t>(c));
  }
  std::uint64_t value() const { return h_; }

 private:
  std::uint64_t h_;
};

}  // namespace wfe
