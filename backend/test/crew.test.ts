import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { smallUniverse, type UniverseConfig } from '../src/app/universe/generate.ts';
import { foundUniverse } from '../src/app/world/found.ts';
import { clubCrew, endMember, hireMember } from '../src/app/crew.ts';
import { crewWage } from '../src/app/world/economy.ts';
import { Crew } from '../src/api/v1.ts';
import { balanceDrift, postTransaction } from '../src/modules/finance/contract.ts';
import { CREW_EFFECT, recoveryPoints } from '../src/modules/staff/contract.ts';
import { diagnose, pastFactor } from '../src/modules/medical/risk.ts';
import { seedOf } from '../src/platform/seed.ts';
import { inTx } from '../src/platform/db.ts';
import { AppError } from '../src/platform/errors.ts';
import { start } from './api-support.ts';
import { fakeEngine, runTo } from './world-support.ts';

const CONFIG: UniverseConfig = { ...smallUniverse, countries: 1, confederations: 1, clubsPerDivision: 4, squads: { men_first: 24, men_u20: 20, men_u17: 20 } };
const code = (c: string, ...fields: string[]) => (e: unknown) => { assert.ok(e instanceof AppError, String(e)); assert.deepEqual([e.code, e.fields], [c, fields]); return true; };
const JOBS = ['fitness_coach', 'physio', 'assistant_coach'] as const;

async function setup(t: TestContext, seed = 7) {
  fakeEngine(t);
  const x = await start(t), { db } = x, { universeId: u } = await foundUniverse(db, CONFIG, seed);
  const clubs = (await db.query<{ id: string }>('SELECT id FROM clubs.club WHERE universe_id = $1 ORDER BY reputation DESC, id', [u])).rows, mine = clubs[0]!.id;
  const token = await x.login('dono'), me = (await x.call('GET', '/v1/me', { token })).body['id'] as string;
  assert.equal((await x.call('POST', `/v1/clubs/${mine}/claim`, { token })).status, 200);
  await inTx(db, (tx) => postTransaction(tx, { clubId: mine, worldDay: '2027-01-10', description: 'aporte', idempotencyKey: 'aporte', entries: [{ account: 'cash', cents: 50_000_000_000n }, { account: 'equity', cents: -50_000_000_000n }] }));
  const see = async () => Crew.parse(await clubCrew(db, me, mine));
  return { ...x, u, clubs, mine, token, me, see };
}

test('fisioterapeuta encurta o tempo fora e a recaída, e o salário sobe com o nível e o porte', () => {
  const past = { recent: 1, lastReturn: { days: 5, type: 'muscle_strain' as const } }, out = (care: number) => Array.from({ length: 400 }, (_, i) => diagnose('match', past, (k) => seedOf('m', i, k) / 2 ** 53, care).daysOut);
  const [none, best] = [out(0), out(.2)], sum = (l: number[]) => l.reduce((a, b) => a + b, 0);
  assert.ok(best.every((d, i) => d <= none[i]! && d >= 1) && sum(best) / sum(none) > .77 && sum(best) / sum(none) < .83);
  assert.ok(pastFactor(past, .2) < pastFactor(past) && pastFactor(past, .2) > 1);
  for (const l of [1, 2, 3, 4, 5] as const) for (const k of JOBS) {
    if (l > 1) assert.notEqual(CREW_EFFECT[k](l), CREW_EFFECT[k]((l - 1) as 1), `${k}: o nível ${l} rende mais que o anterior`);
    assert.equal((recoveryPoints(l, '2027-01-10') + recoveryPoints(l, '2027-01-11')) / 2, CREW_EFFECT.fitness_coach(l));
  }
  const c = (reputation: number) => ({ reputation, profile: 'buyer' as const, capacity: 20_000, tier: 1, market: 1 });
  for (const r of [20, 60, 90]) for (const l of [1, 2, 3, 4]) assert.ok(crewWage(l + 1, c(r)) > crewWage(l, c(r)));
  assert.ok(crewWage(3, c(90)) > crewWage(3, c(30)));
});

