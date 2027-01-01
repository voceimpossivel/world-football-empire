import { REST } from '../src/modules/academy/condition.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import type { z } from 'zod';
import { smallUniverse } from '../src/app/universe/generate.ts';
import { foundUniverse } from '../src/app/world/found.ts';
import { claimClub } from '../src/app/claims.ts';
import { getProfile } from '../src/modules/identity/contract.ts';
import { holdMeeting, putAssistant, putAthleteTraining, putCaptain, putMentor, putRole, squadLife, talkTo } from '../src/app/squad-life.ts';
import { matchReport } from '../src/app/match-report.ts';
import { seasonReview } from '../src/app/season-review.ts';
import { dayReport } from '../src/app/day-report.ts';
import { trainingResults } from '../src/app/training-results.ts';
import { DayReport, MatchReport, SeasonReview, TrainingResults, SquadLife, TalkResult } from '../src/api/v1.ts';
import { settled } from '../src/app/world/settling.ts';
import { motivation, placesOf } from '../src/app/world/morale.ts';
import { familiarity, toEngine, type Candidate } from '../src/app/world/lineup.ts';
import { answerMeeting, meetingChance, answerTalk, expectedShare, lastMentors, LIFE, mentorsOf, ownRole, roleEffect, talkEffect, type Mind } from '../src/modules/squad/contract.ts';
import { nextFatigue } from '../src/modules/academy/condition.ts';
import { outlook } from '../src/modules/medical/risk.ts';
import { exportUniverse, importUniverse } from '../src/app/universe-transfer.ts';
import { AppError } from '../src/platform/errors.ts';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { inTx, type Db } from '../src/platform/db.ts';
import { movePlayer } from '../src/modules/academy/contract.ts';
import { freshDb, seed } from './support.ts';
import { fakeEngine, runTo } from './world-support.ts';

const code = (c: string, field?: RegExp) => (e: unknown) => e instanceof AppError && e.code === c && (!field || e.fields.some((f) => field.test(f)));

test('papel: prometer demais cobra depois, rebaixar abate na hora e ninguém se livra da cobrança rebaixando', () => {
  assert.deepEqual([ownRole('eleven', 30), ownRole('second', 30), ownRole('out', 30), ownRole('out', 19)], ['regular', 'rotation', 'backup', 'prospect']);
  const key = (days: number) => expectedShare('rotation', { role: 'key', days });
  assert.ok(key(0) === .35 && key(15) > .35 && key(15) < key(30) && key(30) === .85 && key(300) === .85, 'a cobrança entra aos poucos');
  assert.equal(expectedShare('regular', { role: 'backup', days: 60 }), (.75 + .1) / 2, 'quem é titular só aceita metade do rebaixamento');
  assert.ok(roleEffect('rotation', 'regular', 0) > 0 && roleEffect('regular', 'backup', 0) < 0 && -roleEffect('regular', 'backup', 0) > roleEffect('backup', 'regular', 0));
  assert.deepEqual([roleEffect('regular', 'regular', 0), roleEffect('regular', 'backup', LIFE.roleFades)], [0, 0]);
});

test('conversa: vale o momento, repetir perde força e cobrar quem está no chão piora', () => {
  const m: Mind = { morale: 0, team: 0, minutes: 0, share: .9, injured: false }, say = (t: Parameters<typeof answerTalk>[0], x: Partial<Mind> = {}, repeats = 0, luck = .9, likes = false) => answerTalk(t, { ...m, ...x }, likes ? t : t === 'praise' ? 'demand' : 'praise', repeats, luck);
  assert.equal(say('praise', { team: .2 }).reaction, 'good');
  assert.equal(say('praise', { team: .2, share: .1 }).reaction, 'neutral');
  assert.deepEqual([say('demand', { team: -.2 }).reaction, say('demand', { team: .3 }).reason, say('demand', { team: -.4, morale: -.5 }).reason], ['good', 'going_well', 'too_low']);
  assert.deepEqual([say('encourage').reaction, say('encourage', { morale: -.2 }).reaction, say('encourage', { morale: null, injured: true }).reaction], ['neutral', 'good', 'good']);
  assert.ok(say('explain', { minutes: -.25 }).effect > say('explain', { minutes: -.1 }).effect && say('explain').effect === 0);
  assert.ok(say('praise', {}, 1).effect < say('praise').effect && say('praise', {}, 0, .9, true).effect > say('praise').effect);
  assert.deepEqual([say('praise', {}, 0, .1).reason, say('praise', {}, 0, .1, true).reason], ['bad_day', 'fits']);
  assert.ok(talkEffect(10, 0) === .1 && talkEffect(10, 14) === .05 && talkEffect(10, 28) === 0);
});

