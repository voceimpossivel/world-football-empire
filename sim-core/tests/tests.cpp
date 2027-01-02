#include <algorithm>
#include <bit>
#include <cfenv>
#include <cstring>
#include <fstream>
#include <iostream>
#include <limits>
#include <map>
#include <set>
#if defined(__SSE2__) || defined(_M_X64)
#include <xmmintrin.h>
#endif

#include "check.hpp"
#include "scenarios.hpp"

void footballTests(bool withStatistics, bool wholeMatches = true);

using namespace wfe;

static std::array<TeamSheet, 2> sheets() {
  TeamSheet t;
  for (int i = 0; i < 18; ++i) t.roster.push_back(player(7.0 + 0.1 * i, 3.5 + 0.05 * i, 0.5 + 0.02 * i));
  return {t, t};
}
static MatchConfig shortCfg(std::uint64_t seed = 7) {
  MatchConfig c;
  c.seed = seed;
  c.halfSeconds = 60;
  return c;
}
static std::uint64_t play(MatchConfig cfg, const std::vector<Command>& cmds) {
  Match m(cfg, sheets());
  for (const auto& c : cmds) CHECK(m.submit(c));
  m.run();
  return m.hash();
}
static double carry(AirModel air, Vec3 v, Vec3 spin, Vec3* end = nullptr) {
  Ball b;
  b.vel = v;
  b.spin = spin;
  for (int i = 0; i < 5000; ++i)
    if (stepBall(b, kDryGrass, air, 0.005)) break;
  if (end) *end = b.pos;
  return b.pos.x;
}

// Uma linha por ponto: cenário, tick, hash. O último ponto é o hash final.
struct Point { std::string name; std::int64_t tick; std::uint64_t hash; };
static std::vector<Point> referencePoints(bool brief = false) {
  std::vector<Point> out;
  for (const Scenario& s : scenarios()) {
    if (brief && s.cfg.halfSeconds > 1350) continue;
    Match m(s.cfg, s.sheets);
    for (const Command& c : s.commands) CHECK(m.submit(c));
    m.run();
    if (s.name == "knockout") CHECK(m.period() == 4 && m.shootoutKicks(0) > 0);  // se deixar de chegar aos pênaltis, trocar a semente
    // A cada minuto basta no arquivo; a trilha completa tem um ponto a cada 10 s.
    for (std::size_t i = 0; i < m.track().size(); i += 6) out.push_back({s.name, static_cast<std::int64_t>(i) * kTrackPeriod, m.track()[i]});
    out.push_back({s.name, m.tick(), m.hash()});
  }
  return out;
}

// Valores de referência, idênticos em todo compilador e plataforma.
static void checkReference(bool brief = false) {
  std::ifstream in(WFE_REFERENCE_FILE);
  const auto got = referencePoints(brief);
  std::set<std::string> played;
  for (const Point& p : got) played.insert(p.name);
  std::string name;
  std::string hex;
  std::int64_t tick = 0;
  std::size_t i = 0;
  std::string reported;
  while (in >> name >> tick >> hex) {
    if (brief && !played.count(name)) continue;
    const bool same = i < got.size() && got[i].name == name && got[i].tick == tick && got[i].hash == std::stoull(hex, nullptr, 16);
    CHECK(same);
    if (!same && reported != name) std::cerr << "primeira divergencia em " << name << ": ate o tick " << tick << "\n";
    if (!same) reported = name;
    ++i;
  }
  CHECK(i == got.size() && i > (brief ? 50 : 90));
}

template <class F> static bool throws(F f) {
  try { f(); } catch (const std::exception&) { return true; }
  return false;
}

