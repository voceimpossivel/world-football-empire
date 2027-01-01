// Regras do jogo em lances montados e partidas inteiras: o placar nasce da bola cruzando a linha.
#include <algorithm>
#include <cmath>
#include <functional>
#include <string>
#include <thread>

#include "../tools/squad.hpp"
#include "check.hpp"
#include "possession.hpp"
#include "wfe/match.hpp"

using namespace wfe;

namespace wfe {
// Monta um lance: bola em jogo, só quem o teste colocar em campo.
struct MatchTest {
  Match m;
  explicit MatchTest(std::uint64_t seed = 3) : m(config(seed), {squad(1, 0.6), squad(2, 0.6)}) {
    for (auto& team : m.field_)
      for (Runner& r : team) r.active = false;
    m.play_.phase = Phase::Play;
  }
  static MatchConfig config(std::uint64_t seed) { MatchConfig c; c.seed = seed; return c; }

  Runner& put(int t, int i, double x, double y) {
    Runner& r = m.field_[t][i];
    r.active = true;
    r.pos = r.target = {x, y, 0};
    r.vel = {};
    r.busyUntil = r.downUntil = 0;
    return r;
  }
  void ball(Vec3 pos, Vec3 vel, int team, int player, bool deliberate = true, bool foot = true) {
    m.ball_ = Ball{};
    m.ball_.pos = {pos.x, pos.y, std::max(pos.z, kBallRadius)};
    m.ball_.vel = vel;
    m.play_.lastTeam = team; m.play_.lastPlayer = player;
    m.play_.lastDeliberate = deliberate; m.play_.lastByFoot = foot;
    m.play_.phase = Phase::Play;
  }
  static const PlayerSpec& now(const Match& m, int t, int i) { return m.spec(t, i); }
  void score(int team) { m.award(team, false, {team, 9}); }
  void shot(int team, int player) { m.play_.shotTeam = team; m.play_.shotPlayer = player; m.play_.shotTick = m.tick_; }
  // Só a bola e os contatos, sem decisão de ninguém.
  void fly(int ticks) { for (int k = 0; k < ticks && m.play_.phase == Phase::Play; ++k) { m.moveBall(); ++m.tick_; } }
  void mark(int team, int passer) { m.markOffside(team, passer); }
  // Quantos de 40 marcadores fazem falta em quem corre com a bola: o marcador fica a `gap` m dele, atrás se negativo.
  static int holds(double x, double gap, bool cover, bool booked) {
    int fouls = 0;
    for (std::uint64_t seed = 1; seed <= 40; ++seed) {
      MatchTest a(seed);
      a.put(0, 9, x, 0).vel = {6, 0, 0};
      a.put(1, 3, x + gap, 0).yellows = booked;
      a.put(1, 0, 52, 0);
      if (cover) a.put(1, 4, 50, 8), a.put(1, 5, 50, -8);
      a.ball({x + 0.6, 0, 0}, {6, 0, 0}, 0, 9);
      a.m.tryTackles(1);
      fouls += a.m.stats(1)[3].fouls;
    }
    return fouls;
  }
  void foul(int t, int i, int victim, double severity) { m.foul(t, i, {1 - t, victim}, severity); }
  void touch(int t, int i) { m.touch(t, i, 0); }
  static Vec3 keepIn(const Match& m, Vec3 from, Vec3 vel) { return m.keepIn(from, vel); }
  void deflect(int t, int i) { m.deflect(t, i, {1, 0, 0}); }
  void hold() { while (m.play_.phase == Phase::KeeperHolds) { m.updateRestart(); ++m.tick_; } }
  // Cobra um pênalti com os 22 em campo e diz se virou gol até 2 s depois do chute.
  static bool penaltyScores(std::uint64_t seed) {
    Match m(config(seed), {squad(seed * 2, 0.6), squad(seed * 2 + 1, 0.6)});
    m.beginRestart(Restart::Penalty, 0, m.own(0, {m.halfL() - kPenaltySpot, 0, 0}), 20);
    std::int64_t shot = -1;
    while (m.tick_ < 4000 && (shot < 0 || m.tick_ < shot + 100)) {
      m.step();
      if (shot < 0 && !m.events_.empty() && m.events_.back().type == "shot") shot = m.tick_;
    }
    return m.score_[0] > 0;
  }
  using Look = Match::Look;
  void video() { m.cfg_.var = true; }
  void judge(int t, int i, int victim, Look seen, Look truth) { m.judge(t, i, {1 - t, victim}, seen, truth); }
  void award(int t, int i) { m.award(t, false, {t, i}); }
  // O bandeirinha deixou passar, ou esperou, um impedimento de verdade (ou por pouco).
  void doubtful(int t, int i, bool flagged, bool real) {
    Runner& r = m.field_[t][i];
    r.offside = flagged; r.offsideReal = real; r.offsideClose = true; r.offsideX = r.pos.x;
    m.play_.offsideLine = r.pos.x + (real ? -0.3 : 0.3); m.play_.offsideTick = m.tick_;
  }
  void injure(int t, int i) { m.injure(t, i, "contact"); }
  void subs(int most) { m.cfg_.maxSubs = most; }
  double top(int t, int i) const { return m.topSpeed(t, i); }
  void stop() { m.beginRestart(Restart::ThrowIn, 0, {0, 0, 0}, 16); }
  double turnedAway(int t, int i, Vec3 to) const { return m.turnedAway(t, i, to); }
  void walk(int ticks) { for (int k = 0; k < ticks; ++k) { m.movePlayers(); ++m.tick_; } }
  // Quantos homens estão na barreira quando a falta é batida.
  static int wall(std::uint64_t seed, double fromGoal, double y) {
    Match m(config(seed), {squad(seed * 2, 0.6), squad(seed * 2 + 1, 0.6)});
    const Vec3 spot = m.own(0, {m.halfL() - fromGoal, y, 0});
    m.beginRestart(Restart::DirectFreeKick, 0, spot, 20);
    while (m.tick_ + 1 < m.play_.readyTick) m.step();
    const Vec3 b = m.own(1, spot), u = unitXY(Vec3{-m.halfL() - b.x, (b.y > 0 ? 1.5 : -1.5) - b.y, 0}, {-1, 0, 0});
    int men = 0;
    for (int i = 1; i < kOnPitch; ++i) {
      const Vec3 d = m.own(1, m.field_[1][i].pos) - b;
      const double along = dotXY(d, u), off = std::fabs(d.x * u.y - d.y * u.x);
      men += along > 8.8 && along < 10.2 && off < 1.6;
    }
    return men;
  }
  bool reviewing() const { return m.play_.phase == Phase::Review; }
  void decide() { while (reviewing()) { m.updateRestart(); ++m.tick_; } }
  void second() { m.tick_ = m.totalTicks() / 2; m.period_ = 1; m.periodEnd_ = 2 * m.tick_; }
  bool offside(int t, int i) const { return m.field_[t][i].offsideReal; }
  int count(const std::string& type) const { int n = 0; for (const Event& e : m.events_) n += e.type == type; return n; }
  const Event& last(const std::string& type) const { for (std::size_t k = m.events_.size(); k-- > 0;) if (m.events_[k].type == type) return m.events_[k]; throw std::runtime_error("no " + type); }
  bool restart(Restart r, int team) const { return m.play_.phase == Phase::Restart && m.play_.restart == r && m.play_.team == team; }
};
}  // namespace wfe

static bool has(const std::string& s, const std::string& part) { return s.find(part) != std::string::npos; }