test('reunião: só muda com a equipe em baixa, os dois tons podem dar errado e repetir cansa', () => {
  const m = LIFE.meeting;
  assert.deepEqual(answerMeeting('support', 0, 1, 0, 0), { reaction: 'neutral', effect: 0 });
  assert.equal(answerMeeting('demand', 0, 1, 0, 0).reaction, 'bad');
  const support = answerMeeting('support', -.4, .7, 0, 0), demand = answerMeeting('demand', -.4, .7, 0, 0);
  assert.ok(support.effect > 0 && demand.effect > support.effect);
  assert.deepEqual([answerMeeting('support', -.4, .7, 0, .99).effect, answerMeeting('demand', -.4, .7, 0, .99).effect], [Math.round(100 * m.supportFails), Math.round(100 * m.backfire)]);
  // Valor esperado: compensa com capitão forte na primeira vez; não compensa com capitão fraco ou repetindo.
  const worth = (tone: 'support' | 'demand', lead: number, before: number) => { const p = meetingChance(tone, -.4, lead, before); return p * m[tone] + (1 - p) * (tone === 'demand' ? m.backfire : m.supportFails); };
  assert.ok(worth('support', .7, 0) > 0 && worth('demand', .7, 0) > 0);
  assert.ok(worth('support', .3, 0) < 0 && worth('demand', .3, 0) < 0 && worth('support', .7, 1) < 0 && worth('demand', .7, 1) < 0);
  assert.equal(meetingChance('demand', -.7, .7, 0), Math.round(50 * meetingChance('support', -.7, .7, 0)) / 100, 'grupo no chão aguenta menos cobrança');
});

test('carga, risco e adaptação: descanso recupera, treino extra cansa, volta recente e cansaço pesam', () => {
  const next = (load: Parameters<typeof nextFatigue>[5], f = 2000) => nextFatigue(f, 0, 60, 26, false, load);
  assert.ok(next('rest') < next('light') && next('light') < next('normal') && next('normal') < next('extra'));
  assert.deepEqual([next('auto'), next('auto', 3000)], [next('normal'), next('light', 3000)], 'a comissão só alivia quem está cansado');
  assert.equal(nextFatigue(2000, 90, 60, 26, false, 'rest'), nextFatigue(2000, 90, 60, 26, false, 'extra'), 'quem jogou não treinou');
  assert.equal(nextFatigue(2000, 0, 60, 26, true, 'rest'), nextFatigue(2000, 0, 60, 26, true, 'extra'), 'lesionado não segue plano');
  const at = (years: number, fatigue: number, days?: number) => outlook(years * 365.25, fatigue, days === undefined ? { recent: 0, lastReturn: null } : { recent: 1, lastReturn: { days, type: 'muscle_strain' } });
  assert.deepEqual(at(25, 600), { level: 'low', reasons: [] });
  assert.deepEqual(at(25, 4000, 3), { level: 'very_high', reasons: ['recent_return', 'tired'] });
  assert.ok(at(25, 3500).level !== 'low' && at(36, 600).reasons.includes('age'));
  assert.deepEqual([settled(0, 0), settled(90, 0), settled(90, 675), settled(180, 0), settled(10, 5000)], [0, .5, 1, 1, 1]);
  assert.deepEqual([settled(0, 0, 'signing'), settled(45, 0, 'signing'), settled(45, 450, 'signing')], [0, .5, 1]);
  const kid = { playerId: '1', position: 'ST', secondary: [], heightCm: 180, foreign: false, condition: 1, skills: { passing: 50, finishing: 50, composure: 50, positioning: 50 } } as unknown as Candidate;
  assert.ok(toEngine(kid, 0, 0).skills.passing < toEngine(kid).skills.passing && toEngine(kid, 0, 0).skills.finishing === toEngine(kid).skills.finishing);
});

/** O clube de uma pessoa, no meio da temporada, com o motor de mentira. */
async function manager(t: Parameters<typeof freshDb>[0]) {
  fakeEngine(t);
  const db = await freshDb(t), u = await foundUniverse(db, { ...smallUniverse, countries: 1, confederations: 1 }, 5), s = await seed(db), user = s.users[0]!;
  await runTo(db, u.universeId, '2027-06-02'); // quarta-feira
  const { rows: [c] } = await db.query<{ club: string; team: string }>(`SELECT t.club_id club, t.id team FROM calendar.team_day d JOIN clubs.team t ON t.id = d.team_id AND t.category = 'men_first' WHERE t.universe_id = $1 AND d.world_day < '2027-06-02' GROUP BY t.id ORDER BY count(*) DESC, t.id LIMIT 1`, [u.universeId]);
  await claimClub(db, user, c!.club);
  const life = async () => SquadLife.parse(await squadLife(db, user, c!.team));
  return { db, user, rival: s.users[1]!, universe: u.universeId, team: c!.team, club: c!.club, life };
}

