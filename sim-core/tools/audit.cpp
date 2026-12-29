// Confere se os jogadores se enganam: compara a chance que deram a cada jogada com o que aconteceu.
// Uso: wfe_audit [partidas]. Determinístico; usa o motor inteiro, sem mudar nada nele.
#include <algorithm>
#include <array>
#include <cmath>
#include <cstdlib>
#include <cstring>
#include <iomanip>
#include <iostream>
#include <map>
#include <thread>

#include "squad.hpp"
#include "wfe/match.hpp"

using namespace wfe;

struct Tally { long n{0}, open{0}; double believed{0}, happened{0}, value{0}; };
struct Audit {
  std::map<std::string, Tally> kinds;                    // por jogada; "bola parada" à parte
  std::map<std::string, std::array<Tally, 5>> bands;     // por faixa de chance estimada
  long decisions{0}, blurred{0}, hopeless{0}, rushed{0}; // ver relatório
  double regret{0};                                      // valor perdido por erro de avaliação
  std::array<std::array<Tally, 2>, 10> field{};          // valor da bola por décimo do campo, no eixo e nos lados
};

// 1 se funcionou, 0 se não, -1 se não dá para dizer.
static int worked(const std::string& kind, const Decision& d) {
  const std::string o = d.outcome;
  if (o.empty() || o == "end" || kind == "clear") return -1;
  if (kind == "shot") return o == "goal";
  if (kind == "carry") return o == "self";
  return o == "teammate" || o == "goal";
}

static void read(const std::vector<Decision>& log, Audit& a) {
  for (const Decision& d : log) {
    if (d.chosen < 0) continue;
    const Alternative& c = d.options[static_cast<std::size_t>(d.chosen)];
    const Alternative& best = *std::max_element(d.options.begin(), d.options.end(), [](const Alternative& x, const Alternative& y) { return x.value < y.value; });
    ++a.decisions;
    a.blurred += &best != &c;
    a.regret += best.value - c.value;
    a.hopeless += std::strcmp(c.kind, "clear") != 0 && std::strcmp(c.kind, "shot") != 0 && c.ok < 0.3;
    a.rushed += std::strcmp(c.kind, "clear") == 0 && d.pressure < 0.05 && d.difficulty < 0.1;
    const std::string kind = c.kind;
    const int w = worked(kind, d);
    const auto add = [&](Tally& t) { if (w < 0) { ++t.open; return; } ++t.n; t.believed += c.ok; t.happened += w; t.value += c.value; };
    add(a.kinds[d.restart < 0 ? kind : kind + " (bola parada)"]);
    if (d.restart < 0 && kind != "clear") add(a.bands[kind][static_cast<std::size_t>(std::min(4.0, c.ok * (kind == "shot" ? 10 : 5)))]);
  }
}
// Quanto vale ter a bola em cada lugar: chance de gol das finalizações próprias menos as do rival nos 20 s seguintes.
static void valueField(const std::vector<Decision>& log, const MatchConfig& cfg, std::int64_t half, Audit& a) {
  for (std::size_t i = 0; i < log.size(); ++i) {
    const Decision& d = log[i];
    if (d.restart >= 0) continue;
    const double way = (d.team == 0) == (d.tick < half) ? 1 : -1, x = way * d.ball.x / (cfg.pitchLength / 2);
    Tally& t = a.field[static_cast<std::size_t>(clamp((x + 1) * 5, 0, 9))][std::fabs(d.ball.y) > 12];
    ++t.n;
    for (std::size_t k = i; k < log.size() && log[k].tick < d.tick + 20 * kTickHz && (log[k].tick < half) == (d.tick < half); ++k)
      if (const Decision& s = log[k]; s.chosen >= 0 && std::strcmp(s.options[static_cast<std::size_t>(s.chosen)].kind, "shot") == 0)
        t.value += (s.team == d.team ? 1 : -1) * s.options[static_cast<std::size_t>(s.chosen)].ok;
  }
}
static void merge(Tally& a, const Tally& b) { a.n += b.n, a.open += b.open, a.believed += b.believed, a.happened += b.happened, a.value += b.value; }