static void goalsAndLines() {
  {  // gol: entra entre as traves; saída de bola para quem sofreu
    MatchTest a;
    a.ball({50, 1, 0}, {20, 0, 0}, 0, 9);
    a.shot(0, 9);
    a.fly(20);
    CHECK(a.m.score(0) == 1 && a.m.score(1) == 0);
    CHECK(a.last("goal").team == 0 && has(a.last("goal").detail, "player=9 "));
    CHECK(a.m.stats(0)[9].goals == 1 && a.m.stats(0)[9].onTarget == 1);
    CHECK(a.restart(Restart::KickOff, 1) && lengthXY(a.m.ball().pos) == 0);
  }
  {  // bola sobre a linha ainda não é gol; inteira além dela, sim
    MatchTest a;
    a.ball({52.6, 0, 0}, {}, 0, 9);
    a.fly(50);
    CHECK(a.m.score(0) == 0 && a.m.play().phase == Phase::Play);
    a.ball({52.62, 0, 0}, {}, 0, 9);
    a.fly(1);
    CHECK(a.m.score(0) == 1);
  }
  {  // no segundo tempo os lados se invertem
    MatchTest a;
    a.second();
    a.ball({50, 0, 0}, {20, 0, 0}, 1, 9);
    a.fly(20);
    CHECK(a.m.score(1) == 1 && a.m.score(0) == 0);
  }
  {  // contra o próprio gol
    MatchTest a;
    a.ball({-50, 1, 0}, {-15, 0, 0}, 0, 3);
    a.fly(20);
    CHECK(a.m.score(1) == 1 && a.last("goal").team == 1 && has(a.last("goal").detail, "player=3 ") && has(a.last("goal").detail, "own=1"));
    CHECK(a.m.stats(0)[3].goals == 0);
  }
  {  // por cima e ao lado: tiro de meta
    for (Vec3 p : {Vec3{51, 0, 3.2}, Vec3{51, 5, 0}}) {
      MatchTest a;
      a.ball(p, {25, 0, 0}, 0, 9);
      a.fly(20);
      CHECK(a.m.score(0) == 0 && a.count("goal_kick") == 1 && a.restart(Restart::GoalKick, 1));
      CHECK(a.m.play().spot.x == 52.5 - kSmallBoxDepth);
    }
  }
  {  // último toque do defensor: escanteio do lado em que saiu
    MatchTest a;
    a.ball({51, -8, 0}, {20, 0, 0}, 1, 2);
    a.fly(20);
    CHECK(a.restart(Restart::Corner, 0) && a.m.play().spot.x > 52 && a.m.play().spot.y < -33);
  }
  {  // trave e travessão devolvem a bola
    for (Vec3 p : {Vec3{50, 3.72, 0}, Vec3{50, 0, 2.5}}) {
      MatchTest a;
      a.ball(p, {30, 0, p.z > 1 ? 0.7 : 0}, 0, 9);
      a.fly(6);
      CHECK(a.count("woodwork") == 1 && a.m.ball().vel.x < 0 && a.m.score(0) == 0);
    }
  }
  {  // lateral para quem não tocou por último, no ponto em que saiu
    MatchTest a;
    a.ball({10, 33, 0}, {0, 15, 0}, 0, 4);
    a.fly(20);
    CHECK(a.restart(Restart::ThrowIn, 1) && a.m.play().spot.y == 34 && std::abs(a.m.play().spot.x - 10) < 0.1);
  }
}

static void offside() {
  const auto scene = [](double attacker, double secondLast, double ball) {
    MatchTest a;
    a.put(1, 0, 51, 0);
    a.put(1, 3, secondLast, 5);
    a.put(0, 6, ball, 0);
    a.put(0, 9, attacker, 2);
    a.ball({ball, 0, 0}, {}, 0, 6);
    a.mark(0, 6);
    return a;
  };
  CHECK(scene(40, 35, 20).offside(0, 9));
  CHECK(!scene(35, 35, 20).offside(0, 9));
  CHECK(!scene(40, 35, 41).offside(0, 9));
  CHECK(!scene(-2, -10, -20).offside(0, 9));
  {
    MatchTest a = scene(40, 35, 20);
    a.ball({40, 2, 0}, {}, 0, 6);
    a.touch(0, 9);
    CHECK(a.count("offside") == 1 && a.restart(Restart::IndirectFreeKick, 1) && std::abs(a.m.play().spot.x - 40) < 1e-9);
  }
  {  // desvio do rival não habilita; toque deliberado dele, sim
    MatchTest a = scene(40, 35, 20);
    a.ball({35, 5, 0}, {10, 0, 0}, 0, 6);
    a.deflect(1, 3);
    CHECK(a.offside(0, 9));
    a.touch(1, 3);
    CHECK(!a.offside(0, 9));
  }
}

static void foulsAndCards() {
  {
    MatchTest a;
    a.put(1, 3, 10, 0); a.put(1, 2, 30, 0); a.put(0, 9, 10.5, 0);
    a.foul(1, 3, 9, 0.2);
    CHECK(a.restart(Restart::DirectFreeKick, 0) && a.count("yellow_card") == 0 && a.m.stats(1)[3].fouls == 1);
  }
  {  // na área: pênalti, na marca
    MatchTest a;
    a.put(1, 3, 42, 5); a.put(1, 2, 48, 0); a.put(0, 9, 42, 5.5);
    a.foul(1, 3, 9, 0.2);
    CHECK(a.count("penalty") == 1 && a.restart(Restart::Penalty, 0) && a.m.play().spot.x == 52.5 - kPenaltySpot && a.m.play().spot.y == 0);
  }
  {  // falta da própria equipe que ataca, na mesma área, não é pênalti
    MatchTest a;
    a.put(0, 9, 42, 5); a.put(1, 3, 42, 5.5); a.put(0, 5, -10, 0);
    a.foul(0, 9, 3, 0.2);
    CHECK(a.count("penalty") == 0 && a.restart(Restart::DirectFreeKick, 1));
  }
  {  // último homem: expulso, e deixa o campo
    MatchTest a;
    a.put(1, 3, 25, 0); a.put(0, 9, 25.5, 0);
    a.foul(1, 3, 9, 0.2);
    CHECK(a.count("red_card") == 1 && !a.m.player(1, 3).active);
  }
  {  // segundo amarelo
    MatchTest a;
    a.put(1, 3, 0, 0); a.put(1, 2, 30, 0); a.put(0, 9, 0.5, 0);
    a.foul(1, 3, 9, 1.2);
    CHECK(a.count("yellow_card") == 1 && a.count("red_card") == 0 && a.m.player(1, 3).active);
    a.foul(1, 3, 9, 1.2);
    CHECK(a.count("yellow_card") == 2 && a.count("red_card") == 1 && has(a.last("red_card").detail, "second_yellow") && !a.m.player(1, 3).active);
  }
  {  // goleiro expulso: um jogador de linha assume o gol
    MatchTest a;
    a.put(1, 0, 30, 0); a.put(1, 9, 0, 0); a.put(0, 9, 30.5, 0);
    a.foul(1, 0, 9, 0.2);
    CHECK(a.count("red_card") == 1 && a.m.player(1, 0).active && a.m.player(1, 0).roster == 9 && !a.m.player(1, 9).active);
  }
}

static void outsideTheLines() {
  {  // falta de quem ficou além da linha de fundo: na área, é pênalti
    MatchTest a;
    a.put(1, 3, 52, 6); a.put(1, 2, 48, 0); a.put(0, 9, 53.4, 6);
    a.foul(1, 3, 9, 0.2);
    CHECK(a.count("penalty") == 1 && a.restart(Restart::Penalty, 0));
  }
  {  // fora da área, a cobrança é sobre a linha
    MatchTest a;
    a.put(1, 3, 10, 34.2); a.put(1, 2, 48, 0); a.put(0, 9, 10, 36);
    a.foul(1, 3, 9, 0.2);
    CHECK(a.restart(Restart::DirectFreeKick, 0) && a.m.play().spot.y == 34 && a.m.ball().pos.y == 34);
  }
  {  // goleiro levado para dentro do gol com a bola nas mãos: não é gol
    MatchTest a;
    a.put(1, 0, 50, 0); a.put(1, 3, 30, 5); a.put(0, 9, 0, 0);
    a.ball({47, 0, 0.5}, {8, 0, 0}, 0, 9);
    a.fly(40);
    CHECK(a.m.play().phase == Phase::KeeperHolds);
    a.put(1, 0, 54, 0);
    a.hold();
    CHECK(a.m.play().phase == Phase::Play && std::fabs(a.m.ball().pos.x) <= 52.5 && a.count("goal") == 0);
    a.fly(60);
    CHECK(a.count("goal") == 0 && a.m.score(0) == 0);
  }
  {  // passe que entra no gol conta como finalização no alvo
    MatchTest a;
    a.put(0, 9, 30, 0);
    a.ball({50, 0, 0.2}, {15, 0, 0}, 0, 9);
    a.fly(40);
    CHECK(a.m.score(0) == 1 && a.m.stats(0)[9].goals == 1 && a.m.stats(0)[9].shots == 1 && a.m.stats(0)[9].onTarget == 1);
  }
}

