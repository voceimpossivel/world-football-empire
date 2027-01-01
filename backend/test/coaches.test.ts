import test from 'node:test';
import assert from 'node:assert/strict';
import { claimClub } from '../src/app/claims.ts';
import { club } from '../src/app/reads.ts';
import { smallUniverse } from '../src/app/universe/generate.ts';
import { advanceDay, openDay } from '../src/app/world/clock.ts';
import { foundUniverse } from '../src/app/world/found.ts';
import { rested } from '../src/app/world/coaches.ts';
import { candidates, pickLineup, type Candidate } from '../src/app/world/lineup.ts';
import { completeMatch, LiveMatch, kickOff, rollback, savePreferred, verifyReplay, type LineupOrders } from '../src/modules/matches/contract.ts';
import { planMatch, planReactions, planSwaps, restCount, WHEN, plansOfMatch, STYLES, type OwnTeam, type Rival } from '../src/modules/staff/contract.ts';
import { inTx, type Db } from '../src/platform/db.ts';
import { freshDb, seed, walkTo } from './support.ts';

const COUNTRY = { ...smallUniverse, countries: 1, confederations: 1 }, DAY = '2027-02-01';
const rows = async <T extends object>(db: Db, sql: string, args: unknown[] = []): Promise<T[]> => (await db.query<T>(sql, args)).rows;
const coaches = (db: Db, u: string) => rows<{ club: string; name: string; style: string; reputation: number }>(db, 'SELECT c.name club, s.name, s.style, s.reputation FROM staff.coach s JOIN clubs.club c ON c.id = s.club_id WHERE s.universe_id = $1 ORDER BY 1', [u]);

test('o plano: cada instrução é a soma dos motivos, e o rival só pesa pelo que é público', () => {
  const fit = { '4-4-2': 6000, '4-3-3': 6000, '3-5-2': 6000 }, own: OwnTeam = { reputation: 50, home: true, fit, condition: 85 }, rival: Rival = { reputation: 50, points: 0, games: 0 };
  const codes = (o: Partial<OwnTeam>, r: Partial<Rival> = {}) => planMatch('balanced', { ...own, ...o }, { ...rival, ...r }).reasons.slice(2).map((x) => x.code);
  assert.deepEqual(codes({}), []);
  assert.deepEqual([codes({ reputation: 56 }), codes({ reputation: 55 }), codes({ reputation: 56, home: false })], [['favourite'], [], []], 'o mando conta');
  assert.deepEqual(codes({ reputation: 44, home: false }), ['underdog']);
  assert.deepEqual([codes({}, { points: 6, games: 2 }), codes({}, { points: 7, games: 3 }), codes({}, { points: 1, games: 3 })], [[], ['rival_in_form'], ['rival_out_of_form']]);
  assert.deepEqual([codes({ condition: 74 }), codes({ condition: 92 })], [['tired'], ['fresh']]);
  assert.deepEqual([44, 50, 56].map((reputation) => planMatch('counter', { ...own, home: reputation > 44, reputation }, rival).formation), ['4-4-2', '3-5-2', '4-3-3'], 'azarão, parelho, favorito');
  // A formação preferida vale até o elenco render bem mais em outra.
  assert.equal(planMatch('counter', own, rival).formation, '3-5-2');
  assert.equal(planMatch('counter', { ...own, fit: { ...fit, '3-5-2': 5850 } }, rival).formation, '4-4-2');
  assert.equal(new Set(STYLES.map((s) => JSON.stringify(planMatch(s, own, rival)))).size, STYLES.length);
  for (const s of STYLES) for (const reputation of [1, 45, 100]) for (const condition of [10, 80, 100]) for (const points of [0, 7, 15]) {
    const p = planMatch(s, { ...own, reputation, condition }, { ...rival, points, games: 5 });
    for (const k of ['line', 'width', 'intensity'] as const) { assert.equal(p[k], p.reasons.reduce((n, r) => n + Number(r[k] ?? 0), 0)); assert.ok(p[k] >= 0 && p[k] <= 100); }
  }
  // Sai quem tem menos fôlego, uma vez cada, e só por reserva à altura.
  const swap = (out: number, into: number, stamina: number, inRating = 6000) => ({ out, in: into, stamina, outRating: 6000, inRating });
  const all = [swap(3, 12, 50), swap(3, 13, 50), swap(4, 12, 40), swap(5, 14, 30, 5099), swap(6, 14, 60), swap(7, 15, 70), swap(8, 16, 80)];
  assert.deepEqual(planSwaps('balanced', all, 5).map((s) => [s['minute'], s['out'], s['in']]), [[60, 4, 12], [70, 3, 13], [78, 6, 14]]);
  assert.deepEqual(planSwaps('balanced', all, 1).length, 1);
});

