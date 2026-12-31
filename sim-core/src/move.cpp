// Quem está sem a bola: antecipar, apoiar, marcar, pressionar; o goleiro; e o corpo em movimento.
#include <algorithm>
#include <cmath>

#include "wfe/match.hpp"

namespace wfe {
namespace {

struct Slot { double x, y; };  // x: 0 próprio gol .. 1 gol rival; y: -0.5 .. 0.5
// A ordem é sempre goleiro, lateral-direito, dois zagueiros, lateral-esquerdo, ponta-direita, dois meias, ponta-esquerda, dois atacantes.
// No 4-3-3 o primeiro atacante joga de meia; no 3-5-2 o lateral-esquerdo fecha a zaga e o ponta-direita vai por dentro.
constexpr Slot kFormations[3][kOnPitch] = {
    {{.04, 0}, {.22, -.36}, {.18, -.13}, {.18, .13}, {.22, .36}, {.45, -.36}, {.42, -.12}, {.42, .12}, {.45, .36}, {.68, -.12}, {.68, .12}},
    {{.04, 0}, {.22, -.36}, {.18, -.13}, {.18, .13}, {.22, .36}, {.60, -.36}, {.38, 0}, {.48, .20}, {.60, .36}, {.48, -.20}, {.68, 0}},
    {{.04, 0}, {.45, -.42}, {.19, -.30}, {.16, 0}, {.19, .30}, {.40, -.16}, {.38, 0}, {.40, .16}, {.45, .42}, {.68, -.12}, {.68, .12}},
};
constexpr double kReach = 2.2;  // altura que um jogador de linha ainda disputa
constexpr double kBoards = 5.0;     // m, da linha às placas
constexpr double kAhead = 25.0;
constexpr double kRunFrom = 0.0, kRunShare = 1.0, kSupport = 1.0;  // m além do meio, e quanto da corrida à área ele faz
constexpr double kOverlap = 0.8, kBehind = 9.0;  // quanto da subida o lateral faz, e a que distância da bola fica (m)
constexpr double kTight = 0.4;      // esforço a mais de quem marca perto do próprio gol
constexpr double kDropLine = -10.0;    // m, no referencial da equipe
constexpr double kBehindBall = 0.15;  // m
constexpr double kOwnBall = 0.8;     // s
constexpr double kReflex = 12;       // tiques
constexpr double kCharge = 4.0;       // m/s com que chega à bola quem vai cortá-la
constexpr double kEarly = 0.05;      // s de sobra a partir dos quais ele espera
constexpr double kTempt = -0.14;       // m: quanto a bola precisa estar longe do pé para ele dar o bote
constexpr double kHold = -0.1, kHoldReach = 1.5;  // quem ficou para trás segura o rival: quanto precisa valer a pena, e a que distância alcança (m)
constexpr double kLunge = 9.0;       // m: até onde quem não persegue a bola sai da posição para cortá-la
constexpr double kLineError = 3.8;  // m
constexpr double kReadMin = 4, kReadSpan = 50;  // tiques até ler o passe do rival
constexpr double kBackLine = 0.18, kDepth = 0.52;

}  // namespace

// Posição de referência no bloco, no referencial da equipe. O bloco acompanha a bola.
Vec3 Match::anchor(int team, int slot, bool attacking) const {
  const Tactics& t = tactics_[team];
  const Slot s = kFormations[static_cast<int>(t.formation)][slot];
  const double u = halfL() / 52.5;
  if (slot == 0) return {-halfL() + 4 * u, 0, 0};
  const Vec3 b = own(team, ball_.pos);
  const double push = (t.line - 50) * 0.16 * u;
  // Goleiro rival com a bola na mão ou tiro de meta: a linha recua antes do chutão, em vez de esperar no meio-campo.
  const bool longBall = !attacking && play_.team == 1 - team && (play_.phase == Phase::KeeperHolds || (play_.phase == Phase::Restart && play_.restart == Restart::GoalKick));
  const double back = attacking ? clamp(0.72 * b.x - 17 * u + push, -halfL() + 11 * u, 9 * u + push)
                                : clamp(0.72 * b.x - 23 * u + push, -halfL() + 7 * u, (longBall ? kDropLine : 3.0) * u + push);
  const double depth = (attacking ? 45 : 34) * u;
  const double x = back + (s.x - kBackLine) / kDepth * depth;
  const double y = s.y * cfg_.pitchWidth * (attacking ? 1.0 : 0.66) * (0.7 + 0.006 * t.width) + b.y * (attacking ? 0.12 : 0.36);
  return {clamp(x, -halfL() + 3, halfL() - 3), clamp(y, -halfW() + 1.5, halfW() - 1.5), 0};
}

void Match::order(int t, int i, Vec3 target, double effort, double arrive) {
  Runner& r = field_[t][i];
  // Passe do rival: até ler para onde a bola foi, segue no que estava fazendo. Quem lê o jogo sai antes.
  if (i != 0 && play_.phase == Phase::Play && play_.passTeam == 1 - t && static_cast<double>(tick_ - play_.lastTick) < kReadMin + kReadSpan * (1.0 - spec(t, i).positioning)) return;
  r.target = {clamp(target.x, -halfL() - 2, halfL() + 2), clamp(target.y, -halfW() - 2, halfW() + 2), 0};
  r.effort = clamp(effort, 0, 1);
  r.arrive = std::max(0.0, arrive);
}

void Match::predictBall() {
  future_.clear();
  Ball b = ball_;
  double t = 0;
  future_.push_back({0, b.pos, b.vel});
  while (t < 4.0) {
    const int steps = t < 0.99 ? 3 : (t < 2.0 ? 6 : 12);
    for (int k = 0; k < steps; ++k) stepBall(b, cfg_.surface, kAir, 0.04);
    t += steps * 0.04;
    future_.push_back({t, b.pos, b.vel});
    if (std::fabs(b.pos.x) > halfL() + 1 || std::fabs(b.pos.y) > halfW() + 1) break;
  }
}

Match::Reach Match::reachBall(int t, int i) const {
  Reach out;
  if (!field_[t][i].active || barred(t, i)) return out;
  // Quem está impedido costuma hesitar.
  const double extra = field_[t][i].offside ? 0.6 : 0.0;
  // Quem acabou de tocar precisa de um instante para tocar de novo.
  const double ready = static_cast<double>(field_[t][i].busyUntil - tick_) * kDt;
  const Pace pace = paceOf(t, i);
  for (const Future& f : future_) {
    if (f.t < ready) continue;
    if (f.pos.z > (i == 0 ? 2.4 : kReach)) continue;
    const double need = timeTo(pace, f.pos) + extra;
    if (need <= f.t || &f == &future_.back()) return {std::max(need, f.t), f.pos, f.vel};
  }
  out.point = future_.back().pos;
  out.time = 5.0 + timeTo(pace, out.point);
  return out;
}

void Match::decideMovement() {
  if (period_ == 4 && play_.phase != Phase::Over) {  // só o cobrador e o goleiro; os outros esperam no meio
    const Vec3 spot = play_.spot;
    for (int t = 0; t < 2; ++t)
      for (int i = 0; i < kOnPitch; ++i) {
        if (!field_[t][i].active) continue;
        if (t == kicker_ && i == play_.taker) order(t, i, play_.phase == Phase::Restart ? spot - Vec3{0.4, 0, 0} : field_[t][i].pos, 0.5);
        else if (i == 0) order(t, i, t == kicker_ ? Vec3{halfL() - kBoxDepth, kBoxHalf + 3, 0} : Vec3{halfL() - 0.2, 0, 0}, 0.6);
        else order(t, i, {-3.0 + 0.5 * i, t == 0 ? -5.0 : 5.0, 0}, 0.3);
      }
    return;
  }
  if (play_.phase == Phase::Restart) return restartShape();
  if (play_.phase == Phase::Review || play_.phase == Phase::Over) {  // todos esperam a decisão onde estão
    for (int t = 0; t < 2; ++t)
      for (int i = 0; i < kOnPitch; ++i)
        if (field_[t][i].active) order(t, i, inField(field_[t][i].pos), 0.2);
    return;
  }
  if (play_.phase == Phase::KeeperHolds) {
    order(play_.team, play_.taker, field_[play_.team][play_.taker].pos, 0.3);
    attackShape(play_.team);
    defendShape(1 - play_.team, -1);
    keeperMove(1 - play_.team, -1);
    return;
  }
  predictBall();
  std::array<int, 2> best{-1, -1};
  std::array<double, 2> first{1e9, 1e9};
  std::array<Reach, 2> reach;
  std::array<std::array<Reach, kOnPitch>, 2> all;
  for (int t = 0; t < 2; ++t)
    for (int i = 0; i < kOnPitch; ++i) {
      const Reach r = reachBall(t, i);
      all[t][i] = r;
      // O goleiro só sai para bola que chega à sua área.
      if (i == 0 && !inOwnBox(t, r.point)) continue;
      // Bola que ele mesmo adiantou é dele: os companheiros, e sobretudo o goleiro, não a disputam por um instante a menos.
      const bool mine = play_.lastTeam == t && play_.passTeam < 0 && play_.shotTeam < 0;
      const double claim = r.time - (mine && i == play_.lastPlayer ? kOwnBall : 0.0) + (mine && i == 0 ? kOwnBall : 0.0);
      if (claim < first[t]) first[t] = claim, reach[t] = r, best[t] = i;
    }
  const bool controlled = ballControlled();
  if (controlled) {
    play_.possession = play_.lastTeam;
    best[play_.lastTeam] = play_.lastPlayer;
    reach[play_.lastTeam] = reachBall(play_.lastTeam, play_.lastPlayer);
  } else {
    // Quem chega antes tem a posse; no empate técnico, segue com quem tocou por último.
    const double bias = play_.lastTeam == 0 ? -0.15 : (play_.lastTeam == 1 ? 0.15 : 0.0);
    play_.possession = reach[0].time + bias < reach[1].time ? 0 : 1;
  }
  const auto hurried = [&](int t, int i, const Reach& r) { return r.time - timeTo(t, i, r.point) < kEarly; };
  const int with = play_.possession, without = 1 - with;
  attackShape(with);
  defendShape(without, best[without]);
  for (int t = 0; t < 2; ++t) keeperMove(t, best[t]);
  // Quem persegue chega na velocidade da bola; quem vai ao encontro dela chega parado.
  const auto chase = [&](int t) {
    const Vec3 way = unitXY(reach[t].point - field_[t][best[t]].pos, {});
    // Quem corta não freia para esperar: ataca a bola antes que ela chegue ao destinatário.
    const double charge = t == without && !controlled && hurried(t, best[t], reach[t]) ? kCharge : 0.0;
    // Quem conduz corre para trás da bola, não para cima dela: assim ela fica à frente do pé, e não dentro do corpo.
    const Vec3 at = controlled && t == play_.lastTeam ? reach[t].point - way * std::min(kBehindBall, lengthXY(reach[t].point - field_[t][best[t]].pos)) : reach[t].point;
    order(t, best[t], at, 1.0, std::max(charge, dotXY(reach[t].vel, way)));
  };
  if (best[with] >= 0) chase(with);
  if (best[without] >= 0) {
    if (controlled) press(without, best[without]);
    else chase(without);
  }
  if (controlled) return tryTackles(without);
  // Bola solta ou passe na frente de mais alguém: quem chega antes do destinatário corta, mesmo não sendo o mais perto.
  // Bola que passa a poucos passos é reflexo, não leitura: ele reage bem antes de quem precisa ler o lance.
  if (static_cast<double>(tick_ - play_.lastTick) < kReflex) return;
  for (int i = 1; i < kOnPitch; ++i) {
    const Reach& r = all[without][i];
    Runner& d = field_[without][i];
    if (!d.active || lengthXY(r.point - d.pos) > kLunge || r.time > reach[with].time) continue;
    d.target = inField(r.point);
    d.effort = 1.0;
    // Com tempo de sobra ele espera a bola no lugar; se passasse correndo, ela cruzaria às suas costas.
    d.arrive = hurried(without, i, r) ? kCharge : 0.0;
  }
}

// Aproxima pelo lado do próprio gol e fecha o espaço; longe do seu campo, só acompanha.
void Match::press(int t, int i) {
  const Vec3 b = own(t, ball_.pos + field_[play_.lastTeam][play_.lastPlayer].vel * 0.25);
  const Vec3 toGoal = unitXY(Vec3{-halfL() - b.x, -b.y, 0}, {-1, 0, 0});
  const double gap = lengthXY(field_[t][i].pos - ball_.pos);
  const double zone = 8.0 + 0.24 * tactics_[t].intensity;
  const bool engage = gap < zone || b.x < -halfL() * 0.25;
  order(t, i, own(t, b + toGoal * (engage ? 1.3 : 5.0)), engage ? 0.80 + 0.004 * tactics_[t].intensity : 0.55, engage ? 2.5 : 0.0);
}

void Match::tryTackles(int t) {
  const Runner& a = field_[1 - t][play_.lastPlayer];
  // Último homem: falta ali é vermelho, e ele sabe. Só vai na bola se ela estiver bem exposta.
  const Vec3 q = own(1 - t, a.pos);
  int behind = 0;
  for (int j = 1; j < kOnPitch; ++j) behind += field_[t][j].active && own(1 - t, field_[t][j].pos).x > q.x - 1;
  const double careful = behind <= 1 && q.x > halfL() - 34 && std::fabs(q.y) < 18 ? 0.55 : 0.0;
  for (int i = 0; i < kOnPitch; ++i) {
    Runner& d = field_[t][i];
    if (!canAct(t, i) || tick_ < d.busyUntil || lengthXY(d.pos - ball_.pos) > 1.25) continue;
    if (i == 0 && inOwnBox(t, d.pos)) continue;  // o goleiro usa as mãos
    // Bola longe do pé do rival convida; dentro da área o defensor se segura.
    const double exposed = lengthXY(a.pos - ball_.pos) - 0.75 * lengthXY(d.pos - ball_.pos) + 0.004 * (tactics_[t].intensity - 50) +
                           0.35 * rng_.gauss() * (1.3 - spec(t, i).composure) - (inOwnBox(t, d.pos) ? 0.66 : 0.0) - (d.yellows ? 0.70 : 0.0) - careful;
    if (exposed < kTempt) continue;
    tackle(t, i);
    return;
  }
  // Batido na corrida, com o rival embalado para o gol: segurar a camisa custa uma falta, e às vezes um cartão.
  const double run = own(1 - t, a.vel).x;
  if (run < 1.0) return;
  for (int i = 1; i < kOnPitch; ++i) {
    Runner& d = field_[t][i];
    if (!canAct(t, i) || tick_ < d.busyUntil || lengthXY(d.pos - a.pos) > kHoldReach || own(1 - t, d.pos).x > q.x - 0.1) continue;
    const double temper = 0.35 * rng_.gauss() * (1.3 - spec(t, i).composure);
    const double worthIt = 0.06 * run + 0.004 * (tactics_[t].intensity - 50) + temper - (inOwnBox(t, a.pos) ? 1.2 : 0.0) - (d.yellows ? 0.70 : 0.0) - 4.0 * careful;
    if (worthIt < kHold) continue;
    d.busyUntil = tick_ + 20;
    const double force = 0.62 + 0.04 * run + 0.12 * rng_.gauss();
    return foul(t, i, {1 - t, play_.lastPlayer}, force);
  }
}

// Bola perto da área rival: o homem do lado oposto fecha no segundo pau e um dos meias chega de trás.
// Os outros meias e os laterais ficam, para o time não se abrir ao contra-ataque.
Vec3 Match::boxRun(int team, int slot, Vec3 base) const {
  const Vec3 ball = own(team, ball_.pos);
  const double go = clamp((ball.x - kRunFrom) / 14.0, 0, 1) * kRunShare;
  if (go <= 0) return base;
  const int f = static_cast<int>(tactics_[team].formation);
  const Slot s = kFormations[f][slot];
  // O lateral do lado da bola sobe para dar apoio por trás do ponta; o do outro lado fecha a sobra, mais atrás.
  if (s.x < 0.3 && std::fabs(s.y) > 0.3) {
    const bool near = ball.y * s.y > 0;
    const Vec3 up{ball.x - (near ? kBehind : 24.0), (near ? 1.0 : 0.55) * base.y, 0};
    return up.x > base.x ? base + (up - base) * (go / kRunShare * kOverlap) : base;
  }
  if (s.x < 0.37 || s.x > 0.62) return base;
  Vec3 to = base;
  if (std::fabs(s.y) > 0.3) {
    if (ball.y * s.y > 0 && std::fabs(ball.y) > 9.0) return base;  // o do lado da bola dá largura
    to = {std::min(ball.x + kAhead, halfL() - 7.5), s.y > 0 ? 6.5 : -6.5, 0};
  } else {
    bool first = true;
    // Chega o meia mais longe da bola; no empate, o de número menor.
    for (int j = 1; j < kOnPitch; ++j) {
      const Slot o = kFormations[f][j];
      if (j == slot || !field_[team][j].active || o.x < 0.37 || o.x > 0.62 || std::fabs(o.y) > 0.3) continue;
      const double mine = ball.y > 0 ? -s.y : s.y, his = ball.y > 0 ? -o.y : o.y;
      if (his > mine || (his == mine && j < slot)) first = false;
    }
    // O que fica dá apoio na entrada da área: recebe de volta, chuta de longe e está perto se a bola sobrar.
    if (!first) return base + (Vec3{std::max(base.x, std::min(ball.x - 4.0, halfL() - 22.0)), 0.5 * base.y, 0} - base) * (go / kRunShare * kSupport);
    to = {std::min(ball.x + 3.0, halfL() - 14.0), s.y > 0 ? 3.0 : -3.0, 0};
  }
  return base + (to - base) * go;
}

void Match::attackShape(int t) {
  const double line = offsideLine(t);
  const Vec3 ball = own(t, ball_.pos);
  for (int i = 1; i < kOnPitch; ++i) {
    if (!field_[t][i].active || (play_.phase == Phase::KeeperHolds && i == play_.taker)) continue;
    if ((tick_ / kDecisionPeriod + i) % 3 != 0) continue;  // reavalia a cada 300 ms
    const Runner& r = field_[t][i];
    const PlayerSpec& p = spec(t, i);
    const Vec3 base = boxRun(t, i, anchor(t, i, true));
    // Quem segura a linha às vezes erra o tempo, e o erro dura a corrida inteira: um por atleta a cada 4 s,
    // tirado da semente e do momento para não ser mais um campo de estado.
    Rng timing(cfg_.seed ^ (static_cast<std::uint64_t>(tick_ / 200) * 64 + static_cast<std::uint64_t>(t * kOnPitch + i)) * 0x9e3779b97f4a7c15ULL);
    const double limit = std::max(ball.x, line + kLineError * timing.gauss() * (1.35 - p.positioning));
    double bestScore = -1e9;
    Vec3 best = base;
    for (int k = 0; k < 9; ++k) {
      Vec3 c = base + Vec3{(k % 3 - 1) * 5.0, (k / 3 - 1) * 5.0, 0};
      c.x = std::min(clamp(c.x, -halfL() + 3, halfL() - 3), limit);
      c.y = clamp(c.y, -halfW() + 1.5, halfW() - 1.5);
      const Vec3 abs = own(t, c);
      double open = 100, lane = 100;
      const Vec3 path = abs - flat(ball_.pos);
      const double len2 = std::max(1.0, dotXY(path, path));
      for (int o = 1; o < kOnPitch; ++o) {
        const Runner& d = field_[1 - t][o];
        if (!d.active) continue;
        const Vec3 gap = d.pos - abs;
        open = std::min(open, dotXY(gap, gap));
        const Vec3 rel = flat(d.pos - ball_.pos);
        const Vec3 off = rel - path * clamp(dotXY(rel, path) / len2, 0, 1);
        lane = std::min(lane, dotXY(off, off));
      }
      const double wander = lengthXY(c - base);
      const double score = 0.010 * std::min(std::sqrt(open), 9.0) + 0.008 * std::min(std::sqrt(lane), 4.0) + 0.9 * worth(c) - 0.004 * wander -
                           0.002 * lengthXY(abs - r.pos);
      if (score > bestScore) bestScore = score, best = c;
    }
    const Vec3 abs = own(t, best);
    const double dist = lengthXY(abs - r.pos);
    order(t, i, abs, (0.15 + 0.027 * dist) * (0.8 + 0.004 * tactics_[t].intensity));
  }
}

void Match::defendShape(int t, int presser) {
  const Vec3 ball = own(t, ball_.pos);
  std::array<bool, kOnPitch> taken{};
  std::array<Vec3, kOnPitch> spot;
  for (int i = 1; i < kOnPitch; ++i) {
    spot[static_cast<std::size_t>(i)] = anchor(t, i, false);
    taken[static_cast<std::size_t>(i)] = !field_[t][i].active || i == presser;
  }
  // Cobertura: o mais próximo do ponto entre a bola e o gol, atrás de quem pressiona; perto da área, dois.
  const Vec3 toGoal = unitXY(Vec3{-halfL() - ball.x, -ball.y, 0}, {-1, 0, 0});
  const auto cover = [&](double behind, double within) {
    const Vec3 point = flat(ball) + toGoal * behind;
    int who = -1;
    for (int i = 1; i < kOnPitch; ++i) {
      const double d = lengthXY(own(t, field_[t][i].pos) - point);
      if (!taken[static_cast<std::size_t>(i)] && d < within) within = d, who = i;
    }
    if (who > 0) taken[static_cast<std::size_t>(who)] = true, spot[static_cast<std::size_t>(who)] = point;
  };
  if (presser >= 0 && ball.x < halfL() * 0.4) cover(5.5, 14);
  if (presser >= 0 && ball.x < -halfL() * 0.4) cover(2.8, 9);
  // Marcação: do rival mais perigoso ao menos, cada um pega o defensor livre mais próximo.
  std::array<int, kOnPitch> rivals{};
  int n = 0;
  for (int j = 1; j < kOnPitch; ++j)
    if (field_[1 - t][j].active && !(play_.lastTeam == 1 - t && play_.lastPlayer == j)) rivals[static_cast<std::size_t>(n++)] = j;
  std::sort(rivals.begin(), rivals.begin() + n, [&](int a, int b) {
    const double xa = own(t, field_[1 - t][a].pos).x, xb = own(t, field_[1 - t][b].pos).x;
    return xa != xb ? xa < xb : a < b;
  });
  for (int k = 0; k < n; ++k) {
    const Vec3 q = own(t, field_[1 - t][rivals[static_cast<std::size_t>(k)]].pos + field_[1 - t][rivals[static_cast<std::size_t>(k)]].vel * 0.3);
    int who = -1;
    double near = 13;
    for (int i = 1; i < kOnPitch; ++i) {
      if (taken[static_cast<std::size_t>(i)]) continue;
      const double d = 0.5 * lengthXY(spot[static_cast<std::size_t>(i)] - q) + 0.5 * lengthXY(own(t, field_[t][i].pos) - q);
      if (d < near) near = d, who = i;
    }
    if (who < 0) continue;
    taken[static_cast<std::size_t>(who)] = true;
    // Quanto mais perto do gol, mais individual a marcação.
    const double close = clamp(0.80 - (q.x + halfL()) / (2.2 * halfL()), 0.15, 0.85) + (k < 2 ? 0.15 : 0.0);
    const double tight = close * (0.3 + 1.0 * spec(t, who).positioning);
    const Vec3 goalSide = unitXY(Vec3{-halfL() - q.x, -q.y, 0}, {-1, 0, 0});
    const Vec3 mark = flat(q) + goalSide * 1.2 + unitXY(flat(ball) - flat(q), {0, 0, 0}) * 0.6;
    Vec3& s = spot[static_cast<std::size_t>(who)];
    s = s * (1 - tight) + mark * tight;
  }
  for (int i = 1; i < kOnPitch; ++i) {
    if (i == presser || !field_[t][i].active) continue;
    const Vec3 abs = own(t, spot[static_cast<std::size_t>(i)]);
    const double dist = lengthXY(abs - field_[t][i].pos);
    const double alarm = (ball.x < -halfL() * 0.2 ? 0.45 : 0.0) + kTight * clamp((-ball.x - 18.0) / 12.0, 0, 1);
    order(t, i, abs, (0.15 + alarm + 0.038 * dist) * (0.8 + 0.004 * tactics_[t].intensity));
  }
}

void Match::keeperMove(int t, int chaser) {
  if (chaser == 0 || !field_[t][0].active) return;
  if (play_.phase == Phase::KeeperHolds && play_.team == t) return;
  const Vec3 b = own(t, ball_.pos);
  const Vec3 goal{-halfL(), 0, 0};
  const Vec3 d = flat(b) - goal;
  const double dist = lengthXY(d);
  // Fecha o ângulo: adianta-se conforme a bola se afasta, e mais ainda contra quem vem sozinho.
  double out = dist < 32 ? 1.0 + 0.13 * dist : clamp(0.22 * dist - 1.5, 5.0, 16.0);
  if (dist < 22 && play_.possession != t && ballControlled()) {
    bool alone = true;
    for (int i = 1; i < kOnPitch; ++i) {
      const Vec3 q = own(t, field_[t][i].pos);
      if (field_[t][i].active && lengthXY(q - goal) < dist && lengthXY(q - flat(b)) < 7) alone = false;
    }
    if (alone) out = std::max(out, dist * 0.55);
  }
  out = std::min(out, dist * 0.6);
  Vec3 spot = goal + unitXY(d, {1, 0, 0}) * out;
  if (dist < 32) spot.x = std::min(spot.x, -halfL() + kBoxDepth - 1);
  const Vec3 abs = own(t, spot);
  order(t, 0, abs, dist < 35 ? 0.35 + 0.25 * lengthXY(abs - field_[t][0].pos) : 0.4);
}

// Reage à finalização: lê onde a bola passará por ele, com erro, e se lança.
void Match::keeperDive(int t) {
  Runner& r = field_[t][0];
  if (play_.phase != Phase::Play || play_.shotTeam != 1 - t || !canAct(t, 0)) return;
  const PlayerSpec& p = spec(t, 0);
  const std::int64_t reaction = 6 + static_cast<std::int64_t>(18.0 * (1.0 - p.goalkeeping));
  if (tick_ < play_.shotTick + reaction) return;
  const Vec3 b = own(t, ball_.pos), v = own(t, ball_.vel), k = own(t, r.pos);
  if (v.x > -2 || b.x < k.x) return;
  const double time = std::max(0.02, (b.x - k.x) / -v.x);
  const double y = b.y + v.y * time + play_.shotRead * clamp(time / 0.5, 0.0, 1.0);
  if (std::fabs(b.y + v.y * (b.x + halfL()) / -v.x) > kGoalHalf + 2.5) return;  // vai para fora
  const double burst = 2.9 + 4.3 * p.goalkeeping;
  Vec3 kv = own(t, r.vel);
  const double want = clamp((y - k.y) / (0.6 * time), -burst, burst);
  kv.y += clamp(want - kv.y, -0.6, 0.6);  // 30 m/s^2 de impulsão
  kv.x *= 0.8;
  r.vel = own(t, kv);
}

void Match::restartShape() {
  const int t = play_.team, o = 1 - t;
  const Restart kind = play_.restart;
  const double left = std::max(0.5, static_cast<double>(play_.readyTick - tick_) * kDt);
  const Vec3 spot = own(t, play_.spot);  // no referencial de quem cobra
  const auto stroll = [&](int team, int i, Vec3 abs) {
    const double dist = lengthXY(abs - field_[team][i].pos);
    order(team, i, abs, clamp(dist / left / 6.0 + 0.12, 0.2, 0.8));
  };
  const auto keepAway = [&](Vec3 abs) {  // 9,15 m, sem sair de campo
    const Vec3 d = flat(abs - play_.spot);
    if (lengthXY(d) >= kFreeKickDistance + 0.3) return abs;
    const Vec3 u = unitXY(d, {dir(o) * -1.0, 0, 0});
    Vec3 p = flat(play_.spot) + u * (kFreeKickDistance + 0.4);
    p.x = clamp(p.x, -halfL(), halfL());
    p.y = clamp(p.y, -halfW() + 0.5, halfW() - 0.5);
    if (lengthXY(p - play_.spot) < kFreeKickDistance) p = flat(play_.spot) + unitXY(flat(play_.spot) * -1.0, {1, 0, 0}) * (kFreeKickDistance + 0.4);
    return p;
  };
  const bool nearGoal = spot.x > halfL() - 34 && kind == Restart::DirectFreeKick;
  const bool crowd = kind == Restart::Corner || (nearGoal && std::fabs(spot.y) > 14);

  // Quem sobe à área: os mais altos e fortes, fora o cobrador; três ficam atrás.
  std::array<int, kOnPitch> up{};
  int nUp = 0;
  if (crowd) {
    for (int i = 1; i < kOnPitch; ++i)
      if (i != play_.taker && field_[t][i].active) up[static_cast<std::size_t>(nUp++)] = i;
    const auto aerial = [&](int i) { return spec(t, i).height + 0.3 * spec(t, i).strength; };
    std::sort(up.begin(), up.begin() + nUp, [&](int a, int b) { return aerial(a) != aerial(b) ? aerial(a) > aerial(b) : a < b; });
    nUp = std::min(nUp, 6);
  }
  constexpr Slot kBoxSpots[6] = {{6, -3}, {6, 3}, {9, 0}, {11, -6}, {11, 6}, {19, 1}};

  for (int i = 0; i < kOnPitch; ++i) {
    if (!field_[t][i].active) continue;
    if (i == play_.taker) {
      const Vec3 behind = own(t, spot - Vec3{0.4, 0, 0});
      const double dist = lengthXY(behind - field_[t][i].pos);
      order(t, i, behind, clamp(dist / left / 5.0 + 0.2, 0.25, 0.9));
      continue;
    }
    Vec3 a = anchor(t, i, true);
    if (kind == Restart::KickOff) a = anchor(t, i, false), a.x = std::min(a.x, -1.0);
    else if (kind == Restart::Penalty && i != 0) a.x = std::min(a.x, halfL() - 21.0);
    else if (i != 0) a.x = std::min(a.x, std::max(spot.x, offsideLine(t) - 0.6));
    for (int k = 0; k < nUp; ++k)
      if (up[static_cast<std::size_t>(k)] == i) a = {halfL() - kBoxSpots[k].x, kBoxSpots[k].y, 0};
    stroll(t, i, own(t, a));
  }
  if (kind == Restart::KickOff || kind == Restart::Penalty) {
    for (int i = 0; i < kOnPitch; ++i) {
      if (!field_[o][i].active) continue;
      Vec3 a = anchor(o, i, false);
      if (kind == Restart::KickOff) a.x = std::min(a.x, -1.0);
      else if (i == 0) a = {-halfL() + 0.2, 0, 0};
      else a.x = std::max(a.x, -halfL() + 21.0);
      stroll(o, i, i == 0 ? own(o, a) : keepAway(own(o, a)));
    }
    return;
  }
  defendShape(o, -1);
  keeperMove(o, -1);
  if (nearGoal) {  // barreira no caminho do gol, ombro a ombro: de frente e perto, cinco homens; de lado ou de longe, menos
    const Vec3 b = own(o, play_.spot);
    const Vec3 u = unitXY(Vec3{-halfL() - b.x, (b.y > 0 ? 1.5 : -1.5) - b.y, 0}, {-1, 0, 0});
    std::array<bool, kOnPitch> used{};
    const double far = lengthXY(Vec3{-halfL() - b.x, b.y, 0});
    const int men = std::fabs(b.y) > 20 ? 2 : (std::fabs(b.y) > 14 || far > 30 ? 3 : (far > 23 ? 4 : 5));
    for (int k = 0; k < men; ++k) {
      const Vec3 at = own(o, flat(b) + u * (kFreeKickDistance + 0.3) + Vec3{-u.y, u.x, 0} * (0.56 * (k - 0.5 * (men - 1))));
      int who = -1;
      double near = 1e9;
      for (int i = 1; i < kOnPitch; ++i) {
        const double d = lengthXY(field_[o][i].pos - at);
        if (field_[o][i].active && !used[static_cast<std::size_t>(i)] && d < near) near = d, who = i;
      }
      if (who > 0) used[static_cast<std::size_t>(who)] = true, order(o, who, at, 0.6);
    }
  }
  const double keep = kind == Restart::ThrowIn ? 2.0 : kFreeKickDistance;
  for (int i = 1; i < kOnPitch; ++i) {
    Runner& r = field_[o][i];
    if (r.active && lengthXY(r.target - play_.spot) < keep + 0.3) {
      if (kind == Restart::ThrowIn) r.target = flat(play_.spot) + unitXY(r.target - play_.spot, {dir(o) * -1.0, 0, 0}) * 3.0;
      else r.target = keepAway(r.target);
    }
  }
}

void Match::movePlayers() {
  for (int t = 0; t < 2; ++t) {
    for (int i = 0; i < kOnPitch; ++i) {
      Runner& r = field_[t][i];
      if (!r.active) continue;
      const PlayerSpec& p = spec(t, i);
      const Vec3 d = r.target - r.pos;
      const double dist = lengthXY(d);
      const double top = topSpeed(t, i) * r.effort;
      // Freia a tempo de chegar ao alvo na velocidade pedida: v^2 = u^2 + 2 a d.
      const double room = r.arrive * r.arrive + 2.0 * p.accel * dist;
      double want = room > top * top * 1.0001 ? top : std::min(top, std::sqrt(room));  // com espaço de sobra, dispensa a raiz
      if (tick_ < r.downUntil) want = 0;
      const Vec3 dv = (dist > 1e-6 ? d * (want / dist) : Vec3{}) - r.vel;
      const double mag = lengthXY(dv);
      // Frear e mudar de direção exige menos que arrancar.
      const double maxDv = p.accel * (dotXY(dv, r.vel) < 0 ? 1.6 : 1.0) * kDt;
      r.vel = r.vel + (mag > maxDv ? dv * (maxDv / mag) : dv);
      if (i == 0) keeperDive(t);
      r.pos = r.pos + r.vel * kDt;
      // As placas de publicidade param quem passa da linha embalado.
      const double endX = halfL() + kBoards, endY = halfW() + kBoards;
      if (std::fabs(r.pos.x) > endX) r.pos.x = clamp(r.pos.x, -endX, endX), r.vel.x = 0;
      if (std::fabs(r.pos.y) > endY) r.pos.y = clamp(r.pos.y, -endY, endY), r.vel.y = 0;
      const double speed = lengthXY(r.vel), load = speed / p.maxSpeed;
      stat(t, i).distance += speed * kDt;
      r.energy = clamp(r.energy - load * load * kDt * 0.0009 * (1.95 - 1.75 * p.stamina), 0.0, 1.0);
    }
  }
  keepApart();
}

// Corpos não se atravessam. O mais forte cede menos.
void Match::keepApart() {
  constexpr double kBody = 0.55, kLying = 1.0, kAside = 0.03;  // quem está no chão ocupa mais; os outros se afastam aos poucos (m por tique)
  constexpr int kAll = 2 * kOnPitch;
  // São 231 pares por tick, quase todos longe: a triagem lê só estas posições, que acompanham cada empurrão.
  double x[kAll], y[kAll];
  for (int i = 0; i < kAll; ++i) {
    const Vec3& at = field_[i / kOnPitch][i % kOnPitch].pos;
    x[i] = at.x;
    y[i] = at.y;
  }
  for (int a = 0; a < kAll; ++a)
    for (int b = a + 1; b < kAll; ++b) {
      const double dx = x[b] - x[a], dy = y[b] - y[a], d2 = dx * dx + dy * dy;
      if (d2 >= kLying * kLying) continue;
      Runner& p = field_[a / kOnPitch][a % kOnPitch];
      Runner& q = field_[b / kOnPitch][b % kOnPitch];
      if (!p.active || !q.active) continue;
      const bool lying = tick_ < p.downUntil || tick_ < q.downUntil;
      if (!lying && d2 >= kBody * kBody) continue;
      const Vec3 d = q.pos - p.pos;
      const double dist = std::sqrt(d2), part = std::max(kBody - dist, lying ? std::min(kAside, kLying - dist) : 0.0);
      const Vec3 n = dist > 1e-6 ? d * (1.0 / dist) : Vec3{0, 1, 0};
      const double sp = spec(a / kOnPitch, a % kOnPitch).strength, sq = spec(b / kOnPitch, b % kOnPitch).strength;
      const double share = clamp(0.5 + 0.4 * (sq - sp), 0.1, 0.9);
      p.pos = p.pos - n * (part * share);
      q.pos = q.pos + n * (part * (1 - share));
      x[a] = p.pos.x;
      y[a] = p.pos.y;
      x[b] = q.pos.x;
      y[b] = q.pos.y;
    }
}

}  // namespace wfe