test('no mundo: papéis, conversas, capitão e plano individual, com limites, moral explicada e universo exportável', async (t) => {
  const { db, user, rival, universe, team, club, life } = await manager(t), before = await life();
  assert.ok(before.canLead && before.canTrain && before.talks.left === LIFE.talksPerWeek && before.talks.renewOn === '2027-06-07');
  assert.ok(before.captain && !before.captain.chosen && before.players.some((p) => p.load.minutes28 > 0) && before.players.every((p) => p.injured === (p.risk === null)));
  assert.ok(before.players.every((p) => p.talk.prefers === null && p.role.promised === null));
  for (const p of before.players) if (p.morale !== null && Math.abs(p.morale) < 1) assert.ok(Math.abs(p.reasons.reduce((n, r) => n + r.effect, 0) - p.morale) < .04, p.name);
  // Quem não entrou em campo jogou zero, e não os 90 minutos. O prazo dos jogos da moral passa dos 28 dias da carga: confere direto no banco.
  const { rows: played } = await db.query<{ id: string }>('SELECT DISTINCT player_id id FROM academy.match_minutes WHERE minutes > 0'), entered = new Set(played.map((r) => r.id));
  const unused = before.players.filter((p) => !entered.has(p.playerId) && p.role.games > 0);
  assert.ok(unused.length > 0 && unused.every((p) => p.role.playedShare === 0 && !p.reasons.some((r) => r.code === 'minutes' && r.effect > 0)), JSON.stringify(unused.map((p) => [p.name, p.role.playedShare])));
  await assert.rejects(squadLife(db, rival, team), code('forbidden'));

  const fit = before.players.filter((p) => p.morale !== null), star = fit.find((p) => p.role.sees === 'regular')!, other = fit.find((p) => p !== star && p.position !== 'GK' && p.playerId !== before.captain!.playerId)!;
  const of = (l: z.infer<typeof SquadLife>, id: string) => l.players.find((p) => p.playerId === id)!;
  await assert.rejects(putRole(db, rival, team, star.playerId, 'key'), code('forbidden'));
  await assert.rejects(putRole(db, user, team, '999999', 'key'), code('player_not_found'));
  const down = of(await putRole(db, user, team, star.playerId, 'backup'), star.playerId);
  assert.ok(down.morale! < star.morale! && down.reasons.some((r) => r.code === 'role' && r.effect < 0) && down.role.promised === 'backup');
  const up = of(await putRole(db, user, team, star.playerId, 'key'), star.playerId);
  assert.ok(up.role.promised === 'key' && up.role.nextChangeOn === null && up.morale! >= star.morale!, 'no mesmo dia pode voltar atrás');

  const met = await holdMeeting(db, user, team, 'support'), twice = await holdMeeting(db, user, team, 'support');
  assert.deepEqual([met.replayed, twice.replayed, twice.reaction, met.squad.meeting.last!.tone], [false, true, met.reaction, 'support']);
  assert.ok(met.squad.meeting.nextOn !== null);
  await assert.rejects(holdMeeting(db, user, team, 'demand'), code('too_soon'));
  await assert.rejects(holdMeeting(db, rival, team, 'support'), code('forbidden'));
  const named = await putCaptain(db, user, team, other.playerId);
  assert.deepEqual([named.captain!.playerId, named.captain!.chosen], [other.playerId, true]);
  const said = TalkResult.parse(await talkTo(db, user, team, star.playerId, 'praise')), again = await talkTo(db, user, team, star.playerId, 'praise');
  assert.deepEqual([said.replayed, again.replayed, again.reaction], [false, true, said.reaction]);
  assert.ok(of(said.squad, star.playerId).talk.prefers !== null && said.squad.talks.left === 2 && of(said.squad, star.playerId).talk.nextOn === '2027-06-16');
  await assert.rejects(talkTo(db, user, team, star.playerId, 'demand'), code('too_soon', /^retry_on:2027-06-16$/));
  const rest = fit.filter((p) => p !== star).slice(0, 3);
  // Duas pessoas ao mesmo tempo não passam do limite da semana.
  const race = await Promise.allSettled(rest.map((p) => talkTo(db, user, team, p.playerId, 'encourage')));
  assert.deepEqual(race.map((r) => r.status).sort(), ['fulfilled', 'fulfilled', 'rejected']);
  assert.ok(code('too_soon', /^team$/)((race.find((r) => r.status === 'rejected') as PromiseRejectedResult).reason));

  const planned = of(await putAthleteTraining(db, user, team, star.playerId, { load: 'rest', focus: null }), star.playerId);
  assert.deepEqual([planned.training.today.load, planned.training.tomorrow.load], ['auto', 'rest']);
  await assert.rejects(putAthleteTraining(db, user, team, other.playerId, { load: 'auto', focus: 'goalkeeping' }), (e: { code?: string; fields?: string[] }) => e.code === 'invalid_request' && e.fields?.[0] === 'focus');
  await putAthleteTraining(db, user, team, other.playerId, { load: 'extra', focus: 'physical' });
  const lineupMorale = async (db: Db) => (await db.query<{ n: number }>(`SELECT count(*)::int n FROM matches.lineup l JOIN matches.match m ON m.id = l.match_id JOIN calendar.fixture f ON f.id = m.fixture_id WHERE f.world_day >= '2027-06-02' AND l.morale IS NULL`)).rows[0]!.n;
  await runTo(db, universe, '2027-06-15'); // atravessa dois domingos: a semana usa o plano individual
  assert.equal(await lineupMorale(db), 0);
  const later = await life();
  assert.deepEqual([of(later, star.playerId).training.today.load, of(later, other.playerId).training.today], ['auto', { load: 'extra', focus: 'physical' }]);
  assert.equal(later.talks.left, LIFE.talksPerWeek);
  await assert.rejects(putRole(db, user, team, star.playerId, 'rotation'), code('too_soon', /^retry_on:2027-07-02$/));
  await assert.rejects(putCaptain(db, user, team, star.playerId), code('too_soon'));
  assert.equal((await db.query(`SELECT 1 FROM platform.audit WHERE action LIKE 'squad.%' AND actor_user_id = $1`, [user])).rowCount, 7);
  assert.equal((await getProfile(db, user)).id, user);

  // Boletim: compara com o retrato de ontem à noite e não mostra nada a quem não treina o clube.
  // Um atleta cansado desde ontem garante o que contar, sem depender de sorte no treino da semana.
  await db.query('UPDATE academy.condition SET fatigue = 5000 WHERE player_id = $1', [star.playerId]);
  const report = DayReport.parse(await dayReport(db, user, team));
  assert.deepEqual([report.compared, report.since], [true, '2027-06-14']);
  assert.ok(report.players.length > 0 && report.players.every((p) => p.condition || p.morale || p.injury || p.match || p.gained.length), JSON.stringify(report.players[0]));
  for (const p of report.players) if (p.condition) assert.ok(Math.abs(p.condition.now - p.condition.before) >= .02, p.name);
  await assert.rejects(dayReport(db, rival, team), code('forbidden'));
  assert.equal((await db.query('SELECT 1 FROM squad.day_note WHERE day < $1::date - 29', ['2027-06-15'])).rowCount, 0);
  // Depois de um dia de jogo, o boletim traz o placar e como cada um entrou em campo.
  const game = (await db.query<{ day: string }>(`SELECT d.world_day::text "day" FROM calendar.team_day d WHERE d.team_id = $1 AND d.world_day >= '2027-06-15' ORDER BY d.world_day LIMIT 1`, [team])).rows[0]!;
  await runTo(db, universe, new Date(Date.parse(game.day) + 86_400_000).toISOString().slice(0, 10));
  const after = DayReport.parse(await dayReport(db, user, team)), on = after.players.filter((p) => p.match);
  assert.ok(after.match && on.length >= 11 && on.every((p) => p.match!.condition !== null && p.match!.minutes > 0), JSON.stringify(after.match));

  // O mesmo jogo lido pela partida: antes e depois de cada um, e em quantos dias o cansado volta.
  const fixture = (await db.query<{ id: string }>('SELECT fixture_id id FROM calendar.team_day WHERE team_id = $1 AND world_day = $2', [team, game.day])).rows[0]!.id;
  const read = MatchReport.parse(await matchReport(db, user, team, fixture)), ran = read.players.filter((p) => p.minutes > 0);
  assert.equal(ran.length, on.length);
  assert.ok(ran.every((p) => p.condition.before !== null && p.condition.after !== null && p.condition.after < p.condition.before), JSON.stringify(ran[0]));
  assert.ok(ran.some((p) => p.daysToFit !== null && p.daysToFit >= 2 && p.daysToFit <= 10), JSON.stringify(ran.map((p) => [p.condition.after, p.daysToFit])));
  assert.ok(read.players.every((p) => (p.condition.after ?? 1) < .9 || p.daysToFit === null));
  await assert.rejects(matchReport(db, rival, team, fixture), code('forbidden'));
  await assert.rejects(matchReport(db, user, team, '999999999'), code('match_not_found'));
  // Balanço da temporada: só do próprio clube, e as contas fecham com os jogos.
  const review = SeasonReview.parse(await seasonReview(db, user, team, null));
  assert.ok(review.season !== null && review.matches > 0 && review.from! <= review.to!);
  assert.equal(review.setups.reduce((n, x) => n + x.played, 0), review.matches);
  assert.ok(review.setups.every((x) => x.won + x.drawn + x.lost === x.played));
  assert.equal(review.condition.fresh.matches + review.condition.tired.matches, review.matches);
  assert.ok(review.substitutions.opponents !== null && review.trainingIntensity !== null && review.trainingIntensity >= 0);
  await assert.rejects(seasonReview(db, rival, team, null), code('forbidden'));
  assert.deepEqual((await seasonReview(db, user, team, '1999')).matches, 0);

  // Resultado do treino: a semana e o mês, o resumo do grupo, e nada para quem não treina o clube.
  const results = TrainingResults.parse(await trainingResults(db, user, team));
  for (const p of [results.week, results.month]) {
    assert.ok(p.players.length >= 11 && p.summary.players === p.players.length && p.plans.length >= 1 && p.since !== null, JSON.stringify(p.summary));
    assert.equal(p.summary.improved, p.players.filter((x) => x.level && x.level.now > x.level.before).length);
    // Todo mundo que recuou tem um motivo, e quem tem 30 anos ou mais é contado pela idade.
    assert.equal(Object.values(p.summary.declinedWhy).reduce((a, b) => a + b), p.summary.focusDeclined);
    assert.ok(p.players.some((x) => x.minutes > 0 && x.condition && x.risk));
  }
  assert.ok(results.week.from > results.month.from && results.month.players.some((x) => x.changes.some((c) => c.progress !== 0)));
  assert.ok(results.month.matches.length > 0 && results.month.matches.every((m) => m.sharpness === 0 && m.head === 0 && m.condition === 0), 'sem plano marcado, o jogo não muda');
  await assert.rejects(trainingResults(db, rival, team), code('forbidden'));

  const dir = await mkdtemp(join(tmpdir(), 'wfe-life-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const copy = (await importUniverse(db, await exportUniverse(db, universe, join(dir, 'u')).then(() => join(dir, 'u')))).universeId;
  for (const table of ['squad.role_promise', 'squad.captain', 'squad.talk', 'squad.meeting', 'academy.athlete_plan'])
    assert.deepEqual((await db.query<{ n: number }>(`SELECT count(*)::int n FROM ${table} WHERE universe_id = ANY($1) GROUP BY universe_id`, [[universe, copy]])).rows.map((r) => r.n).length, 2, table);
  assert.ok(club);
});

test('treino individual: escolher, ver o antes e o hoje, parar; goleiro não treina pênalti', async (t) => {
  const { db, user, universe, team } = await manager(t);
  const life = async () => SquadLife.parse(await squadLife(db, user, team));
  const squad = (await life()).players, keeper = squad.find((p) => p.drillOptions.includes('goalkeeping'))!, other = squad.find((p) => p.drillOptions.includes('freeKick'))!;
  await assert.rejects(putAthleteTraining(db, user, team, keeper.playerId, { load: 'auto', focus: null, drill: 'penalty' }), code('invalid_request'));
  await putAthleteTraining(db, user, team, other.playerId, { load: 'auto', focus: null, drill: 'freeKick' });
  await putAthleteTraining(db, user, team, keeper.playerId, { load: 'auto', focus: null, drill: 'composure' });
  await runTo(db, universe, '2027-08-30');
  const now = (await life()).players.find((p) => p.playerId === other.playerId)!;
  assert.ok(now.drill?.name === 'freeKick' && now.drill.now >= now.drill.before + 1, JSON.stringify(now.drill));
  assert.ok(now.drill!.toNext >= 0 && now.drill!.toNext < 1 && (now.drill!.weeks === null || now.drill!.weeks >= 1), JSON.stringify(now.drill));
  // Sem o campo, continua; com nulo, para.
  await putAthleteTraining(db, user, team, other.playerId, { load: 'light', focus: null });
  assert.equal((await life()).players.find((p) => p.playerId === other.playerId)!.drill?.since, now.drill!.since);
  await putAthleteTraining(db, user, team, other.playerId, { load: 'auto', focus: null, drill: null });
  assert.equal((await life()).players.find((p) => p.playerId === other.playerId)!.drill, null);
});

test('descanso acaba sozinho: com o atleta recuperado ou no sétimo dia, e o boletim avisa quem voltou', async (t) => {
  const { db, user, team, universe } = await manager(t);
  const life = async () => SquadLife.parse(await squadLife(db, user, team));
  // Os dois últimos da lista, que não jogam nestes dias: entrar em campo adia a volta.
  const [fresh, tired] = (await life()).players.map((p) => p.playerId).slice(-2) as [string, string];
  for (const id of [fresh, tired]) await putAthleteTraining(db, user, team, id, { load: 'rest', focus: null });
  const today = async () => (await db.query<{ d: string }>('SELECT current_day::text d FROM world.universe WHERE id = $1', [universe])).rows[0]!.d;
  const start = await today();
  // Quem está exausto fica em descanso o prazo inteiro; o descansado volta depois do primeiro dia parado.
  const exhaust = () => db.query('UPDATE academy.condition SET fatigue = 10000 WHERE player_id = $1', [tired]);
  const load = async (id: string) => (await life()).players.find((p) => p.playerId === id)!.training.today.load;
  const back: Record<string, number> = {};
  for (let n = 1; n <= 10; n++) {
    await exhaust();
    await runTo(db, universe, new Date(Date.parse(`${start}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10));
    const report = DayReport.parse(await dayReport(db, user, team));
    for (const p of report.rested) {
      // Dias parado (o plano vale a partir do dia seguinte ao pedido), e a condição de quando começou e de agora.
      assert.ok(p.days === n - 1 && p.condition.before !== null && p.condition.now !== null, JSON.stringify(p));
      back[p.playerId] ??= n;
    }
  }
  // Quem jogou na véspera leva um dia a mais; o exausto fica o prazo inteiro.
  assert.ok(back[fresh] === 2 || back[fresh] === 3, `${back[fresh]}`);
  assert.equal(back[tired], 1 + REST.days);
  assert.deepEqual([await load(fresh), await load(tired)], ['auto', 'auto']);
});

test('o banco e o modelo fazem a mesma conta do dia, com qualquer plano e cansaço', async (t) => {
  const { db, user, universe, team } = await manager(t);
  const ids = (await squadLife(db, user, team)).players.map((p) => p.playerId), loads = ['auto', 'rest', 'light', 'normal', 'extra'] as const;
  for (const [i, id] of ids.entries()) await putAthleteTraining(db, user, team, id, { load: loads[i % 5]!, focus: null });
  await runTo(db, universe, '2027-06-03');
  for (const [i, id] of ids.entries()) await db.query('UPDATE academy.condition SET fatigue = $2 WHERE player_id = $1', [id, 700 * i % 9000]);
  const { rows } = await db.query<{ id: string; minutes: number; age: number; stamina: number; out: boolean }>(
    `SELECT p.id, '2027-06-03'::date - p.birth_date age, (SELECT stamina FROM players.attribute_history h WHERE h.player_id = p.id ORDER BY effective_on DESC LIMIT 1) stamina,
       EXISTS (SELECT 1 FROM medical.injury i WHERE i.player_id = p.id AND i.injured_on < '2027-06-03' AND i.returned_on IS NULL) "out" FROM players.player p WHERE id = ANY($1)`, [ids]);
  await runTo(db, universe, '2027-06-04');
  const { recoveryOf } = await import('../src/modules/academy/condition.ts');
  for (const r of rows) {
    const i = ids.indexOf(r.id), minutes = (await db.query<{ n: number }>(`SELECT coalesce(sum(minutes), 0)::int n FROM academy.match_minutes WHERE player_id = $1 AND counts_on = '2027-06-03'`, [r.id])).rows[0]!.n;
    const { rows: [now] } = await db.query<{ f: number }>('SELECT fatigue f FROM academy.condition WHERE player_id = $1', [r.id]);
    assert.equal(now!.f, nextFatigue(700 * i % 9000, minutes, 50, recoveryOf(r.age, r.stamina), r.out, loads[i % 5]!), `${loads[i % 5]} ${700 * i % 9000}`);
  }
});

test('quem sobe da base aparece em adaptação; quem já era do profissional, não', async (t) => {
  const { db, user, universe, team, club } = await manager(t);
  assert.ok((await squadLife(db, user, team)).players.every((p) => p.settling === null));
  const { rows: [kid] } = await db.query<{ id: string }>(`SELECT s.player_id id FROM academy.squad_member s JOIN clubs.team t ON t.id = s.team_id WHERE t.club_id = $1 AND t.category = 'men_u20' AND s.period @> '2027-06-02'::date ORDER BY s.player_id DESC LIMIT 1`, [club]);
  // Direto no elenco: a base deste mundo pequeno está no mínimo e a pessoa não poderia tirar ninguém dela.
  await inTx(db, (tx) => movePlayer(tx, { universeId: universe, playerId: kid!.id, teamId: team, on: '2027-06-03' }));
  await runTo(db, universe, '2027-06-12');
  const p = (await squadLife(db, user, team)).players.find((x) => x.playerId === kid!.id)!;
  assert.ok(p.settling!.since === '2027-06-03' && p.settling!.kind === 'academy' && p.settling!.percent >= 5 && p.settling!.percent < 40, JSON.stringify(p.settling));
});

test('mentor: só um veterano com liderança, livre, para um garoto; ajuda na adaptação e na evolução, e acaba quando ele deixa a equipe', async (t) => {
  const { db, user, rival, universe, team, club, life } = await manager(t);
  const { rows: kids } = await db.query<{ id: string }>(`SELECT s.player_id id FROM academy.squad_member s JOIN clubs.team t ON t.id = s.team_id WHERE t.club_id = $1 AND t.category = 'men_u20' AND s.period @> '2027-06-02'::date ORDER BY s.player_id DESC LIMIT 2`, [club]);
  for (const k of kids) await inTx(db, (tx) => movePlayer(tx, { universeId: universe, playerId: k.id, teamId: team, on: '2027-06-03' }));
  await runTo(db, universe, '2027-06-04');
  const [kid, twin] = kids.map((k) => k.id) as [string, string], squad = await life(), of = (l: z.infer<typeof SquadLife>, id: string) => l.players.find((p) => p.playerId === id)!;
  const guide = squad.players.find((p) => p.canBeMentor)!, green = squad.players.find((p) => !p.canBeMentor && p.playerId !== kid)!, adult = squad.players.find((p) => !p.canHaveMentor && p !== guide)!;
  assert.ok(guide && of(squad, kid).canHaveMentor && of(squad, kid).mentor === null && of(squad, kid).mentorChangeOn === null && !of(squad, kid).canBeMentor);
  const bad = (field: string) => (e: { code?: string; fields?: string[] }) => e.code === 'invalid_request' && e.fields?.[0] === field;
  await assert.rejects(putMentor(db, rival, team, kid, guide.playerId), code('forbidden'));
  await assert.rejects(putMentor(db, user, team, kid, green.playerId), bad('mentor'));
  await assert.rejects(putMentor(db, user, team, adult.playerId, guide.playerId), bad('pupil'));
  const chosen = await putMentor(db, user, team, kid, guide.playerId);
  assert.deepEqual([of(chosen, kid).mentor?.playerId, of(chosen, kid).mentor?.name, of(chosen, guide.playerId).canBeMentor], [guide.playerId, guide.name, false]);
  await assert.rejects(putMentor(db, user, team, twin, guide.playerId), bad('mentor_busy'));
  await runTo(db, universe, '2027-06-20');
  const later = await life();
  assert.ok(of(later, kid).settling!.percent > 0);
  // O mesmo garoto, sem o mentor, estaria mais atrás.
  const mine = of(later, kid).settling!.percent, second = later.players.find((p) => p.canBeMentor);
  const grow = async () => inTx(db, async (tx) => (await motivation(tx, universe, '2027-06-20')).get(kid) ?? 1), helped = await grow();
  assert.equal(of(later, kid).mentorChangeOn, '2027-07-04');
  const without = await putMentor(db, user, team, kid, null);
  assert.ok(of(without, kid).mentor === null && of(without, kid).settling!.percent < mine, `${of(without, kid).settling!.percent} ${mine}`);
  assert.ok(Math.abs(helped / await grow() - LIFE.mentor.growth) < 1e-9);
  // Encerrar não livra da espera.
  assert.equal(of(without, kid).mentorChangeOn, '2027-07-04');
  await assert.rejects(putMentor(db, user, team, kid, (second ?? guide).playerId), code('too_soon', /^retry_on:2027-07-04$/));
  // Quem saiu da equipe deixa de ser mentor sozinho.
  await putMentor(db, user, team, twin, guide.playerId);
  await db.query(`UPDATE academy.squad_member SET period = daterange(lower(period), '2027-06-20') WHERE player_id = $1 AND upper_inf(period)`, [guide.playerId]);
  assert.equal((await mentorsOf(db, [team], '2027-06-20')).length, 0);
  assert.equal((await lastMentors(db, team, '2027-06-20')).size, 0); // e a escolha volta a ser livre
});

test('contrato perto do fim aparece no dia a dia, e some para quem renova', async (t) => {
  const { db, user, team, club } = await manager(t), day = (await squadLife(db, user, team)).currentDay;
  const [a, b] = (await squadLife(db, user, team)).players, end = (id: string, days: number) => db.query(`UPDATE contracts.contract SET period = daterange(lower(period), $3::date + $4::int) WHERE player_id = $1 AND club_id = $2 AND period @> $3::date`, [id, club, day, days]);
  await end(a!.playerId, 184);
  await end(b!.playerId, 185);
  const seen = async (id: string) => SquadLife.parse(await squadLife(db, user, team)).players.find((p) => p.playerId === id)!.contractEnding;
  assert.ok(await seen(a!.playerId) !== null, 'faltam 183 dias');
  assert.equal(await seen(b!.playerId), null, 'faltam 184 dias');
  await end(a!.playerId, 900);
  assert.equal(await seen(a!.playerId), null);
});

test('volante e meia de ofício jogam no meio-campo quase como em casa', () => {
  const at = (position: string, slot: string, secondary: string[] = []) => familiarity({ position, secondary } as Candidate, slot);
  assert.deepEqual([at('CM', 'CM'), at('DM', 'CM'), at('AM', 'CM'), at('RW', 'CM'), at('DM', 'RW'), at('DM', 'CB'), at('DM', 'CB', ['CB'])], [1, .95, .95, .88, .88, .75, .95]);
});

test('cada um espera minutos pelo lugar na posição: há duas vagas de zagueiro, e o terceiro disputa', () => {
  const man = (playerId: string, position: string, v: number, condition = 1): Candidate => ({ playerId, position, secondary: [], heightCm: 180, foreign: false, condition,
    skills: Object.fromEntries(['pace', 'acceleration', 'stamina', 'strength', 'passing', 'dribbling', 'finishing', 'tackling', 'positioning', 'goalkeeping', 'composure'].map((k) => [k, v])) as Candidate['skills'] });
  // Os zagueiros são os melhores do elenco, e o segundo está exausto hoje.
  const squad = [man('1', 'GK', 60), man('2', 'GK', 59), man('3', 'CB', 67), man('4', 'CB', 66, .2), man('5', 'CB', 65), man('6', 'CB', 64), man('7', 'RB', 60), man('8', 'LB', 60), man('9', 'RW', 60), man('10', 'LW', 60), man('11', 'DM', 60), man('12', 'CM', 59),
    man('13', 'CM', 50), man('14', 'ST', 60), man('15', 'ST', 59), man('16', 'ST', 40), man('17', 'RB', 40), man('18', 'LB', 40), man('19', 'RW', 40), man('20', 'LW', 40), man('21', 'AM', 40), man('22', 'CB', 30)];
  const p = placesOf(squad), at = (place: string) => [...p].filter(([, x]) => x === place).map(([id]) => id);
  assert.deepEqual(at('eleven'), ['1', '3', '4', '7', '8', '9', '10', '11', '12', '14', '15']);
  assert.deepEqual([p.get('5'), p.get('2'), p.get('22'), at('second').length], ['second', 'out', 'out', 7], 'o terceiro zagueiro disputa, o goleiro reserva não reveza');
  assert.ok([...placesOf(squad.slice(0, 9)).values()].every((x) => x === 'eleven'), 'sem onze atletas, todos jogam');
});

test('auxiliar: ligado, dá descanso ao exausto e alivia o cansado, respeita a escolha da pessoa e desfaz ao desligar', async (t) => {
  const { db, user, rival, team, universe } = await manager(t);
  const life = async () => SquadLife.parse(await squadLife(db, user, team));
  const [spent, tired, chosen] = (await life()).players.filter((p) => !p.injured).map((p) => p.playerId) as [string, string, string];
  await assert.rejects(putAssistant(db, rival, team, { on: true }), code('forbidden'));
  assert.equal(SquadLife.parse(await putAssistant(db, user, team, { on: true })).assistant, true);
  await putAthleteTraining(db, user, team, chosen, { load: 'extra', focus: null });
  const set = (id: string, fatigue: number) => db.query('UPDATE academy.condition SET fatigue = $2 WHERE player_id = $1', [id, fatigue]);
  await set(spent, 10000); await set(tired, 3400); await set(chosen, 10000);
  const d = (await db.query<{ d: string }>('SELECT current_day::text d FROM world.universe WHERE id = $1', [universe])).rows[0]!.d;
  await runTo(db, universe, new Date(Date.parse(`${d}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10));
  const load = async (id: string) => (await life()).players.find((p) => p.playerId === id)!.training.today.load;
  const report = DayReport.parse(await dayReport(db, user, team));
  assert.equal(report.assistant.on, true);
  assert.equal(await load(chosen), 'extra');
  assert.ok(report.assistant.rest.some((p) => p.playerId === spent), JSON.stringify(report.assistant));
  assert.ok([...report.assistant.rest, ...report.assistant.light].some((p) => p.playerId === tired), JSON.stringify(report.assistant));
  assert.equal(await load(spent), 'rest');
  await putAssistant(db, user, team, { on: false });
  assert.equal((await life()).players.find((p) => p.playerId === spent)!.training.tomorrow.load, 'auto');
  assert.equal((await life()).players.find((p) => p.playerId === chosen)!.training.tomorrow.load, 'extra');
});