test('contratar e encerrar: candidatos do mês, permissões, salário lido e saída com o clube', async (t) => {
  const x = await setup(t), { db, u, me, mine, token, see } = x, before = await see();
  assert.deepEqual(before.jobs.map((j) => [j.job, j.terms.length, j.candidates.length]), JOBS.map((j) => [j, 0, 3]));
  assert.deepEqual(await see(), before, 'a lista não muda ao olhar de novo');
  const names = before.jobs.flatMap((j) => j.candidates.map((c) => c.name));
  assert.equal(new Set(names).size, 9);
  assert.equal((await db.query('SELECT 1 FROM players.player WHERE full_name = ANY($1)', [names])).rowCount, 0);
  const [who, other] = before.jobs[0]!.candidates as [typeof before.jobs[0]['candidates'][0], typeof before.jobs[0]['candidates'][0]], ask = { job: 'fitness_coach' as const, name: who.name, wageCentsMonth: who.wageCentsMonth };
  const stranger = (await x.call('GET', '/v1/me', { token: await x.login('outra') })).body['id'] as string;
  await assert.rejects(clubCrew(db, stranger, mine), code('forbidden'));
  await assert.rejects(hireMember(db, stranger, mine, ask), code('forbidden'));
  await assert.rejects(hireMember(db, me, mine, { ...ask, name: 'Ninguém Assim' }), code('candidate_gone'));
  await assert.rejects(hireMember(db, me, mine, { ...ask, wageCentsMonth: '1' }), code('version_conflict', `wage:${who.wageCentsMonth}`));
  const r = await x.call('POST', `/v1/clubs/${mine}/crew`, { token, body: ask });
  assert.deepEqual([r.status, r.body['replayed'], r.body['term'].endsOn], [200, false, null]);
  assert.equal((await hireMember(db, me, mine, ask)).replayed, true);
  await assert.rejects(hireMember(db, me, mine, { ...ask, name: other.name, wageCentsMonth: other.wageCentsMonth }), code('post_taken'));
  assert.ok(!(await see()).jobs[0]!.candidates.some((c) => c.name === who.name));
  const end = await x.call('DELETE', `/v1/clubs/${mine}/crew/${r.body['term'].id}`, { token });
  assert.equal(new Date(Date.parse(end.body['term'].endsOn) + 86_400_000).getUTCDate(), 1);
  assert.equal((await endMember(db, me, mine, r.body['term'].id)).replayed, true);
  await assert.rejects(endMember(db, me, mine, '999999'), code('post_not_found'));
  assert.ok((await hireMember(db, me, mine, { ...ask, name: other.name, wageCentsMonth: other.wageCentsMonth })).term.startsOn > end.body['term'].endsOn);
  assert.equal((await x.call('DELETE', `/v1/clubs/${mine}/claim`, { token })).status, 204);
  assert.equal((await db.query('SELECT 1 FROM staff.crew_term WHERE universe_id = $1 AND upper(period) IS NULL', [u])).rowCount, 0);
});

test('dois mundos iguais, um com comissão: o clube descansa e evolui mais, paga por mês e os outros não mudam no primeiro dia', async (t) => {
  const lived = async (crew: boolean, seed: number) => {
    const x = await setup(t, seed), { db, u, me, mine } = x, tired = async (own: boolean) => (await db.query<{ n: number }>(
      `SELECT sum(c.fatigue)::int n FROM academy.condition c JOIN academy.squad_member s ON s.player_id = c.player_id JOIN clubs.team g ON g.id = s.team_id JOIN world.universe w ON w.id = g.universe_id
       WHERE g.universe_id = $1 AND s.period @> w.current_day AND (g.club_id = $2) = $3`, [u, mine, own])).rows[0]!.n;
    if (crew) for (const j of (await x.see()).jobs) await hireMember(db, me, mine, { job: j.job, name: j.candidates[0]!.name, wageCentsMonth: j.candidates[0]!.wageCentsMonth });
    const from = (await db.query<{ d: string }>('SELECT (current_day + 2)::text d FROM world.universe WHERE id = $1', [u])).rows[0]!.d;
    await runTo(db, u, from);
    const early = { own: await tired(true), others: await tired(false) };
    await runTo(db, u, '2027-05-01');
    const growth = (await db.query<{ n: number }>(
      `SELECT round(sum(v.value::int + (to_jsonb(r) ->> v.key)::int / 1e6), 2)::float8 n FROM academy.squad_member s JOIN clubs.team g ON g.id = s.team_id JOIN academy.progress r ON r.player_id = s.player_id
       JOIN LATERAL (SELECT * FROM players.attribute_history x WHERE x.player_id = s.player_id ORDER BY effective_on DESC LIMIT 1) h ON true CROSS JOIN LATERAL jsonb_each_text(to_jsonb(h) - 'player_id' - 'effective_on') v WHERE g.club_id = $1 AND g.category = 'men_first' AND upper(s.period) IS NULL`, [mine])).rows[0]!.n;
    const paid = (await db.query<{ key: string; cents: string }>(`SELECT t.idempotency_key "key", e.amount_cents::text cents FROM finance.transaction t JOIN finance.entry e ON e.transaction_id = t.id JOIN finance.account a ON a.id = e.account_id
      WHERE a.club_id = $1 AND a.code = 'wages' AND t.idempotency_key LIKE '%:crew' ORDER BY 1`, [mine])).rows;
    assert.deepEqual(await balanceDrift(db), []);
    return { early, growth, paid, wages: crew ? (await x.see()).jobs.reduce((n, j) => n + BigInt(j.terms[0]!.wageCentsMonth), 0n) : 0n };
  };
  // Uma semente é ruído: a evolução muda poucos décimos com a mesma comissão, e o efeito de moral entre clubes pode virar o sinal.
  // Por isso a comissão é medida em três mundos, e a média do ganho de evolução precisa ser positiva.
  const gains: number[] = [];
  for (const seed of [1, 2, 3]) {
    const [plain, helped] = [await lived(false, seed), await lived(true, seed)];
    t.diagnostic(`semente ${seed}: cansaço ${plain.early.own} -> ${helped.early.own}; evolução ${plain.growth} -> ${helped.growth}`);
    gains.push(helped.growth - plain.growth);
    assert.equal(helped.early.others, plain.early.others);
    assert.ok(helped.early.own < plain.early.own);
    assert.deepEqual(plain.paid, []);
    assert.deepEqual(helped.paid, ['01', '02', '03', '04'].map((m) => ({ key: `month:2027-${m}:crew`, cents: String(helped.wages) })));
  }
  assert.ok(gains.reduce((n, g) => n + g, 0) / gains.length > 0, `ganho médio de evolução com a comissão: ${gains.join(', ')}`);
});
