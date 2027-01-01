// Processo de partida. Lê o protocolo de texto v1 no stdin e escreve JSON por linha.
//   MATCH seed length width halfSeconds maxSubs surface [crowd [var [extraTime shootout aggregateHome aggregateAway]]]
//                                             crowd: 1 casa cheia do mandante, 0 campo neutro (padrão), -1 torcida toda do visitante
//                                             var: 1 com árbitro de vídeo, 0 sem (padrão)
//                                             mata-mata: prorrogação e pênaltis (0 ou 1) se empatar, somados os gols do jogo de ida
//   PLAYER team maxSpeed accel stamina [strength passing dribbling finishing tackling positioning goalkeeping composure height [morale condition [foot]]]
//                                             na ordem do elenco; cada trecho entre colchetes vem inteiro ou não vem
//                                             morale: -1 a 1 (padrão 0); condition: fôlego com que entra, 0 a 1 (padrão 1)
//   CMD receivedTick team seq type a b [when]
//                                             when: 0 sempre, 1 perdendo, 2 empatando, 3 vencendo, 4 perdendo por 2, 5 vencendo por 2,
//                                             6 com menos atletas, 7 com mais,
//                                             8 (só troca) se quem sai tem amarelo; se não for o caso, a ordem é pulada (command_skipped)
//   DUMP fromTick toTick                      (opcional: estado exato, campo a campo, nesses ticks)
//   RUN
// Modo ao vivo, no lugar de RUN:
//   RESTORE hexCheckpoint                     (opcional, antes de OPEN)
//   OPEN                                      -> {"open":true,...}; código de saída 3 se o checkpoint não serve
//   CMD ...                                   sem resposta
//   ADVANCE tick [1]                          -> {"tick":...,"hash":...,"finished":...,"snapshot":hex,"events":[...]}
//                                                com o 1, também "frames":[hex,...]: um quadro por tick par do trecho
//   PLAY tick                                 -> {"tick":...,"hash":...,"from":...,"every":2,"frames":[hex,...]}: um quadro no tick
//                                                atual e em cada tick par seguinte, até o pedido
//   DECIDE tick                               -> {"decisions":[...],"tick":...,"hash":...}: joga até o tick e conta cada decisão com a
//                                                bola: o que foi visto, as melhores alternativas, a escolhida e o que aconteceu
//   CHECKPOINT                                -> {"checkpoint":hex,"tick":...,"hash":...}
//   Fim da entrada encerra o processo.
// "track" traz o hash encadeado nos ticks 0, trackPeriod, 2*trackPeriod..., 16 dígitos cada.
#include <algorithm>
#include <cmath>
#include <iostream>
#include <optional>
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