test('reações: atrás no placar o time avança, na frente recua, e nenhum valor sai da escala', () => {
  const at = (plan: { line: number; width: number; intensity: number }) => planReactions(plan), normal = at({ line: 50, width: 50, intensity: 54 });
  const of = (when: string, minute: number) => normal.find((r) => r.when === when && r.minute === minute)!;
  assert.ok(of('losing', 60).line! > 50 && of('losing', 75).line! > of('losing', 60).line!);
  assert.ok(of('winning', 75).line! < 50 && of('fewer_players', 61).line! < 50);
  assert.deepEqual([of('drawing', 75).line, of('drawing', 75).intensity], [50, 54], 'empatou: volta ao plano');
  for (const extreme of [{ line: 0, width: 0, intensity: 0 }, { line: 100, width: 100, intensity: 100 }])
    for (const r of at(extreme)) for (const v of [r.line, r.intensity]) assert.ok(v === undefined || (Number.isInteger(v) && v >= 0 && v <= 100));
});

test('poupar: só contra rival bem mais fraco, os mais cansados antes, e nunca a ponto de desmontar o time', () => {
  const rival: Rival = { reputation: 40, points: 0, games: 0 };
  assert.deepEqual([40, 59, 60, 67, 95, 100].map((reputation) => restCount({ reputation }, rival)), [0, 0, 1, 1, 5, 6]);
  const skills = (v: number) => Object.fromEntries(['pace', 'acceleration', 'stamina', 'strength', 'passing', 'dribbling', 'finishing', 'tackling', 'positioning', 'composure', 'goalkeeping'].map((k) => [k, v])) as unknown as Candidate['skills'];
  const positions = ['GK', 'RB', 'CB', 'CB', 'LB', 'RW', 'CM', 'CM', 'LW', 'ST', 'ST'] as const;
  const squad = (reserve: number): Candidate[] => [70, reserve].flatMap((level, half) => positions.map((position, i) => ({ playerId: String(100 * half + i + 1), position, secondary: [], heightCm: 180, condition: half === 0 && i === 7 ? .95 : 1, skills: skills(level) }) as unknown as Candidate));
  const ids = (n: number, reserve: number) => rested(squad(reserve), n).map((c) => c.playerId);
  assert.deepEqual([ids(0, 68), ids(1, 68)], [[], ['8']], 'o cansado sai primeiro');
  assert.equal(ids(5, 68).length, 5);
  assert.ok(!ids(8, 68).includes('1'), 'o goleiro joga');
  assert.ok(ids(8, 30).length < 4, 'reserva fraca demais: poupa menos');
});

test('todo clube nasce com treinador; universo antigo ganha os mesmos ao abrir o dia', async (t) => {
  const [a, b] = [await freshDb(t), await freshDb(t)], ua = (await foundUniverse(a, COUNTRY, 7)).universeId;
  await foundUniverse(b, COUNTRY, 8); // desloca os ids
  const ub = (await foundUniverse(b, COUNTRY, 7)).universeId, born = await coaches(a, ua);
  assert.equal(born.length, 8);
  assert.ok(new Set(born.map((c) => c.name)).size > 6 && new Set(born.map((c) => c.style)).size >= 3, JSON.stringify(born));
  await b.query('DELETE FROM staff.coach WHERE universe_id = $1', [ub]);
  const user = (await rows<{ id: string }>(b, `INSERT INTO identity.app_user (handle) VALUES ('ana') RETURNING id`))[0]!.id, some = (await rows<{ id: string; name: string }>(b, 'SELECT id, name FROM clubs.club WHERE universe_id = $1 ORDER BY id LIMIT 1', [ub]))[0]!;
  assert.equal((await club(b, user, some.id)).coach, null);
  await advanceDay(b, ub);
  assert.deepEqual(await coaches(b, ub), born);
  const { name, style } = born.find((c) => c.club === some.name)!;
  assert.deepEqual((await club(b, user, some.id)).coach, { name, style });
});

