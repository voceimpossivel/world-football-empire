import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { smallUniverse, type UniverseConfig, STIPEND } from '../src/app/universe/generate.ts';
import { foundUniverse } from '../src/app/world/found.ts';
import { advanceDay } from '../src/app/world/clock.ts';
import { grown, academyOf, adviseOn, buildPitch, clubTryouts, holdTryout, setAcademyInvestment, signCandidate, TRYOUT, type Prospect } from '../src/app/academy.ts';
import { GROUND, groundGrowth, INVESTMENT, intakeOf, rating } from '../src/modules/academy/contract.ts';
import { groundFrom } from '../src/app/world/training-grounds.ts';
import type { TrainingCentre } from '../src/app/universe/training-centres.ts';
import { balanceDrift, postTransaction } from '../src/modules/finance/contract.ts';
import { inTx, type Db } from '../src/platform/db.ts';
import { AppError } from '../src/platform/errors.ts';
import { start } from './api-support.ts';
import { fakeEngine, runTo, story, today } from './world-support.ts';

const CONFIG: UniverseConfig = { ...smallUniverse, countries: 1, confederations: 1, clubsPerDivision: 4, squads: { men_first: 24, men_u20: 20, men_u17: 20 } };
const code = (c: string, ...fields: string[]) => (e: unknown) => { assert.ok(e instanceof AppError, String(e)); assert.deepEqual([e.code, e.fields], [c, fields]); return true; };

async function setup(t: TestContext) {
  const x = await start(t), { db } = x, { universeId: u } = await foundUniverse(db, CONFIG, 7);
  const clubs = (await db.query<{ id: string }>('SELECT id FROM clubs.club WHERE universe_id = $1 ORDER BY reputation DESC, id', [u])).rows, mine = clubs[0]!.id;
  const token = await x.login('dono'), me = (await x.call('GET', '/v1/me', { token })).body['id'] as string;
  assert.equal((await x.call('POST', `/v1/clubs/${mine}/claim`, { token })).status, 200);
  await inTx(db, (tx) => postTransaction(tx, { clubId: mine, worldDay: '2027-01-10', description: 'aporte', idempotencyKey: 'aporte', entries: [{ account: 'cash', cents: 50_000_000_000n }, { account: 'equity', cents: -50_000_000_000n }] }));
  const invest = async (level: number) => setAcademyInvestment(db, me, mine, { level, costCentsMonth: (await academyOf(db, me, mine)).investment.options[level - 1]!.costCentsMonth });
  return { ...x, u, mine, theirs: clubs[1]!.id, token, me, invest };
}

test('conselho: cada caso tem uma resposta e um motivo', () => {
  const y = { position: 60, first: 62, above: 50, own: 42 }, p: Prospect = { category: 'men_u17', age: 16, level: 44, potential: 55, growth: 2, lastYear: false, contractEnding: false, injured: false, share: 60 };
  assert.deepEqual(adviseOn({ ...p, level: 61 }, y), { action: 'promote', reasons: ['first_team_level'] });
  assert.equal(adviseOn({ ...p, level: 61, age: 15 }, y).action, 'keep');
  assert.deepEqual(adviseOn({ ...p, level: 51, lastYear: true }, y), { action: 'move_up', reasons: ['above_team', 'last_year'] });
  assert.deepEqual(adviseOn({ ...p, potential: 70, contractEnding: true }, y), { action: 'renew', reasons: ['contract_ending', 'potential'] });
  assert.deepEqual(adviseOn({ ...p, level: 35, potential: 45, contractEnding: true }, y), { action: 'release', reasons: ['low_potential', 'below_team', 'contract_ending'] });
  assert.deepEqual(adviseOn({ ...p, potential: 70, share: 10 }, y), { action: 'play', reasons: ['few_minutes', 'potential'] });
  assert.deepEqual(adviseOn({ ...p, category: 'men_u20', age: 19, potential: 70, share: 10, lastYear: true }, y), { action: 'loan', reasons: ['few_minutes', 'potential', 'last_year'] });
  assert.deepEqual(adviseOn({ ...p, potential: 70, share: 10, injured: true }, y), { action: 'keep', reasons: ['growing', 'potential', 'injured'] });
});