static std::string hexBytes(const std::vector<std::uint8_t>& b) {
  std::string s;
  s.reserve(b.size() * 2);
  for (std::uint8_t v : b) { s += "0123456789abcdef"[v >> 4]; s += "0123456789abcdef"[v & 15]; }
  return s;
}
static std::vector<std::uint8_t> unhex(const std::string& s) {
  const auto digit = [](char c) {
    if (c >= '0' && c <= '9') return c - '0';
    if (c >= 'a' && c <= 'f') return c - 'a' + 10;
    throw std::invalid_argument("invalid checkpoint: not hexadecimal");
  };
  if (s.size() % 2) throw std::invalid_argument("invalid checkpoint: truncated");
  std::vector<std::uint8_t> b;
  for (std::size_t i = 0; i < s.size(); i += 2) b.push_back(static_cast<std::uint8_t>(digit(s[i]) * 16 + digit(s[i + 1])));
  return b;
}
static void printEvent(const Event& e) {
  std::cout << "{\"tick\":" << e.tick << ",\"type\":\"" << e.type << "\",\"team\":" << e.team << ",\"seq\":" << e.seq
            << ",\"detail\":\"" << e.detail << "\"}";
}
// "score":[mandante,visitante],"possession":[ticks,ticks],"players":[[{...} por elenco],[...]]
static void printOutcome(const Match& m) {
  std::cout << ",\"score\":[" << m.score(0) << "," << m.score(1) << "],\"regularScore\":[" << m.regularScore(0) << "," << m.regularScore(1) << "]";
  if (m.period() == 4) std::cout << ",\"penalties\":[" << m.shootoutGoals(0) << "," << m.shootoutGoals(1) << "]";
  std::cout << ",\"possession\":[" << m.possessionTicks(0) << "," << m.possessionTicks(1) << "],\"players\":[";
  for (int t = 0; t < 2; ++t) {
    std::cout << (t ? ",[" : "[");
    const char* comma = "";
    std::size_t k = 0;
    for (const PlayerStats& s : m.stats(t)) {
      std::cout << comma << "{\"goals\":" << s.goals << ",\"assists\":" << s.assists << ",\"shots\":" << s.shots << ",\"onTarget\":" << s.onTarget
                << ",\"passes\":" << s.passes << ",\"completed\":" << s.completed << ",\"tackles\":" << s.tackles << ",\"tacklesWon\":" << s.tacklesWon
                << ",\"interceptions\":" << s.interceptions << ",\"fouls\":" << s.fouls << ",\"saves\":" << s.saves << ",\"touches\":" << s.touches
                << ",\"distance\":" << static_cast<std::int64_t>(s.distance) << ",\"day\":" << std::llround(m.day(t)[k++] * 1000) << "}";
      comma = ",";
    }
    std::cout << "]";
  }
  std::cout << "]";
}
// Só para quem assiste, sem tocar no estado: posse até aqui e o fôlego, de 0 a 100, de quem está em cada vaga.
// "possession":[ticks,ticks],"energy":[[[índice no elenco,fôlego],...],[...]]
static void printBench(const Match& m) {
  std::cout << ",\"possession\":[" << m.possessionTicks(0) << "," << m.possessionTicks(1) << "],\"energy\":[";
  for (int t = 0; t < 2; ++t) {
    std::cout << (t ? ",[" : "[");
    for (int i = 0; i < 11; ++i) {
      const Runner& r = m.player(t, i);
      std::cout << (i ? ",[" : "[") << r.roster << "," << std::llround(r.energy * 100) << "]";
    }
    std::cout << "]";
  }
  std::cout << "]";
}
// Até seis alternativas, da maior nota final para a menor, sempre com a melhor pelos critérios antes do erro de avaliação.
static void printDecision(const Decision& d) {
  std::vector<std::size_t> rank(d.options.size());
  for (std::size_t i = 0; i < rank.size(); ++i) rank[i] = i;
  const auto score = [&](std::size_t i) { return d.options[i].value + d.options[i].noise; };
  std::stable_sort(rank.begin(), rank.end(), [&](std::size_t a, std::size_t b) { return score(a) > score(b); });
  std::size_t merit = 0;
  for (std::size_t i = 1; i < rank.size(); ++i) if (d.options[i].value > d.options[merit].value) merit = i;
  if (rank.size() > 6) {
    if (std::find(rank.begin(), rank.begin() + 6, merit) == rank.begin() + 6) rank[5] = merit;
    rank.resize(6);
  }
  std::cout << "{\"tick\":" << d.tick << ",\"team\":" << d.team << ",\"player\":" << d.player << ",\"restart\":" << d.restart << ",\"ball\":[" << d.ball.x << "," << d.ball.y
            << "," << d.ball.z << "],\"pressure\":" << d.pressure << ",\"difficulty\":" << d.difficulty << ",\"considered\":" << d.options.size() << ",\"options\":[";
  const char* comma = "";
  for (std::size_t i : rank) {
    const Alternative& a = d.options[i];
    std::cout << comma << "{\"kind\":\"" << a.kind << "\",\"x\":" << a.target.x << ",\"y\":" << a.target.y << ",\"mate\":" << a.mate << ",\"ok\":" << a.ok << ",\"win\":" << a.win
              << ",\"lose\":" << a.lose << ",\"value\":" << a.value << ",\"noise\":" << a.noise << ",\"chosen\":" << (static_cast<int>(i) == d.chosen ? "true" : "false")
              << ",\"best\":" << (i == merit ? "true" : "false") << "}";
    comma = ",";
  }
  std::cout << "],\"offside\":[";
  comma = "";
  for (int p : d.offside) { std::cout << comma << p; comma = ","; }
  std::cout << "],\"done\":\"" << d.done << "\",\"outcome\":\"" << d.outcome << "\",\"outcomeTick\":" << d.outcomeTick << ",\"outcomePlayer\":" << d.outcomePlayer << "}";
}
static Command parseCommand(std::istream& in) {
  Command c;
  int type = -1;
  in >> c.receivedTick >> c.team >> c.seq >> type >> c.a >> c.b;
  c.type = static_cast<CommandType>(type);
  if (int when = 0; in && !(in >> std::ws).eof()) {
    in >> when;
    if (when < 0 || when > 8) throw std::invalid_argument("bad condition");
    c.when = static_cast<When>(when);
  } else if (in.eof()) in.clear();
  return c;
}

