import { installmentTotals } from '../src/modules/transfers/contract.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import { smallUniverse } from '../src/app/universe/generate.ts';
import { foundUniverse } from '../src/app/world/found.ts';
import { payDay } from '../src/app/world/installments.ts';
import { openMarket, study } from '../src/app/world/market.ts';
import { askingPrice, presentFactor } from '../src/app/world/market-rules.ts';
import { advanceDay } from '../src/app/world/clock.ts';
import { listNegotiations, proposeTransfer } from '../src/app/transfers.ts';
import { currentWindow } from '../src/modules/transfers/contract.ts';
import { balanceDrift, postTransaction } from '../src/modules/finance/contract.ts';
import { lockUniverse } from '../src/modules/world/contract.ts';
import { inTx } from '../src/platform/db.ts';
import { start } from './api-support.ts';
import { seal } from './talk-support.ts';

const CONFIG = { ...smallUniverse, clubsPerDivision: 4, squads: { men_first: 24, men_u20: 20, men_u17: 20 } };

test('compra parcelada com bônus: a entrada sai hoje, o resto fica devendo, e o bônus sai quando o atleta joga', async (t) => {
  const x = await start(t), { db } = x, { universeId: u } = await foundUniverse(db, CONFIG, 7);
  const token = await x.login('dono'), user = (await x.call('GET', '/v1/me', { token })).body['id'] as string;
  const clubs = (await db.query<{ id: string }>('SELECT id FROM clubs.club ORDER BY reputation DESC, id')).rows.map((r) => r.id), [mine, theirs] = [clubs[1]!, clubs[2]!];
  assert.equal((await x.call('POST', `/v1/clubs/${mine}/claim`, { token })).status, 200);
  await inTx(db, (tx) => postTransaction(tx, { clubId: mine, worldDay: '2027-01-01', description: 'aporte', idempotencyKey: 'aporte', entries: [{ account: 'cash', cents: 50_000_000_000n }, { account: 'equity', cents: -50_000_000_000n }] }));
  // O titular mais novo que o vizinho vende: ele joga, e o bônus de um jogo se confere logo.
  const target = await inTx(db, async (tx) => {
    const c = await lockUniverse(tx, u), m = await openMarket(tx, c, (await currentWindow(tx, u, c.day))!);
    await study(tx, m, [theirs]);
    const seller = { club: m.clubs.get(theirs)!, squad: m.squads.get(theirs)!, money: m.money.get(theirs)!, rate: m.rate, seed: m.seed, year: m.year, day: m.day };
    const p = m.squads.get(theirs)!.filter((y) => y.category === 'men_first' && y.position !== 'GK' && y.age >= 20).sort((a, b) => b.level - a.level)[1]!;
    return { id: p.id, wage: p.wage * 3, fee: Math.ceil(askingPrice(seller, p) * 1.3 / presentFactor(3) / 100_000) * 100_000 };
  });
  const cash = async (club: string) => BigInt((await db.query<{ v: string }>(`SELECT balance_cents::text v FROM finance.account WHERE club_id = $1 AND code = 'cash'`, [club])).rows[0]!.v);
  const before = [await cash(mine), await cash(theirs)];
  const n = await proposeTransfer(db, user, mine, { playerId: target.id, feeCents: String(target.fee), wageCentsMonth: String(target.wage), seasons: 3, category: 'men_first', installments: 3, bonusCents: '100000000', bonusGames: 1 });
  assert.deepEqual(n.plan, { installments: 3, bonusCents: '100000000', bonusGames: 1 });
  const done = await seal(db, user, mine, n.id);
  assert.equal(done.state, 'completed', done.closeReason ?? '');

  const owed = async () => (await listNegotiations(db, user, mine, { limit: 10 })).rights.owed;
  const list = await owed(), parts = list.filter((o) => o.dueOn), fee = BigInt(target.fee);
  assert.deepEqual(parts.map((o) => o.dueOn!.slice(0, 4)), ['2028', '2029']);
  assert.deepEqual(list.filter((o) => o.games).map((o) => [o.games, o.played, o.amountCents, o.received]), [[1, 0, '100000000', false]]);
  const upfront = fee - parts.reduce((sum, o) => sum + BigInt(o.amountCents), 0n);
  assert.ok(upfront >= fee / 3n - 100n && upfront < fee / 2n && upfront % 100n === 0n, `entrada ${upfront} de ${fee}`);
  const due = fee - upfront;
  assert.ok(parts.every((o) => BigInt(o.amountCents) % 100n === 0n), 'parcela sem centavos');
  assert.deepEqual(await installmentTotals(db, mine, '2027-12-31', '2028-01-20'), { payableCents: String(due), receivableCents: '0', dueYearCents: parts[0]!.amountCents, dueByDecemberCents: '0' });
  assert.equal((await installmentTotals(db, theirs, '2027-12-31', '2028-01-20')).receivableCents, String(due));
  const signed = done.talk!.signed!, extra = BigInt(signed.signingCents) + BigInt(signed.agentCents);
  assert.equal(await cash(mine), before[0]! - upfront - extra);
  assert.equal(await cash(theirs), before[1]! + upfront, 'o vendedor só recebeu a entrada');

  // O atleta joga: o bônus sai no fechamento de um dia.
  let bonus = false;
  for (let i = 0; i < 45 && !bonus; i++) { await advanceDay(db, u); bonus = !(await owed()).some((o) => o.games); }
  assert.ok(bonus, 'o bônus não foi pago');
  assert.equal((await owed()).length, 2);
  // E as parcelas, quando o dia delas chega.
  await inTx(db, async (tx) => { await lockUniverse(tx, u); await payDay(tx, u, '2029-06-01'); });
  assert.deepEqual(await owed(), []);
  assert.deepEqual(await balanceDrift(db), []);
});