test('investimento: quem pode, quando vale e o que acontece ao largar o clube', async (t) => {
  fakeEngine(t);
  const x = await setup(t), { db, u, me, mine, token } = x, stranger = (await x.call('GET', '/v1/me', { token: await x.login('outra') })).body['id'] as string;
  const a = await x.call('GET', `/v1/clubs/${mine}/academy`, { token });
  assert.equal(a.status, 200, JSON.stringify(a.body));
  assert.deepEqual([a.body['investment'].level, a.body['investment'].next, a.body['canInvest'], a.body['canScout']], [2, null, true, true]);
  const costs = (a.body['investment'].options as { costCentsMonth: string }[]).map((o) => BigInt(o.costCentsMonth));
  assert.ok(costs.every((c, i) => c > 0n && (i === 0 || c > costs[i - 1]!)));
  assert.ok(a.body['players'].filter((p: { category: string }) => p.category !== 'men_first').length === 40);
  await assert.rejects(academyOf(db, stranger, mine), code('forbidden'));
  await assert.rejects(setAcademyInvestment(db, stranger, mine, { level: 3, costCentsMonth: String(costs[2]) }), code('forbidden'));
  await assert.rejects(setAcademyInvestment(db, me, mine, { level: 3, costCentsMonth: '1' }), code('version_conflict', `cost:${costs[2]}`));
  const r = await x.call('PUT', `/v1/clubs/${mine}/academy/investment`, { token, body: { level: 5, costCentsMonth: String(costs[4]) } });
  assert.deepEqual([r.status, r.body], [200, { level: 2, next: { level: 5, startsOn: '2027-02-01' }, replayed: false }]);
  assert.equal((await x.invest(5)).replayed, true);
  assert.deepEqual((await x.invest(2)).next, null); // voltar atrás antes de começar
  await x.invest(4);
  await runTo(db, u, '2027-02-03');
  assert.equal((await academyOf(db, me, mine)).investment.level, 4);
  await assert.rejects(db.query('UPDATE academy.investment SET level = 1 WHERE club_id = $1', [mine]), /only changes from next month/);
  assert.equal((await x.call('DELETE', `/v1/clubs/${mine}/claim`, { token })).status, 204);
  await runTo(db, u, '2027-03-02');
  assert.equal((await db.query('SELECT level FROM academy.investment WHERE club_id = $1 ORDER BY starts_on DESC LIMIT 1', [mine])).rows[0].level, 2);
  // Um mês no nível 4 e onze no usual.
  assert.equal((await inTx(db, (tx) => intakeOf(tx, u, 2027))).get(mine), INVESTMENT[3].intake / 12);
});

test('peneira: ninguém aparece antes dos 14 anos completos', () => {
  assert.deepEqual(['2013-01-10', '2013-01-11', '2012-12-31', '2012-02-29'].map((b) => grown(b, b === '2012-02-29' ? '2026-01-10' : '2027-01-10')), ['2013-01-10', '2012-01-11', '2012-12-31', '2011-02-28']);
});