static int live(Match m) {
  std::cout << "{\"open\":true,\"engineVersion\":\"" << kEngineVersion << "\",\"rulesVersion\":" << kRulesVersion
            << ",\"stateFormat\":" << kStateFormat << ",\"tick\":" << m.tick() << ",\"totalTicks\":" << m.totalTicks()
            << ",\"hash\":\"" << hex(m.hash()) << "\"}" << std::endl;
  std::size_t sent = 0;
  std::string line;
  while (std::getline(std::cin, line)) {
    std::istringstream in(line);
    in.imbue(std::locale::classic());
    std::string op;
    in >> op;
    if (op == "CMD") {
      const Command c = parseCommand(in);
      if (!in || !m.submit(c)) throw std::invalid_argument("command refused");
    } else if (op == "ADVANCE") {
      std::int64_t to = -1;
      int filmed = 0;
      in >> to;
      if (in && !(in >> std::ws).eof()) in >> filmed;
      else if (in.eof() && to >= 0) in.clear();
      if (!in || to < m.tick() || to % kDecisionPeriod) throw std::invalid_argument("bad advance");
      std::string frames;
      while (m.tick() < to && !m.finished()) {
        m.step();
        if (filmed && m.tick() % kSnapshotPeriod == 0) frames += (frames.empty() ? "\"" : ",\"") + hexBytes(m.snapshot()) + "\"";
      }
      std::cout << "{\"tick\":" << m.tick() << ",\"hash\":\"" << hex(m.hash()) << "\",\"finished\":" << (m.finished() ? "true" : "false") << ",\"totalTicks\":" << m.totalTicks();
      printBench(m);
      std::cout << ",\"snapshot\":\"" << hexBytes(m.snapshot()) << "\",\"events\":[";
      for (bool first = true; sent < m.events().size(); ++sent, first = false) {
        if (!first) std::cout << ",";
        printEvent(m.events()[sent]);
      }
      std::cout << "]";
      if (filmed) std::cout << ",\"frames\":[" << frames << "]";
      std::cout << "}" << std::endl;
    } else if (op == "PLAY") {
      std::int64_t to = -1;
      in >> to;
      if (!in || to < m.tick() || to % kDecisionPeriod || m.tick() % kSnapshotPeriod) throw std::invalid_argument("bad play");
      std::cout << "{\"from\":" << m.tick() << ",\"every\":" << kSnapshotPeriod << ",\"frames\":[\"" << hexBytes(m.snapshot()) << "\"";
      while (m.tick() < to && !m.finished()) {
        m.step();
        if (m.tick() % kSnapshotPeriod == 0) std::cout << ",\"" << hexBytes(m.snapshot()) << "\"";
      }
      std::cout << "],\"tick\":" << m.tick() << ",\"hash\":\"" << hex(m.hash()) << "\"}" << std::endl;
    } else if (op == "DECIDE") {
      std::int64_t to = -1;
      in >> to;
      if (!in || to < m.tick() || to % kDecisionPeriod) throw std::invalid_argument("bad decide");
      std::vector<Decision> log;
      m.watch(&log);
      while (m.tick() < to && !m.finished()) m.step();
      m.watch(nullptr);
      std::cout << "{\"decisions\":[";
      for (std::size_t i = 0; i < log.size(); ++i) { if (i) std::cout << ","; printDecision(log[i]); }
      std::cout << "],\"tick\":" << m.tick() << ",\"hash\":\"" << hex(m.hash()) << "\"}" << std::endl;
    } else if (op == "CHECKPOINT") {
      std::cout << "{\"checkpoint\":\"" << hexBytes(m.checkpoint()) << "\",\"tick\":" << m.tick() << ",\"hash\":\"" << hex(m.hash()) << "\"}" << std::endl;
    } else {
      throw std::invalid_argument("unknown op");
    }
  }
  return 0;
}