static void goalkeeper() {
  {  // bola do rival na área: segura com as mãos
    MatchTest a;
    a.put(1, 0, 50, 0);
    a.ball({47, 0, 0.5}, {8, 0, 0}, 0, 9);
    a.fly(40);
    CHECK(a.m.play().phase == Phase::KeeperHolds && a.m.play().team == 1);
  }
  {  // recuo com o pé: joga, mas não pega
    MatchTest a;
    a.put(1, 0, 50, 0); a.put(1, 3, 30, 10);
    a.ball({47, 0, 0}, {8, 0, 0}, 1, 3);
    a.fly(40);
    CHECK(a.m.stats(1)[0].touches > 0 && a.m.play().phase != Phase::KeeperHolds);
  }
  {  // fora da área também não
    MatchTest a;
    a.put(1, 0, 30, 0); a.put(1, 3, 10, 10);
    a.ball({27, 0, 0}, {8, 0, 0}, 0, 9);
    a.fly(40);
    CHECK(a.m.stats(1)[0].touches > 0 && a.m.play().phase != Phase::KeeperHolds);
  }
  {  // no canto e no alto, fora do alcance, ele não ajuda
    MatchTest a;
    a.put(1, 0, 52, -1);
    a.ball({45, 3.2, 1.5}, {28, 0, 1.2}, 0, 9);
    a.shot(0, 9);
    a.fly(40);
    CHECK(a.m.score(0) == 1);
  }
  {  // defesa conta para o goleiro e como finalização no alvo
    MatchTest a;
    a.put(1, 0, 51, 0);
    a.ball({40, 0, 0.8}, {15, 0, 2.5}, 0, 9);
    a.shot(0, 9);
    a.fly(60);
    CHECK(a.m.score(0) == 0 && a.count("save") == 1 && a.m.stats(1)[0].saves == 1 && a.m.stats(0)[9].onTarget == 1);
  }
  {  // de cada bola alcançada pelo goleiro: a que ia para fora ele não empurra para dentro; a que ia entrar é de quem a mandou
    int wideTouched = 0, wideIn = 0, crossIn = 0, crossOwn = 0, uncounted = 0;
    for (std::uint64_t seed = 1; seed <= 300; ++seed) {
      MatchTest a(seed);
      a.put(1, 0, 49.1, 1.1);
      a.ball({47, 0, 1.1}, {19.6, 0, 6.8}, 0, 9);  // passa por cima do travessão
      a.shot(0, 9);
      a.fly(60);
      wideTouched += a.m.stats(1)[0].touches > 0;
      wideIn += a.m.score(0);
      MatchTest b(seed);
      b.put(1, 0, 50.5, 1.0);
      b.ball({44, 2.0, 1.0}, {20, 0.5, 2.0}, 0, 9);  // cruzamento, sem chute registrado
      b.fly(60);
      crossIn += b.m.score(0);
      for (const Event& e : b.m.events()) crossOwn += e.type == "goal" && e.detail.find("own=1") != std::string::npos;
      const PlayerStats& st = b.m.stats(0)[9];
      uncounted += b.m.score(0) + b.m.stats(1)[0].saves != st.onTarget || st.shots < st.onTarget;
    }
    if (std::getenv("WFE_SHOW")) std::printf("goleiro: %d %d %d %d %d\n", wideTouched, wideIn, crossIn, crossOwn, uncounted);
    CHECK(wideTouched > 200 && wideIn <= 9);
    CHECK(crossIn > 5 && crossOwn == 0 && uncounted == 0);
  }
}

static void restartsAndSubstitutions() {
  // Quem reinicia não toca duas vezes seguidas, e o jogo só recomeça com os rivais à distância.
  Match m(MatchTest::config(11), {squad(1, 0.6), squad(2, 0.6)});
  CHECK(m.submit({0, 0, 1, CommandType::Substitute, 9, 12}));
  bool doubled = false, crowded = false, liveSub = false;
  std::int64_t restarts = 0;
  std::size_t seen = 0;
  while (m.tick() < 60000) {
    const Play before = m.play();
    m.step();
    if (before.phase == Phase::Restart && m.play().phase == Phase::Play) {
      ++restarts;
      for (int i = 0; i < kOnPitch; ++i) {
        const double keep = before.restart == Restart::ThrowIn ? 0 : kFreeKickDistance - 0.7;
        const Vec3 p = m.player(1 - before.team, i).pos;
        const bool onLine = std::abs(p.x) > 51.0, keeper = i == 0;
        crowded = crowded || (!onLine && !keeper && lengthXY(p - before.spot) < keep && m.tick() < before.readyTick + 300);
      }
    }
    if (before.barredTeam >= 0 && before.barredTeam == before.lastTeam && before.barredPlayer == before.lastPlayer && m.play().lastTick > before.lastTick &&
        m.play().phase == Phase::Play && m.play().lastTeam == before.barredTeam && m.play().lastPlayer == before.barredPlayer) doubled = true;
    for (; seen < m.events().size(); ++seen)
      if (m.events()[seen].type == "substitution" && before.phase == Phase::Play && m.play().phase == Phase::Play) liveSub = true;
  }
  CHECK(restarts > 8);
  CHECK(!doubled);
  CHECK(!crowded);
  CHECK(!liveSub);
  bool in = false;
  for (int i = 0; i < kOnPitch; ++i) in = in || m.player(0, i).roster == 12;
  CHECK(in && m.player(0, 9).roster == 12);
}

// ---- partidas inteiras
struct Totals {
  double goals[2]{}, shots[2]{}, onTarget{0}, passes{0}, completed{0}, fouls{0}, corners{0}, throwIns{0}, offsides{0}, yellows{0}, reds{0}, saves{0}, assists{0};
  double wins[2]{}, tackles[2]{}, km{0}, minutes{0}, energy[2]{}, defenceX{0}, width{0};
};
using Setup = std::function<void(std::uint64_t, TeamSheet&, TeamSheet&, std::vector<Command>&)>;

static Totals season(int n, std::uint64_t first, const Setup& setup) {
  const unsigned workers = std::max(1u, std::min(8u, std::thread::hardware_concurrency()));
  std::vector<Totals> parts(static_cast<std::size_t>(n));
  std::vector<std::thread> pool;
  for (unsigned w = 0; w < workers; ++w)
    pool.emplace_back([&, w] {
      for (std::size_t k = w; k < parts.size(); k += workers) {
        Totals& s = parts[k];
        const std::uint64_t seed = first + k;
        TeamSheet home = squad(seed * 2, 0.6), away = squad(seed * 2 + 1, 0.6);
        std::vector<Command> orders;
        setup(seed, home, away, orders);
        Match m(MatchTest::config(seed), {home, away});
        for (const Command& c : orders) m.submit(c);
        double samples = 0;
        while (!m.finished()) {
          m.step();
          if (m.tick() % 500 || m.play().phase != Phase::Play) continue;
          const double d = m.period() % 2 == 0 ? 1 : -1;
          for (int i = 1; i <= 4; ++i) s.defenceX += m.player(0, i).pos.x * d / 4;
          s.width += std::abs(m.player(0, 5).pos.y - m.player(0, 8).pos.y);
          ++samples;
        }
        s.defenceX /= samples; s.width /= samples;
        for (int t = 0; t < 2; ++t) {
          s.goals[t] = m.score(t);
          s.wins[t] = m.score(t) > m.score(1 - t);
          for (const PlayerStats& p : m.stats(t))
            s.shots[t] += p.shots, s.onTarget += p.onTarget, s.passes += p.passes, s.completed += p.completed, s.tackles[t] += p.tackles, s.saves += p.saves, s.assists += p.assists;
          for (int i = 1; i < kOnPitch; ++i) s.km += m.stats(t)[static_cast<std::size_t>(i)].distance / 20000, s.energy[t] += m.player(t, i).energy / 10;
        }
        s.minutes = static_cast<double>(m.possessionTicks(0) + m.possessionTicks(1)) / kTickHz / 60;
        for (const Event& e : m.events())
          s.fouls += e.type == "foul", s.corners += e.type == "corner", s.throwIns += e.type == "throw_in", s.offsides += e.type == "offside", s.yellows += e.type == "yellow_card", s.reds += e.type == "red_card";
      }
    });
  for (auto& t : pool) t.join();
  Totals sum;  // em ordem de partida: a média não depende das threads
  constexpr std::size_t fields = sizeof(Totals) / sizeof(double);
  auto* out = reinterpret_cast<double*>(&sum);
  for (const Totals& p : parts) for (std::size_t i = 0; i < fields; ++i) out[i] += reinterpret_cast<const double*>(&p)[i] / n;
  return sum;
}