test('peneira: paga uma vez, mostra só faixas, e o garoto assinado treina, joga e atravessa a virada', async (t) => {
  fakeEngine(t);
  const x = await setup(t), { db, u, me, mine, theirs, token } = x, price = (await clubTryouts(db, me, mine)).costCents;
  await assert.rejects(holdTryout(db, me, theirs, { focus: 'any', costCents: price }), code('forbidden'));
  await assert.rejects(holdTryout(db, me, mine, { focus: 'any', costCents: '1' }), code('version_conflict', `cost:${price}`));
  const r = await x.call('POST', `/v1/clubs/${mine}/tryouts`, { token, body: { focus: 'attack', costCents: price } }), t1 = r.body['tryout'];
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual([t1.candidates.length, t1.signsLeft, t1.closesOn], [TRYOUT.group, TRYOUT.signs, '2027-01-31']);
  assert.ok(!JSON.stringify(r.body).includes('attributes') && !JSON.stringify(r.body).includes('pace'), 'os atributos verdadeiros não saem');
  assert.ok(t1.candidates.every((c: { position: string; age: number }) => ['ST', 'RW', 'LW'].includes(c.position) && c.age >= 14 && c.age <= 16));
  const usual = (await db.query(`SELECT percentile_disc(.5) WITHIN GROUP (ORDER BY c.wage_cents_month)::float8 n FROM contracts.contract c JOIN academy.squad_member m ON m.player_id = c.player_id AND upper_inf(m.period) JOIN clubs.team t ON t.id = m.team_id WHERE t.club_id = $1 AND t.category = 'men_u17'`, [mine])).rows[0].n;
  assert.ok(t1.candidates.every((c: { age: number; wageCentsMonth: string }) => c.age > 15 || Number(c.wageCentsMonth) <= STIPEND * usual * 1.1 + 1e5), 'bolsa de quem é novo não passa do teto');
  assert.equal((await holdTryout(db, me, mine, { focus: 'attack', costCents: price })).replayed, true);
  await assert.rejects(holdTryout(db, me, mine, { focus: 'defence', costCents: price }), code('tryout_limit', 'retry_on:2027-04-10'));
  assert.equal((await db.query(`SELECT 1 FROM finance.transaction WHERE idempotency_key LIKE 'tryout:%'`)).rowCount, 1);

  const path = (n: number) => `/v1/clubs/${mine}/tryouts/${t1.id}/candidates/${n}/sign`, s = await x.call('POST', path(1), { token });
  assert.deepEqual([s.status, s.body['startsOn'], s.body['contractEndsOn'], s.body['replayed']], [200, '2027-01-11', '2029-12-31', false], JSON.stringify(s.body));
  assert.equal((await x.call('POST', path(1), { token })).body['playerId'], s.body['playerId']);
  await signCandidate(db, me, mine, t1.id, 2); await signCandidate(db, me, mine, t1.id, 3);
  await assert.rejects(signCandidate(db, me, mine, t1.id, 4), code('tryout_closed', 'signed_limit'));
  await assert.rejects(signCandidate(db, me, mine, t1.id, 99), code('tryout_not_found'));
  await assert.rejects(db.query('UPDATE academy.tryout_candidate SET player_id = NULL, signed_on = NULL WHERE number = 1'), /only be signed, once/);
  assert.deepEqual((await db.query(`SELECT DISTINCT content_origin o FROM players.player p JOIN academy.tryout_candidate c ON c.player_id = p.id`)).rows, [{ o: 'procedural' }]);

  await runTo(db, u, '2027-02-20');
  const kid = (await academyOf(db, me, mine)).players.find((p) => p.player.id === s.body['playerId'])!;
  assert.equal(kid.category, 'men_u17');
  assert.ok(kid.estimate && kid.contractEndsOn === '2029-12-31');
  // A base diz quem veio de peneira, e em que dia.
  assert.equal(kid.scoutedOn, '2027-01-10');
  await assert.rejects(signCandidate(db, me, mine, t1.id, 5), code('tryout_closed', 'closed'));
  await runTo(db, u, '2027-04-10');
  assert.equal((await holdTryout(db, me, mine, { focus: 'goalkeeper', costCents: (await clubTryouts(db, me, mine)).costCents })).tryout.candidates.every((c) => c.position === 'GK'), true);
  // Nível mostrado e potencial na mesma escala, a da página do atleta: no goleiro, o desconto da posição tiraria uns quatro pontos.
  const keepers = (await db.query(`SELECT c.draft, c.level_low low, c.level_high high FROM academy.tryout_candidate c JOIN academy.tryout y ON y.id = c.tryout_id WHERE y.focus = 'goalkeeper'`)).rows;
  assert.ok(Math.abs(keepers.reduce((n, k) => n + (k.low + k.high) / 2 - rating(k.draft.attributes, true), 0) / keepers.length) < 3);
  const now = await academyOf(db, me, mine), truth = new Map((await db.query(`SELECT DISTINCT ON (h.player_id) h.* FROM players.attribute_history h ORDER BY h.player_id, h.effective_on DESC`)).rows.map((h) => [h.player_id, h]));
  for (const q of now.players) assert.equal(q.level, Math.round(rating(truth.get(q.player.id), q.player.position === 'GK') * 10) / 10, q.player.position);
  assert.deepEqual(await balanceDrift(db), []);
  await runTo(db, u, '2028-01-03'); // a virada confere sozinha os elencos
  assert.equal((await db.query(`SELECT 1 FROM contracts.contract WHERE player_id = $1 AND period @> '2028-01-02'::date`, [s.body['playerId']])).rowCount, 1);
});

