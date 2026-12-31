// Jogador e bola: voo com traves, quem alcança, domínio, desvio, defesa e desarme.
// O acaso só entra como erro de execução, cujo tamanho vem dos atributos e da situação.
#include <algorithm>
#include <cmath>

#include "wfe/match.hpp"

namespace wfe {

constexpr double kSlip = 2.0;  // m/s
constexpr double kAim = 0.72, kSlide = 5.0, kStretched = 1.15, kCut = 14.0, kBump = 0.0;
constexpr int kStumble = 26;
constexpr double kFoot = 0.50;  // m do centro do corpo ao pé que domina
constexpr double kStretch = 1.05;  // m que o rival alcança com a perna
constexpr double kLoose = 0.25;  // m: quanto mais perto da bola que o dono ele precisa estar
constexpr double kBody = 0.36;  // m: a bola passa ao lado, não por dentro

namespace {

// Bate a bola na trave ou no travessão se o trecho percorrido passou por eles.
bool hitCylinder(Ball& b, Vec3 from, Vec3 axisPoint, bool vertical) {
  // Distância no plano perpendicular ao eixo do cilindro.
  const auto cut = [&](Vec3 p) { return vertical ? Vec3{p.x - axisPoint.x, p.y - axisPoint.y, 0} : Vec3{p.x - axisPoint.x, p.z - axisPoint.z, 0}; };
  const Vec3 a = cut(from), d = cut(b.pos) - a;
  const double dd = dotXY(d, d), r = kPostRadius + kBallRadius;
  const double s = dd > 0 ? clamp(-dotXY(a, d) / dd, 0, 1) : 0;
  Vec3 n = a + d * s;
  const double dist = lengthXY(n);
  if (dist >= r) return false;
  n = unitXY(n, unitXY(a, {1, 0, 0}));
  Vec3 v = vertical ? Vec3{b.vel.x, b.vel.y, 0} : Vec3{b.vel.x, b.vel.z, 0};
  const double vn = dotXY(v, n);
  if (vn >= 0) return false;
  v = v - n * (1.7 * vn);  // aço: devolve 70% da velocidade normal
  const Vec3 out = n * (r + 0.001);
  if (vertical) {
    b.vel = {v.x, v.y, b.vel.z};
    b.pos = {axisPoint.x + out.x, axisPoint.y + out.y, b.pos.z};
  } else {
    b.vel = {v.x, b.vel.y, v.y};
    b.pos = {axisPoint.x + out.x, b.pos.y, axisPoint.z + out.y};
  }
  return true;
}

}  // namespace

void Match::moveBall() {
  ++possessionTicks_[play_.possession];
  for (int k = 0; k < 4 && play_.phase == Phase::Play; ++k) {
    const Vec3 from = ball_.pos;
    stepBall(ball_, cfg_.surface, kAir, kDt / 4);
    if (std::fabs(ball_.pos.x) > halfL() - 1.0 && std::fabs(from.x) < halfL() + 1.0) {
      const double gx = ball_.pos.x > 0 ? halfL() : -halfL();
      bool hit = false;
      if (ball_.pos.z < kGoalHeight + 0.3)
        for (double y : {-kGoalHalf - kPostRadius, kGoalHalf + kPostRadius}) hit = hit || hitCylinder(ball_, from, {gx, y, 0}, true);
      if (!hit && std::fabs(ball_.pos.y) < kGoalHalf + 0.1) hit = hitCylinder(ball_, from, {gx, 0, kGoalHeight + kPostRadius}, false);
      if (hit) emit("woodwork", play_.lastTeam, who(play_.lastTeam, play_.lastPlayer));
    }
    resolveContacts(from);
    if (play_.phase == Phase::Play) checkBounds();
  }
}

// O último a tocar ainda tem a bola ao alcance e ela acompanha seu passo.
bool Match::ballControlled() const {
  if (play_.lastTeam < 0 || !play_.lastDeliberate || play_.shotTeam >= 0) return false;
  const Runner& r = field_[play_.lastTeam][play_.lastPlayer];
  return r.active && ball_.pos.z < 0.8 && lengthXY(ball_.pos - r.pos) < 1.6 && lengthXY(ball_.vel - r.vel) < 4.5;
}

// Um rival já alcança a bola? Então não há tempo de esperar por ela.
bool Match::rivalNear(int rival, Vec3 at) const {
  for (int i = 0; i < kOnPitch; ++i)
    if (field_[rival][i].active && lengthXY(field_[rival][i].pos - at) < 1.0) return true;
  return false;
}

// O caminho da bola em relação a quem a toca não passa por dentro do corpo: sai pelo lado em que ela já está.
Vec3 Match::around(const Runner& r, Vec3 vel) const {
  const Vec3 at = flat(ball_.pos - r.pos), v = flat(vel - r.vel);
  const double pace = lengthXY(v);
  if (pace < 0.3 || dotXY(at, v) >= 0) return vel;
  const Vec3 u = v * (1.0 / pace), side{-u.y, u.x, 0};
  const double off = dotXY(at, side), gap = lengthXY(at);
  if (std::fabs(off) >= kBody || gap < 1e-6) return vel;
  // Tangente ao corpo: quanto mais perto, mais de lado.
  const double sine = std::min(1.0, kBody / std::max(gap, kBody)), cosine = std::sqrt(1.0 - sine * sine);
  const Vec3 in = at * (-1.0 / gap), out{-in.y, in.x, 0};
  const Vec3 w = in * cosine + out * (dotXY(at, side) * dotXY(out, side) >= 0 ? sine : -sine);
  return {r.vel.x + w.x * pace, r.vel.y + w.y * pace, vel.z};
}

void Match::resolveContacts(Vec3 from) {
  const bool controlled = ballControlled();
  const Vec3 seg = flat(ball_.pos - from);
  const double segLen2 = dotXY(seg, seg);
  // Quem está mais longe que isto do ponto de partida não chega à distância de 1,6 m do caminho. A folga cobre o arredondamento.
  const double far = 1.6 + std::sqrt(segLen2) + 0.01, far2 = far * far;
  double best = 1e9;
  Id who{};
  bool body = false;
  Vec3 normal{};
  for (int t = 0; t < 2; ++t)
    for (int i = 0; i < kOnPitch; ++i) {
      const Runner& r = field_[t][i];
      if (!r.active) continue;
      const Vec3 rel = flat(r.pos - from);
      if (dotXY(rel, rel) > far2) continue;
      const double s = segLen2 > 0 ? clamp(dotXY(rel, seg) / segLen2, 0, 1) : 0;
      const double d = lengthXY(rel - seg * s);
      if (d > 1.6) continue;
      const double z = from.z + (ball_.pos.z - from.z) * s;
      const PlayerSpec& p = spec(t, i);
      const double pace = lengthXY(ball_.vel - r.vel);
      const bool ownKick = play_.lastTeam == t && play_.lastPlayer == i;
      const bool free = canAct(t, i) && tick_ >= r.busyUntil && !barred(t, i);
      double reach = 0;
      if (free) {
        if (i == 0 && inOwnBox(t, r.pos) && inOwnBox(t, ball_.pos) && !(play_.lastTeam == t && play_.lastDeliberate && play_.lastByFoot))
          reach = z < p.height * 1.35 + 0.15 ? 0.56 + 0.90 * p.goalkeeping : 0;  // braços
        else if (z < 0.9 && play_.shotTeam == 1 - t) reach = 1.1;
        else if (z < 0.6) reach = t == play_.lastTeam ? 0.95 : kStretch;  // o companheiro espera a bola; o rival estica a perna
        else if (z < 1.3) reach = 0.6;
        else if (z < p.height + 0.25 + 0.35 * p.strength) reach = 0.55;           // cabeça, com salto
        // Bola rápida dá menos tempo de esticar a perna; quem lê o jogo se antecipa.
        if (i != 0) reach /= 1.0 + std::max(0.0, pace - 7.0) * 0.015 * (1.35 - p.positioning);
        // Bola dominada pelo rival só sai no desarme, a não ser que ele a tenha adiantado demais e este chegue antes.
        if (controlled && t != play_.lastTeam && d > lengthXY(field_[play_.lastTeam][play_.lastPlayer].pos - ball_.pos) - kLoose) reach = 0;
        // Bola rápida que já se afasta não é alcançada por trás.
        if (pace > 3.0 && s <= 0 && dotXY(rel, ball_.vel - r.vel) <= 0) reach = 0;
      }
      // Ninguém toca com a ponta do pé esticado uma bola que vem até ele: espera ela chegar ao pé.
      if (d < reach && d > kFoot && z < 0.9 && s >= 1 && (t == play_.lastTeam || pace < 6.0)) {
        const Vec3 v = flat(ball_.vel - r.vel), u = unitXY(v, {});
        const double along = dotXY(rel, u) - lengthXY(seg), aside = std::fabs(rel.x * u.y - rel.y * u.x);
        if (along > 0.03 && aside < d - 0.05 && !rivalNear(1 - t, ball_.pos)) reach = 0;
      }
      if (d < reach) {
        if (d < best) best = d, who = {t, i}, body = false;
      } else if (d < 0.34 && z < p.height && !(ownKick && tick_ - play_.lastTick < 25) && !barred(t, i) && !controlled && d < best) {
        // Corpo no caminho: ninguém é atravessado.
        const Vec3 n = unitXY(from - r.pos, {dir(t), 0, 0});
        if (dotXY(ball_.vel - r.vel, n) < 0) best = d, who = {t, i}, body = true, normal = n;
      }
    }
  if (who.team < 0) return;
  if (body) deflect(who.team, who.i, normal);
  else {
    // O contato acontece ao entrar no alcance; o quanto ele se estica é a menor distância que a bola teria.
    const Runner& r = field_[who.team][who.i];
    const Vec3 rel = flat(r.pos - ball_.pos), v = flat(ball_.vel - r.vel), u = unitXY(v, {});
    if (dotXY(rel, u) > 0) best = std::fabs(rel.x * u.y - rel.y * u.x);
    touch(who.team, who.i, best);
  }
}

void Match::noteTouch(int t, int i, bool deliberate, bool foot) {
  if (deliberate || t == play_.passTeam) endPass(t, i);  // o raspão do rival não encerra o passe
  if (deliberate && play_.shotTeam >= 0) {
    if (i != 0 && t != play_.shotTeam) emit("shot_blocked", t, who(t, i));
    play_.shotTeam = play_.shotPlayer = -1;
  }
  if (deliberate) ++stat(t, i).touches;
  if (deliberate && watch_ && !watch_->empty()) {
    const Decision& d = watch_->back();
    const int who = field_[t][i].roster;
    resolveDecision(t != d.team ? "rival" : who == d.player ? "self" : "teammate", who);
  }
  // Desvio do rival não apaga a posição de impedimento; toque deliberado dele, sim.
  if (deliberate) clearOffside(0), clearOffside(1);
  // Rebote do goleiro continua o ataque; bola jogada por outro rival acaba com ele.
  if (deliberate && i != 0 && play_.doubt.team == 1 - t) play_.doubt = {};
  // Desvio de raspão no rival não apaga o passe que veio antes.
  if (deliberate || t == play_.assistTeam)
  if (play_.assistTeam != t || (play_.assistTo != i && play_.assistPlayer != i)) play_.assistTeam = play_.assistPlayer = play_.assistTo = -1;
  play_.parryTeam = play_.parryPlayer = -1;
  play_.lastTeam = t;
  play_.lastPlayer = i;
  play_.lastDeliberate = deliberate;
  play_.lastByFoot = foot;
  play_.lastTick = tick_;
  play_.barredTeam = play_.barredPlayer = -1;
}

void Match::deflect(int t, int i, Vec3 n) {
  Runner& r = field_[t][i];
  if (offsideTouch(t, i)) return;
  noteTouch(t, i, false, false);
  const double vn = dotXY(ball_.vel - r.vel, n);
  ball_.vel = ball_.vel - n * (1.4 * vn);  // o corpo absorve boa parte
  ball_.vel = ball_.vel * 0.85;
  ball_.spin = {};
  r.busyUntil = std::max(r.busyUntil, tick_ + 6);
  // Desviada para fora, a finalização acaba; desviada para dentro, segue sendo de quem chutou.
  if (play_.shotTeam >= 0 && !headingIn(1 - play_.shotTeam)) {
    if (t != play_.shotTeam) emit("shot_blocked", t, who(t, i));
    play_.shotTeam = play_.shotPlayer = -1;
  }
}

// A bola entraria no gol desta equipe se ninguém tocasse nela? Segue o voo de verdade: queda, efeito, quique e atrito.
bool Match::headingIn(int defending) const {
  if (own(defending, ball_.vel).x > -1.0) return false;
  Ball b = ball_;
  for (int k = 0; k < 100; ++k) {
    stepBall(b, cfg_.surface, kAir, 0.02);
    const Vec3 p = own(defending, b.pos);
    if (p.x < -halfL() - kBallRadius) return std::fabs(p.y) < kGoalHalf && p.z < kGoalHeight;
    if (own(defending, b.vel).x > -0.2) return false;
  }
  return false;
}

void Match::touch(int t, int i, double miss) {
  Runner& r = field_[t][i];
  if (offsideTouch(t, i)) return;
  const bool backPass = play_.lastTeam == t && play_.lastDeliberate && play_.lastByFoot;
  if (i == 0 && inOwnBox(t, r.pos) && inOwnBox(t, ball_.pos) && !backPass) return keeperTouch(t, i, miss);

  const bool own = play_.lastTeam == t && play_.lastPlayer == i;
  const bool rival = play_.lastTeam == 1 - t;
  const double pace = lengthXY(ball_.vel - r.vel), z = ball_.pos.z;
  if (!own && pace > 17) {  // só dá para pôr o corpo na frente
    r.busyUntil = tick_ + 10;
    // De corpo inteiro a bola volta; na ponta do pé ela só muda de rumo e segue, muitas vezes para escanteio.
    const Vec3 u = unitXY(ball_.vel, {dir(1 - t), 0, 0}), side{-u.y, u.x, 0};
    const double full = clamp(1.05 - 1.5 * miss, 0.15, 1.0), out = dotXY(ball_.pos - r.pos, side) >= 0 ? 1.0 : -1.0;
    return deflect(t, i, u * -full + side * (out * std::sqrt(1.0 - full * full)));
  }
  if (rival && play_.passTeam == 1 - t && pace > kCut && z < 1.1) ++stat(t, i).interceptions;  // bola morta ou pelo alto é recuperação
  noteTouch(t, i, true, z < 1.1);
  // Dificuldade do toque: velocidade, altura e quanto precisou se esticar.
  const double difficulty = clamp((own ? 0.0 : 0.02 * pace) + 0.30 * clamp(z - 0.3, 0, 1.5) + (own ? 0.10 : 0.25) * miss, 0, 1);
  actOnBall(t, i, difficulty);
}

// Amortece a bola e a deixa perto, para o lado mais livre. O erro cresce com a dificuldade.
void Match::control(int t, int i, double difficulty) {
  Runner& r = field_[t][i];
  const PlayerSpec& p = spec(t, i);
  const double tired = 1.0 + 0.35 * (1.0 - r.energy);
  const double error = (0.20 + 2.2 * difficulty) * 1.7 * (0.98 - p.dribbling) * tired * (1.0 + 0.5 * pressureOn(t, i));
  Vec3 away{};
  for (int j = 0; j < kOnPitch; ++j) {
    const Runner& o = field_[1 - t][j];
    const Vec3 d = flat(r.pos - o.pos);
    const double l = lengthXY(d);
    if (o.active && l < 4 && l > 1e-6) away = away + d * ((4 - l) / (4 * l));
  }
  const Vec3 step = keepIn(ball_.pos, r.vel * 0.7 + away * 1.6);
  // Domínio ruim escapa um ou dois metros, não sete: mesmo errado, o corpo amortece a bola.
  Vec3 slip;
  slip.x = rng_.gauss() * error;
  slip.y = rng_.gauss() * error;
  const double loose = lengthXY(slip);
  if (loose > kSlip) slip = slip * (kSlip / loose);
  ball_.vel = {step.x + slip.x, step.y + slip.y, 0};
  ball_.vel = around(r, ball_.vel);
  if (ball_.pos.z > kBallRadius + 0.05) ball_.vel.z = std::min(0.0, ball_.vel.z) * 0.2;
  ball_.spin = {};
  r.busyUntil = tick_ + 12;
}

void Match::strike(int t, int i, Vec3 velocity, Vec3 spin, double cooldown) {
  ball_.vel = velocity;
  ball_.spin = spin;
  if (ball_.pos.z < kBallRadius) ball_.pos.z = kBallRadius;
  field_[t][i].busyUntil = tick_ + static_cast<std::int64_t>(cooldown * kTickHz);
}

void Match::keeperTouch(int t, int i, double miss) {
  Runner& r = field_[t][i];
  const PlayerSpec& p = spec(t, i);
  const double pace = lengthXY(ball_.vel - r.vel);
  const Vec3 b = own(t, ball_.pos), v = own(t, ball_.vel);
  // A finalização só se resolve depois de saber para onde a bola foi.
  // Cruzamento ou toque do rival que ia entrar também foi ao gol: vale como finalização de quem mandou a bola.
  Id shooter{play_.shotTeam, play_.shotPlayer};
  const bool onTarget = (shooter.team == 1 - t || (shooter.team < 0 && play_.lastTeam == 1 - t)) && headingIn(t);
  if (onTarget && shooter.team < 0) {
    shooter = {play_.lastTeam, play_.lastPlayer};
    ++stat(shooter.team, shooter.i).shots;
  }
  const std::string where = who(t, i);
  play_.shotTeam = play_.shotPlayer = -1;
  noteTouch(t, i, true, false);
  const auto saved = [&] {
    if (!onTarget) return;
    ++stat(shooter.team, shooter.i).onTarget;
    ++stat(t, i).saves;
    emit("save", t, where + " shooter=" + std::to_string(field_[shooter.team][shooter.i].roster));
  };
  // Segura quando chega bem e a bola não vem forte demais para suas mãos.
  const double grip = 5.2 + 16.0 * p.goalkeeping - 8.0 * miss + 1.5 * rng_.gauss();
  if (pace < grip) {
    saved();
    return keeperCatches(t, i);
  }
  // Espalma: tira velocidade e joga para o lado; na ponta dos dedos só raspa.
  const double firm = clamp(1.25 - miss + 0.2 * rng_.gauss(), 0.15, 1.0);
  const double side = b.y >= own(t, r.pos).y ? 1.0 : -1.0;
  Vec3 out{v.x * (1.0 - 1.18 * firm), v.y * 0.5 + side * (3.0 + 6.0 * firm + rng_.gauss()), std::fabs(v.z) * 0.4 + 1.5 * firm};
  // Se dá para tirar da reta do gol antes da linha, desvia para fora: escanteio é melhor que rebote.
  const double room = b.x + halfL(), need = kGoalHalf + 0.7 - side * b.y;
  const double past = need > 0.1 ? std::fabs(out.y) * room / need : 1e9;
  if (firm > 0.35 && past > 2.5) out.x = -std::min(past, 0.45 * std::fabs(v.x));
  const Vec3 before = ball_.vel;
  ball_.vel = own(t, out);
  ball_.spin = {};
  // Bola que ia para fora: ele recolhe a mão em vez de empurrá-la para o próprio gol, a não ser que leia mal o lance.
  if (!onTarget && headingIn(t) && rng_.gauss() < 1.0 + 1.5 * p.goalkeeping) ball_.vel = before * 0.95;
  r.busyUntil = tick_ + 20;
  r.downUntil = std::max(r.downUntil, tick_ + 15);
  if (onTarget && headingIn(t)) {  // só raspou: continua entrando, e o gol é de quem chutou
    play_.shotTeam = shooter.team;
    play_.shotPlayer = shooter.i;
  } else {
    saved();
    if (onTarget) play_.parryTeam = shooter.team, play_.parryPlayer = shooter.i;
  }
}

// O defensor estica o pé para onde acha que a bola está. Se o pé encontra a bola, ela sai;
// se encontra só o rival, é falta; se não encontra nada, ele fica para trás.
void Match::tackle(int t, int i) {
  Runner& d = field_[t][i];
  const PlayerSpec& p = spec(t, i);
  const Id c{play_.lastTeam, play_.lastPlayer};
  Runner& a = field_[c.team][c.i];
  const PlayerSpec& ap = spec(c.team, c.i);
  const double closing = lengthXY(d.vel - a.vel);
  const double sigma = kAim * std::max(0.03, -0.04 + 0.70 * (1.0 - p.tackling) + 0.28 * (ap.strength - p.strength) - 0.13 + 0.44 * ap.dribbling * (0.6 + 0.4 * a.energy) + 0.025 * closing + 0.08 * (1.0 - d.energy));
  Vec3 foot = flat(ball_.pos) + Vec3{rng_.gauss() * sigma, rng_.gauss() * sigma, 0};
  const Vec3 lunge = foot - d.pos;
  const double reach = 1.25;
  if (lengthXY(lunge) > reach) foot = d.pos + unitXY(lunge, {1, 0, 0}) * reach;
  const double toBall = lengthXY(foot - ball_.pos);
  // Atinge o rival com o pé ou, chegando atrasado, com o corpo.
  const double toMan = std::min(lengthXY(foot - a.pos), lengthXY(d.pos - a.pos) + kBump);
  if (toBall < 0.26) {
    ++stat(t, i).tackles;
    noteTouch(t, i, true, true);
    ++stat(t, i).tacklesWon;
    const Vec3 fwd = unitXY(ball_.pos - d.pos, {dir(t), 0, 0});
    // Toque limpo mantém a bola perto; no limite, ela espirra. Quem é forte divide melhor.
    const double loose = toBall / 0.26 + 0.5 * (ap.strength - p.strength);
    const double speed = clamp(1.5 + 5.0 * loose + rng_.gauss(), 1.0, 8.0);
    ball_.vel = turnXY(fwd, 0.7 * rng_.gauss()) * speed;
    d.busyUntil = tick_ + (loose < 0.4 ? 5 : 14);
    a.busyUntil = std::max(a.busyUntil, tick_ + 22);
    return;
  }
  // De perto ele tenta de pé e se recompõe logo; na corrida, ou esticado, vai ao chão no embalo.
  const bool slide = closing > kSlide || lengthXY(lunge) > kStretched;
  d.busyUntil = tick_ + (slide ? 40 : kStumble);
  if (slide) d.downUntil = tick_ + 28;
  d.vel = d.vel * (slide ? 0.8 : 0.5);
  if (toMan >= kFoulReach) ++stat(t, i).tackles;  // com falta não conta como desarme tentado
  const double severity = closing * 0.10 + toBall * 0.5 + 0.12 * rng_.gauss();
  if (toMan > kFoulReach + 0.25) return;
  // O árbitro vê o lance uma vez, de longe: erra por centímetros o contato e o lugar, e por pouco a força.
  const double contact = toMan + 0.04 * rng_.gauss();
  const double force = severity + 0.10 * rng_.gauss();
  const double dx = 0.35 * rng_.gauss();
  const double dy = 0.35 * rng_.gauss();
  judge(t, i, c, {contact, force, inField(a.pos + Vec3{dx, dy, 0})}, {toMan, severity, inField(a.pos)});
}

void Match::keeperCatches(int t, int i) {
  play_.phase = Phase::KeeperHolds;
  play_.doubt = {};
  play_.team = t;
  play_.taker = i;
  play_.readyTick = tick_ + 4 * kTickHz;
  ball_.vel = ball_.spin = {};
}

}  // namespace wfe