int main(int argc, char** argv) {
  if (argc > 1 && std::strcmp(argv[1], "--print-reference") == 0) {
    for (const Point& p : referencePoints()) std::cout << p.name << " " << p.tick << " " << std::hex << p.hash << std::dec << "\n";
    return failures;
  }
  // Só as partidas de referência curtas e os lances montados, para sanitizers em máquina onde eles são lentos demais.
  if (argc > 1 && std::strcmp(argv[1], "--brief") == 0) {
    checkReference(true);
    footballTests(false, false);
    std::cout << checks - failures << "/" << checks << " checks passed\n";
    return failures ? 1 : 0;
  }
  // Para compilações lentas ou instrumentadas: referência, lances e partidas inteiras, sem as repetições.
  if (argc > 1 && std::strcmp(argv[1], "--quick") == 0) {
    checkReference();
    footballTests(false);
    std::cout << checks - failures << "/" << checks << " checks passed\n";
    return failures ? 1 : 0;
  }
  // --- bola: comparação com soluções analíticas
  {
    const double range = carry({0, 0}, {15, 0, 10}, {});
    CHECK(std::abs(range - 2 * 15 * 10 / kGravity) < 0.15);           // projétil no vácuo
    CHECK(carry(kAir, {15, 0, 10}, {}) < range - 1.0);                 // arrasto encurta
    Vec3 l, r;
    carry(kAir, {25, 0, 8}, {0, 0, 50}, &l);
    carry(kAir, {25, 0, 8}, {0, 0, -50}, &r);
    CHECK(l.y > 0.5 && std::abs(l.y + r.y) < 1e-9);                    // curva simétrica
  }
  {
    Ball b;
    b.pos.z = kBallRadius + 2.0;
    double peak = 0;
    bool bounced = false;
    for (int i = 0; i < 2000; ++i) {
      if (stepBall(b, kDryGrass, {0, 0}, 0.0005)) { if (bounced) break; bounced = true; }
      if (bounced) peak = std::max(peak, b.pos.z - kBallRadius);
    }
    CHECK(std::abs(peak - 2.0 * 0.6 * 0.6) < 0.02);                    // altura = e^2 h
  }
  {
    auto roll = [](Surface s) { Ball b; b.vel = {8, 0, 0}; for (int i = 0; i < 20000; ++i) stepBall(b, s, {0, 0}, 0.005); CHECK(length(b.vel) == 0); return b.pos.x; };
    CHECK(std::abs(roll(kDryGrass) - 64 / (2 * 0.9)) < 0.05);          // v^2 / 2a
    CHECK(roll(kWetGrass) > roll(kDryGrass));                          // gramado molhado corre mais
  }

  // --- reprodução
  const std::vector<Command> cmds{{101, 0, 1, CommandType::SetFormation, 1, 0},
                                  {102, 1, 1, CommandType::SetLine, 80, 0},
                                  {900, 0, 2, CommandType::Substitute, 9, 12}};
  const auto h = play(shortCfg(), cmds);
  CHECK(h == play(shortCfg(), cmds));
  CHECK(h != play(shortCfg(8), cmds));                                 // semente importa
  CHECK(h != play(shortCfg(), {}));                                    // comandos têm efeito
  CHECK(h == play(shortCfg(), {cmds[2], cmds[1], cmds[0]}));           // chegada não importa

  // Reconexão: entregar tudo no início ou durante a partida dá o mesmo jogo.
  {
    Match live(shortCfg(), sheets());
    std::size_t next = 0;
    while (!live.finished()) {
      while (next < cmds.size() && cmds[next].receivedTick == live.tick()) CHECK(live.submit(cmds[next++]));
      live.step();
    }
    CHECK(live.hash() == h);
  }

  // --- pontos seguros e ordem
  {
    Match m(shortCfg(), sheets());
    CHECK(m.submit({101, 0, 1, CommandType::SetWidth, 90, 0}));
    CHECK(m.submit({101, 0, 2, CommandType::SetWidth, 10, 0}));
    CHECK(m.submit({101, 1, 1, CommandType::SetWidth, 70, 0}));
    while (m.tick() < 105) m.step();
    CHECK(m.tactics(0).width == 50);                                   // ainda não
    m.step();
    CHECK(m.tactics(0).width == 10 && m.tactics(1).width == 70);       // ambos, no tick 105
    int applied = 0;
    for (const auto& e : m.events()) if (e.type == "command_applied") { ++applied; CHECK(e.tick == 105); }
    CHECK(applied == 3);
  }

  // --- cada titular joga do seu lado, em qualquer formação e nos dois tempos
  for (int f = 0; f < 3; ++f) {
    Match m(shortCfg(), sheets());
    CHECK(m.submit({0, 0, 1, CommandType::SetFormation, f, 0}));
    CHECK(m.submit({0, 1, 1, CommandType::SetFormation, f, 0}));
    const auto half = [&] { for (const auto& e : m.events()) if (e.type == "half_time") return true; return false; };
    while (!half()) m.step();
    for (int t = 0; t < 2; ++t) {
      const double side = t == 0 ? 1 : -1;                              // no segundo tempo a equipe 0 ataca para -x
      for (int i : {1, 5}) CHECK(side * m.player(t, i).pos.y > 3);       // lateral e ponta direitos
      for (int i : {4, 8}) CHECK(side * m.player(t, i).pos.y < -3);      // lateral e ponta esquerdos
      CHECK(side * m.player(t, 0).pos.x > 40);                          // o goleiro começa no gol
      CHECK(side * m.player(t, 8).pos.x < side * m.player(t, 4).pos.x);  // o ponta fica à frente do lateral
    }
  }

  // --- comandos inválidos
  {
    Match m(shortCfg(), sheets());
    CHECK(m.submit({1, 0, 1, CommandType::SetLine, 50, 0}));
    CHECK(!m.submit({1, 0, 1, CommandType::SetLine, 99, 0}));          // repetição
    CHECK(!m.submit({1, 2, 9, CommandType::SetLine, 50, 0}));          // equipe inexistente
    CHECK(m.submit({2, 0, 2, CommandType::SetLine, 101, 0}));
    CHECK(m.submit({2, 0, 3, CommandType::SetFormation, 9, 0}));
    CHECK(m.submit({2, 0, 4, static_cast<CommandType>(77), 0, 0}));
    CHECK(m.submit({2, 0, 5, CommandType::Substitute, 15, 12}));       // quem sai não está em campo
    CHECK(m.submit({2, 0, 6, CommandType::Substitute, 9, 10}));        // quem entra já joga
    {  // goleiro não sai por jogador de linha: a ordem é recusada quando chega ao campo
      Match g(shortCfg(), sheets());
      CHECK(g.submit({1, 0, 1, CommandType::Substitute, 0, 12}));      // goleiro sai por jogador de linha: recusado
      CHECK(g.submit({1, 0, 2, CommandType::Substitute, 1, 12}));      // jogador de linha sai normalmente
      while (g.tick() < 400) g.step();
      CHECK(g.player(0, 0).roster == 0 && g.player(0, 0).nextRoster < 0);
      CHECK(g.player(0, 1).nextRoster == 12);
      bool refused = false;
      for (const auto& e : g.events()) if (e.type == "command_rejected" && e.detail.find("goalkeeper_needed") != std::string::npos) refused = true;
      CHECK(refused);
    }
    for (int i = 0; i < 5; ++i) CHECK(m.submit({10, 0, 10u + static_cast<unsigned>(i), CommandType::Substitute, i + 1, 11 + i}));
    CHECK(m.submit({20, 0, 20, CommandType::Substitute, 8, 16}));      // sexta troca
    CHECK(m.submit({30, 0, 21, CommandType::Substitute, 11, 1}));      // quem saiu não volta
    while (m.tick() < 50) m.step();
    CHECK(!m.submit({3, 0, 30, CommandType::SetLine, 50, 0}));         // no passado
    int ok = 0, no = 0;
    for (const auto& e : m.events()) { ok += e.type == "command_applied"; no += e.type == "command_rejected"; }
    CHECK(ok == 6 && no == 7);
  }

  // --- intensidade cansa: média da equipe, porque um atleta só depende dos lances que lhe couberam
  {
    double left[2] = {0, 0};
    for (int k = 0; k < 8; ++k) {  // média de quatro partidas para cada lado: em uma só, o acaso dos lances quase empata
      const int hard = k % 2;
      MatchConfig c = shortCfg(static_cast<std::uint64_t>(7 + k / 2));
      c.halfSeconds = 900;
      Match m(c, sheets());
      CHECK(m.submit({0, 0, 1, CommandType::SetIntensity, hard * 100, 0}));
      m.run();
      for (int i = 1; i < kOnPitch; ++i) left[hard] += m.player(0, i).energy / (kOnPitch - 1) / 4;
    }
    CHECK(left[0] - left[1] > 0.01);
  }

  // --- efeito físico e limites
  {
    Match hard(shortCfg(), sheets());
    CHECK(hard.submit({0, 0, 1, CommandType::SetIntensity, 100, 0}));
    double maxDv = 0, maxV = 0;
    Vec3 prev = hard.player(0, 5).vel;
    while (!hard.finished()) {
      hard.step();
      maxDv = std::max(maxDv, length(hard.player(0, 5).vel) - length(prev));  // arrancada ou volta; no desarme ele pode parar de vez
      prev = hard.player(0, 5).vel;
      maxV = std::max(maxV, length(prev));
    }
    CHECK(maxDv <= 1.6 * (4.3 + 0.5 * (3.5 + 0.05 * 5 - 4.3)) * kDt + 1e-9);  // metade da distância até a média conta
    CHECK(maxV <= 8.3 + 0.5 * (7.0 + 0.1 * 5 - 8.3) + 1e-9);
  }

  // --- mesmo motor para outra categoria: campo e duração próprios
  {
    MatchConfig u13 = shortCfg();
    u13.pitchLength = 80;
    u13.pitchWidth = 50;
    u13.halfSeconds = 30;
    Match m(u13, sheets());
    CHECK(std::abs(m.player(0, 0).pos.x) < 40);
    m.run();
    // Cada gol devolve 40 s nos acréscimos.
    CHECK(m.tick() >= 3000 && m.tick() <= 3000 + 2 * 7 * kTickHz + 300 + 40 * kTickHz * (m.score(0) + m.score(1)) && m.tick() == m.totalTicks());
  }
  // Configuração inválida é recusada.
  {
    bool threw = false;
    try { Match m(shortCfg(), {TeamSheet{}, TeamSheet{}}); } catch (const std::invalid_argument&) { threw = true; }
    CHECK(threw);
  }
  // --- o hash enxerga todo o estado esportivo (o formato 1 não enxergava estes três casos)
  {
    MatchConfig noSubs = shortCfg();
    noSubs.maxSubs = 0;
    CHECK(play(noSubs, {}) != play(shortCfg(), {}));
    CHECK(play(shortCfg(), {{10, 0, 1, CommandType::SetLine, 999, 0}}) != play(shortCfg(), {}));  // recusa fica registrada
    // Largura não move o goleiro nem a defesa em um tick; a tática em si precisa contar.
    Match a(shortCfg(), sheets()), b(shortCfg(), sheets());
    CHECK(a.submit({0, 0, 1, CommandType::SetIntensity, 50, 0}));  // mesmo valor que já valia
    while (a.tick() < 10) { a.step(); b.step(); }
    CHECK(a.canonicalState() == b.canonicalState() && a.hash() != b.hash());
  }
  // --- trilha e estado canônico
  {
    Match m(shortCfg(), sheets());
    for (const auto& c : cmds) CHECK(m.submit(c));
    CHECK(m.track().size() == 1 && m.track()[0] == m.hash());
    m.run();
    CHECK(m.track().size() == static_cast<std::size_t>(m.tick() / kTrackPeriod + 1) && (m.tick() % kTrackPeriod != 0 || m.track().back() == m.hash()) && m.hash() == h);
    const auto fields = m.state();
    const auto bytes = m.canonicalState();
    CHECK(bytes.size() == fields.size() * 8);
    std::map<std::string, int> names;
    for (std::size_t i = 0; i < fields.size(); ++i) {
      std::uint64_t v = 0;
      for (std::size_t k = 0; k < 8; ++k) v |= static_cast<std::uint64_t>(bytes[i * 8 + k]) << (8 * k);
      CHECK(v == fields[i].bits);
      ++names[fields[i].name];
    }
    CHECK(names.size() == fields.size());                              // nenhum nome repetido
    CHECK(bytes[0] == (m.tick() & 0xff) && bytes[1] == (m.tick() >> 8 & 0xff));  // tick, little-endian
    // O primeiro ponto diferente cai logo depois do comando que mudou.
    auto other = cmds;
    other[2].a = 8;                                                    // vale no tick 905
    Match n(shortCfg(), sheets());
    for (const auto& c : other) CHECK(n.submit(c));
    n.run();
    CHECK(m.track()[1] == n.track()[1] && m.track()[2] != n.track()[2]);
  }
  // --- checkpoint: retomar em qualquer ponto dá a mesma partida, campo a campo
  for (const Scenario& s : scenarios()) {
    Match whole(s.cfg, s.sheets);
    for (const Command& c : s.commands) whole.submit(c);
    std::vector<std::vector<std::uint8_t>> saved;
    // Inclui 0, o fim, e o ponto seguro em que ordens recém-recebidas ainda não valeram.
    const std::vector<std::int64_t> at{0, 5, 780, 895, whole.totalTicks() / 2, whole.totalTicks() - 5, whole.totalTicks()};
    for (;; whole.step()) {
      if (std::find(at.begin(), at.end(), whole.tick()) != at.end()) saved.push_back(whole.checkpoint());
      if (whole.finished()) break;
    }
    CHECK(saved.size() == at.size());
    for (std::size_t i = 0; i < saved.size(); ++i) {
      Match m = Match::restore(s.cfg, s.sheets, saved[i]);
      CHECK(m.tick() == at[i] && m.checkpoint() == saved[i]);
      for (const Command& c : s.commands)
        if (c.receivedTick >= m.tick() - kDecisionPeriod) CHECK(m.submit(c));
      m.run();
      CHECK(m.hash() == whole.hash() && m.canonicalState() == whole.canonicalState());
    }
  }
  // --- checkpoint adulterado, cortado ou de outra partida é recusado
  {
    Match m(shortCfg(), sheets());
    for (int i = 0; i < 500; ++i) m.step();
    const auto good = m.checkpoint();
    const auto refuses = [&](const std::vector<std::uint8_t>& b, const MatchConfig& c) { return throws([&] { Match::restore(c, sheets(), b); }); };
    CHECK(!refuses(good, shortCfg()));
    int missed = 0;
    for (std::size_t i = 0; i < good.size(); ++i) {
      auto bad = good;
      bad[i] ^= 1;
      missed += !refuses(bad, shortCfg());
      missed += !refuses({good.begin(), good.begin() + static_cast<std::ptrdiff_t>(i)}, shortCfg());
    }
    CHECK(missed == 0);
    CHECK(refuses(good, shortCfg(8)));
    // Soma refeita sobre um estado impossível: também não entra.
    const auto forged = [&](const std::string& field, std::uint64_t bits) {
      const auto list = m.state();
      auto bad = good;
      const auto put = [&](std::size_t word, std::uint64_t v) { for (std::size_t k = 0; k < 8; ++k) bad[word * 8 + k] = static_cast<std::uint8_t>(v >> (8 * k)); };
      std::size_t at = 0;
      while (at < list.size() && list[at].name != field) ++at;
      CHECK(at < list.size());
      put(5 + at, bits);
      Hash h;
      for (std::size_t k = 0; k + 8 < bad.size(); ++k) h.byte(bad[k]);
      put(bad.size() / 8 - 1, h.value());
      return bad;
    };
    std::string firstRoster, firstReal;
    for (const auto& f : m.state()) {
      if (firstRoster.empty() && f.name.find("roster") != std::string::npos) firstRoster = f.name;
      if (firstReal.empty() && f.real && f.name.find("ball") != std::string::npos) firstReal = f.name;
    }
    CHECK(refuses(forged(firstRoster, 5), shortCfg()));                                       // atleta repetido
    CHECK(refuses(forged(firstReal, std::bit_cast<std::uint64_t>(1e9)), shortCfg()));         // bola fora do mundo
    CHECK(refuses(forged(firstReal, 0x7ff8000000000000ULL), shortCfg()));                     // não é número
    m.step();
    CHECK(throws([&] { m.checkpoint(); }));                            // fora de ponto seguro
    // Ordem anterior ao que o estado já contém não entra pela segunda vez.
    Match r = Match::restore(shortCfg(), sheets(), good);
    CHECK(!r.submit({494, 0, 1, CommandType::SetLine, 60, 0}));
    CHECK(r.submit({495, 0, 1, CommandType::SetLine, 60, 0}));
    CHECK(!r.submit({495, 0, 1, CommandType::SetLine, 60, 0}));
  }
  // --- ambiente numérico inadequado é recusado em vez de divergir em silêncio
  {
    CHECK(floatingPointProblem().empty());
    const auto create = [] { Match m(shortCfg(), sheets()); };
    Match running(shortCfg(), sheets());
    std::fesetround(FE_UPWARD);
    const bool refusedNew = throws(create), refusedRunning = throws([&] { running.step(); });
    std::fesetround(FE_TONEAREST);
    CHECK(refusedNew && refusedRunning && running.tick() == 0);
    CHECK(!throws(create));
#if defined(__SSE2__) || defined(_M_X64)
    for (unsigned mode : {0x8000u, 0x0040u}) {                         // FTZ e DAZ, comuns em jogos e áudio
      const unsigned saved = _mm_getcsr();
      _mm_setcsr(saved | mode);
      const bool refused = throws(create);
      _mm_setcsr(saved);
      CHECK(refused);
    }
#endif
    for (double bad : {std::numeric_limits<double>::quiet_NaN(), std::numeric_limits<double>::infinity()}) {
      MatchConfig c = shortCfg();
      c.pitchLength = bad;
      CHECK(throws([&] { Match m(c, sheets()); }));
      auto s = sheets();
      s[1].roster[3].accel = bad;
      CHECK(throws([&] { Match m(shortCfg(), s); }));
    }
  }

  // --- valores de referência, idênticos em todo compilador e plataforma
  checkReference();
  footballTests(true);
  std::cout << "motor " << kEngineVersion << " (" << engineBuild() << "), regras " << kRulesVersion << ", estado " << kStateFormat << "\n";

  std::cout << checks - failures << "/" << checks << " checks passed\n";
  return failures ? 1 : 0;
}