// Observar as decisões não muda a partida, e o registro conta o que ela mesma contou.
static void watchedDecisions() {
  const auto fresh = [] { MatchConfig c = MatchTest::config(9); c.halfSeconds = 600; return Match(c, {squad(1, 0.6), squad(2, 0.6)}); };
  Match plain = fresh(), seen = fresh();
  std::vector<Decision> log;
  seen.watch(&log);
  plain.run();
  while (seen.tick() < 20000) seen.step();
  Match resumed = fresh();  // observar no meio também não muda
  while (resumed.tick() < 20000) resumed.step();
  resumed.watch(&log);
  resumed.watch(nullptr);
  resumed.run();
  seen.run();
  CHECK(plain.hash() == seen.hash() && plain.track() == seen.track() && plain.hash() == resumed.hash());
  bool best = true, sum = true, ended = true, order = true;
  std::uint32_t shots = 0, passes = 0, goals = 0, passesIn = 0;
  std::int64_t last = 0;
  for (const Decision& d : log) {
    order = order && d.tick >= last;
    last = d.tick;
    ended = ended && *d.done && *d.outcome && d.outcomeTick >= d.tick;
    shots += std::string(d.done) == "shot";
    passes += std::string(d.done) == "pass" || std::string(d.done) == "loft";
    goals += std::string(d.done) == "shot" && std::string(d.outcome) == "goal";
    passesIn += std::string(d.done) != "shot" && std::string(d.outcome) == "goal";  // passe que entrou: a súmula conta como finalização
    if (d.chosen < 0) continue;
    const Alternative& c = d.options[static_cast<std::size_t>(d.chosen)];
    for (const Alternative& a : d.options) {
      best = best && a.value + a.noise <= c.value + c.noise + 1e-12;
      // A nota é a média entre dar certo e dar errado, pela chance estimada; o chutão não estima.
      if (std::string(a.kind) != "clear") sum = sum && std::abs(a.ok * a.win + (1 - a.ok) * a.lose - a.value) < 1e-12;
    }
  }
  CHECK(log.size() > 300);
  CHECK(best);
  CHECK(sum);
  CHECK(ended);
  CHECK(order);
  std::uint32_t officialShots = 0, officialPasses = 0;
  for (int t = 0; t < 2; ++t) for (const PlayerStats& s : seen.stats(t)) officialShots += s.shots, officialPasses += s.passes;
  // Cruzamento que ia entrar e o goleiro defendeu também conta como finalização.
  std::uint32_t passesSaved = 0;
  for (const Event& e : seen.events()) {
    if (e.type != "save") continue;
    const int by = std::stoi(e.detail.substr(e.detail.find("shooter=") + 8));
    const Decision* from = nullptr;
    for (const Decision& d : log)
      if (d.tick <= e.tick && d.team != e.team && d.player == by) from = &d;
    passesSaved += from != nullptr && std::string(from->done) != "shot";
  }
  CHECK(shots + passesIn + passesSaved == officialShots && passes == officialPasses && shots > 0);
  CHECK(goals <= static_cast<std::uint32_t>(seen.score(0) + seen.score(1)));
}

static void wholeMatch() {
  // A súmula, o placar e as estatísticas contam a mesma história, e a bola estava no gol em todo gol.
  int goals = 0;
  for (std::uint64_t seed : {4u, 5u, 6u}) {
    Match m(MatchTest::config(seed), {squad(seed, 0.6), squad(seed + 50, 0.6)});
    std::size_t seen = 0;
    bool sane = true, frozen = true;
    int fromEvents[2]{}, own[2]{};
    while (!m.finished()) {
      const Ball b = m.ball();
      const std::array<int, 2> before{m.score(0), m.score(1)};
      m.step();
      for (; seen < m.events().size(); ++seen) {
        const Event& e = m.events()[seen];
        if (e.type != "goal") continue;
        ++fromEvents[e.team];
        if (has(e.detail, "own=1")) ++own[e.team];
        const Vec3 next = b.pos + b.vel * kDt;
        sane = sane && std::abs(next.x) > 51.5 && std::abs(next.y) < 5.5 && next.z < 3.5 && m.score(e.team) == before[static_cast<std::size_t>(e.team)] + 1;
      }
      if (m.tick() % 50) continue;
      for (int t = 0; t < 2; ++t)
        for (int i = 0; i < kOnPitch; ++i) {
          const Runner& r = m.player(t, i);
          sane = sane && std::isfinite(r.pos.x + r.pos.y) && std::abs(r.pos.x) < 58.1 && std::abs(r.pos.y) < 39.6 && lengthXY(r.vel) < 11;
          if (!r.active) frozen = frozen && lengthXY(r.vel) == 0;
        }
    }
    CHECK(sane && frozen);
    for (int t = 0; t < 2; ++t) {
      std::uint32_t scored = 0, assists = 0, shots = 0, onTarget = 0, passes = 0, completed = 0;
      for (const PlayerStats& p : m.stats(t)) scored += p.goals, assists += p.assists, shots += p.shots, onTarget += p.onTarget, passes += p.passes, completed += p.completed;
      CHECK(fromEvents[t] == m.score(t) && static_cast<int>(scored) + own[t] == m.score(t));
      CHECK(assists <= scored && scored <= onTarget && onTarget <= shots && completed <= passes && passes > 100);
      goals += m.score(t);
    }
    CHECK(m.events().back().type == "full_time");
  }
  CHECK(goals > 0);
}

// Moral, torcida, cansaço e o dia mudam o que cada um rende, e nada além disso.
// Pé preferido: com o pé informado o jogo muda (há passe e chute do lado ruim na pressa); valor fora de -1 a 1 é recusado.
static void preferredFoot() {
  const auto play = [](double foot) {
    MatchConfig c = MatchTest::config(21);
    c.halfSeconds = 300;
    TeamSheet home = squad(1, 0.6), away = squad(2, 0.6);
    for (PlayerSpec& p : home.roster) p.foot = foot;
    for (PlayerSpec& p : away.roster) p.foot = foot;
    Match m(c, {home, away});
    while (!m.finished()) m.step();
    return m.hash();
  };
  CHECK(play(0) != play(1) && play(1) != play(-1) && play(1) == play(1));
  bool refused = false;
  try { play(2); } catch (const std::exception&) { refused = true; }
  CHECK(refused);
}

static void conditions() {
  const auto game = [](double crowd, double morale, double condition) {
    MatchConfig c = MatchTest::config(11);
    c.halfSeconds = 300;
    c.crowd = crowd;
    TeamSheet home = squad(1, 0.6);
    for (PlayerSpec& p : home.roster) p.morale = morale, p.condition = condition;
    return Match(c, {home, squad(2, 0.6)});
  };
  const Match plain = game(0, 0, 1), full = game(1, 0, 1), down = game(0, -1, 1), tired = game(0, 0, 0.5);
  CHECK(MatchTest::now(full, 0, 5).composure > MatchTest::now(plain, 0, 5).composure && MatchTest::now(full, 1, 5).composure < MatchTest::now(plain, 1, 5).composure);
  CHECK(MatchTest::now(down, 0, 5).composure < MatchTest::now(plain, 0, 5).composure && MatchTest::now(down, 0, 5).passing < MatchTest::now(plain, 0, 5).passing);
  CHECK(MatchTest::now(down, 0, 5).maxSpeed == MatchTest::now(plain, 0, 5).maxSpeed);
  CHECK(tired.player(0, 3).energy == 0.5 && tired.player(1, 3).energy == 1.0);
  // O dia sai da semente: igual na repetição, outro em outra partida, e não depende do que se informou.
  CHECK(plain.day(0) == down.day(0) && plain.day(0) != plain.day(1));
  // Quem entra traz o próprio fôlego.
  {
    Match m = game(0, 0, 0.7);
    CHECK(m.submit({0, 0, 1, CommandType::Substitute, 9, 13}));
    while (m.player(0, 9).roster != 13 && !m.finished()) m.step();
    CHECK(m.player(0, 9).roster == 13 && m.player(0, 9).energy > 0.69);
  }
  // O gol anima um lado, abate o outro, e o efeito passa.
  MatchTest g;
  g.score(0);
  const double up = g.m.mood(0), low = g.m.mood(1);
  CHECK(up > 0 && low < 0);
  for (int i = 0; i < 3000; ++i) g.m.step();
  CHECK(g.m.mood(0) < up && g.m.mood(1) > low && g.m.mood(0) > 0);
  // Fora da faixa é recusado.
  const auto refused = [&](double crowd, double morale, double condition) { try { game(crowd, morale, condition); } catch (const std::invalid_argument&) { return true; } return false; };
  CHECK(refused(1.1, 0, 1) && refused(0, -1.1, 1) && refused(0, 0, 1.1) && refused(0, 0, -0.1) && refused(std::nan(""), 0, 1) && refused(0, std::nan(""), 1));
}

