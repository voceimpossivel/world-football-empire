// Laboratório: joga muitas partidas e mostra médias por jogo, para comparar com o futebol real.
//   wfe_lab [partidas] [semente inicial] [vantagem do mandante] [atributo ou -] [formação do mandante] [do visitante]
// Também aceita como atributo: morale (-1 a 1), condition (0 a 1, somada a 1) e crowd (torcida do mandante; a vantagem é o valor).
// Formação: 0 é 4-4-2, 1 é 4-3-3, 2 é 3-5-2.
// A vantagem soma ao atributo pedido, ou a todos, e mostra se ele muda o jogo.
#include <algorithm>
#include <cmath>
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

// Perigo de uma finalização só pelo lugar: a distância e o ângulo do gol visto dali. É medida de análise, com
// curva escolhida à mão, e o motor não a usa. Oscila bem menos que o gol e mostra efeito com menos partidas.
static double danger(Vec3 p) {
  const double d = std::sqrt(p.x * p.x + p.y * p.y), a = std::sqrt(p.x * p.x + (p.y - 3.66) * (p.y - 3.66)), b = std::sqrt(p.x * p.x + (p.y + 3.66) * (p.y + 3.66));
  const double angle = std::acos(clamp((a * a + b * b - 7.32 * 7.32) / (2 * a * b), -1, 1));
  return 1.0 / (1.0 + std::exp(0.75 - 1.2 * angle + 0.13 * d));
}

static TeamSheet better(TeamSheet t, double edge, const std::string& skill) {
  for (PlayerSpec& p : t.roster)
    for (const auto& [name, field] : kSkills)
      if (skill.empty() || skill == name) p.*field = clamp(p.*field + edge, 0.0, 1.0);
  if (skill == "crowd") return t;
  if (skill == "morale") for (PlayerSpec& p : t.roster) p.morale = clamp(edge, -1, 1);
  if (skill == "condition") for (PlayerSpec& p : t.roster) p.condition = clamp(1 + edge, 0, 1);
  if (skill == "maxSpeed") for (PlayerSpec& p : t.roster) p.maxSpeed += edge;
  return t;
}

int main(int argc, char** argv) {
  const int n = argc > 1 ? std::atoi(argv[1]) : 100;
  const std::uint64_t first = argc > 2 ? std::strtoull(argv[2], nullptr, 10) : 1;
  const double edge = argc > 3 ? std::atof(argv[3]) : 0.0;
  const std::string skill = argc > 4 && std::string(argv[4]) != "-" ? argv[4] : "";
  const int shape[2] = {argc > 5 ? std::atoi(argv[5]) : 0, argc > 6 ? std::atoi(argv[6]) : 0};
  // WFE_LEVEL: nível médio dos dois elencos. O placar entre iguais não pode depender dele.
  const double level = std::getenv("WFE_LEVEL") ? std::atof(std::getenv("WFE_LEVEL")) : 0.6;
  if (!skill.empty() && skill != "maxSpeed" && skill != "morale" && skill != "condition" && skill != "crowd" && !kSkills.count(skill)) return std::cerr << "atributo desconhecido\n", 2;
  const unsigned workers = std::max(1u, std::thread::hardware_concurrency());
  std::vector<std::map<std::string, double>> parts(workers);
  std::vector<std::thread> pool;
  for (unsigned w = 0; w < workers; ++w)
    pool.emplace_back([&, w] {
      auto& a = parts[w];
      for (int k = static_cast<int>(w); k < n; k += static_cast<int>(workers)) {
        MatchConfig cfg;
        cfg.seed = first + static_cast<std::uint64_t>(k);
        if (skill == "crowd") cfg.crowd = edge;
        cfg.var = std::getenv("WFE_VAR") != nullptr;
        Match m(cfg, {better(squad(cfg.seed * 2, level), edge, skill), squad(cfg.seed * 2 + 1, level)});
        for (int t = 0; t < 2; ++t)
          if (shape[t]) m.submit({0, t, 1, CommandType::SetFormation, shape[t], 0});
        std::size_t seen = 0;
        while (!m.finished()) {
          m.step();
          for (; seen < m.events().size(); ++seen)
            if (const Event& e = m.events()[seen]; e.type == "shot") {
              const double attack = (e.team == 0) == (m.period() % 2 == 0) ? 1 : -1;
              a[e.team ? "visitante: perigo" : "mandante: perigo"] += danger({cfg.pitchLength / 2 - attack * m.ball().pos.x, m.ball().pos.y, 0});
            }
        }
        for (const Event& e : m.events()) a["evento " + e.type] += 1;
        for (int t = 0; t < 2; ++t) {
          for (const PlayerStats& s : m.stats(t)) {
            a["passes"] += s.passes; a["passes certos"] += s.completed; a["finalizações"] += s.shots; a["no alvo"] += s.onTarget;
            a["gols (atletas)"] += s.goals; a["assistências"] += s.assists; a["desarmes tentados"] += s.tackles; a["desarmes certos"] += s.tacklesWon;
            a["interceptações"] += s.interceptions; a["toques"] += s.touches; a["faltas"] += s.fouls; a["defesas"] += s.saves;
          }
          for (const PlayerStats& s : m.stats(t)) {
            const std::string side = t ? "visitante: " : "mandante: ";
            a[side + "gols"] += s.goals; a[side + "faltas"] += s.fouls; a[side + "passes"] += s.passes; a[side + "desarmes"] += s.tacklesWon; a[side + "tentativas de desarme"] += s.tackles; a[side + "interceptações"] += s.interceptions; a[side + "finalizações"] += s.shots;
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