int main(int argc, char** argv) {
  const int games = argc > 1 ? std::max(1, std::atoi(argv[1])) : 40;
  const int workers = static_cast<int>(std::max(1u, std::thread::hardware_concurrency()));
  std::vector<Audit> part(static_cast<std::size_t>(workers));
  std::vector<std::thread> pool;
  for (int w = 0; w < workers; ++w)
    pool.emplace_back([&, w] {
      for (int g = w; g < games; g += workers) {
        MatchConfig c;
        c.seed = static_cast<std::uint64_t>(g + 1);
        Match m(c, {squad(c.seed * 2, 0.6), squad(c.seed * 2 + 1, 0.6)});
        std::vector<Decision> log;
        m.watch(&log);
        m.run();
        read(log, part[static_cast<std::size_t>(w)]);
        std::int64_t half = 0;
        for (const Event& e : m.events()) if (e.type == "half_time") half = e.tick;
        valueField(log, c, half, part[static_cast<std::size_t>(w)]);
      }
    });
  for (auto& t : pool) t.join();
  Audit a;
  for (const Audit& p : part) {
    for (const auto& [k, t] : p.kinds) merge(a.kinds[k], t);
    for (const auto& [k, b] : p.bands) for (std::size_t i = 0; i < b.size(); ++i) merge(a.bands[k][i], b[i]);
    for (std::size_t x = 0; x < 10; ++x) for (std::size_t y = 0; y < 2; ++y) merge(a.field[x][y], p.field[x][y]);
    a.decisions += p.decisions, a.blurred += p.blurred, a.hopeless += p.hopeless, a.rushed += p.rushed, a.regret += p.regret;
  }
  const double n = static_cast<double>(a.decisions);
  std::cout << std::fixed << std::setprecision(1) << games << " partidas, " << n / games << " decisões com a bola por partida\n"
            << "trocou a melhor opção por erro de avaliação: " << 100 * static_cast<double>(a.blurred) / n << "%, custo de " << std::setprecision(3) << a.regret / games << " gol por partida\n"
            << std::setprecision(2) << "passe ou condução com menos de 30% de chance: " << 100 * static_cast<double>(a.hopeless) / n << "%\n"
            << "chutão sem pressão e com a bola fácil: " << 100 * static_cast<double>(a.rushed) / n << "%\n\n"
            << "jogada                   vezes   estimou  aconteceu  diferença\n";
  const auto line = [](const std::string& name, const Tally& t) {
    if (!t.n) return;
    const double k = static_cast<double>(t.n), b = 100 * t.believed / k, h = 100 * t.happened / k;
    std::cout << std::left << std::setw(22) << name << std::right << std::setprecision(1) << std::setw(8) << t.n << std::setw(9) << b << "%" << std::setw(10) << h << "%" << std::setw(10) << std::showpos << h - b << std::noshowpos << "\n";
  };
  for (const auto& [k, t] : a.kinds) line(k, t);
  std::cout << "\npor faixa de chance estimada, bola em jogo\n";
  for (const auto& [k, b] : a.bands)
    for (std::size_t i = 0; i < b.size(); ++i) {
      const int step = k == "shot" ? 10 : 20;
      line(k + " " + std::to_string(static_cast<int>(i) * step) + (k == "shot" && i == 4 ? "%+" : "-" + std::to_string((static_cast<int>(i) + 1) * step) + "%"), b[i]);
    }
  std::cout << "\nvalor de ter a bola, em gols nos 20 s seguintes (do próprio gol ao do rival)\n    campo      eixo     lados\n";
  for (std::size_t x = 0; x < 10; ++x) {
    std::cout << std::setw(4) << x * 10 << "-" << std::setw(3) << (x + 1) * 10 << "%";
    for (const Tally& t : a.field[x]) std::cout << std::setprecision(4) << std::setw(10) << std::showpos << (t.n ? t.value / static_cast<double>(t.n) : 0.0) << std::noshowpos;
    std::cout << "\n";
  }
}
