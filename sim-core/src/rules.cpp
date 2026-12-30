// Árbitro: limites do campo, gols, reinícios, impedimento, faltas e cartões.
#include <algorithm>
#include <cmath>
#include <utility>

#include "wfe/match.hpp"

namespace wfe {

// Um passe termina no próximo toque de outra pessoa, na bola parada ou no fim do tempo.
void Match::endPass(int t, int i) {
  if (play_.passTeam < 0) return;
  if (play_.passTeam == t && play_.passPlayer == i && t >= 0) return;  // ele mesmo alcançou de novo
  if (play_.passTeam == t) {
    ++stat(t, play_.passPlayer).completed;
    play_.assistTeam = t;
    play_.assistPlayer = play_.passPlayer;
    play_.assistTo = i;
  }
  play_.passTeam = play_.passPlayer = -1;
}

void Match::checkBounds() {
  const Vec3 p = ball_.pos;
  if (period_ == 4) {
    if (std::fabs(p.x) > halfL() + kBallRadius) kickDone(p.x > 0 && std::fabs(p.y) < kGoalHalf && p.z < kGoalHeight);
    else if (std::fabs(p.y) > halfW() + kBallRadius) kickDone(false);
    return;
  }
  if (std::fabs(p.x) > halfL() + kBallRadius) {
    const int defending = own(0, p).x < 0 ? 0 : 1;
    const double side = p.x > 0 ? 1.0 : -1.0;
    if (std::fabs(p.y) < kGoalHalf && p.z < kGoalHeight) {
      if (play_.parryTeam == 1 - defending) return award(1 - defending, false, {play_.parryTeam, play_.parryPlayer});
      const bool own = play_.lastTeam == defending && play_.shotTeam != 1 - defending;
      if (own) award(1 - defending, true, {play_.lastTeam, play_.lastPlayer});
      else if (play_.shotTeam == 1 - defending) award(1 - defending, false, {play_.shotTeam, play_.shotPlayer});
      else award(1 - defending, false, {play_.lastTeam, play_.lastPlayer});
      return;
    }
    if (play_.lastTeam == defending && play_.doubt.raised && play_.doubt.team == 1 - defending) return lateFlag();
    if (play_.lastTeam == defending) {
      emit("corner", 1 - defending, "");
      beginRestart(Restart::Corner, 1 - defending, {side * (halfL() - 0.3), (p.y > 0 ? 1.0 : -1.0) * (halfW() - 0.3), 0}, 34);
    } else {
      emit("goal_kick", defending, "");
      beginRestart(Restart::GoalKick, defending, {side * (halfL() - kSmallBoxDepth), (p.y > 0 ? 1.0 : -1.0) * 5.0, 0}, 26);
    }
  } else if (std::fabs(p.y) > halfW() + kBallRadius) {
    const int team = 1 - play_.lastTeam;
    if (play_.doubt.raised && play_.doubt.team == team) return lateFlag();
    emit("throw_in", team, "");
    beginRestart(Restart::ThrowIn, team, {clamp(p.x, -halfL() + 0.5, halfL() - 0.5), p.y > 0 ? halfW() : -halfW(), 0}, 13);
  }
}

void Match::award(int team, bool ownGoal, Id s) {
  const Doubt& d = play_.doubt;
  if (cfg_.var && d.kind != DoubtKind::None && d.team == team) {
    play_.review.ownGoal = ownGoal;
    play_.review.changed = d.real;
    return openReview(ReviewKind::Goal, s, 45);
  }
  score(team, ownGoal, s, tick_);
}

void Match::score(int team, bool ownGoal, Id s, std::int64_t when) {
  ++score_[team];
  loseTime(40);
  feel(team, 0.35);
  feel(1 - team, -0.30);
  if (watch_ && !watch_->empty()) resolveDecision(watch_->back().team == team ? "goal" : "conceded", -1);
  // Tocada pelo goleiro ou por um zagueiro antes de entrar, a finalização deu certo assim mesmo.
  if (watch_ && !ownGoal)
    for (auto d = watch_->rbegin(); d != watch_->rend() && when - d->tick < 5 * kTickHz; ++d)
      if (d->team == s.team && d->player == field_[s.team][s.i].roster && std::string(d->done) == "shot") {
        d->outcome = "goal";
        break;
      }
  std::string detail = who(s.team, s.i);
  if (ownGoal) {
    detail += " own=1";
  } else {
    PlayerStats& st = stat(s.team, s.i);
    ++st.goals;
    // Passe, condução ou desvio que entra também foi ao gol: a súmula nunca tem mais gols que finalizações.
    if (play_.shotTeam == s.team) ++st.onTarget;
    else if (play_.parryTeam != s.team) ++st.shots, ++st.onTarget;
    else if (stat(1 - team, 0).saves > 0) --stat(1 - team, 0).saves;  // espalmou e entrou assim mesmo: não foi defesa
    if (play_.assistTeam == s.team && play_.assistTo == s.i && play_.assistPlayer != s.i && field_[s.team][play_.assistPlayer].active) {
      ++stat(s.team, play_.assistPlayer).assists;
      detail += " assist=" + std::to_string(field_[s.team][play_.assistPlayer].roster);
    }
  }
  // Sem VAR, o erro do apito fica valendo. O registro conta a verdade.
  if (!cfg_.var && play_.doubt.team == team && play_.doubt.real) detail += play_.doubt.kind == DoubtKind::Offside ? " wrong=offside" : " wrong=foul";
  emit("goal", team, detail);
  beginRestart(Restart::KickOff, 1 - team, {}, 55);
}

void Match::clearOffside(int team) {
  for (Runner& r : field_[team]) r.offside = r.offsideReal = r.offsideClose = false, r.offsideX = 0;
}

void Match::markOffside(int team, int passer) {
  // Só cabeça, corpo e pés contam; 0,2 m aproxima a diferença entre o centro e o ombro.
  const double line = offsideLine(team) + 0.2;
  play_.offsideLine = line * dir(team);
  play_.offsideTick = tick_;
  for (int j = 0; j < kOnPitch; ++j) {
    Runner& r = field_[team][j];
    const double by = own(team, r.pos).x - line;
    r.offsideReal = j != passer && r.active && by > 0;
    r.offsideClose = j != passer && r.active && std::fabs(by) < 0.5;
    r.offsideX = r.pos.x;
    r.offside = r.offsideReal;
    // O bandeirinha erra por centímetros: só o que é por pouco engana.
    if (j != passer && r.active && std::fabs(by) < 1.0) r.offside = by + 0.28 * rng_.gauss() > 0;
  }
}

static std::string cm(double v) { return std::to_string(static_cast<int>(std::lround(v * 100))); }

void Match::callOffside(int t, int i, Vec3 spot, double x, double line, std::int64_t pass, bool wrong) {
  emit("offside", t, "player=" + std::to_string(field_[t][i].roster) + " x=" + cm(x) + " y=" + cm(field_[t][i].pos.y) + " pass=" + std::to_string(pass) + " line=" + cm(line) + (wrong ? " wrong=1" : ""));
  beginRestart(Restart::IndirectFreeKick, 1 - t, spot, 28);
}

// Com VAR, num lance por pouco perto do gol, o bandeirinha espera o ataque terminar.
bool Match::offsideTouch(int t, int i) {
  const Runner& r = field_[t][i];
  if (!r.offside && !r.offsideReal && !r.offsideClose) return false;
  if (r.offside && !(cfg_.var && r.offsideClose && own(t, r.pos).x > halfL() - 30)) {
    callOffside(t, i, r.pos, r.offsideX, play_.offsideLine, play_.offsideTick, !r.offsideReal);
    return true;
  }
  Doubt& d = play_.doubt;
  if (d.team != t || !(d.real || d.raised))
    d = {DoubtKind::Offside, r.offsideReal, r.offside, t, i, -1, play_.offsideTick, flat(r.pos), r.offsideX, play_.offsideLine};
  return false;
}

// O ataque acabou sem gol e a bola ainda seria dele: a bandeira que esperava sobe agora.
void Match::lateFlag() {
  const Doubt d = play_.doubt;
  callOffside(d.team, d.player, d.spot, d.x, d.line, d.tick, !d.real);
}

Match::Ruling Match::rule(int t, int i, Id victim, const Look& look) const {
  // Fora do campo no embalo do lance, a cobrança é sobre a linha; se é a da área, é pênalti (regra 12).
  if (look.contact >= kFoulReach) return {false, false, 0, 0};
  // Último homem: ninguém da defesa além do goleiro entre a falta e o gol.
  const Vec3 q = own(victim.team, look.at);
  int behind = 0;
  for (int j = 1; j < kOnPitch; ++j)
    if (j != i && field_[t][j].active && own(victim.team, field_[t][j].pos).x > q.x - 1) ++behind;
  const bool penalty = inOwnBox(t, look.at);
  const bool denied = behind == 0 && q.x > halfL() - 30 && std::fabs(q.y) < 15;
  const bool promising = worth(q) > 0.035;
  // Tentou jogar a bola dentro da área: o pênalti já pune, e o vermelho vira amarelo.
  if (look.severity > kSerious) return {true, penalty, 2, 0};
  if (denied && !penalty) return {true, penalty, 2, 1};
  return {true, penalty, denied || look.severity > (promising ? 0.80 : 0.98) ? 1 : 0, 0};
}

void Match::foul(int t, int i, Id victim, double severity) {
  const Look look{0, severity, inField(field_[victim.team][victim.i].pos)};
  judge(t, i, victim, look, look);
}

void Match::judge(int t, int i, Id victim, Look seen, Look truth) {
  const Ruling given = rule(t, i, victim, seen), real = rule(t, i, victim, truth);
  Runner& v = field_[victim.team][victim.i];
  if (given.foul || real.foul) v.downUntil = std::max(v.downUntil, tick_ + 50);
  // Pancada: quanto mais forte a entrada, maior o risco, com ou sem apito.
  if (real.foul && fate(victim.team, victim.i) < 0.002 + 0.010 * truth.severity * truth.severity) injure(victim.team, victim.i, "contact");
  if (cfg_.var) {
    // O vídeo mostra o lugar exato, mas só muda contato e força em erro claro.
    Look video = seen;
    video.at = truth.at;
    if (std::fabs(truth.contact - kFoulReach) > 0.02) video.contact = truth.contact;
    if (std::fabs(truth.severity - kSerious) > 0.07 && (truth.severity > kSerious) != (seen.severity > kSerious)) video.severity = truth.severity;
    // Segundo amarelo: o vídeo pode tirar um que não existiu, nunca pedir um que faltou.
    const bool second = given.card == 1 && field_[t][i].yellows == 1;
    if (second && real.foul && real.card == 0) video.severity = truth.severity;
    const Ruling r = rule(t, i, victim, video);
    const bool penalty = given.penalty || r.penalty;
    if (penalty || given.card == 2 || r.card == 2 || (second && r.card != given.card)) {
      Review& w = play_.review;
      w.victim = victim.i;
      w.changed = r.foul != given.foul || r.penalty != given.penalty || (r.card == 2) != (given.card == 2) || (second && r.card != given.card);
      w.foul = r.foul;
      w.penalty = r.penalty;
      w.card = r.card;
      w.reason = r.reason;
      w.spot = video.at;
      return openReview(penalty ? ReviewKind::Penalty : ReviewKind::RedCard, {t, i}, 50);
    }
  }
  if (given.foul) return punish(t, i, victim, given, seen.at, !real.foul || real.penalty != given.penalty);
  // Falta que ninguém viu: se o ataque que nasce dela virar gol, o VAR pode voltar.
  if (real.foul) play_.doubt = {DoubtKind::Foul, true, false, t, i, v.roster, tick_, truth.at, 0, 0};
}

// Vantagem: quem sofreu a falta segue com a bola em campo de ataque. Pênalti, vermelho e segundo amarelo param o jogo.
bool Match::advantage(int t, Id victim, const Ruling& r, Vec3 at) {
  if (play_.phase != Phase::Play || r.penalty || r.card == 2) return false;
  const Vec3 b = own(victim.team, ball_.pos);
  if (b.x < 0) return false;
  double mate = 1e9, rival = 1e9;
  for (int j = 0; j < kOnPitch; ++j) {
    if (canAct(victim.team, j)) mate = std::min(mate, timeTo(victim.team, j, ball_.pos));
    if (canAct(t, j)) rival = std::min(rival, timeTo(t, j, ball_.pos));
  }
  if (mate + 0.35 > rival) return false;
  emit("advantage", victim.team, "");
  play_.advantageTeam = victim.team;
  play_.advantageUntil = tick_ + 3 * kTickHz;
  play_.advantageSpot = at;
  return true;
}

void Match::book(int t, int i) {
  Runner& f = field_[t][i];
  f.owed = false;
  loseTime(10);
  emit("yellow_card", t, "player=" + std::to_string(f.roster));
  if (++f.yellows == 2) sendOff(t, i, "second_yellow");
}

void Match::sendOff(int t, int i, const char* reason) {
  Runner& f = field_[t][i];
  f.active = f.owed = false;
  f.vel = {};
  feel(t, -0.25);
  loseTime(20);
  emit("red_card", t, "player=" + std::to_string(f.roster) + " reason=" + reason);
  if (i == 0) coverGoal(t);
}

void Match::showOwed() {
  for (int t = 0; t < 2; ++t)
    for (int i = 0; i < kOnPitch; ++i)
      if (field_[t][i].owed) book(t, i);
}

void Match::punish(int t, int i, Id victim, const Ruling& r, Vec3 at, bool wrong) {
  Runner& f = field_[t][i];
  ++stat(t, i).fouls;
  emit("foul", t, who(t, i) + " victim=" + std::to_string(field_[victim.team][victim.i].roster) + (wrong ? " wrong=1" : ""));
  if (advantage(t, victim, r, at)) {
    f.owed = f.owed || r.card == 1;
    return;
  }
  if (r.card == 2) sendOff(t, i, r.reason == 0 ? "serious_foul" : "denied_goal");
  else if (r.card == 1) book(t, i);
  if (r.penalty) {
    loseTime(20);
    emit("penalty", victim.team, wrong ? "wrong=1" : "");
    beginRestart(Restart::Penalty, victim.team, own(victim.team, {halfL() - kPenaltySpot, 0, 0}), 50);
  } else {
    beginRestart(Restart::DirectFreeKick, victim.team, at, own(victim.team, at).x > halfL() - 32 ? 45 : 28);
  }
}

static const char* const kReviewNames[] = {"", "goal", "penalty", "red_card"};

// No pênalti, a equipe do aviso é a que ataca; no gol, a que marcou; no vermelho, a do acusado.
void Match::openReview(ReviewKind kind, Id s, double seconds) {
  Review& w = play_.review;
  w.kind = kind;
  w.team = s.team;
  w.player = s.i;
  w.tick = tick_;
  play_.phase = Phase::Review;
  play_.readyTick = tick_ + static_cast<std::int64_t>(seconds * kTickHz);
  ball_.vel = ball_.spin = {};
  const bool other = kind == ReviewKind::Goal ? w.ownGoal : kind == ReviewKind::Penalty;
  emit("var_check", other ? 1 - s.team : s.team, std::string("reason=") + kReviewNames[static_cast<int>(kind)] + " of=" + std::to_string(tick_) + " player=" + std::to_string(field_[s.team][s.i].roster));
}

void Match::closeReview() {
  const Review w = play_.review;
  const Doubt d = play_.doubt;
  play_.review = {};
  lost_ += tick_ - w.tick;
  const bool other = w.kind == ReviewKind::Goal ? w.ownGoal : w.kind == ReviewKind::Penalty;
  const int team = other ? 1 - w.team : w.team;
  emit("var_decision", team, std::string("reason=") + kReviewNames[static_cast<int>(w.kind)] + " of=" + std::to_string(w.tick) + " player=" + std::to_string(field_[w.team][w.player].roster) + (w.changed ? " result=overturned" : " result=confirmed"));
  if (w.kind == ReviewKind::Goal) {
    if (!w.changed) return score(team, w.ownGoal, {w.team, w.player}, w.tick);
    if (d.kind == DoubtKind::Offside) return callOffside(d.team, d.player, d.spot, d.x, d.line, d.tick, false);
    ++stat(d.team, d.player).fouls;
    emit("foul", d.team, who(d.team, d.player) + " victim=" + std::to_string(d.victim));
    return beginRestart(Restart::DirectFreeKick, 1 - d.team, d.spot, 28);
  }
  const int t = w.team, rival = 1 - t;
  if (w.foul) return punish(t, w.player, {rival, w.victim}, {w.foul, w.penalty, w.card, w.reason}, w.spot, false);
  // Não houve falta. Na área, bola ao chão com o goleiro; fora dela, segue com quem a tinha.
  if (!inOwnBox(t, w.spot) || !field_[t][0].active) return beginRestart(Restart::IndirectFreeKick, rival, w.spot, 20);
  endPass(-1, -1);
  play_.shotTeam = play_.shotPlayer = play_.parryTeam = play_.parryPlayer = -1;
  play_.assistTeam = play_.assistPlayer = play_.assistTo = -1;
  play_.lastTeam = t;
  play_.lastPlayer = 0;
  play_.possession = t;
  clearOffside(0);
  clearOffside(1);
  keeperCatches(t, 0);
}

int Match::pickTaker(Restart r, int team, Vec3 spot) const {
  int best = -1;
  double bestScore = -1e18;
  for (int i = 0; i < kOnPitch; ++i) {
    const Runner& p = field_[team][i];
    if (!p.active) continue;
    const PlayerSpec& s = spec(team, i);
    const double near = -lengthXY(p.pos - spot);
    double score = near;
    if (i == 0) score = r == Restart::GoalKick ? 1e9 : -1e9;
    else if (r == Restart::Penalty) score = 100 * s.finishing + 40 * s.composure;
    else if (r == Restart::Corner) score = 60 * s.passing + near * 0.3;
    else if (r == Restart::DirectFreeKick && own(team, spot).x > halfL() - 32) score = 50 * s.passing + 50 * s.finishing + near * 0.3;
    else if (r == Restart::KickOff) score = own(team, anchor(team, i, true)).x;
    if (score > bestScore) bestScore = score, best = i;
  }
  return std::max(best, 0);  // sem ninguém em campo, a cobrança fica esperando
}

void Match::beginRestart(Restart r, int team, Vec3 spot, double seconds) {
  endPass(-1, -1);
  showOwed();
  spot = inField(spot);
  if (watch_ && !watch_->empty()) resolveDecision(watch_->back().team == team ? "restart_for" : "restart_against", -1);
  makeSubstitutions();
  ball_ = Ball{};
  ball_.pos = {spot.x, spot.y, kBallRadius};
  play_.phase = Phase::Restart;
  play_.doubt = {};
  play_.review = {};
  play_.advantageTeam = -1;
  play_.restart = r;
  play_.team = team;
  play_.spot = spot;
  play_.taker = pickTaker(r, team, spot);
  play_.readyTick = tick_ + static_cast<std::int64_t>(seconds * kTickHz);
  play_.possession = team;
  play_.barredTeam = play_.barredPlayer = -1;
  play_.assistTeam = play_.assistPlayer = play_.assistTo = -1;
  play_.shotTeam = play_.shotPlayer = play_.parryTeam = play_.parryPlayer = -1;
  clearOffside(0);
  clearOffside(1);
}

void Match::updateRestart() {
  if (play_.phase == Phase::Over) return;
  if (play_.phase == Phase::Review) {
    if (tick_ >= play_.readyTick) closeReview();
    return;
  }
  const int t = play_.team;
  Runner& k = field_[t][play_.taker];
  if (play_.phase == Phase::KeeperHolds) {
    ++possessionTicks_[t];
    // O embalo pode levá-lo além da linha, mas a bola nas mãos não sai de campo nem vira gol contra.
    ball_.pos = inField({k.pos.x + 0.4 * dir(t), k.pos.y, 0});
    ball_.pos.z = 1.0;
    if (tick_ >= play_.readyTick) takeRestart();
    return;
  }
  if (!k.active) {  // expulso antes de cobrar
    play_.taker = pickTaker(play_.restart, t, play_.spot);
    return;
  }
  if (tick_ < play_.readyTick) return;
  const std::int64_t late = tick_ - play_.readyTick;
  if (lengthXY(k.pos - play_.spot) > 1.0 && late < 20 * kTickHz) return;
  // Espera os rivais respeitarem a distância, por até 6 s.
  if (late < 6 * kTickHz && play_.restart != Restart::ThrowIn)
    for (const Runner& o : field_[1 - t]) {
      if (!o.active || lengthXY(o.pos - play_.spot) >= kFreeKickDistance - 0.5) continue;
      if (play_.restart == Restart::Penalty && &o == &field_[1 - t][0]) continue;
      if (inOwnBox(1 - t, o.pos) && std::fabs(o.pos.x) > halfL() - 1.0) continue;  // sobre a linha do gol
      return;
    }
  if (late >= 20 * kTickHz) k.pos = play_.spot;  // caso raro: não chegou em 20 s
  if (tick_ % kDecisionPeriod == 0) takeRestart();
}

}  // namespace wfe
