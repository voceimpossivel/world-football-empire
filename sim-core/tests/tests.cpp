#include <algorithm>
#include <iostream>

#include "wfe/match.hpp"

using namespace wfe;
static constexpr std::uint64_t WFE_GOLDEN = 0x1cb88e4065ca4f68ULL;
static int failures = 0, checks = 0;
#define CHECK(c) do { ++checks; if (!(c)) { ++failures; std::cerr << "FAIL " << __LINE__ << ": " #c "\n"; } } while (0)

static std::array<TeamSheet, 2> sheets() {
  TeamSheet t;
  for (int i = 0; i < 18; ++i) t.roster.push_back({7.0 + 0.1 * i, 3.5 + 0.05 * i, 0.5 + 0.02 * i});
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

int main() {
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
    for (int i = 0; i < 5; ++i) CHECK(m.submit({10, 0, 10u + static_cast<unsigned>(i), CommandType::Substitute, i + 1, 11 + i}));
    CHECK(m.submit({20, 0, 20, CommandType::Substitute, 8, 16}));      // sexta troca
    CHECK(m.submit({30, 0, 21, CommandType::Substitute, 11, 1}));      // quem saiu não volta
    while (m.tick() < 50) m.step();
    CHECK(!m.submit({3, 0, 30, CommandType::SetLine, 50, 0}));         // no passado
    int ok = 0, no = 0;
    for (const auto& e : m.events()) { ok += e.type == "command_applied"; no += e.type == "command_rejected"; }
    CHECK(ok == 6 && no == 7);
  }

  // --- efeito físico e limites
  {
    Match calm(shortCfg(), sheets()), hard(shortCfg(), sheets());
    CHECK(calm.submit({0, 0, 1, CommandType::SetIntensity, 0, 0}));
    CHECK(hard.submit({0, 0, 1, CommandType::SetIntensity, 100, 0}));
    double maxDv = 0, maxV = 0;
    Vec3 prev = hard.player(0, 5).vel;
    while (!hard.finished()) {
      calm.step();
      hard.step();
      maxDv = std::max(maxDv, length(hard.player(0, 5).vel - prev));
      prev = hard.player(0, 5).vel;
      maxV = std::max(maxV, length(prev));
    }
    CHECK(hard.player(0, 5).energy < calm.player(0, 5).energy);
    CHECK(maxDv <= (3.5 + 0.05 * 5) * kDt + 1e-9);
    CHECK(maxV <= 7.5);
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
    CHECK(m.tick() == 3000);
  }
  // Configuração inválida é recusada.
  {
    bool threw = false;
    try { Match m(shortCfg(), {TeamSheet{}, TeamSheet{}}); } catch (const std::invalid_argument&) { threw = true; }
    CHECK(threw);
  }
  // Valor de referência: precisa ser idêntico em todo compilador e plataforma.
  std::cout << "golden=" << std::hex << h << std::dec << "\n";
  CHECK(h == WFE_GOLDEN);

  std::cout << checks - failures << "/" << checks << " checks passed\n";
  return failures ? 1 : 0;
}
