import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checkIntegrity } from '../src/app/integrity.ts';
import { familyDay } from '../src/app/world/families.ts';
import { inTx } from '../src/platform/db.ts';
import { postTransaction } from '../src/modules/finance/contract.ts';
import { foundUniverse } from '../src/app/world/found.ts';
import { smallUniverse } from '../src/app/universe/generate.ts';
import { start } from './api-support.ts';
import { fakeEngine } from './world-support.ts';
import { FAMILY, FAMILY_MORALE, familyMorale, packageValue, familyCost, familyDecides, formationDue, type FamilyCase } from '../src/modules/academy/contract.ts';
import { limit, type MarketPlayer } from '../src/app/world/market-rules.ts';

const plain: FamilyCase = { reputationGap: 0, offered: [], kept: [], need: 'job', edge: 0, investmentHere: 2, investmentThere: 2, mood: 0 };

test('a família só muda quando o que se oferece vence o que a prende', () => {
  assert.deepEqual(familyDecides(plain), { accepts: false, reason: 'home' });
  const all = { ...plain, offered: ['job', 'housing', 'school', 'health'] as const };
  assert.deepEqual(familyDecides(all), { accepts: true });
  assert.deepEqual(familyDecides({ ...all, kept: ['job', 'housing'] }), { accepts: false, reason: 'current_club_care' });
  assert.deepEqual(familyDecides({ ...plain, offered: ['health'], reputationGap: -20 }), { accepts: false, reason: 'smaller_club' });
  assert.deepEqual(familyDecides({ ...plain, offered: ['job'], reputationGap: 20 }), { accepts: true });
});

test('custos: pacote até os 18 e indenização com o teto da lei', () => {
  assert.equal(familyCost(['job'], 14), BigInt(FAMILY.yearCents.job * 4));
  assert.equal(formationDue(1000n, 0), 1000n * BigInt(FAMILY.months));
  assert.equal(formationDue(1000n, 99), 1000n * BigInt(FAMILY.cap));
});

test('antes dos 16 ninguém entra no elenco principal', () => {
  const p = { category: 'men_u20', position: 'ST', age: 15, seasonAge: 16 } as MarketPlayer, mates = Array.from({ length: 30 }, () => ({ ...p }));
  assert.equal(limit(p, mates, [], 'men_first'), 'buyer.under_age');
  assert.equal(limit({ ...p, age: 16 }, mates, [], 'men_first'), null);
});

