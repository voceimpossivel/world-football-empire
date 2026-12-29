// Processo de partida. Lê o protocolo de texto v1 no stdin e escreve JSON por linha.
//   MATCH seed length width halfSeconds maxSubs surface ballMachine
//   PLAYER team maxSpeed accel stamina        (na ordem do elenco)
//   CMD receivedTick team seq type a b
//   DUMP fromTick toTick                      (opcional: estado exato, campo a campo, nesses ticks)
//   RUN
// "track" traz o hash encadeado nos ticks 0, trackPeriod, 2*trackPeriod..., 16 dígitos cada.
#include <iostream>
#include <sstream>

#include "wfe/match.hpp"

using namespace wfe;

static std::string hex(std::uint64_t v) {
  std::string s(16, '0');
  for (int i = 15; i >= 0; --i, v >>= 4) s[static_cast<std::size_t>(i)] = "0123456789abcdef"[v & 15];
  return s;
}
// {"dump":tick,"fields":[["ball.pos.x",1,"3ff0..."],...]}  segundo valor: 1 se for double
static void dump(const char* label, std::int64_t tick, const std::vector<StateField>& fields) {
  std::cout << "{\"" << label << "\":" << tick << ",\"fields\":[";
  bool first = true;
  for (const StateField& f : fields) {
    std::cout << (first ? "" : ",") << "[\"" << f.name << "\"," << f.real << ",\"" << hex(f.bits) << "\"]";
    first = false;
  }
  std::cout << "]}\n";
}

int main() try {
  MatchConfig cfg;
  std::array<TeamSheet, 2> sheets;
  std::vector<Command> cmds;
  std::string line;
  std::int64_t dumpFrom = 0, dumpTo = -1;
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
    } else if (op == "DUMP") {
      in >> dumpFrom >> dumpTo;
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
  if (dumpTo >= dumpFrom) dump("setup", 0, m.setup());
  for (;; m.step()) {
    if (m.tick() >= dumpFrom && m.tick() <= dumpTo) dump("dump", m.tick(), m.state());
    if (m.finished()) break;
  }
  for (const Event& e : m.events())
    std::cout << "{\"tick\":" << e.tick << ",\"type\":\"" << e.type << "\",\"team\":" << e.team << ",\"seq\":" << e.seq
              << ",\"detail\":\"" << e.detail << "\"}\n";
  std::cout << "{\"result\":true,\"engineVersion\":\"" << kEngineVersion << "\",\"engineBuild\":\"" << engineBuild()
            << "\",\"rulesVersion\":" << kRulesVersion << ",\"stateFormat\":" << kStateFormat << ",\"ticks\":" << m.tick()
            << ",\"hash\":\"" << hex(m.hash()) << "\",\"trackPeriod\":" << kTrackPeriod << ",\"track\":\"";
  for (std::uint64_t h : m.track()) std::cout << hex(h);
  std::cout << "\"}\n";
  return 0;
} catch (const std::exception& e) {
  std::cerr << "match_runner: " << e.what() << "\n";
  return 2;
}