static void videoReferee(int matches) {
  // Atacante 9 da equipe 0 e zagueiro 3 da equipe 1, com cobertura, dentro ou fora da área do 1.
  const auto scene = [](bool var, double x) {
    MatchTest a;
    a.put(0, 9, x, 5); a.put(0, 6, 0, 0); a.put(1, 0, 51, 0); a.put(1, 3, x - 0.5, 5); a.put(1, 2, 48, 0);
    a.ball({x, 5, 0}, {}, 0, 9);
    if (var) a.video();
    return a;
  };
  const Vec3 in{42, 5, 0}, out{34, 5, 0};
  {  // gol impedido que o bandeirinha não viu: sem VAR vale, com VAR não
    MatchTest a = scene(false, 40);
    a.doubtful(0, 9, false, true);
    a.touch(0, 9);
    a.award(0, 9);
    CHECK(a.m.score(0) == 1 && has(a.last("goal").detail, "wrong=offside"));
  }
  {
    MatchTest a = scene(true, 40);
    a.doubtful(0, 9, false, true);
    a.touch(0, 9);
    CHECK(a.count("offside") == 0);
    a.award(0, 9);
    CHECK(a.reviewing() && a.count("goal") == 0 && a.m.score(0) == 0 && has(a.last("var_check").detail, "reason=goal") && a.last("var_check").team == 0);
    a.decide();
    CHECK(has(a.last("var_decision").detail, "result=overturned") && a.count("goal") == 0 && a.m.score(0) == 0 && a.m.stats(0)[9].goals == 0);
    CHECK(a.count("offside") == 1 && has(a.last("offside").detail, "player=9 x=4000 ") && has(a.last("offside").detail, " line=3970") && a.restart(Restart::IndirectFreeKick, 1));
  }
  {  // por pouco, mas legal: confirmado, e o gol só sai depois da decisão
    MatchTest a = scene(true, 40);
    a.doubtful(0, 9, true, false);
    a.touch(0, 9);
    CHECK(!a.restart(Restart::IndirectFreeKick, 1));
    a.award(0, 9);
    a.decide();
    CHECK(has(a.last("var_decision").detail, "result=confirmed") && a.count("goal") == 1 && a.m.score(0) == 1 && a.last("goal").tick >= a.last("var_check").tick + 45 * kTickHz && a.restart(Restart::KickOff, 1));
  }
  {  // a bandeira que esperou sobe quando a bola sai
    MatchTest a = scene(true, 40);
    a.doubtful(0, 9, true, true);
    a.touch(0, 9);
    a.ball({52, 20, 0}, {30, 0, 0}, 1, 3, false);
    a.fly(20);
    CHECK(a.count("corner") == 0 && a.count("offside") == 1 && a.restart(Restart::IndirectFreeKick, 1));
  }
  {  // o rival jogou a bola: o ataque acabou e o próximo gol não volta àquele lance
    MatchTest a = scene(true, 40);
    a.doubtful(0, 9, false, true);
    a.touch(0, 9);
    a.ball({39.5, 5, 0}, {}, 0, 9);
    a.touch(1, 3);
    a.award(0, 9);
    CHECK(!a.reviewing() && a.m.score(0) == 1);
  }
  {  // falta fora vista dentro: sem VAR é pênalti errado; com VAR, falta na entrada da área
    MatchTest a = scene(false, 34);
    a.judge(1, 3, 9, {0.5, 0.2, in}, {0.5, 0.2, out});
    CHECK(a.restart(Restart::Penalty, 0) && has(a.last("penalty").detail, "wrong=1"));
    MatchTest b = scene(true, 34);
    b.judge(1, 3, 9, {0.5, 0.2, in}, {0.5, 0.2, out});
    CHECK(b.reviewing() && b.count("penalty") == 0 && b.last("var_check").team == 0);
    b.decide();
    CHECK(has(b.last("var_decision").detail, "result=overturned") && b.count("penalty") == 0 && b.restart(Restart::DirectFreeKick, 0));
  }
  {  // pênalti que ninguém marcou
    MatchTest a = scene(true, 42);
    a.judge(1, 3, 9, {0.95, 0.2, in}, {0.7, 0.2, in});
    a.decide();
    CHECK(has(a.last("var_decision").detail, "result=overturned") && a.count("foul") == 1 && a.restart(Restart::Penalty, 0));
  }
  {  // pênalti sem contato: bola ao chão com o goleiro, sem falta nem cartão
    MatchTest a = scene(true, 42);
    a.judge(1, 3, 9, {0.8, 1.2, in}, {1.0, 0.2, in});
    a.decide();
    CHECK(a.count("foul") == 0 && a.count("yellow_card") == 0 && a.m.stats(1)[3].fouls == 0 && a.m.play().phase == Phase::KeeperHolds && a.m.play().team == 1);
  }
  {  // dúvida de milímetros: fica a decisão do campo
    MatchTest a = scene(true, 42);
    a.judge(1, 3, 9, {0.85, 0.2, in}, {0.87, 0.2, in});
    a.decide();
    CHECK(has(a.last("var_decision").detail, "result=confirmed") && a.restart(Restart::Penalty, 0));
  }
  {  // vermelho exagerado vira amarelo; entrada violenta que passou por amarelo vira vermelho
    MatchTest a = scene(true, 0);
    a.judge(1, 3, 9, {0.5, 1.8, {}}, {0.5, 1.2, {}});
    CHECK(a.last("var_check").team == 1 && a.count("red_card") == 0);
    a.decide();
    CHECK(a.count("red_card") == 0 && a.count("yellow_card") == 1 && a.m.player(1, 3).active);
    MatchTest b = scene(true, 0);
    b.judge(1, 3, 9, {0.5, 1.6, {}}, {0.5, 1.9, {}});
    b.decide();
    CHECK(b.count("red_card") == 1 && !b.m.player(1, 3).active);
  }
  {  // segundo amarelo que não existiu é retirado; um que faltou não é dado
    MatchTest a = scene(true, 0);
    Runner& r = a.put(1, 3, -0.5, 5);
    r.yellows = 1;
    a.judge(1, 3, 9, {0.5, 1.2, {}}, {0.5, 0.2, {}});
    a.decide();
    CHECK(a.count("yellow_card") == 0 && a.count("red_card") == 0 && a.m.player(1, 3).active && a.count("foul") == 1);
    a.judge(1, 3, 9, {0.5, 0.2, {}}, {0.5, 1.2, {}});
    CHECK(!a.reviewing() && a.count("yellow_card") == 0);
  }
  {  // o tempo não acaba com um lance por decidir
    MatchTest a = scene(true, 40);
    a.second();
    a.doubtful(0, 9, false, false);
    a.touch(0, 9);
    a.award(0, 9);
    CHECK(a.reviewing());
    while (!a.m.finished()) a.m.step();
    CHECK(a.count("goal") >= 1 && a.count("var_check") == a.count("var_decision"));
  }
  // Partidas inteiras: toda revisão se decide, e retomar no meio dela não muda nada.
  // "reviews", e não "checks": CHECK soma no contador de mesmo nome e inflaria este.
  int reviews = 0, resumed = 0;
  std::array<int, 4> kinds{};
  // A amostra cresce, até quatro vezes, enquanto faltar o que se quer ver: oito revisões, seis retomadas e uma de pênalti (rara)
  // no conjunto inteiro, ou uma revisão qualquer retomada nas poucas partidas do conjunto rápido.
  const auto more = [&](std::uint64_t seed) {
    return seed <= static_cast<std::uint64_t>(matches) ||
           (seed <= static_cast<std::uint64_t>(4 * matches) && (matches >= 24 ? reviews < 8 || resumed < 6 || !kinds[2] : !resumed));
  };
  for (std::uint64_t seed = 1; more(seed); ++seed) {
    MatchConfig c = MatchTest::config(seed);
    c.var = true;
    const std::array<TeamSheet, 2> sheets{squad(seed * 2, 0.6), squad(seed * 2 + 1, 0.6)};
    Match m(c, sheets);
    std::vector<std::uint8_t> saved;
    std::size_t held = 0;
    int goals = 0, open = 0;
    while (!m.finished()) {
      m.step();
      // Guarda a primeira revisão da partida, ou a primeira de um tipo ainda não retomado.
      if (m.play().phase == Phase::Review && m.tick() % kDecisionPeriod == 0 &&
          (saved.empty() || (held && !kinds[static_cast<std::size_t>(m.play().review.kind)] && kinds[held])))
        saved = m.checkpoint(), held = static_cast<std::size_t>(m.play().review.kind);
    }
    for (const Event& e : m.events()) {
      goals += e.type == "goal";
      if (e.type == "var_check") ++open, ++reviews;
      if (e.type == "var_decision") --open;
      CHECK(open == 0 || open == 1);
    }
    CHECK(open == 0 && goals == m.score(0) + m.score(1));
    if (saved.empty()) continue;
    Match again = Match::restore(c, sheets, saved);
    ++kinds[static_cast<std::size_t>(again.play().review.kind)];
    again.run();
    CHECK(again.hash() == m.hash());
    ++resumed;
  }
  if (std::getenv("WFE_SHOW")) std::printf("var: %d revisões, %d retomadas, tipos %d %d %d\n", reviews, resumed, kinds[1], kinds[2], kinds[3]);
  if (matches >= 24) CHECK(reviews >= 8 && resumed >= 6 && kinds[2] > 0);
  else if (matches) CHECK(reviews > 0 && resumed > 0);
}

