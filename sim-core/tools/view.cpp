// Depurador 2D, só para a equipe: joga uma partida e grava uma página que a mostra vista de cima.
//   wfe_view modelo.html saida.html [semente] [nível do mandante] [nível do visitante]
#include <cmath>
#include <cstdlib>
#include <fstream>
#include <iostream>
#include <sstream>

#include "squad.hpp"
#include "wfe/match.hpp"

using namespace wfe;

static std::string base64(const std::string& in) {
  static const char* kDigits = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  std::string out;
  for (std::size_t i = 0; i < in.size(); i += 3) {
    std::uint32_t v = 0;
    for (std::size_t k = 0; k < 3; ++k) v = v << 8 | (i + k < in.size() ? static_cast<std::uint8_t>(in[i + k]) : 0u);
    for (std::size_t k = 0; k < 4; ++k) out += i + k > in.size() ? '=' : kDigits[v >> (18 - 6 * k) & 63];
  }
  return out;
}

int main(int argc, char** argv) {
  if (argc < 3) return std::cerr << "uso: wfe_view modelo.html saida.html [semente] [mandante] [visitante]\n", 2;
  std::ifstream page(argv[1]);
  std::stringstream html;
  html << page.rdbuf();
  std::string text = html.str();
  const std::string mark = "/*DATA*/";
  const std::size_t at = text.find(mark);
  if (at == std::string::npos) return std::cerr << "modelo invalido\n", 2;
  MatchConfig cfg;
  cfg.seed = argc > 3 ? std::strtoull(argv[3], nullptr, 10) : 1;
  Match m(cfg, {squad(cfg.seed * 2, argc > 4 ? std::atof(argv[4]) : 0.6), squad(cfg.seed * 2 + 1, argc > 5 ? std::atof(argv[5]) : 0.6)});
  constexpr int kEvery = 10;  // 5 quadros por segundo; a página interpola
  std::string frames;
  const auto put = [&](double metres) {
    const auto v = static_cast<std::uint16_t>(static_cast<std::int16_t>(std::lround(metres * 100)));
    frames += static_cast<char>(v & 255);
    frames += static_cast<char>(v >> 8);
  };
  for (;; m.step()) {
    if (m.tick() % kEvery == 0) {
      put(m.ball().pos.x), put(m.ball().pos.y), put(m.ball().pos.z);
      for (int t = 0; t < 2; ++t)
        for (int i = 0; i < kOnPitch; ++i) {
          const Runner& r = m.player(t, i);
          frames += static_cast<char>(r.active ? r.roster : 255);
          put(r.pos.x), put(r.pos.y);
        }
    }
    if (m.finished()) break;
  }
  std::ostringstream js;
  js << "{length:" << cfg.pitchLength << ",width:" << cfg.pitchWidth << ",every:" << kEvery << ",events:[";
  for (const Event& e : m.events())
    if (e.team >= 0) js << "{t:" << static_cast<double>(e.tick) / kTickHz << ",type:\"" << e.type << "\",team:" << e.team << ",detail:\"" << e.detail << "\"},";
  js << "],stats:[";
  std::array<PlayerStats, 2> s{};
  for (std::size_t t = 0; t < 2; ++t)
    for (const PlayerStats& p : m.stats(static_cast<int>(t)))
      s[t].shots += p.shots, s[t].onTarget += p.onTarget, s[t].passes += p.passes, s[t].completed += p.completed, s[t].fouls += p.fouls, s[t].saves += p.saves, s[t].tacklesWon += p.tacklesWon;
  const auto row = [&](const char* name, auto a, auto b, const char* unit = "") { js << "[\"" << name << "\",\"" << a << unit << "\",\"" << b << unit << "\"],"; };
  const auto share = [](double a, double b) { return static_cast<int>(std::lround(100 * a / std::max(1.0, b))); };
  const double inPlay = static_cast<double>(m.possessionTicks(0) + m.possessionTicks(1));
  row("Posse", share(static_cast<double>(m.possessionTicks(0)), inPlay), share(static_cast<double>(m.possessionTicks(1)), inPlay), "%");
  row("Finalizações", s[0].shots, s[1].shots);
  row("No alvo", s[0].onTarget, s[1].onTarget);
  row("Defesas", s[0].saves, s[1].saves);
  row("Passes", s[0].passes, s[1].passes);
  row("Passes certos", share(s[0].completed, s[0].passes), share(s[1].completed, s[1].passes), "%");
  row("Desarmes", s[0].tacklesWon, s[1].tacklesWon);
  row("Faltas", s[0].fouls, s[1].fouls);
  js << "],frames:\"" << base64(frames) << "\"}";
  text.replace(at, mark.size(), js.str());
  std::ofstream(argv[2]) << text;
  std::cout << "semente " << cfg.seed << ": " << m.score(0) << " x " << m.score(1) << "\n";
}
