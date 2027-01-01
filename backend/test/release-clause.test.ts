import { aiPlan } from '../src/app/world/market.ts';
import { CASH_PLAN } from '../src/modules/transfers/contract.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import { smallUniverse } from '../src/app/universe/generate.ts';
import { foundUniverse } from '../src/app/world/found.ts';
import { transferTargets, proposeTransfer } from '../src/app/transfers.ts';
import { postTransaction } from '../src/modules/finance/contract.ts';
import { inTx } from '../src/platform/db.ts';
import { start } from './api-support.ts';
import { seal } from './talk-support.ts';

const CONFIG = { ...smallUniverse, clubsPerDivision: 4, squads: { men_first: 24, men_u20: 20, men_u17: 20 } };

test('multa rescisória: paga à vista, o clube do computador não recusa', async (t) => {
  const x = await start(t), { db } = x; await foundUniverse(db, CONFIG, 7);
  const token = await x.login('dono'), user = (await x.call('GET', '/v1/me', { token })).body['id'] as string;
  const clubs = (await db.query<{ id: string }>('SELECT id FROM clubs.club ORDER BY reputation DESC, id')).rows.map((r) => r.id), [mine, theirs] = [clubs[1]!, clubs[2]!];
  assert.equal((await x.call('POST', `/v1/clubs/${mine}/claim`, { token })).status, 200);
  await inTx(db, (tx) => postTransaction(tx, { clubId: mine, worldDay: '2027-01-01', description: 'aporte', idempotencyKey: 'aporte', entries: [{ account: 'cash', cents: 500_000_000_000n }, { account: 'equity', cents: -500_000_000_000n }] }));
  const found = await transferTargets(db, user, mine, { club: theirs, limit: 50 });
  const p = found.players.filter((y) => y.category === 'men_first' && y.age >= 20).sort((a, b) => b.level.high - a.level.high)[0]!;
  const clause = BigInt(p.releaseClauseCents!);
  assert.ok(clause > BigInt(p.guideFeeCents) && clause % 10_000_000n === 0n, `multa ${clause}, régua ${p.guideFeeCents}`);
  const n = await proposeTransfer(db, user, mine, { playerId: p.id, feeCents: String(clause), wageCentsMonth: String(BigInt(p.guideWageCentsMonth) * 3n), seasons: 3, category: 'men_first' });
  assert.equal(n.state, 'open', n.closeReason ?? '');
  assert.ok(n.talk?.ask, 'o clube não contrapõe: vai direto ao contrato');
  assert.equal(n.feeCents, String(clause));
  const done = await seal(db, user, mine, n.id);
  assert.equal(done.state, 'completed', done.closeReason ?? '');
});

test('o computador parcela compra grande para o caixa e promete bônus por jovem', () => {
  assert.deepEqual(aiPlan(100_000_000, 1_000_000_000, 27), CASH_PLAN);
  assert.deepEqual(aiPlan(500_000_000, 1_000_000_000, 27), { installments: 3, bonusCents: '0', bonusGames: 0 });
  assert.deepEqual(aiPlan(100_000_000, 1_000_000_000, 19), { installments: 1, bonusCents: '10000000', bonusGames: 20 });
});