// Lei da vantagem: segue quem sofreu a falta; se perde a bola logo, o árbitro volta.
static void advantageLaw() {
  const auto scene = [] {
    MatchTest a;
    a.put(1, 0, 51, 0); a.put(1, 3, 20, 0); a.put(1, 2, 45, 0); a.put(0, 9, 20.5, 0); a.put(0, 8, 23, 1);
    a.ball({23.5, 1, 0}, {}, 0, 9);
    return a;
  };
  {
    MatchTest a = scene();
    a.foul(1, 3, 9, 1.2);
    CHECK(a.m.play().phase == Phase::Play && a.count("foul") == 1 && a.count("advantage") == 1 && a.last("advantage").team == 0);
    CHECK(a.count("yellow_card") == 0 && a.m.player(1, 3).owed);
    a.stop();
    CHECK(a.count("yellow_card") == 1 && a.m.player(1, 3).yellows == 1 && !a.m.player(1, 3).owed);
  }
  {  // o rival fica com a bola: volta a falta, no lugar dela
    MatchTest a = scene();
    a.foul(1, 3, 9, 0.2);
    a.ball({30, 0, 0}, {}, 1, 2);
    a.m.step();
    CHECK(a.restart(Restart::DirectFreeKick, 0) && std::abs(a.m.play().spot.x - 20.5) < 1e-9);
  }
  {  // pênalti nunca espera
    MatchTest a;
    a.put(1, 0, 51, 0); a.put(1, 3, 42, 5); a.put(1, 2, 48, 0); a.put(0, 9, 42, 5.5); a.put(0, 8, 43, 6);
    a.ball({43, 6, 0}, {}, 0, 9);
    a.foul(1, 3, 9, 0.2);
    CHECK(a.count("advantage") == 0 && a.restart(Restart::Penalty, 0));
  }
}

// Machucado manca até a próxima parada; sai trocado ou deixa a equipe com um a menos.
static void injuries() {
  const auto full = [] { MatchTest a; for (int t = 0; t < 2; ++t) for (int i = 0; i < kOnPitch; ++i) a.put(t, i, t ? 10 + i : -10 - i, 3.0 * i - 15); a.ball({0, 0, 0}, {}, 0, 9); return a; };
  {
    MatchTest a = full();
    const double before = a.top(0, 9);
    a.injure(0, 9);
    a.injure(0, 9);  // só conta uma vez
    CHECK(a.count("injury") == 1 && a.top(0, 9) < 0.5 * before && a.count("substitution") == 0);
    a.stop();
    CHECK(a.count("substitution") == 1 && a.m.player(0, 9).roster >= kOnPitch && a.m.player(0, 9).roster != 11 && !a.m.player(0, 9).hurt && a.m.player(0, 9).active);
  }
  {  // goleiro por goleiro
    MatchTest a = full();
    a.injure(1, 0);
    a.stop();
    CHECK(a.m.player(1, 0).roster == 11);
  }
  {  // sem trocas: um a menos, e alguém vai para o gol
    MatchTest a = full();
    a.subs(0);
    a.injure(1, 0);
    a.injure(0, 4);
    a.stop();
    int on[2]{};
    for (int t = 0; t < 2; ++t) for (int i = 0; i < kOnPitch; ++i) on[t] += a.m.player(t, i).active;
    CHECK(on[0] == 10 && on[1] == 10 && a.count("withdrawn") == 2 && a.count("outfield_goalkeeper") == 1 && a.m.player(1, 0).active && a.count("substitution") == 0);
  }
}

// Ordem condicional: vale ou é pulada pelo que o jogo mostra na hora, e o registro diz qual das duas.
static void conditionalOrders() {
  const auto run = [](int home, int away, int goneHome, When when) {
    MatchTest a;
    for (int t = 0; t < 2; ++t) for (int i = 0; i < kOnPitch - (t == 0 ? goneHome : 0); ++i) a.put(t, i, t ? 10 + i : -10 - i, 3.0 * i - 15);
    for (int k = 0; k < home; ++k) a.score(0);
    for (int k = 0; k < away; ++k) a.score(1);
    CHECK(a.m.submit({0, 0, 1, CommandType::SetLine, 77, 0, when}));
    for (int k = 0; k < 10; ++k) a.m.step();
    CHECK(a.count("command_applied") + a.count("command_skipped") == 1 && (a.m.tactics(0).line == 77) == (a.count("command_applied") == 1));
    return a.m.tactics(0).line == 77;
  };
  CHECK(run(0, 0, 0, When::Always) && run(0, 0, 0, When::Drawing) && !run(1, 0, 0, When::Drawing));
  CHECK(run(0, 1, 0, When::Losing) && !run(1, 1, 0, When::Losing) && run(1, 0, 0, When::Winning) && !run(0, 1, 0, When::Winning));
  CHECK(run(0, 2, 0, When::LosingByTwo) && !run(0, 1, 0, When::LosingByTwo) && run(2, 0, 0, When::WinningByTwo) && !run(1, 0, 0, When::WinningByTwo));
  CHECK(run(0, 0, 1, When::FewerPlayers) && !run(0, 0, 0, When::FewerPlayers) && !run(0, 0, 1, When::MorePlayers));
  CHECK(!run(0, 0, 0, When::OutBooked));  // fora de uma troca não vale

  // Troca por amarelo: só acontece se quem sai está amarelado quando chega a hora.
  const auto booked = [](int yellows) {
    MatchTest a;
    for (int t = 0; t < 2; ++t) for (int i = 0; i < kOnPitch; ++i) a.put(t, i, t ? 10 + i : -10 - i, 3.0 * i - 15);
    Runner& out = a.put(0, 5, -15, 5);
    out.yellows = yellows;
    CHECK(a.m.submit({0, 0, 1, CommandType::Substitute, out.roster, 16, When::OutBooked}));
    for (int k = 0; k < 10; ++k) a.m.step();
    CHECK(a.count("command_applied") + a.count("command_skipped") == 1);
    return a.count("command_applied") == 1;
  };
  CHECK(booked(1) && !booked(0));
}

// Acréscimos, prorrogação e pênaltis em partidas inteiras, e retomadas no meio de cada período.
static void longerMatches(int matches) {
  const auto count = [](const Match& m, const std::string& type) { int n = 0; for (const Event& e : m.events()) n += e.type == type; return n; };
  int extra = 0, shootouts = 0, stopped = 0, goals = 0, kicks = 0;
  for (std::uint64_t seed = 1; seed <= static_cast<std::uint64_t>(matches); ++seed) {
    MatchConfig c = MatchTest::config(seed);
    c.halfSeconds = 900;
    c.extraTime = c.shootout = true;
    if (seed % 4 == 0) c.aggregate = {0, 2};
    const std::array<TeamSheet, 2> sheets{squad(seed * 2, 0.6), squad(seed * 2 + 1, 0.6)};
    Match m(c, sheets);
    std::array<std::vector<std::uint8_t>, 5> saved;
    std::int64_t known = m.totalTicks();
    std::array<int, 2> at90{};
    bool grows = true;
    while (!m.finished()) {
      m.step();
      grows = grows && m.totalTicks() >= known;
      known = m.totalTicks();
      if (m.period() < 2) at90 = {m.score(0), m.score(1)};
      auto& s = saved[static_cast<std::size_t>(m.period())];
      if (s.empty() && m.tick() % kDecisionPeriod == 0 && m.tick() % 997 < 5) s = m.checkpoint();
    }
    CHECK(grows);
    const bool tied90 = at90[0] + c.aggregate[0] == at90[1] + c.aggregate[1];
    const bool tied = m.score(0) + c.aggregate[0] == m.score(1) + c.aggregate[1];
    CHECK((count(m, "extra_time") == 1) == tied90 && (m.period() == 4) == tied && m.regularScore(0) == at90[0] && m.regularScore(1) == at90[1] && m.events().back().type == "full_time");
    stopped += count(m, "stoppage_time");
    extra += tied90;
    if (m.period() == 4) {
      ++shootouts;
      const int a = m.shootoutGoals(0), b = m.shootoutGoals(1), ka = m.shootoutKicks(0), kb = m.shootoutKicks(1);
      CHECK(a != b && ka - kb <= 1 && kb - ka <= 1 && (std::max(ka, kb) <= 5 || ka == kb));
      CHECK(count(m, "shootout_goal") == a + b && count(m, "shootout_miss") == ka + kb - a - b);
      CHECK(has(m.events().back().detail, "penalties=" + std::to_string(a) + "-" + std::to_string(b)));
      goals += a + b;
      kicks += ka + kb;
    }
    // Os gols dos pênaltis não entram no placar nem nas estatísticas.
    std::uint32_t scored = 0;
    int own = 0;
    for (int t = 0; t < 2; ++t) for (const PlayerStats& s : m.stats(t)) scored += s.goals;
    for (const Event& e : m.events()) own += e.type == "goal" && has(e.detail, "own=1");
    CHECK(static_cast<int>(scored) + own == m.score(0) + m.score(1));
    if (tied90 && seed % 2)
      for (const auto& s : saved) {
        if (s.empty()) continue;
        Match again = Match::restore(c, sheets, s);
        again.run();
        CHECK(again.hash() == m.hash() && again.tick() == m.tick());
      }
  }
  if (matches >= 48) CHECK(extra >= 5 && shootouts >= 3 && stopped > 30 && goals > 0.6 * kicks && goals < 0.88 * kicks);  // no real, perto de 75%
  else if (matches) CHECK(extra > 0);
  // Fora do mata-mata o empate vale, e só os acréscimos alongam o jogo.
  MatchConfig c = MatchTest::config(4);
  c.halfSeconds = 600;
  Match m(c, {squad(1, 0.6), squad(2, 0.6)});
  m.run();
  CHECK(count(m, "extra_time") == 0 && m.period() == 1 && m.tick() >= 60000 && m.tick() < 60000 + 2 * 240 * kTickHz);
  // Ordem dada nos acréscimos vale.
  Match late(c, {squad(1, 0.6), squad(2, 0.6)});
  CHECK(late.submit({m.tick() - 200, 0, 1, CommandType::SetLine, 80, 0}));
  late.run();
  CHECK(count(late, "command_applied") == 1 && late.tactics(0).line == 80);
}