int main() try {
  MatchConfig cfg;
  std::array<TeamSheet, 2> sheets;
  std::vector<Command> cmds;
  std::string line;
  std::int64_t dumpFrom = 0, dumpTo = -1;
  std::string saved;
  bool haveMatch = false, run = false, open = false;
  while (!run && !open && std::getline(std::cin, line)) {
    std::istringstream in(line);
    in.imbue(std::locale::classic());
    std::string op;
    in >> op;
    if (op == "MATCH") {
      std::string surface;
      in >> cfg.seed >> cfg.pitchLength >> cfg.pitchWidth >> cfg.halfSeconds >> cfg.maxSubs >> surface;
      if (surface == "dry_grass") cfg.surface = kDryGrass;
      else if (surface == "wet_grass") cfg.surface = kWetGrass;
      else if (surface == "synthetic") cfg.surface = kSynthetic;
      else throw std::invalid_argument("unknown surface");
      const auto more = [&] { return in && !in.eof() && !(in >> std::ws).eof(); };
      if (more()) in >> cfg.crowd;
      if (more()) in >> cfg.var;
      if (more()) in >> cfg.extraTime >> cfg.shootout >> cfg.aggregate[0] >> cfg.aggregate[1];
      if (in.eof()) in.clear();
      haveMatch = true;
    } else if (op == "PLAYER") {
      int team = -1;
      PlayerSpec p;
      in >> team >> p.maxSpeed >> p.accel >> p.stamina;
      if (!in || team < 0 || team > 1) throw std::invalid_argument("bad player");
      if (!in.eof() && !(in >> std::ws).eof()) {
        in >> p.strength >> p.passing >> p.dribbling >> p.finishing >> p.tackling >> p.positioning >> p.goalkeeping >> p.composure >> p.height;
        if (!in) throw std::invalid_argument("bad player");
        if (!in.eof() && !(in >> std::ws).eof()) {
          in >> p.morale >> p.condition;
          if (!in) throw std::invalid_argument("bad player");
          if (!in.eof() && !(in >> std::ws).eof()) {
            in >> p.foot;
            if (!in) throw std::invalid_argument("bad player");
          }
        }
      }
      in.clear();
      sheets[static_cast<std::size_t>(team)].roster.push_back(p);
    } else if (op == "CMD") {
      cmds.push_back(parseCommand(in));
    } else if (op == "DUMP") {
      in >> dumpFrom >> dumpTo;
    } else if (op == "RESTORE") {
      in >> saved;
    } else if (op == "OPEN") {
      open = true;
    } else if (op == "RUN") {
      run = true;
    } else {
      throw std::invalid_argument("unknown op");
    }
    if (!in) throw std::invalid_argument("malformed line");
  }
  if (!haveMatch || (!run && !open)) throw std::invalid_argument("incomplete input");
  if (open) {
    if (!cmds.empty()) throw std::invalid_argument("send commands after OPEN");
    if (saved.empty()) return live(Match(cfg, sheets));
    std::optional<Match> m;
    try { m.emplace(Match::restore(cfg, sheets, unhex(saved))); } catch (const std::invalid_argument& e) {
      std::cerr << "match_runner: " << e.what() << "\n";
      return 3;
    }
    return live(std::move(*m));
  }

  Match m(cfg, sheets);
  for (const Command& c : cmds)
    if (!m.submit(c)) throw std::invalid_argument("command refused");
  if (dumpTo >= dumpFrom) dump("setup", 0, m.setup());
  for (;; m.step()) {
    if (m.tick() >= dumpFrom && m.tick() <= dumpTo) dump("dump", m.tick(), m.state());
    if (m.finished()) break;
  }
  for (const Event& e : m.events()) { printEvent(e); std::cout << "\n"; }
  std::cout << "{\"result\":true,\"engineVersion\":\"" << kEngineVersion << "\",\"engineBuild\":\"" << engineBuild()
            << "\",\"rulesVersion\":" << kRulesVersion << ",\"stateFormat\":" << kStateFormat << ",\"ticks\":" << m.tick()
            << ",\"hash\":\"" << hex(m.hash()) << "\",\"trackPeriod\":" << kTrackPeriod << ",\"track\":\"";
  for (std::uint64_t h : m.track()) std::cout << hex(h);
  std::cout << "\"";
  printOutcome(m);
  std::cout << "}\n";
  return 0;
} catch (const std::exception& e) {
  std::cerr << "match_runner: " << e.what() << "\n";
  return 2;
}
