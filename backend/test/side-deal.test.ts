import test from 'node:test';
import assert from 'node:assert/strict';
import { smallUniverse } from '../src/app/universe/generate.ts';
import { foundUniverse } from '../src/app/world/found.ts';
import { postMany } from '../src/modules/finance/contract.ts';
import { assertNoSideDealBan, decideSideDeal, proposeSideDeal, sideDealAccepted, sideDealMonth } from '../src/modules/transfers/side-deal.ts';
import { inTx } from '../src/platform/db.ts';
import { freshDb } from './support.ts';
import { fakeEngine } from './world-support.ts';

// Propina de fora: aceitar (paga, checagem seis meses depois), recusar (nada), denunciar (porta fechada, torcida sobe), expirar.
test('propina de fora numa contratação difícil: três saídas e expiração', async (t) => {
  fakeEngine(t);
  const db = await freshDb(t), { universeId } = await foundUniverse(db, { ...smallUniverse, clubsPerDivision: 8 }, 13);
  const clubs = (await db.query<{ id: string }>(`SELECT id::text FROM clubs.club WHERE universe_id = $1 ORDER BY reputation DESC, id LIMIT 4`, [universeId])).rows.map((r) => r.id);
  const players = (await db.query<{ id: string }>(`SELECT id::text FROM players.player WHERE universe_id = $1 ORDER BY id LIMIT 4`, [universeId])).rows.map((r) => r.id);
  for (const club of clubs) await inTx(db, (tx) => postMany(tx, [{ clubId: club, worldDay: '2027-01-02', description: 'Caixa de teste', idempotencyKey: `test:cash:${club}`,
    entries: [{ account: 'cash', cents: 5_000_000_000n }, { account: 'sponsorship', cents: -5_000_000_000n }] }]));
  const wage = 50_000_000n; // R$ 500 mil no primeiro ano
  const [A, B, C, D] = clubs as [string, string, string, string];
  const [PA, PB, PC, PD] = players as [string, string, string, string];
  const cash = (club: string) => inTx(db, async (tx) => BigInt((await tx.query<{ c: string }>(`SELECT balance_cents::text c FROM finance.account WHERE club_id = $1 AND code = 'cash'`, [club])).rows[0]!.c));
  const day = '2027-01-01';
  const offer = (club: string, player: string) => inTx(db, (tx) => proposeSideDeal(tx, universeId, club, player, day, wage));
  const stateOf = async (id: string) => (await db.query<{ state: string }>(`SELECT state FROM transfers.side_deal WHERE id = $1`, [id])).rows[0]!.state;

  // Proposta: uma aberta por clube e atleta; o valor é 15% do salário do primeiro ano.
  const idA = await offer(A, PA);
  assert.ok(idA, 'proposta criada');
  assert.equal(await offer(A, PA), null, 'só uma aberta por clube e atleta');
  const amountA = BigInt((await db.query<{ a: string }>(`SELECT amount_cents::text a FROM transfers.side_deal WHERE id = $1`, [idA])).rows[0]!.a);
  assert.equal(amountA, BigInt(Math.round(Number(wage) * 0.15)), 'comissão de 15% do salário');

  // Aceitar: paga no caixa e libera o fechamento.
  const beforeA = await cash(A);
  await inTx(db, (tx) => decideSideDeal(tx, A, idA!, day, 'accept'));
  assert.equal(beforeA - (await cash(A)), amountA, 'comissão sai do caixa');
  assert.equal(await inTx(db, (tx) => sideDealAccepted(tx, A, PA)), true, 'aceita libera o fechamento');

  // Recusar: nada muda; o atleta volta à negociação normal.
  const idB = (await offer(B, PB))!;
  const beforeB = await cash(B);
  await inTx(db, (tx) => decideSideDeal(tx, B, idB, day, 'refuse'));
  assert.equal(await stateOf(idB), 'refused');
  assert.equal(await cash(B), beforeB, 'recusar não custa nada');

  // Denunciar: a porta fecha para esse clube e atleta, e a torcida sobe.
  const idC = (await offer(C, PC))!;
  const beforeC = await cash(C);
  await inTx(db, (tx) => decideSideDeal(tx, C, idC, day, 'report'));
  assert.equal(await stateOf(idC), 'reported');
  assert.equal(await cash(C), beforeC, 'denunciar não custa nada');
  assert.equal((await db.query<{ g: number }>(`SELECT fans_gain g FROM transfers.side_deal WHERE id = $1`, [idC])).rows[0]!.g, 10, 'torcida sobe ao denunciar');
  assert.equal(await offer(C, PC), null, 'porta fechada depois de denunciar');

  // Expiração: sem decisão, a proposta some em três meses.
  const idD = (await offer(D, PD))!;
  await inTx(db, (tx) => sideDealMonth(tx, universeId, '2027-05-01'));
  assert.equal(await stateOf(idD), 'expired', 'expira sem decisão');

  // Checagem de exposição seis meses depois da aceitação do clube A (no dia 1): fechada ou sancionada, pela semente.
  await inTx(db, (tx) => sideDealMonth(tx, universeId, '2027-08-01'));
  const after = await stateOf(idA!);
  assert.ok(['closed', 'sanctioned'].includes(after), 'fechada ou sancionada depois de seis meses');
  if (after === 'sanctioned') {
    await assert.rejects(() => inTx(db, (tx) => assertNoSideDealBan(tx, A, '2027-09-01')), 'clube sancionado não assina');
    await inTx(db, (tx) => assertNoSideDealBan(tx, A, '2028-03-01'));
  } else {
    await inTx(db, (tx) => assertNoSideDealBan(tx, A, '2027-09-01'));
  }
});