static void nearTheLine() {
  // Conduzindo para a linha o toque encurta; para dentro, ou longe dela, não muda.
  const MatchTest a;
  const Vec3 out = MatchTest::keepIn(a.m, {0, 32, 0}, {3, 6, 0}), in = MatchTest::keepIn(a.m, {0, 32, 0}, {3, -6, 0}), far = MatchTest::keepIn(a.m, {0, 0, 0}, {3, 6, 0});
  CHECK(out.x == 3 && out.y > 0 && 32 + 1.6 * out.y < 34);
  CHECK(in.y == -6 && far.y == 6);
  const Vec3 left = MatchTest::keepIn(a.m, {-51, -32, 0}, {-5, -6, 0});
  CHECK(left.x < 0 && left.x > -5 && left.y < 0 && left.y > -6);
}

static void possession() {
  // Quatro partidas, tique por tique: a bola não atravessa quem a tem, o toque sai do pé e o quadro diz quem é o dono.
  double crossings = 0, touches = 0, reached = 0, owned = 0, wrong = 0, playing = 0;
  double all = 0, strikers = 0;  // finalizações do time e dos dois atacantes
  double fallen = 0;  // tiques de alguém no chão
  double missed = 0, far = 0, needless = 0;  // passe na frente do rival sem corte, bola longe do pé, condução arriscada com passe seguro
  for (std::uint64_t seed = 1; seed <= 4; ++seed) {
    Match m(MatchTest::config(seed * 77), {squad(seed * 2, 0.68), squad(seed * 2 + 1, 0.68)});
    std::vector<Decision> log;
    m.watch(&log);
    bool inside = false;
    int holder = -1;
    double away = 0;
    std::array<double, 2 * kOnPitch> closest;
    closest.fill(9);
    while (!m.finished()) {
      const std::int64_t last = m.play().lastTick;
      const Vec3 was = m.ball().pos;
      const Phase before = m.play().phase;
      m.step();
      const Play& p = m.play();
      if (p.phase != Phase::Play || before != Phase::Play || p.lastTeam < 0) {
        closest.fill(9);
        away = 0;
        holder = -1;
        continue;
      }
      ++playing;
      const int toucher = p.lastTeam * kOnPitch + p.lastPlayer;
      if (p.lastTick != last) {
        for (int k = 0; k < 2 * kOnPitch; ++k) missed += k != toucher && closest[static_cast<std::size_t>(k)] < 1.0;
        far += toucher == holder && away > 2.0;
        holder = toucher;
        closest.fill(9);
        away = 0;
      }
      away = std::max(away, lengthXY(m.ball().pos - m.player(p.lastTeam, p.lastPlayer).pos));
      if (m.ball().pos.z < 0.6 && p.shotTeam < 0 && lengthXY(m.ball().vel) > 4.0)
        for (int i = 1; i < kOnPitch; ++i) {
          const Runner& d = m.player(1 - p.lastTeam, i);
          double& near = closest[static_cast<std::size_t>((1 - p.lastTeam) * kOnPitch + i)];
          if (d.active && m.tick() >= d.busyUntil && m.tick() >= d.downUntil) near = std::min(near, lengthXY(d.pos - m.ball().pos));
        }
      const Runner& r = m.player(p.lastTeam, p.lastPlayer);
      const double gap = lengthXY(m.ball().pos - r.pos);
      const bool in = gap < 0.2 && m.ball().pos.z < 1.6;
      crossings += in && !inside;
      inside = in;
      if (p.lastTick != last) ++touches, reached += lengthXY(was - r.pos);
      const std::vector<std::uint8_t> frame = m.snapshot();
      const std::size_t n = frame.size() - 3;  // os 3 últimos dizem quem está no chão
      const std::uint32_t down = frame[n] | frame[n + 1] << 8 | frame[n + 2] << 16;
      for (int k = 0; k < 2 * kOnPitch; ++k) fallen += (down >> k & 1) != 0, wrong += (down >> k & 1) != (m.player(k / kOnPitch, k % kOnPitch).active && m.tick() < m.player(k / kOnPitch, k % kOnPitch).downUntil);
      if (frame[n - 3] == 255) continue;
      ++owned;
      wrong += frame[n - 3] != p.lastTeam * kOnPitch + p.lastPlayer || frame[n - 2] != frame[n - 3] || gap > 1.61 || frame[n - 1] != static_cast<std::uint8_t>(p.lastTick);
    }
    for (int t = 0; t < 2; ++t)
      for (int i = 0; i < kOnPitch; ++i) all += m.stats(t)[static_cast<std::size_t>(i)].shots, strikers += i >= 9 ? m.stats(t)[static_cast<std::size_t>(i)].shots : 0;
    for (const Decision& d : log) {
      if (std::string(d.done) != "carry" || d.options[static_cast<std::size_t>(d.chosen)].ok >= 0.75) continue;
      needless += std::any_of(d.options.begin(), d.options.end(), [](const Alternative& a) { return std::string(a.kind) == "pass" && a.ok > 0.75; });
    }
  }
  if (std::getenv("WFE_SHOW")) std::printf("posse: %.1f %.2f %.2f %d\n", crossings / 4, reached / touches, owned / playing, static_cast<int>(wrong)), std::printf("defeitos: %.1f %.1f %.1f\n", missed / 4, far / 4, needless / 4), std::printf("atacantes: %.2f de %.0f\n", strikers / all, all);
  CHECK(fallen > 0);
  CHECK(strikers / all < 0.85);  // eram 0,90 até as regras 6: ninguém mais chegava à área
  CHECK(missed / 4 < 60);    // eram 125 nas regras 5 e 46 nas 6
  CHECK(far / 4 < 65);       // eram 115
  CHECK(needless / 4 < 50);  // eram 171 antes de conduzir ter custo e perto de 43 nas regras 11
  CHECK(crossings / 4 < 145);  // antes das regras 6 eram 495; nas 7, 118
  CHECK(reached / touches < 0.66);  // eram 0,75 m
  CHECK(wrong == 0 && owned / playing > 0.3 && owned / playing < 0.95);
}

// Os defeitos que a pessoa viu na tela, pela conta do medidor do 3D. Nenhuma regra nova pode passar destes limites,
// que são os números das regras 7: condução parada 58, bola longa 40, passe sem corte 56.
static void possessionLimits() {
  std::array<PossessionFaults, 4> part;
  std::vector<std::thread> pool;
  for (std::size_t w = 0; w < part.size(); ++w)
    pool.emplace_back([&part, w] {
      for (std::uint64_t k = w; k < 8; k += part.size()) {
        Match m(MatchTest::config(k * 77 + 71), {squad(k * 2 + 2, 0.68), squad(k * 2 + 3, 0.68)});
        countPossessionFaults(m, part[w]);
      }
    });
  for (std::thread& t : pool) t.join();
  PossessionFaults f;
  for (const PossessionFaults& p : part)
    f.minutes += p.minutes, f.still += p.still, f.loose += p.loose, f.uncut += p.uncut, f.runs += p.runs, f.advance += p.advance;
  if (std::getenv("WFE_SHOW")) std::printf("limites: parada %.1f longa %.1f sem corte %.1f avança %.2f\n", f.per90(f.still), f.per90(f.loose), f.per90(f.uncut), f.advance / f.runs);
  CHECK(f.per90(f.still) <= 60);
  CHECK(f.per90(f.loose) <= 41);
  CHECK(f.per90(f.uncut) <= 57);
  CHECK(f.runs > 0 && f.advance / f.runs > 4.5);  // conduzir é ganhar campo
}