test('dois mundos iguais, um investindo no máximo: a base dele evolui mais, custa mais e a dos outros não muda', async (t) => {
  fakeEngine(t);
  const lived = async (level: number) => {
    const x = await setup(t), { db, u, mine } = x;
    if (level !== 2) await x.invest(level);
    await runTo(db, u, '2027-03-31');
    // Cai com o mês quase fechado: repetir cobra uma vez só.
    await assert.rejects(advanceDay(db, u, { checkpoint: (p) => { if (p === 'closing') throw new Error('queda'); } }), /queda/);
    await runTo(db, u, '2027-07-01');
    const cost = Number((await db.query(`SELECT sum(e.amount_cents) n FROM finance.entry e JOIN finance.account a ON a.id = e.account_id WHERE a.club_id = $1 AND a.code = 'academy'`, [mine])).rows[0].n);
    const { rows } = await db.query<{ own: boolean; total: number }>(
      `SELECT t.club_id = $2 own, sum(h.pace + h.acceleration + h.stamina + h.strength + h.passing + h.dribbling + h.finishing + h.tackling + h.positioning + h.composure)::int total
       FROM academy.squad_member s JOIN clubs.team t ON t.id = s.team_id JOIN LATERAL (SELECT * FROM players.attribute_history x WHERE x.player_id = s.player_id ORDER BY effective_on DESC LIMIT 1) h ON true
       WHERE s.universe_id = $1 AND t.category <> 'men_first' AND upper(s.period) IS NULL GROUP BY 1`, [u, mine]);
    assert.equal(await today(db, u), '2027-07-01');
    return { cost, own: rows.find((r) => r.own)!.total, others: rows.find((r) => !r.own)!.total, told: await story(db as Db, u) };
  };
  const usual = await lived(2), again = await lived(2), most = await lived(5), least = await lived(1);
  assert.deepEqual(again.told, usual.told);
  t.diagnostic(`base do clube, soma de atributos: ${least.own} (1), ${usual.own} (2), ${most.own} (5); custo ${least.cost}, ${usual.cost}, ${most.cost}; dos outros ${usual.others}, ${most.others}`);
  assert.ok(most.own > usual.own && usual.own > least.own && most.cost > usual.cost && usual.cost > least.cost);
  assert.ok(Math.abs(most.others - usual.others) < usual.others * .002);
});

test('centro de treinamento: dado real com fonte, suposição marcada, obra e efeito pequeno', async (t) => {
  const c = (o: Partial<TrainingCentre>): TrainingCentre => ({ club: 'x', name: 'CT', city: null, use: 'both', pitches: 4, opened: null, source: 'https://x', ...o });
  assert.deepEqual([groundFrom([], 60).pitches, groundFrom([], 60).estimated, groundFrom([], 60).name], [6, true, null]);
  assert.deepEqual([groundFrom([c({}), c({ name: 'Base', use: 'youth', pitches: 5 }), c({ use: 'professional', pitches: 9 })], 60)].map((g) => [g.name, g.pitches, g.estimated]), [['Base', 9, false]]);
  assert.deepEqual([groundFrom([c({ pitches: null })], 20)].map((g) => [g.name, g.pitches, g.estimated]), [['CT', 2, true]]);
  assert.equal(groundFrom([c({ use: 'professional', pitches: 9 })], 20).estimated, true, 'campo do profissional não é campo da base');
  assert.ok(Math.abs(groundGrowth(5) - 1) < 1e-9 && groundGrowth(1) >= .97 && groundGrowth(20) <= 1.03);

  fakeEngine(t);
  const x = await setup(t), { db, me, mine, u, token } = x, a = (await academyOf(db, me, mine)).ground!;
  assert.deepEqual([a.estimated, a.name, a.work], [true, null, null]);
  assert.ok(a.next && a.pitches < GROUND.most);
  const order = { pitches: a.pitches, costCents: a.next.costCents };
  await assert.rejects(buildPitch(db, me, mine, { ...order, costCents: '1' }), code('version_conflict', `cost:${a.next.costCents}`));
  const r = await x.call('POST', `/v1/clubs/${mine}/academy/pitches`, { token, body: order });
  assert.deepEqual([r.status, r.body['replayed']], [200, false], JSON.stringify(r.body));
  assert.equal((await buildPitch(db, me, mine, order)).replayed, true);
  await assert.rejects(db.query('DELETE FROM academy.pitch_work'), /append|change|forbid|imut/i);
  const ready = r.body['readyOn'] as string;
  await runTo(db, u, '2027-02-10');
  await assert.rejects(buildPitch(db, me, mine, order), code('work_limit', `retry_on:${ready}`));
  await runTo(db, u, ready);
  const b = (await academyOf(db, me, mine)).ground!;
  assert.deepEqual([b.pitches, b.work], [a.pitches + 1, null]);
  assert.ok(b.growth > a.growth);
});