test('a tática salva pela pessoa não muda o plano do rival; sem nada salvo, o clube dela joga como sempre', async (t) => {
  const plans = await Promise.all(([null, { formation: '3-5-2', line: 90, width: 10, intensity: 90 }] as (LineupOrders | null)[]).map(async (orders) => {
    const db = await freshDb(t), u = (await foundUniverse(db, COUNTRY, 7)).universeId;
    await walkTo(db, u, DAY);
    const g = (await rows<{ id: string; home: string; away: string; club: string }>(db, `SELECT f.id, f.home_team_id home, f.away_team_id away, t.club_id club FROM calendar.fixture f JOIN clubs.team t ON t.id = f.home_team_id
      WHERE f.universe_id = $1 AND f.world_day >= $2 AND f.category = 'men_first' ORDER BY f.world_day, f.id LIMIT 1`, [u, DAY]))[0]!;
    await walkTo(db, u, (await rows<{ d: string }>(db, 'SELECT world_day::text d FROM calendar.fixture WHERE id = $1', [g.id]))[0]!.d);
    const user = (await rows<{ id: string }>(db, `INSERT INTO identity.app_user (handle) VALUES ('ana') RETURNING id`))[0]!.id;
    await claimClub(db, user, g.club);
    const day = (await rows<{ d: string }>(db, 'SELECT current_day::text d FROM world.universe WHERE id = $1', [u]))[0]!.d;
    const usual = pickLineup((await candidates(db, [g.home], day)).get(g.home)!, 7)!.map((c) => c.playerId);
    if (orders) await inTx(db, (tx) => savePreferred(tx, { teamId: g.home, universeId: u, version: 0, playerIds: usual, orders, userId: user }));
    await openDay(db, u);
    const match = (await rows<{ id: string }>(db, 'SELECT id FROM matches.match WHERE fixture_id = $1', [g.id]))[0]!.id;
    assert.deepEqual((await rows<{ p: string }>(db, 'SELECT player_id p FROM matches.lineup WHERE match_id = $1 AND side = 0 ORDER BY roster_index', [match])).map((r) => r.p), usual);
    assert.equal((await rows(db, 'SELECT 1 FROM matches.command WHERE match_id = $1 AND side = 0 AND NOT helper', [match])).length, orders ? 4 : 0);
    // As trocas da comissão vêm à parte, sem autor, e não mudam com a tática salva nem contam como plano de treinador.
    const helped = await rows<{ type: number; user: string | null }>(db, 'SELECT type, user_id "user" FROM matches.command WHERE match_id = $1 AND side = 0 AND helper', [match]);
    assert.ok(helped.length > 0 && helped.every((c) => c.type === 4 && c.user === null), JSON.stringify(helped));
    const saved = await plansOfMatch(db, match);
    assert.deepEqual(saved.map((p) => p.side), [1], 'o treinador da IA não fala pelo clube da pessoa');

    // O que foi guardado é o que o motor recebeu e aplicou, trocas inclusive, e a partida se refaz igual.
    const { formation, line, width, intensity, reasons } = saved[0]!, sent = await rows<{ type: number; a: number; b: number; tick: number; when: number }>(db, 'SELECT type, a, b, received_tick::int tick, only_when "when" FROM matches.command WHERE match_id = $1 AND side = 1 AND user_id IS NULL ORDER BY seq', [match]);
    const swaps = reasons.filter((r) => r.code === 'substitution');
    assert.ok(swaps.length > 0);
    // As duas trocas por placar vêm depois das de cansaço: perdendo (1) entra um atacante, vencendo (3) um defensor.
    const byScore = sent.filter((o) => o.type === 4 && o.when !== 0);
    assert.ok(byScore.every((o) => (o.when === 1 || o.when === 3) && o.tick === 75 * 3000), JSON.stringify(byScore));
    assert.deepEqual(sent.filter((o) => !byScore.includes(o)), [...[['4-4-2', '4-3-3', '3-5-2'].indexOf(formation), line, width, intensity].map((a, type) => ({ type, a, b: 0, tick: 0, when: 0 })),
      ...swaps.map((s) => ({ type: 4, a: s['out'], b: s['in'], tick: Number(s['minute']) * 3000, when: 0 })),
      ...planReactions({ line, width, intensity }).flatMap((r) => [[1, r.line], [3, r.intensity]].flatMap(([type, a]) => (a === undefined ? [] : [{ type, a, b: 0, tick: r.minute * 3000, when: WHEN[r.when] }])))]);
    assert.deepEqual(new Set(sent.map((o) => o.when)), new Set([0, 1, 2, 3, 5, 6]));
    if (orders) {
      await completeMatch(db, match);
      const applied = await rows<{ seq: number; type: string }>(db, `SELECT command_seq seq, type FROM matches.match_event WHERE match_id = $1 AND side = 1 AND type LIKE 'command\\_%' ORDER BY ordinal`, [match]);
      assert.deepEqual(applied.map((e) => e.seq).sort((x, y) => x - y), sent.map((_, i) => i + 1));
      assert.ok(applied.slice(0, 4).every((e) => e.type === 'command_applied'));
      assert.equal((await verifyReplay(db, match)).ok, true);
    }
    return { formation, line, width, intensity, reasons };
  }));
  assert.deepEqual(plans[0], plans[1]);
});