static void statistics() {
  const Setup even = [](std::uint64_t, TeamSheet&, TeamSheet&, std::vector<Command>&) {};
  const Totals s = season(48, 1, even);
  const auto within = [](const char* what, double v, double lo, double hi) {
    CHECK(v >= lo && v <= hi);
    if (v < lo || v > hi) std::cerr << "  " << what << " = " << v << ", esperado de " << lo << " a " << hi << "\n";
  };
  // Em 600 partidas a média é 1,95 gol; em 48, o acaso leva a de 1,4 a 2,5.
  // Faixas largas de propósito: pegam uma regressão, não provam realismo. Comparação em MATCH_ENGINE.md.
  within("gols", s.goals[0] + s.goals[1], 1.4, 3.9);
  within("finalizações", s.shots[0] + s.shots[1], 14, 32);
  within("no alvo", s.onTarget / (s.shots[0] + s.shots[1]), 0.25, 0.5);
  within("acerto de passe", s.completed / s.passes, 0.66, 0.88);
  within("passes", s.passes, 700, 1500);
  within("faltas", s.fouls, 7, 32);
  within("escanteios", s.corners, 6.5, 14);  // antes das regras 6 eram 5: ninguém mandava para fora
  within("laterais", s.throwIns, 25, 58);
  within("impedimentos", s.offsides, 1.3, 5);
  within("amarelos", s.yellows, 0.8, 7);
  within("vermelhos", s.reds, 0, 0.7);
  within("km por jogador", s.km, 8, 12.5);
  within("bola em jogo", s.minutes, 48, 72);
  // Os lados são iguais: a diferença média cabe no acaso de 48 partidas (3 erros-padrão, cerca de 1,0 gol).
  within("mandante menos visitante", s.goals[0] - s.goals[1], -1.0, 1.0);

  int scoredPenalties = 0;
  for (std::uint64_t seed = 1; seed <= 200; ++seed) scoredPenalties += MatchTest::penaltyScores(seed);
  within("pênaltis convertidos", scoredPenalties / 200.0, 0.62, 0.86);

  // Atributos decidem: a mesma partida, com um time melhor.
  const Totals strong = season(48, 300, [](std::uint64_t seed, TeamSheet& home, TeamSheet&, std::vector<Command>&) { home = squad(seed * 2, 0.78); });
  within("time melhor: vitórias a mais", strong.wins[0] - strong.wins[1], 0.2, 1.0);
  within("time melhor: gols a mais", strong.goals[0] - strong.goals[1], 0.5, 6.0);

  // Nem o centroavante de um clube dominante, sozinho na frente no 4-3-3, faz uma temporada de outro mundo.
  int nine = 0;
  constexpr int kGames = 40;
  for (std::uint64_t seed = 1; seed <= kGames; ++seed) {
    Match m(MatchTest::config(seed * 31), {squad(seed * 2, 0.85), squad(seed * 2 + 1, 0.55)});
    m.submit({0, 0, 1, CommandType::SetFormation, 1, 0});
    m.run();
    nine += m.stats(0)[10].goals;
  }
  within("gols por jogo do centroavante de um time dominante", nine / static_cast<double>(kGames), 0.3, 1.7);  // eram 2,3 nas regras 7

  // Mesmos atributos: um time descansado e confiante contra um cansado e abatido.
  const Totals fresh = season(48, 900, [](std::uint64_t, TeamSheet& home, TeamSheet& away, std::vector<Command>&) {
    for (PlayerSpec& p : home.roster) p.morale = 0.8;
    for (PlayerSpec& p : away.roster) p.morale = -0.8, p.condition = 0.6;
  });
  within("time descansado e confiante: gols a mais", fresh.goals[0] - fresh.goals[1], 0.3, 4.0);

  // Quem lê o jogo sai antes para o passe do rival: só o posicionamento já decide.
  const Totals readers = season(48, 500, [](std::uint64_t, TeamSheet& home, TeamSheet& away, std::vector<Command>&) {
    for (PlayerSpec& p : home.roster) p.positioning = 0.9;
    for (PlayerSpec& p : away.roster) p.positioning = 0.3;
  });
  within("time que lê melhor: gols a mais", readers.goals[0] - readers.goals[1], 0.1, 6.0);

  // Tática muda o que se vê em campo, não um multiplicador do resultado.
  const auto coached = [](int line, int width, int intensity) {
    return [=](std::uint64_t, TeamSheet&, TeamSheet&, std::vector<Command>& c) {
      c = {{0, 0, 1, CommandType::SetLine, line, 0}, {0, 0, 2, CommandType::SetWidth, width, 0}, {0, 0, 3, CommandType::SetIntensity, intensity, 0}};
    };
  };
  const Totals high = season(8, 700, coached(95, 95, 95)), low = season(8, 700, coached(5, 5, 5));
  CHECK(high.defenceX > low.defenceX + 5);
  CHECK(high.width > low.width + 5);
  CHECK(high.energy[0] < low.energy[0] - 0.02);
}

// Corpo: finalizar de costas é pior, e quem está no chão tem o espaço dele.
static void bodies() {
  MatchTest a;
  a.put(0, 9, 30, 0);
  const Vec3 goal{52.5, 0, 0};
  a.ball({29.5, 0, 0}, {8, 0, 0}, 0, 6);  // bola que vem de trás: ele a espera de costas para o gol
  CHECK(a.turnedAway(0, 9, goal) > 0.9);
  a.ball({30.5, 0, 0}, {-8, 0, 0}, 0, 6);  // vem da frente: já está de frente
  CHECK(a.turnedAway(0, 9, goal) == 0);
  a.put(0, 9, 30, 0).vel = {6, 0, 0};  // corre para o gol e a bola o acompanha
  a.ball({29.5, 0, 0}, {8, 0, 0}, 0, 6);
  CHECK(a.turnedAway(0, 9, goal) == 0);

  MatchTest b;
  b.put(0, 5, 0, 0).downUntil = 200;
  Runner& other = b.put(1, 6, 3, 0);
  other.target = {0, 0, 0};
  b.walk(150);
  CHECK(lengthXY(b.m.player(0, 5).pos - b.m.player(1, 6).pos) > 0.9);

  // Quem ficou para trás segura o rival; de frente para ele, não. Na área, como último homem ou com amarelo, ele se contém.
  const int free = MatchTest::holds(0, -1.2, true, false), alone = MatchTest::holds(25, -1.2, false, false);
  if (std::getenv("WFE_SHOW")) std::printf("segura: livre %d, amarelado %d, área %d, último homem %d, longe %d, na frente %d\n", free, MatchTest::holds(0, -1.2, true, true), MatchTest::holds(42, -1.2, true, false), alone, MatchTest::holds(0, -1.8, true, false), MatchTest::holds(0, 2.5, true, false));
  CHECK(free > 20);
  CHECK(MatchTest::holds(0, -1.2, true, true) < free);
  CHECK(alone < free);
  CHECK(MatchTest::holds(42, -1.2, true, false) == 0);
  CHECK(MatchTest::holds(0, -1.8, true, false) == 0);
  CHECK(MatchTest::holds(0, 2.5, true, false) == 0);

  // De frente e perto, cinco na barreira; de longe, menos; quase na linha de fundo, dois.
  CHECK(MatchTest::wall(4, 20, 0) == 5);
  CHECK(MatchTest::wall(4, 27, 3) == 4);
  CHECK(MatchTest::wall(4, 14, 24) == 2);
}

void footballTests(bool withStatistics, bool wholeMatches) {
  goalsAndLines();
  offside();
  foulsAndCards();
  outsideTheLines();
  goalkeeper();
  preferredFoot();
  nearTheLine();
  bodies();
  if (wholeMatches) possessionLimits();
  if (wholeMatches) possession();  // quatro partidas inteiras: em ARM com sanitizers não cabem no tempo
  restartsAndSubstitutions();
  watchedDecisions();
  if (wholeMatches) wholeMatch();
  conditions();
  videoReferee(withStatistics ? 24 : wholeMatches ? 5 : 0);
  advantageLaw();
  injuries();
  conditionalOrders();
  longerMatches(withStatistics ? 48 : wholeMatches ? 8 : 0);
  if (withStatistics) statistics();
}
