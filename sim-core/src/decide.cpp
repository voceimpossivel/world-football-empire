// Quem está com a bola: lista passes, finalizações, conduções e o chutão, estima o valor de
// cada um com o que consegue perceber e executa o melhor. Nenhuma estimativa daqui decide o
// desfecho: ele sai do voo da bola e de quem chega nela.
#include <algorithm>
#include <cmath>

#include "wfe/match.hpp"

namespace wfe {

constexpr double kBackSeen = 1.0, kBackError = 1.0;  // finalizar de costas: quanto tira do valor e soma ao erro
constexpr double kMarked = 0.8;  // parte do valor que o marcador colado tira
constexpr double kShort = 0.8;  // com rival perto o toque encurta
constexpr double kPushOn = 1.3, kPushOff = 0.4;  // m/s que o toque de condução dá a mais que a corrida
constexpr double kWeakFoot = 0.35;  // quanto o erro cresce com o pé ruim, na pressa toda
constexpr double kDare = 0.065;  // em gols: driblar com risco só compensa quando leva a algum lugar; quem dribla bem arrisca mais
constexpr double kThrough = 0.003;  // em gols: passe para trás com a bola à frente do corpo pede um toque para arrumá-la antes
constexpr double kLob = 0.008, kLobFar = 32.0;  // em gols: levantar uma bola curta é difícil para quem passa e para quem domina
constexpr double kNextTouch = 0.7;  // s
constexpr double kLinger = 0.015;  // em gols, por toque de condução na própria área
constexpr double kCarryCost = -0.018, kTurnCost = 0.030;  // em gols: com espaço ele fica com a bola e avança, sem virar de um lado para outro
constexpr double kScramble = 0.01;  // em gols: o que vale a bola disputada na área em um escanteio
constexpr double kHeader = 0.7;    // o que uma cabeçada vale perto do mesmo chute com o pé
constexpr double kFree = 0.0;  // s de vantagem que ele dá ao companheiro sobre o marcador
constexpr double kLongShot = 0.016;  // em gols: quanto o chute livre de longe, mesmo errado, dói menos que perder a bola
constexpr double kWary = 0.18;  // s de folga a mais que ele quer no passe: o rival estica a perna
constexpr double kMomentum = 0.6;
constexpr double kFirst = 0.040;  // em gols: passar de primeira, sem ajeitar, só quando compensa mesmo
constexpr double kRush = 0.020;    // em gols: o mesmo para o chute de primeira, para ele não trocar o passe apressado por chute apressado
constexpr double kBend = 1.7;  // quanto a estimativa do passe é corrigida para perto do que acontece


constexpr double kLoss = 0.03;  // perder a bola custa mais do que a posição diz: o time está aberto

struct Match::Option {
  enum Kind { Pass, Loft, Shot, Carry, Clear } kind{Clear};
  double value{-1e9};
  Vec3 target{};   // absoluto
  double speed{0};
  int receiver{-1};
  double ok{0}, win{0}, lose{0};
};

namespace { constexpr const char* kKindName[] = {"pass", "loft", "shot", "carry", "clear"}; }

bool Match::inOwnBox(int team, Vec3 p) const {
  const Vec3 q = own(team, p);
  return q.x >= -halfL() - 0.5 && q.x < -halfL() + kBoxDepth && std::fabs(q.y) < kBoxHalf;
}

double Match::topSpeed(int t, int i) const { return spec(t, i).maxSpeed * (0.72 + 0.28 * field_[t][i].energy) * (field_[t][i].hurt ? 0.45 : 1.0); }

Match::Pace Match::paceOf(int t, int i) const {
  const Runner& r = field_[t][i];
  if (!r.active) return {};
  const double a = spec(t, i).accel, top = topSpeed(t, i);
  const double wait = std::max(0.0, static_cast<double>(r.downUntil - tick_) * kDt);
  // O embalo atual já conta: onde estaria em 0,3 s sem mudar nada.
  return {true, r.pos + r.vel * 0.3, a, top, top * top / (2 * a), wait + 0.12, top / (2 * a)};
}

double Match::timeTo(const Pace& r, Vec3 p) {
  if (!r.active) return 1e9;
  const double d = std::max(0.0, lengthXY(p - r.from) - 0.7);
  return r.wait + (d < r.ramp ? std::sqrt(2 * d / r.accel) : d / r.top + r.tail);
}

// Para onde o corpo aponta: quem corre, para onde corre; quem espera a bola, para ela.
double Match::turnedAway(int t, int i, Vec3 to) const {
  const Runner& r = field_[t][i];
  const Vec3 face = flat(r.vel - ball_.vel * 0.25);
  if (lengthXY(face) < 0.5) return 0;
  return clamp((0.5 - dotXY(unitXY(face, {}), unitXY(to - r.pos, {}))) / 1.5, 0, 1);
}

double Match::pressureOn(int t, int i) const {
  double free = 1.0;
  for (int j = 0; j < kOnPitch; ++j) {
    const Runner& o = field_[1 - t][j];
    if (!o.active || tick_ < o.downUntil) continue;
    const double d = lengthXY(o.pos + o.vel * 0.2 - field_[t][i].pos);
    if (d < 4.0) free *= 1.0 - 0.75 * (1.0 - d / 4.0);
  }
  return clamp((1.0 - free) * 1.4 * (1.31 - spec(t, i).strength), 0, 1);  // o forte protege a bola com o corpo
}

double Match::offsideLine(int team) const {
  double first = -1e9, second = -1e9;
  for (const Runner& r : field_[1 - team]) {
    if (!r.active) continue;
    const double x = own(team, r.pos).x;
    if (x > first) second = first, first = x;
    else if (x > second) second = x;
  }
  return std::max({second, own(team, ball_.pos).x, 0.0});
}

// Chance de gol que um jogador comum atribui a uma finalização desmarcada de p.
double Match::chance(Vec3 p) const {
  const double dx = halfL() - p.x, d = std::sqrt(dx * dx + p.y * p.y);
  if (dx < 0.5) return 0;
  const double q = (d / 8.5) * (d / 8.5);
  return 0.62 / (1.0 + q + 0.25 * q * q) * (0.25 + 0.75 * dx / d);
}

// Valor de ter a bola em p, em gols: medido nas próprias partidas do motor, pela diferença entre as
// chances criadas e cedidas nos 20 s seguintes. Perto do próprio gol, ter a bola ainda é perigoso.
double Match::worth(Vec3 p) const {
  const double u = clamp(p.x / halfL(), -1, 1);
  return u < 0 ? 0.015 * u : 0.065 * u * u + 0.33 * chance(p);
}

double Match::groundSpeed(double dist, double arrival) const {
  // Inverte o rolamento v dv/ds = -(a + k v^2).
  const double a = cfg_.surface.rollDecel, k = kAir.drag;
  return std::sqrt((arrival * arrival + a / k) * expApprox(2 * k * dist) - a / k);
}

Vec3 Match::loftVelocity(Vec3 from, Vec3 to, double tan) const {
  const Vec3 d = flat(to - from), u = unitXY(d, {1, 0, 0});
  const double dist = lengthXY(d), c = 1.0 / std::sqrt(1.0 + tan * tan);
  double v = std::sqrt(kGravity * dist / (2.0 * tan * c * c));
  // O arrasto encurta o voo: simula e corrige.
  for (int n = 0; n < 4; ++n) {
    Ball b;
    b.pos = {0, 0, std::max(from.z, kBallRadius)};
    b.vel = {v * c, 0, v * c * tan};
    for (int k = 0; k < 250; ++k)
      if (stepBall(b, cfg_.surface, kAir, 0.02)) break;
    if (b.pos.x < 0.1) break;
    v = std::min(34.0, v * std::sqrt(dist / b.pos.x));
  }
  return {u.x * v * c, u.y * v * c, v * c * tan};
}

// Quanto o passador acredita que o passe chega: compara, ao longo do caminho, o tempo da bola
// com o de cada rival, e no destino, o do companheiro com o deles.
double Match::passSafety(int t, int i, int j, Vec3 to, double v0, bool lofted, double difficulty) const {
  const Vec3 from = flat(ball_.pos), d = to - from;
  const double dist = lengthXY(d);
  const double flight = lofted ? 0.35 + dist / 19.0 : 0;
  double margin = 1e9;
  const double k = kAir.drag, decel = cfg_.surface.rollDecel;
  double v = v0, time = 0, s = 0;
  const double ds = std::max(1.5, dist / 9);
  std::array<Pace, kOnPitch> rivals;
  for (int o = 0; o < kOnPitch; ++o) rivals[o] = paceOf(1 - t, o);
  if (!lofted) {
    while (s < dist) {
      const double step = std::min(ds, dist - s);
      s += step;
      time += step / std::max(v, 1.0);
      v = std::sqrt(std::max(1.0, v * v - 2 * step * (decel + k * v * v)));
      const Vec3 p = from + d * (s / dist);
      for (int o = 0; o < kOnPitch; ++o) {
        const Runner& r = field_[1 - t][o];
        if (!r.active) continue;
        const Vec3 gap = p - r.pos;
        if (dotXY(gap, gap) > 144) continue;
        margin = std::min(margin, timeTo(rivals[o], p) - time);
      }
    }
  } else {
    time = flight;
    // Marcador colado na frente bloqueia a bola antes de ela subir.
    const Vec3 u = d * (1.0 / std::max(dist, 1.0));
    for (const Runner& r : field_[1 - t]) {
      const Vec3 rel = flat(r.pos + r.vel * 0.1 - from);
      const double along = dotXY(rel, u);
      if (!r.active || along < 0 || along > 3.5) continue;
      margin = std::min(margin, lengthXY(rel - u * along) - 0.9);
    }
  }
  const double mine = timeTo(t, j, to);
  double theirs = 1e9;
  for (int o = 0; o < kOnPitch; ++o) theirs = std::min(theirs, timeTo(rivals[o], to));
  const double arrive = std::max(mine, time);
  margin = std::min(margin, theirs - arrive + (lofted ? -0.05 : kFree));
  if (mine > time + 1.2) margin = std::min(margin, 0.5 - (mine - time - 1.2));  // corre demais e a bola vai embora
  const PlayerSpec& p = spec(t, i);
  const double skill = 0.985 - (0.14 + 0.0055 * dist) * (1.0 - p.passing) - 2.4 * difficulty * (1.05 - p.passing) - (lofted ? 0.22 : 0.0);
  // A conta crua é pessimista: o companheiro vai à bola e o rival nem sempre chega a tempo.
  return 1.0 - std::pow(1.0 - clamp(0.45 + 0.75 * (margin - kWary), 0.03, 1.0) * clamp(skill, 0.1, 1.0), kBend);
}

Match::Option Match::bestOption(int t, int i, double difficulty, bool restart, Restart kind) {
  const PlayerSpec& p = spec(t, i);
  const Vec3 at = own(t, ball_.pos);
  const double pressure = restart ? 0.0 : pressureOn(t, i);
  const double blur = 0.0045 * (1.36 - p.composure) * (1.0 + pressure);  // erro de avaliação
  Option best;
  if (watch_) {
    Decision d;
    d.tick = tick_, d.team = t, d.player = field_[t][i].roster;
    d.restart = restart ? (play_.phase == Phase::KeeperHolds ? 7 : static_cast<int>(kind)) : -1;
    d.ball = ball_.pos, d.pressure = pressure, d.difficulty = difficulty;
    watch_->push_back(std::move(d));
  }
  const auto offer = [&](Option o) {
    const double merit = o.value;
    o.value += rng_.gauss() * blur;
    const bool leads = o.value > best.value;
    if (leads) best = o;
    if (watch_) {
      Decision& d = watch_->back();
      if (leads) d.chosen = static_cast<int>(d.options.size());
      d.options.push_back({kKindName[o.kind], o.target, o.receiver < 0 ? -1 : field_[t][o.receiver].roster, o.ok, o.win, o.lose, merit, o.value - merit});
    }
  };
  const auto lost = [&](Vec3 where) { return -worth({-where.x, -where.y, 0}) - kLoss; };
  const bool hands = kind == Restart::ThrowIn && restart;
  const bool keeperHands = play_.phase == Phase::KeeperHolds;

  // Passes: no pé e no espaço, por baixo e pelo alto.
  const bool canOffside = !restart || kind == Restart::IndirectFreeKick || kind == Restart::DirectFreeKick || kind == Restart::KickOff;
  const double line = offsideLine(t);
  for (int j = 0; j < kOnPitch; ++j) {
    const Runner& m = field_[t][j];
    if (j == i || !m.active || (kind == Restart::Penalty && restart)) continue;
    if (j == 0 && at.x > 0) continue;
    const Vec3 mp = own(t, m.pos), mv = own(t, m.vel);
    if (canOffside && mp.x > at.x && mp.x > line + 1.6 + 2.6 * rng_.gauss() * (1.3 - p.composure)) {
      if (watch_) watch_->back().offside.push_back(m.roster);
      continue;
    }
    const double dist0 = lengthXY(mp - at);
    if (dist0 < 3 || dist0 > (hands ? 22 : 62)) continue;
    const double lead = 0.25 + dist0 / 26.0;
    const Vec3 feet = mp + mv * lead;
    const double run = 5.0 + 0.22 * dist0;
    const std::array<Vec3, 3> spots{feet, feet + unitXY(Vec3{halfL() - mp.x, -mp.y * 0.5, 0}, {1, 0, 0}) * run, feet + unitXY(Vec3{4.0, mp.y > 0 ? -3.0 : 3.0, 0}, {1, 0, 0}) * 4.0};
    for (std::size_t s = 0; s < spots.size(); ++s) {
      if (j == 0 && s > 0) break;
      Vec3 to = spots[s];
      to.z = 0;
      if (std::fabs(to.y) > halfW() - 1.0 || std::fabs(to.x) > halfL() - 1.0) continue;
      if (j == 0 && std::fabs(to.y) < kGoalHalf + 1 && to.x < -halfL() + 4) continue;  // nunca na direção do próprio gol
      const Vec3 abs = own(t, to);
      const double dist = lengthXY(to - at);
      if (dist < 2.5) continue;
      // O mesmo lugar vale menos com um marcador em cima: o livre na entrada da área supera o centroavante cercado.
      double near = 4.0;
      for (const Runner& d : field_[1 - t])
        if (d.active) near = std::min(near, lengthXY(own(t, d.pos + d.vel * 0.3) - to));
      const double open = worth(to), gain = open > 0 ? open * (1.0 - kMarked * (1.0 - near / 4.0)) : open;
      // Passe errado costuma morrer no caminho: conta o pior ponto dele.
      const Vec3 way = to - flat(at);
      const double loss = std::min({lost(to), lost(flat(at) + way * 0.35), lost(flat(at) + way * 0.7)});
      const Vec3 body = own(t, field_[t][i].pos) - flat(at), u = unitXY(way, {1, 0, 0});
      const bool through = !restart && at.z < 1.0 && dotXY(body, u) > 0 && std::fabs(body.x * u.y - body.y * u.x) < 0.25;
      const double turnFirst = (through ? kThrough : 0.0) + (!restart && difficulty > 0.12 ? kFirst : 0.0);
      if (!hands && !keeperHands && dist < 45) {
        const double v0 = std::min(24.0, groundSpeed(dist, s == 1 ? 4.0 : 6.5));
        const double ok = passSafety(t, i, j, abs, v0, false, difficulty);
        offer({Option::Pass, ok * gain + (1 - ok) * loss - turnFirst, abs, v0, j, ok, gain - turnFirst, loss - turnFirst});
      }
      // Quanto mais longe, mais o lançamento desvia: ele mira com folga da linha.
      const double spare = 1.0 + 0.18 * dist;
      if ((dist > 14 || hands || keeperHands) && std::fabs(to.y) < halfW() - spare && to.x < halfL() - spare) {
        const double ok = passSafety(t, i, j, abs, 0, true, difficulty);
        // Pelo alto o companheiro recebe pior, e na área costuma sobrar a cabeçada.
        const double received = gain > 0.12 ? 0.6 * gain : 0.9 * gain;
        // No escanteio, a bola disputada na área ainda sobra para alguém; o toque curto não.
        const double scramble = kind == Restart::Corner && restart && to.x > halfL() - 13.0 && std::fabs(to.y) < 10.0 ? kScramble : 0.0;
        const double lob = restart || to.x > halfL() - 17.0 ? 0.0 : kLob * clamp((kLobFar - dist) / 10.0, 0, 1);
        offer({Option::Loft, ok * received + (1 - ok) * loss + scramble - turnFirst - lob, abs, 0, j, ok, received + scramble - turnFirst - lob, loss + scramble - turnFirst - lob});
      }
    }
  }

  // Finalização.
  const bool mayShoot = !restart || kind == Restart::DirectFreeKick || kind == Restart::Penalty;
  const double toGoal = lengthXY(Vec3{halfL() - at.x, at.y, 0});
  if (mayShoot && toGoal < 34 && at.x < halfL() - 0.3) {
    const Runner& keeper = field_[1 - t][0];
    const Vec3 k = own(t, keeper.pos);
    for (double side : {-1.0, 1.0}) {
      const Vec3 aim{halfL(), side * (kGoalHalf - 0.5 - 1.6 * (1 - p.finishing)), 0};
      const Vec3 path = aim - flat(at);
      const double len = lengthXY(path);
      double clear = 1.0;
      for (int o = 1; o < kOnPitch; ++o) {
        const Runner& d = field_[1 - t][o];
        if (!d.active) continue;
        const Vec3 rel = own(t, d.pos) - flat(at);
        const double along = dotXY(rel, path) / len;
        if (along < 0.3 || along > len) continue;
        const double off = std::fabs(rel.x * path.y - rel.y * path.x) / len;
        if (off < 1.2) clear *= 0.82 + 0.18 * off / 1.2;
      }
      // O lado aberto vale mais.
      const Vec3 kr = k - flat(at);
      const double cover = std::fabs(kr.x * path.y - kr.y * path.x) / len;
      const double openSide = keeper.active ? clamp(0.45 + 0.25 * cover, 0.45, 1.6) : 2.0;
      const double base = kind == Restart::Penalty && restart ? 1.0 : chance(at);
      const double back = restart || ball_.pos.z > 1.1 ? 0.0 : turnedAway(t, i, own(t, aim));
      const double good = (1.0 - kBackSeen * back) * base * clear * openSide * (0.55 + 0.75 * p.finishing) * (1.0 - 0.35 * pressure) * (1.0 - 0.45 * difficulty) * (ball_.pos.z > 1.1 ? kHeader : 1.0);
      // Um chute de longe errado para longe do próprio gol: sai em tiro de meta, escanteio ou rebote, e o time já está arrumado.
      const double miss = kLoss - (toGoal > 17.0 && toGoal < 28.0 && !restart ? kLongShot * (1.0 - pressure) * clear : 0.0);
      const double rush = !restart && difficulty > 0.12 ? kRush : 0.0;
      offer({Option::Shot, good - (1 - good) * miss - rush, own(t, aim), 0, -1, good, 1 - rush, -miss - rush});
    }
  }
  if (restart) return best;

  // Condução: oito direções, com o risco de alguém chegar antes.
  const double grip = clamp(1.0 - 0.45 * difficulty * (1.4 - p.dribbling), 0.2, 1.0);
  constexpr double kHalfRoot = 0.70710678118654752;
  constexpr Vec3 kWays[8] = {{1, 0, 0}, {kHalfRoot, kHalfRoot, 0}, {kHalfRoot, -kHalfRoot, 0}, {0, 1, 0}, {0, -1, 0}, {-kHalfRoot, kHalfRoot, 0}, {-kHalfRoot, -kHalfRoot, 0}, {-1, 0, 0}};
  const Vec3 ahead = unitXY(Vec3{halfL() - at.x, -at.y * (at.x > halfL() - 30 ? 1.0 : 0.3), 0}, {1, 0, 0});
  const Vec3 running = own(t, field_[t][i].vel);
  // Cada toque a mais perto do próprio gol dá tempo ao rival: um só parece seguro, vários seguidos acabam em roubo.
  const double linger = i == 0 ? 0.0 : kLinger * clamp((-at.x - 24.0) / 12.0, 0, 1);
  for (const Vec3& w : kWays) {
    const Vec3 way{ahead.x * w.x - ahead.y * w.y, ahead.x * w.y + ahead.y * w.x, 0};
    const Vec3 to = flat(at) + way * 5.0;
    if (std::fabs(to.y) > halfW() - 1 || std::fabs(to.x) > halfL() - 1) continue;
    if (to.x < -halfL() + 6 && std::fabs(to.y) < 9) continue;  // não conduz para o próprio gol
    double safe = 1.0;
    for (int o = 0; o < kOnPitch; ++o) {
      const Runner& d = field_[1 - t][o];
      if (!d.active || tick_ < d.downUntil) continue;
      // Onde o rival está agora e onde estará no próximo toque: quem vem embalado chega antes do que parece.
      double danger = 0;
      for (const double later : {0.3, kNextTouch}) {
        const Vec3 rel = own(t, d.pos + d.vel * later) - flat(at);
        const double along = clamp(dotXY(rel, way), 0, 5), off = lengthXY(rel - way * along);
        danger = std::max(danger, clamp(1.0 - off / (2.6 + 0.12 * along), 0, 1));
      }
      // Passar por um marcador depende do drible de um e do desarme do outro.
      safe *= 1.0 - danger * clamp(0.62 + 0.35 * (spec(1 - t, o).tackling - p.dribbling), 0.15, 0.95);
    }
    safe *= grip * 0.985 * (1.0 - 0.22 * pressure);
    // Mudar de rumo custa tempo e deixa a bola para trás; seguir a corrida, não.
    const double turn = lengthXY(running) > 1.0 ? 1.0 - dotXY(unitXY(running, {}), way) : 0.5;
    const double cost = kCarryCost + kTurnCost * turn + linger + kDare * (2.2 - 2.0 * p.dribbling) * (1.0 - safe), win = worth(to) - cost, lose = std::min(lost(at), lost(to)) - cost;
    offer({Option::Carry, safe * win + (1 - safe) * lose, own(t, to), 0, -1, safe, win, lose});
  }

  // Chutão: só no próprio campo e em apuro. Garante pouco, afasta o perigo.
  if (at.x < -20 && (pressure > 0.6 || difficulty > 0.4)) {
    const double far = std::min(halfL() - 5, at.x + 38);
    const Vec3 to{far, at.y + (at.y > 0 ? 3.0 : -3.0), 0};
    const Vec3 safeTo{to.x, clamp(to.y, -halfW(), halfW()), 0};
    offer({Option::Clear, 0.22 * worth(safeTo) + 0.78 * lost(safeTo) - 0.004, own(t, safeTo), 0, -1, 0, worth(safeTo), lost(safeTo)});
  }
  return best;
}

// O que aconteceu com a última decisão. Só a primeira consequência conta.
void Match::resolveDecision(const char* outcome, int player) {
  if (!watch_ || watch_->empty()) return;
  Decision& d = watch_->back();
  if (*d.outcome || !*d.done) return;  // já resolvida, ou ainda por executar
  d.outcome = outcome, d.outcomeTick = tick_, d.outcomePlayer = player;
}

void Match::actOnBall(int t, int i, double difficulty) {
  const Option o = bestOption(t, i, difficulty, false, Restart::KickOff);
  // Bola difícil de primeira só compensa para passar, finalizar ou afastar.
  execute(t, i, o, difficulty);
}

// Perto da linha o toque é mais curto: a bola não pode sair antes de ele a alcançar de novo. O erro do toque vem depois.
Vec3 Match::keepIn(Vec3 from, Vec3 vel) const {
  const auto soft = [](double x, double v, double half) {
    const double limit = std::max(0.0, half - 0.4 - std::fabs(x)) / 1.6;
    return x * v > 0 && std::fabs(v) > limit ? (v > 0 ? limit : -limit) : v;
  };
  return {soft(from.x, vel.x, halfL()), soft(from.y, vel.y, halfW()), vel.z};
}

void Match::execute(int t, int i, const Option& o, double difficulty) {
  if (watch_) watch_->back().done = o.kind == Option::Carry && difficulty > 0.12 ? "control" : kKindName[o.kind];
  Runner& r = field_[t][i];
  const PlayerSpec& p = spec(t, i);
  const double pressure = play_.phase == Phase::Play ? pressureOn(t, i) : 0.0;
  // Situação ruim multiplica o erro técnico.
  const double strain = (1.0 + 2.2 * pressure * (1.32 - p.composure)) * (1.0 + 4.0 * difficulty) * (1.0 + 0.3 * (1.0 - r.energy)) *
                        (1.0 + 0.04 * lengthXY(r.vel));
  const Vec3 from = ball_.pos;
  const Vec3 d = flat(o.target - from);
  const double dist = lengthXY(d);

  // Com a bola parada ou com tempo ele ajeita para o pé bom. Com pressa, e a bola do outro lado do corpo, bate com o ruim.
  double weak = 0;
  if (p.foot != 0 && play_.phase == Phase::Play && from.z < 1.1) {
    const Vec3 head = lengthXY(r.vel) > 0.5 ? unitXY(r.vel, {dir(t), 0, 0}) : unitXY(d, {dir(t), 0, 0});
    const double side = head.x * (from.y - r.pos.y) - head.y * (from.x - r.pos.x);  // positivo: bola à esquerda
    if (side * p.foot > 0.05) weak = clamp(pressure + 3.0 * difficulty, 0.0, 1.0);
  }
  const double clumsy = 1.0 + kWeakFoot * weak;

  if (o.kind == Option::Carry) {
    if (difficulty > 0.12) return control(t, i, difficulty);  // primeiro domina, depois conduz
    const Vec3 way = unitXY(d, {dir(t), 0, 0});
    const double top = topSpeed(t, i) * (0.72 + 0.16 * p.dribbling);
    const double now = std::max(0.0, dotXY(r.vel, way));
    const double pace = std::min(top, now + kPushOn * (1.0 - kShort * pressure)) + kPushOff;
    const double err = (0.06 + 0.16 * (1 - p.dribbling)) * strain;
    // Um sorteio por comando: a ordem entre operandos de uma mesma conta varia de compilador para compilador.
    const double aside = rng_.gauss() * err;
    const double push = 1.0 + 0.5 * err * rng_.gauss();
    // Ele não vira na hora: a bola leva parte do embalo que ele ainda tem, e os dois seguem juntos.
    ball_.vel = keepIn(from, way * pace + (r.vel - way * dotXY(r.vel, way)) * kMomentum);
    ball_.vel = turnXY(ball_.vel, aside) * push;
    // Traz a bola para a frente do pé, e não para o meio do corpo.
    ball_.vel = around(r, ball_.vel + flat(r.pos + way * 0.30 - ball_.pos) * 0.8);
    ball_.spin = {};
    r.busyUntil = tick_ + 19;
    return;
  }

  if (o.kind == Option::Shot) {
    const bool head = from.z > 1.1;
    double power = head ? 13.0 + 5.0 * p.strength : 20.0 + 5.0 * p.finishing + 2.0 * p.strength + 1.2 * rng_.gauss();
    if (!head && dist < 12) power *= 0.88;
    // Pênalti: bola parada, sem pressa e sem marcação. O erro é bem menor que o de uma finalização em jogo.
    const bool penalty = play_.phase == Phase::Restart && play_.restart == Restart::Penalty;
    const double sigma = penalty ? 0.005 + 0.05 * (1.0 - p.finishing) + 0.04 * (1.0 - p.composure) : (head ? 0.10 : 0.027) + (head ? 0.14 : 0.124) * (1.0 - p.finishing);
    const double back = 1.0 + (head || play_.phase == Phase::Restart ? 0.0 : kBackError * turnedAway(t, i, from + d));
    const Vec3 u = turnXY(unitXY(d, {dir(t), 0, 0}), rng_.gauss() * sigma * back * clumsy * std::min(strain, 4.0));
    const double time = dist / (power * 0.93);
    const double aimZ = 0.5 + 1.1 * rng_.unit();
    const double up = (aimZ - from.z + 0.5 * kGravity * time * time) / time + rng_.gauss() * sigma * back * clumsy * 0.8 * std::min(strain, 4.0) * power;
    emit("shot", t, who(t, i) + (head ? " head=1" : ""));
    ++stat(t, i).shots;
    markOffside(t, i);
    play_.shotTeam = t;
    play_.shotPlayer = i;
    play_.shotTick = tick_;
    play_.shotRead = rng_.gauss() * (0.05 + 1.0 * (1.0 - spec(1 - t, 0).goalkeeping));
    // Cai antes de ver, e só sai da linha depois do toque.
    if (penalty) play_.shotRead = rng_.gauss() * 5.0, play_.shotTick += 7;
    strike(t, i, {u.x * power, u.y * power, clamp(up, 0.0, power)}, {0, 0, rng_.gauss() * 12}, 0.6);
    return;
  }

  if (o.kind == Option::Clear) {
    const Vec3 me = own(t, from);
    const Vec3 dd = me.x < -halfL() + 11.0 && strain > 1.1 ? own(t, Vec3{-0.35, me.y >= 0 ? 1.0 : -1.0, 0}) : d;
    Vec3 v = loftVelocity(from, from + unitXY(dd, {dir(t), 0, 0}) * std::min(dist, from.z > 1.1 ? 18.0 : 45.0), 0.75);
    markOffside(t, i);
    const double aside = rng_.gauss() * 0.16 * strain * clumsy;
    const double push = 1.0 + 0.10 * rng_.gauss();
    strike(t, i, turnXY(v, aside) * push, {}, 0.5);
    return;
  }

  // Passes.
  const double far = o.kind == Option::Loft ? 2.0 : 1.0;  // lançar é bem menos preciso que tocar rasteiro
  const double turn = (0.003 + 0.034 * (1 - p.passing)) * strain * far * clumsy;
  const double weight = (0.007 + 0.065 * (1 - p.passing)) * strain * far * clumsy;
  Vec3 v;
  if (o.kind == Option::Pass) {
    v = unitXY(d, {dir(t), 0, 0}) * o.speed;
    if (from.z > 0.5) v.z = 0.5;
  } else {
    v = loftVelocity(from, o.target, dist < 25 ? 0.55 : 0.62);
  }
  markOffside(t, i);
  ++stat(t, i).passes;
  play_.passTeam = t;
  play_.passPlayer = i;
  const double aside = rng_.gauss() * turn;
  const double push = 1.0 + weight * rng_.gauss() * (o.kind == Option::Loft ? 0.6 : 1.0);
  v = turnXY(v, aside) * push;
  strike(t, i, v, o.kind == Option::Loft ? Vec3{0, 0, rng_.gauss() * 6} : Vec3{}, 0.5);
}

void Match::takeRestart() {
  const int t = play_.team, i = play_.taker;
  const bool hands = play_.phase == Phase::KeeperHolds;
  const Restart kind = hands ? Restart::GoalKick : play_.restart;
  Option o = bestOption(t, i, 0, true, kind);
  if (o.kind == Option::Clear) {  // ninguém ao alcance: joga para a frente
    o.target = own(t, own(t, ball_.pos) + Vec3{kind == Restart::ThrowIn ? 12.0 : 40.0, 0, 0});
    o.target.y = clamp(o.target.y, -halfW() + 4, halfW() - 4);
    o.target.x = clamp(o.target.x, -halfL() + 4, halfL() - 4);
    o.kind = Option::Loft;
  }
  if (kind == Restart::ThrowIn) ball_.pos.z = 1.9;
  if (hands) ball_.pos.z = 0.6;
  noteTouch(t, i, true, kind != Restart::ThrowIn && !hands);
  execute(t, i, o, 0);
  play_.barredTeam = t;
  play_.barredPlayer = i;
  play_.phase = Phase::Play;
  // Lateral, tiro de meta e escanteio não têm impedimento.
  if (kind == Restart::ThrowIn || kind == Restart::GoalKick || kind == Restart::Corner) clearOffside(t);
}

}  // namespace wfe
