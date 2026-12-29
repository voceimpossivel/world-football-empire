// Processo de partida. Lê o protocolo de texto v1 no stdin e escreve JSON por linha.
//   MATCH seed length width halfSeconds maxSubs surface ballMachine
//   PLAYER team maxSpeed accel stamina        (na ordem do elenco)
//   CMD receivedTick team seq type a b
//   RUN
#include <iostream>
#include <sstream>

#include "wfe/match.hpp"

using namespace wfe;

int main() try {
  MatchConfig cfg;
  std::array<TeamSheet, 2> sheets;
  std::vector<Command> cmds;
  std::string line;
  bool haveMatch = false, run = false;
  while (!run && std::getline(std::cin, line)) {
    std::istringstream in(line);
    in.imbue(std::locale::classic());
    std::string op;
    in >> op;
    if (op == "MATCH") {
      std::string surface;
      in >> cfg.seed >> cfg.pitchLength >> cfg.pitchWidth >> cfg.halfSeconds >> cfg.maxSubs >> surface >> cfg.ballMachine;
      if (surface == "dry_grass") cfg.surface = kDryGrass;
      else if (surface == "wet_grass") cfg.surface = kWetGrass;
      else if (surface == "synthetic") cfg.surface = kSynthetic;
      else throw std::invalid_argument("unknown surface");
      haveMatch = true;
    } else if (op == "PLAYER") {
      int team = -1;
      PlayerSpec p;
      in >> team >> p.maxSpeed >> p.accel >> p.stamina;
      if (team < 0 || team > 1) throw std::invalid_argument("bad team");
      sheets[static_cast<std::size_t>(team)].roster.push_back(p);
    } else if (op == "CMD") {
      Command c;
      int type = -1;
      in >> c.receivedTick >> c.team >> c.seq >> type >> c.a >> c.b;
      c.type = static_cast<CommandType>(type);
      cmds.push_back(c);
    } else if (op == "RUN") {
      run = true;
    } else {
      throw std::invalid_argument("unknown op");
    }
    if (!in) throw std::invalid_argument("malformed line");
  }
  if (!haveMatch || !run) throw std::invalid_argument("incomplete input");

  Match m(cfg, sheets);
  for (const Command& c : cmds)
    if (!m.submit(c)) throw std::invalid_argument("command refused");
  m.run();
  for (const Event& e : m.events())
    std::cout << "{\"tick\":" << e.tick << ",\"type\":\"" << e.type << "\",\"team\":" << e.team << ",\"seq\":" << e.seq
              << ",\"detail\":\"" << e.detail << "\"}\n";
  std::cout << "{\"result\":true,\"rulesVersion\":" << kRulesVersion << ",\"ticks\":" << m.tick() << ",\"hash\":\"" << std::hex
            << m.hash() << "\"}\n";
  return 0;
} catch (const std::exception& e) {
  std::cerr << "match_runner: " << e.what() << "\n";
  return 2;
}