test('o banco recusa ordem de treinador em clube de pessoa, plano de outro clube e plano reescrito', async (t) => {
  const db = await freshDb(t), s = await seed(db); // mandante de pessoa, visitante da IA
  const order = (side: number) => db.query(`INSERT INTO matches.command (match_id, side, seq, client_key, received_tick, type, a) VALUES ($1,$2,1,gen_random_uuid(),0,1,60)`, [s.match, side]);
  await assert.rejects(order(0), /run by a person/);
  await order(1);
  const coach = (await rows<{ id: string }>(db, `INSERT INTO staff.coach (universe_id, club_id, name, style, reputation) VALUES ($1,$2,'Tel Orim','wide',50) RETURNING id`, [s.universe, s.clubs[1]]))[0]!.id;
  const plan = (side: number) => db.query(`INSERT INTO staff.match_plan VALUES ($1,$2,$3,0,50,50,50,'[{"code":"style"}]')`, [s.match, side, coach]);
  await assert.rejects(plan(0), /does not work for side 0/);
  await plan(1);
  await assert.rejects(db.query('UPDATE staff.match_plan SET line = 1'), /append-only/);
});

test('ao vivo, com queda e volta no tempo: a troca marcada antes do apito acontece uma vez', async (t) => {
  const db = await freshDb(t), s = await seed(db);
  await db.query(`INSERT INTO matches.command (match_id, side, seq, client_key, received_tick, type, a, b) VALUES ($1,1,1,gen_random_uuid(),0,1,60,0), ($1,1,2,gen_random_uuid(),3000,4,9,12)`, [s.match]);
  await kickOff(db, s.match);
  const first = await LiveMatch.open(db, s.match);
  await first.advanceTo(3500);
  await first.stop();
  assert.equal((await rollback(db, { matchId: s.match, toTick: 1000, reason: 'agreement', note: 'combinado', actorUserId: s.users[0]! })).voided, 0);
  const again = await LiveMatch.open(db, s.match);
  await again.advanceTo(1e9);
  await again.finish(); // só aceita se o registro refizer o que foi mostrado
  await again.stop();
  assert.deepEqual((await rows(db, `SELECT command_seq seq, type, tick::int FROM matches.match_event WHERE side = 1 AND type LIKE 'command\\_%' ORDER BY ordinal`)), [{ seq: 1, type: 'command_applied', tick: 5 }, { seq: 2, type: 'command_applied', tick: 3005 }]);
  assert.equal((await verifyReplay(db, s.match)).ok, true);
});

test('trocas de cansaço e de placar nunca reaproveitam reserva nem quem já saiu: nenhuma ordem nasce recusada', async () => {
  const { helperSwaps } = await import('../src/app/world/coaches.ts');
  const { ATTRIBUTES: SKILLS } = await import('../src/modules/players/contract.ts');
  const POS = ['GK', 'CB', 'CB', 'LB', 'RB', 'CM', 'CM', 'AM', 'LW', 'RW', 'ST', 'ST', 'CB', 'CM', 'RB', 'ST', 'LW', 'DM'];
  for (let seed = 1; seed <= 60; seed++) {
    const xi = POS.map((position, i) => ({
      playerId: String(i + 1), position, secondary: [], heightCm: 180, foreign: false, condition: (((seed * 37 + i * 91) % 100) / 100) * .7 + .3,
      skills: Object.fromEntries(SKILLS.map((k) => [k, 50 + ((seed * 13 + i * 7) % 40)])),
    })) as unknown as Candidate[];
    const cmds = helperSwaps(xi, '4-4-2', { halfSeconds: 2700, maxSubstitutions: 5 }, new Set());
    const outs = cmds.filter((c) => c.type === 4).map((c) => c.a), ins = cmds.filter((c) => c.type === 4).map((c) => c.b);
    assert.equal(new Set(outs).size, outs.length, `seed ${seed}: um titular sai duas vezes`);
    assert.equal(new Set(ins).size, ins.length, `seed ${seed}: um reserva entra duas vezes`);
  }
});
