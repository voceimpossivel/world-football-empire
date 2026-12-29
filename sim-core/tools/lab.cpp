// Laboratório: joga muitas partidas e mostra médias por jogo, para comparar com o futebol real.
//   wfe_lab [partidas] [semente inicial] [vantagem do mandante] [atributo]
// A vantagem soma ao atributo pedido, ou a todos, e mostra se ele muda o jogo.
#include <algorithm>
#include <cstdlib>
#include <iomanip>
#include <iostream>
#include <map>
#include <thread>

#include "wfe/match.hpp"
#include "squad.hpp"

using namespace wfe;

static const std::map<std::string, double PlayerSpec::*> kSkills{
    {"stamina", &PlayerSpec::stamina},         {"strength", &PlayerSpec::strength},       {"passing", &PlayerSpec::passing},
    {"dribbling", &PlayerSpec::dribbling},     {"finishing", &PlayerSpec::finishing},     {"tackling", &PlayerSpec::tackling},
    {"positioning", &PlayerSpec::positioning}, {"goalkeeping", &PlayerSpec::goalkeeping}, {"composure", &PlayerSpec::composure}};

static TeamSheet better(TeamSheet t, double edge, const std::string& skill) {
  for (PlayerSpec& p : t.roster)
    for (const auto& [name, field] : kSkills)
      if (skill.empty() || skill == name) p.*field = clamp(p.*field + edge, 0.0, 1.0);
  if (skill == "maxSpeed") for (PlayerSpec& p : t.roster) p.maxSpeed += edge;
  return t;
}

int main(int argc, char** argv) {
  const int n = argc > 1 ? std::atoi(argv[1]) : 100;
  const std::uint64_t first = argc > 2 ? std::strtoull(argv[2], nullptr, 10) : 1;
  const double edge = argc > 3 ? std::atof(argv[3]) : 0.0;
  const std::string skill = argc > 4 ? argv[4] : "";
  if (!skill.empty() && skill != "maxSpeed" && !kSkills.count(skill)) return std::cerr << "atributo desconhecido\n", 2;
  const unsigned workers = std::max(1u, std::thread::hardware_concurrency());
  std::vector<std::map<std::string, double>> parts(workers);
  std::vector<std::thread> pool;
  for (unsigned w = 0; w < workers; ++w)
    pool.emplace_back([&, w] {
      auto& a = parts[w];
      for (int k = static_cast<int>(w); k < n; k += static_cast<int>(workers)) {
        MatchConfig cfg;
        cfg.seed = first + static_cast<std::uint64_t>(k);
        Match m(cfg, {better(squad(cfg.seed * 2, 0.6), edge, skill), squad(cfg.seed * 2 + 1, 0.6)});
        m.run();
        for (const Event& e : m.events()) a["evento " + e.type] += 1;
        for (int t = 0; t < 2; ++t) {
          for (const PlayerStats& s : m.stats(t)) {
            a["passes"] += s.passes; a["passes certos"] += s.completed; a["finalizações"] += s.shots; a["no alvo"] += s.onTarget;
            a["gols (atletas)"] += s.goals; a["assistências"] += s.assists; a["desarmes tentados"] += s.tackles; a["desarmes certos"] += s.tacklesWon;
            a["interceptações"] += s.interceptions; a["toques"] += s.touches; a["faltas"] += s.fouls; a["defesas"] += s.saves;
          }
          for (const PlayerStats& s : m.stats(t)) {
            const std::string side = t ? "visitante: " : "mandante: ";
            a[side + "gols"] += s.goals; a[side + "faltas"] += s.fouls; a[side + "passes"] += s.passes; a[side + "finalizações"] += s.shots;
          }
          double run = 0, energy = 0;
          for (int i = 1; i < kOnPitch; ++i) run += m.stats(t)[static_cast<std::size_t>(i)].distance / 10000.0, energy += m.player(t, i).energy / 10;
          a["km por jogador de linha"] += run / 2;
          a["energia final"] += energy / 2;
        }
        a["gols"] += m.score(0) + m.score(1);
        a["minutos de bola em jogo"] += static_cast<double>(m.possessionTicks(0) + m.possessionTicks(1)) / kTickHz / 60;
        a[m.score(0) > m.score(1) ? "vitória do mandante" : m.score(0) < m.score(1) ? "vitória do visitante" : "empate"] += 1;
        a["placar " + std::string(m.score(0) + m.score(1) > 5 ? "6 gols ou mais" : std::to_string(m.score(0) + m.score(1)) + " gols")] += 1;
      }
    });
  for (auto& t : pool) t.join();
  std::map<std::string, double> sum;
  for (auto& p : parts) for (auto& [k, v] : p) sum[k] += v;
  std::cout << std::fixed << std::setprecision(3) << n << " partidas\n";
  for (auto& [k, v] : sum) std::cout << "  " << k << ": " << v / n << "\n";
  std::cout << "  acerto de passe: " << sum["passes certos"] / sum["passes"] << "\n  finalizações no alvo: " << sum["no alvo"] / sum["finalizações"] << "\n";
}
