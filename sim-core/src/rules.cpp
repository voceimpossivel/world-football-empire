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
    if (play_.lastTeam == defending) {
      emit("corner", 1 - defending, "");
      beginRestart(Restart::Corner, 1 - defending, {side * (halfL() - 0.3), (p.y > 0 ? 1.0 : -1.0) * (halfW() - 0.3), 0}, 34);
    } else {
      emit("goal_kick", defending, "");
      beginRestart(Restart::GoalKick, defending, {side * (halfL() - kSmallBoxDepth), (p.y > 0 ? 1.0 : -1.0) * 5.0, 0}, 30);
    }
  } else if (std::fabs(p.y) > halfW() + kBallRadius) {
    const int team = 1 - play_.lastTeam;
    emit("throw_in", team, "");
    beginRestart(Restart::ThrowIn, team, {clamp(p.x, -halfL() + 0.5, halfL() - 0.5), p.y > 0 ? halfW() : -halfW(), 0}, 16);
  }
}

void Match::award(int team, bool ownGoal, Id s) {
  ++score_[team];
  if (watch_ && !watch_->empty()) resolveDecision(watch_->back().team == team ? "goal" : "conceded", -1);
  // Tocada pelo goleiro ou por um zagueiro antes de entrar, a finalização deu certo assim mesmo.
  if (watch_ && !ownGoal)
    for (auto d = watch_->rbegin(); d != watch_->rend() && tick_ - d->tick < 5 * kTickHz; ++d)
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
    if (play_.shotTeam != s.team && play_.parryTeam != s.team) ++st.shots, ++st.onTarget;
    else if (play_.shotTeam == s.team) ++st.onTarget;
    if (play_.assistTeam == s.team && play_.assistTo == s.i && play_.assistPlayer != s.i && field_[s.team][play_.assistPlayer].active) {
      ++stat(s.team, play_.assistPlayer).assists;
      detail += " assist=" + std::to_string(field_[s.team][play_.assistPlayer].roster);
    }
  }
  emit("goal", team, detail);
  beginRestart(Restart::KickOff, 1 - team, {}, 55);
}

void Match::markOffside(int team, int passer) {
  const double line = offsideLine(team);
  for (int j = 0; j < kOnPitch; ++j) {
    Runner& r = field_[team][j];
    // Só cabeça, corpo e pés contam; 0,2 m aproxima a diferença entre o centro e o ombro.
    r.offside = j != passer && r.active && own(team, r.pos).x > line + 0.2;
  }
}

void Match::foul(int t, int i, Id victim, double severity) {
  Runner& f = field_[t][i];
  Runner& v = field_[victim.team][victim.i];
  // Fora do campo no embalo do lance, a cobrança é sobre a linha; se é a da área, é pênalti (regra 12).
  const Vec3 at = inField(v.pos);
  ++stat(t, i).fouls;
  emit("foul", t, who(t, i) + " victim=" + std::to_string(v.roster));
  v.downUntil = std::max(v.downUntil, tick_ + 50);
  // Último homem: ninguém da defesa além do goleiro entre a falta e o gol.
  const Vec3 q = own(victim.team, at);
  int behind = 0;
  for (int j = 1; j < kOnPitch; ++j)
    if (j != i && field_[t][j].active && own(victim.team, field_[t][j].pos).x > q.x - 1) ++behind;
  const bool penalty = inOwnBox(t, at);
  const bool denied = behind == 0 && q.x > halfL() - 30 && std::fabs(q.y) < 15;
  const bool promising = worth(q) > 0.035;
  // Tentou jogar a bola dentro da área: o pênalti já pune, e o vermelho vira amarelo.
  if ((denied && !penalty) || severity > 1.75) {
    f.active = false;
    emit("red_card", t, "player=" + std::to_string(f.roster) + (severity > 1.75 ? " reason=serious_foul" : " reason=denied_goal"));
  } else if (denied || severity > (promising ? 0.84 : 1.02)) {
    emit("yellow_card", t, "player=" + std::to_string(f.roster));
    if (++f.yellows == 2) {
      f.active = false;
      emit("red_card", t, "player=" + std::to_string(f.roster) + " reason=second_yellow");
    }
  }
  if (!f.active) {
    f.vel = {};
    // Goleiro expulso: um jogador de linha, o mais adiantado, vai para o gol.
    for (int j = kOnPitch - 1; i == 0 && j > 0; --j)
      if (field_[t][j].active) {
        std::swap(field_[t][0], field_[t][j]);
        emit("outfield_goalkeeper", t, "player=" + std::to_string(field_[t][0].roster));
        break;
      }
  }
  if (penalty) {
    emit("penalty", victim.team, "");
    beginRestart(Restart::Penalty, victim.team, own(victim.team, {halfL() - kPenaltySpot, 0, 0}), 50);
  } else {
    beginRestart(Restart::DirectFreeKick, victim.team, at, q.x > halfL() - 32 ? 45 : 28);
  }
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
  spot = inField(spot);
  if (watch_ && !watch_->empty()) resolveDecision(watch_->back().team == team ? "restart_for" : "restart_against", -1);
  makeSubstitutions();
  ball_ = Ball{};
  ball_.pos = {spot.x, spot.y, kBallRadius};
  play_.phase = Phase::Restart;
  play_.restart = r;
  play_.team = team;
  play_.spot = spot;
  play_.taker = pickTaker(r, team, spot);
  play_.readyTick = tick_ + static_cast<std::int64_t>(seconds * kTickHz);
  play_.possession = team;
  play_.barredTeam = play_.barredPlayer = -1;
  play_.assistTeam = play_.assistPlayer = play_.assistTo = -1;
  play_.shotTeam = play_.shotPlayer = play_.parryTeam = play_.parryPlayer = -1;
  for (auto& side : field_)
    for (Runner& p : side) p.offside = false;
}

void Match::updateRestart() {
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
