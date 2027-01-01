import test from 'node:test';
import assert from 'node:assert/strict';
import { smallUniverse } from '../src/app/universe/generate.ts';
import { foundUniverse } from '../src/app/world/found.ts';
import { dismissExecutive, hireExecutive } from '../src/app/executives.ts';
import { decideOffer, offersMonth, offersOf } from '../src/app/offers.ts';
import { postMany } from '../src/modules/finance/contract.ts';
import { inTx } from '../src/platform/db.ts';
import { freshDb } from './support.ts';
import { fakeEngine } from './world-support.ts';

// Propina de fora: três clubes contratam um diretor com empresário desonesto; cada um escolhe uma saída.
test('propina de fora: aceitar (com checagem e sanção), recusar e denunciar', async (t) => {
  fakeEngine(t);
  const db = await freshDb(t), { universeId } = await foundUniverse(db, { ...smallUniverse, clubsPerDivision: 8 }, 13);
  const clubs = (await db.query<{ id: string }>(`SELECT id::text FROM clubs.club WHERE universe_id = $1 ORDER BY reputation DESC, id LIMIT 3`, [universeId])).rows.map((r) => r.id);
  await db.query(`UPDATE executives.executive SET honesty = 2 WHERE universe_id = $1 AND state = 'free' AND role = 'director'`, [universeId]);
  const cash = (club: string) => inTx(db, async (tx) => BigInt((await tx.query<{ c: string }>(`SELECT balance_cents::text c FROM finance.account WHERE club_id = $1 AND code = 'cash'`, [club])).rows[0]!.c));
  const offerOf = async (club: string) => (await db.query<{ id: string; state: string; amount: string }>(
    `SELECT id::text, state, amount_cents::text amount FROM executives.offer WHERE club_id = $1 ORDER BY id DESC LIMIT 1`, [club])).rows[0];
  const hired: string[] = [];
  for (const [i, club] of clubs.entries()) {
    const user = (await db.query<{ id: string }>(`INSERT INTO identity.app_user (handle) VALUES ($1) RETURNING id::text`, [`dono-propina-${i}`])).rows[0]!.id;
    await db.query(`INSERT INTO permissions.club_role VALUES ($1,$2,'owner')`, [user, club]);
    await inTx(db, (tx) => postMany(tx, [{ clubId: club, worldDay: '2027-01-02', description: 'Caixa de teste', idempotencyKey: `test:cash:${club}`,
      entries: [{ account: 'cash', cents: 5_000_000_000n }, { account: 'sponsorship', cents: -5_000_000_000n }] }]));
    const director = (await db.query<{ id: string }>(`SELECT id::text FROM executives.executive WHERE club_id = $1 AND role = 'director' AND state = 'active'`, [club])).rows[0]!.id;
    await dismissExecutive(db, user, club, director);
    const candidate = (await db.query<{ id: string }>(`SELECT id::text FROM executives.executive WHERE universe_id = $1 AND state = 'free' AND role = 'director' AND id > $2 ORDER BY id LIMIT 1`, [universeId, hired.at(-1) ?? '0'])).rows[0]!.id;
    hired.push(candidate);
    await hireExecutive(db, user, club, candidate);
    const offer = await offerOf(club);
    assert.equal(offer?.state, 'open', 'contratação com empresário desonesto gera proposta');
    const shown = await offersOf(db, user, club);
    assert.equal(shown.offers.length, 1, 'a proposta aparece para quem olha');
    clubs[i] = club;
    (globalThis as Record<string, unknown>)[`owner${i}`] = user;
  }
  const [ownerA, ownerB, ownerC] = [0, 1, 2].map((i) => (globalThis as Record<string, unknown>)[`owner${i}`] as string);
  const [clubA, clubB, clubC] = clubs as [string, string, string];

  // Recusar: nada muda no caixa.
  const beforeB = await cash(clubB);
  await decideOffer(db, ownerB!, clubB, (await offerOf(clubB))!.id, 'refuse');
  assert.equal((await offerOf(clubB))!.state, 'refused');
  assert.equal(await cash(clubB), beforeB, 'recusar não custa nada');

  // Denunciar: a proposta some, sem custo.
  const beforeC = await cash(clubC);
  await decideOffer(db, ownerC!, clubC, (await offerOf(clubC))!.id, 'report');
  assert.equal((await offerOf(clubC))!.state, 'reported');
  assert.equal(await cash(clubC), beforeC, 'denunciar não custa nada');
  assert.equal((await offersOf(db, ownerC!, clubC)).offers.length, 0, 'sem proposta em aberto');
  // Aceitar: paga a comissão; depois de seis meses a checagem decide (pela semente), e o resultado é um dos dois.
  const before = await cash(clubA);
  const offerA = (await offerOf(clubA))!;
  await decideOffer(db, ownerA!, clubA, offerA.id, 'accept');
  assert.equal(before - (await cash(clubA)), BigInt(offerA.amount), 'comissão sai do caixa');
  const decided = (await db.query<{ d: string }>(`SELECT decided_on::text d FROM executives.offer WHERE id = $1`, [offerA.id])).rows[0]!.d;
  // Seis meses depois da decisão, no primeiro dia do mês (a checagem roda no dia 1).
  const [y, m] = decided.split('-').map(Number) as [number, number];
  const k = m - 1 + 7;
  const later = `${y + Math.floor(k / 12)}-${String((k % 12) + 1).padStart(2, '0')}-01`;
  await inTx(db, (tx) => offersMonth(tx, universeId, later));
  const after = (await offerOf(clubA))!;
  assert.ok(['closed', 'sanctioned'].includes(after.state), 'depois de seis meses: fechada ou sancionada');
  if (after.state === 'sanctioned') {
    const fines = await db.query<{ n: string }>(`SELECT count(*) n FROM finance.transaction WHERE idempotency_key = $1`, [`offer:fine:${offerA.id}`]);
    assert.equal(fines.rows[0]!.n, '1', 'multa lançada');
    await assert.rejects(() => hireExecutive(db, ownerA!, clubA, hired[0]!), 'clube sancionado não contrata dirigente');
  }

});