test('a folha conta na hora quem foi contratado hoje e quem está com o preço acertado', async (t) => {
  const x = await start(t), { db } = x, { universeId: u } = await foundUniverse(db, CONFIG, 7);
  const token = await x.login('dono'), user = (await x.call('GET', '/v1/me', { token })).body['id'] as string;
  const clubs = (await db.query<{ id: string }>('SELECT id FROM clubs.club ORDER BY reputation DESC, id')).rows.map((r) => r.id), [mine, theirs] = [clubs[1]!, clubs[2]!];
  assert.equal((await x.call('POST', `/v1/clubs/${mine}/claim`, { token })).status, 200);
  await inTx(db, (tx) => postTransaction(tx, { clubId: mine, worldDay: '2027-01-01', description: 'aporte', idempotencyKey: 'aporte', entries: [{ account: 'cash', cents: 50_000_000_000n }, { account: 'equity', cents: -50_000_000_000n }] }));
  const target = await inTx(db, async (tx) => {
    const c = await lockUniverse(tx, u), m = await openMarket(tx, c, (await currentWindow(tx, u, c.day))!);
    await study(tx, m, [theirs]);
    const seller = { club: m.clubs.get(theirs)!, squad: m.squads.get(theirs)!, money: m.money.get(theirs)!, rate: m.rate, seed: m.seed, year: m.year, day: m.day };
    const p = m.squads.get(theirs)!.filter((y) => y.category === 'men_first' && y.position !== 'GK' && y.age >= 20).sort((a, b) => b.level - a.level)[1]!;
    return { id: p.id, wage: p.wage * 3, fee: Math.ceil(askingPrice(seller, p) * 1.3 / 100_000) * 100_000 };
  });
  const wages = async () => BigInt((await x.call('GET', `/v1/clubs/${mine}/finance?limit=1`, { token })).body['health'].wagesCentsMonth);
  const before = await wages();
  const n = await proposeTransfer(db, user, mine, { playerId: target.id, feeCents: String(target.fee), wageCentsMonth: String(target.wage), seasons: 3, category: 'men_first' });
  assert.equal(await wages(), before + BigInt(n.wageCentsMonth!), 'preço acertado já pesa');
  const done = await seal(db, user, mine, n.id);
  assert.equal(done.state, 'completed', done.closeReason ?? '');
  assert.equal(await wages(), before + BigInt(done.wageCentsMonth!), 'e continua pesando antes de o dia virar');
});