test('propostas à família: trazer de outro clube, segurar o da casa e o computador também', async (t) => {
  fakeEngine(t);
  const x = await start(t), { db } = x, { universeId: u } = await foundUniverse(db, { ...smallUniverse, countries: 1, confederations: 1, squads: { men_first: 24, men_u20: 20, men_u17: 20, men_u15: 18 } }, 7);
  const clubs = (await db.query<{ id: string }>('SELECT id FROM clubs.club WHERE universe_id = $1 ORDER BY reputation DESC, id', [u])).rows, mine = clubs[0]!.id;
  const token = await x.login('dono');
  assert.equal((await x.call('POST', `/v1/clubs/${mine}/claim`, { token })).status, 200);
  await inTx(db, (tx) => postTransaction(tx, { clubId: mine, worldDay: '2027-01-10', description: 'aporte', idempotencyKey: 'aporte', entries: [{ account: 'cash', cents: 50_000_000_000n }, { account: 'equity', cents: -50_000_000_000n }] }));
  type Kid = { player: { id: string; age: number }; yearsToPay: number; compensationCents: string; kept: string[] };
  const list = async () => (await x.call('GET', `/v1/clubs/${mine}/family-targets`, { token })).body as unknown as { packages: { item: string; yearCostCents: string }[]; targets: Kid[]; own: Kid[]; offers: { outcome: string }[] };
  const before = await list();
  assert.ok(before.targets.length && before.own.length, `${before.targets.length} de fora, ${before.own.length} da casa`);
  assert.ok(before.targets.every((k) => k.player.age >= 14 && k.player.age <= 15));
  const items = ['job', 'housing', 'school', 'health'], total = (k: Kid, due = k.compensationCents) => String(BigInt(due) + BigInt(k.yearsToPay) * before.packages.reduce((n, p) => n + BigInt(p.yearCostCents), 0n));
  const offer = (id: string, costCents: string) => x.call('POST', `/v1/clubs/${mine}/players/${id}/family-offer`, { token, body: { items, costCents } });
  const clubOf = async (id: string) => (await db.query<{ c: string }>(`SELECT club_id c FROM contracts.contract WHERE player_id = $1 AND upper(period) > '2027-01-11' ORDER BY lower(period) DESC LIMIT 1`, [id])).rows[0]!.c;
  assert.equal((await offer(before.targets[0]!.player.id, '1')).status, 409);
  let moved = 0;
  for (const k of before.targets.slice(0, 8)) {
    const r = await offer(k.player.id, total(k));
    if (r.status === 409 && moved) break; // a equipe encheu
    assert.equal(r.status, 200, JSON.stringify(r.body));
    // Clube da IA dono do garoto: a proposta fica aberta duas semanas, e clubes da IA podem cobrir até a família decidir.
    assert.equal(r.body['outcome'], 'pending', JSON.stringify(r.body));
    assert.equal(r.body['paidCents'], '0');
    assert.equal(await clubOf(k.player.id) === mine, false);
    assert.equal((await offer(k.player.id, total(k))).body['replayed'], true);
    moved++;
  }
  assert.ok(moved > 0, 'com o pacote completo, as propostas ficam abertas para a família decidir');
  // Proposta aberta pode ganhar itens antes da data; o que entra não é cobrado ainda.
  const more = before.targets[8];
  if (more) {
    const job = before.packages.find((p) => p.item === 'job')!;
    const first = await x.call('POST', `/v1/clubs/${mine}/players/${more.player.id}/family-offer`, { token, body: { items: ["job"], costCents: String(BigInt(more.compensationCents) + BigInt(job.yearCostCents) * BigInt(more.yearsToPay)) } });
    assert.equal(first.body['outcome'], 'pending', JSON.stringify(first.body));
    const all = String(before.packages.reduce((n, p) => n + BigInt(p.yearCostCents), 0n) * BigInt(more.yearsToPay));
    const raised = await x.call('POST', `/v1/clubs/${mine}/players/${more.player.id}/family-offer`, { token, body: { items, costCents: all } });
    assert.equal(raised.status, 200, JSON.stringify(raised.body));
    assert.equal(raised.body['outcome'], 'pending');
    assert.equal(raised.body['paidCents'], '0');
    assert.ok(Number(raised.body['rivals']) >= 0);
  }
  const kid = before.own[0]!, kept = await offer(kid.player.id, total(kid, '0'));
  assert.equal(kept.body['outcome'], 'kept', JSON.stringify(kept.body));
  assert.equal((await list()).own.find((k) => k.player.id === kid.player.id)!.kept.length, 4);
  // Entre duas pessoas a resposta espera: o dono tem duas semanas para cuidar da família.
  const other = clubs[1]!.id, rival = await x.login('rival');
  assert.equal((await x.call('POST', `/v1/clubs/${other}/claim`, { token: rival })).status, 200);
  await inTx(db, (tx) => postTransaction(tx, { clubId: other, worldDay: '2027-01-10', description: 'aporte', idempotencyKey: 'aporte-2', entries: [{ account: 'cash', cents: 50_000_000_000n }, { account: 'equity', cents: -50_000_000_000n }] }));
  const theirs = ((await x.call('GET', `/v1/clubs/${other}/family-targets`, { token: rival })).body as unknown as { own: Kid[]; targets: Kid[] });
  const back = theirs.targets.find((k) => (k as unknown as { club: { id: string } }).club.id === mine && k.player.id !== kid.player.id)!;
  const asked = await x.call('POST', `/v1/clubs/${other}/players/${back.player.id}/family-offer`, { token: rival, body: { items, costCents: total(back) } });
  assert.equal(asked.body['outcome'], 'pending', JSON.stringify(asked.body));
  assert.equal((await offer(back.player.id, total(back, '0'))).body['outcome'], 'kept');
  const { rows: [world] } = await db.query<{ seed: string }>('SELECT seed::text seed FROM world.universe WHERE id = $1', [u]);
  await inTx(db, (tx) => familyDay(tx, { id: u, seed: world!.seed, day: String(asked.body['decideOn']) }));
  const answered = (await list()).offers.find((o) => (o as unknown as { player: { id: string } }).player.id === back.player.id) as unknown as { outcome: string; reason: string | null; received: boolean };
  assert.ok(answered.received && answered.outcome !== 'pending', JSON.stringify(answered));
  // Os clubes da IA, ao longo das segundas de junho a agosto.
  for (let i = 0; i < 13; i++) {
    const day = new Date(Date.parse('2027-06-07T00:00:00Z') + i * 7 * 86_400_000).toISOString().slice(0, 10);
    await inTx(db, (tx) => familyDay(tx, { id: u, seed: world!.seed, day }));
  }
  const ai = (await db.query<{ outcome: string; n: number; underage: number }>(`SELECT outcome, count(*)::int n, 0 underage FROM academy.family_offer WHERE made_on >= '2027-06-01' GROUP BY 1`)).rows;
  console.log('IA', JSON.stringify(ai), answered.outcome, answered.reason);
  assert.ok(ai.length > 0);
  assert.deepEqual((await checkIntegrity(db)).filter((c) => c.problems.length), []);
});

test('ajuda da família soma à moral, até o teto', () => {
  assert.equal(familyMorale([]), 0);
  assert.equal(familyMorale(['job']), FAMILY_MORALE.perItem);
  assert.equal(familyMorale(['job', 'housing', 'school', 'health']), FAMILY_MORALE.cap);
  assert.equal(familyMorale(['job', 'job']), FAMILY_MORALE.perItem);
});

test('a família compara pacotes: o item de mais necessidade vale o dobro', () => {
  assert.ok(packageValue(['job', 'school'], 'job') > packageValue(['job', 'school'], 'health'));
  assert.ok(packageValue(['job', 'housing', 'school', 'health'], 'job') > packageValue(['job'], 'job'));
});
