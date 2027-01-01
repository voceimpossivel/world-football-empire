import test from 'node:test';
import assert from 'node:assert/strict';
import { smallUniverse } from '../src/app/universe/generate.ts';
import { foundUniverse } from '../src/app/world/found.ts';
import { auditScandal, fireScandal, scandalMonth, scandalOf, scandalSponsorFactor } from '../src/app/scandal.ts';
import { postMany } from '../src/modules/finance/contract.ts';
import { inTx } from '../src/platform/db.ts';
import { freshDb } from './support.ts';
import { fakeEngine } from './world-support.ts';

// Três casos, três saídas: auditoria, demissão sem prova e ignorar. Pistas antes do sinal, sem diretor até o boato.
test('escândalo: pistas graduais, e três saídas (auditar, demitir sem prova, ignorar)', async (t) => {
  fakeEngine(t);
  const db = await freshDb(t), { universeId } = await foundUniverse(db, { ...smallUniverse, clubsPerDivision: 8 }, 13);
  const [audited, ignored, fired] = (await db.query<{ id: string }>(`SELECT id::text FROM clubs.club WHERE universe_id = $1 ORDER BY reputation DESC, id LIMIT 3`, [universeId])).rows.map((r) => r.id) as [string, string, string];
  const owner = async (club: string, handle: string) => {
    const user = (await db.query<{ id: string }>(`INSERT INTO identity.app_user (handle) VALUES ($1) RETURNING id::text`, [handle])).rows[0]!.id;
    await db.query(`INSERT INTO permissions.club_role VALUES ($1,$2,'owner')`, [user, club]);
    return user;
  };
  const ownerA = await owner(audited, 'dono-escandalo-a'), ownerB = await owner(ignored, 'dono-escandalo-b'), ownerC = await owner(fired, 'dono-escandalo-c');
  for (const club of [audited, ignored, fired]) {
    await inTx(db, (tx) => postMany(tx, [{ clubId: club, worldDay: '2027-01-02', description: 'Caixa de teste', idempotencyKey: `test:cash:${club}`,
      entries: [{ account: 'cash', cents: 5_000_000_000n }, { account: 'sponsorship', cents: -5_000_000_000n }] }]));
    await db.query(`UPDATE executives.executive SET honesty = 2 WHERE club_id = $1 AND role = 'director' AND state = 'active'`, [club]);
  }
  const plus = (day: string, n: number) => { const [y, m] = day.slice(0, 7).split('-').map(Number) as [number, number]; const k = m - 1 + n; return `${y + Math.floor(k / 12)}-${String((k % 12) + 1).padStart(2, '0')}-01`; };
  const monthly = (day: string) => inTx(db, (tx) => scandalMonth(tx, universeId, day));
  const caseRow = async (club: string) => (await db.query<{ state: string; diverted: string; signal_on: string | null; revealed_on: string | null; fine: string | null; recovered: string | null }>(
    `SELECT state, diverted_cents::text diverted, signal_on::text signal_on, revealed_on::text revealed_on, fine_cents::text fine, recovered_cents::text recovered
     FROM executives.scandal WHERE club_id = $1 ORDER BY id DESC LIMIT 1`, [club])).rows[0];

  // Pistas: sem diretor e sem total até o boato; depois, nas ordens certas, até o sinal.
  const seen: string[] = [];
  let day = '2027-02-01', signalDay = '';
  for (let i = 0; i < 20 && !signalDay; i++, day = plus(day, 1)) {
    await monthly(day);
    const row = await caseRow(audited);
    if (!row) continue;
    if (seen.at(-1) !== row.state) seen.push(row.state);
    const view = (await scandalOf(db, ownerA, audited)).case;
    if (row.state === 'hidden') assert.equal(view, null, 'escondido não aparece');
    if (row.state === 'clue') assert.equal(view?.director ?? null, null, 'pista não mostra o diretor');
    if (row.state === 'signal') signalDay = row.signal_on!;
  }
  assert.deepEqual(seen, ['hidden', 'clue', 'rumor', 'signal'], 'pistas graduais, em ordem');
  const sign = (await scandalOf(db, ownerA, audited)).case!;
  assert.equal(sign.state, 'signal');
  assert.ok(sign.director && (sign.divertedThousands ?? 0) > 0, 'o sinal mostra o diretor e o total');

  // Auditoria: paga, para o desvio e revela no mês seguinte.
  await auditScandal(db, ownerA, audited);
  const frozen = (await caseRow(audited))!.diverted;
  await monthly(plus(signalDay, 1));
  assert.equal((await caseRow(audited))!.diverted, frozen, 'a auditoria para o desvio');
  const rev = (await caseRow(audited))!;
  assert.equal(rev.state, 'revealed');
  assert.equal(BigInt(rev.fine!), BigInt(Math.round(Number(rev.diverted) * 0.5)), 'multa pela metade depois de auditoria');
  assert.equal(BigInt(rev.recovered!), BigInt(Math.round(Number(rev.diverted) * 0.4)), '40% volta ao caixa');
  assert.equal(await inTx(db, (tx) => scandalSponsorFactor(tx, audited, '2028-06-01')), 0.7, 'patrocínio cai por um ano');

  // Demissão sem prova: rescisão normal, multa inteira e nada recuperado.
  for (day = '2027-02-01'; (await caseRow(fired)) === undefined || (await caseRow(fired))!.state !== 'signal'; day = plus(day, 1)) await monthly(day);
  await fireScandal(db, ownerC, fired);
  const f = (await caseRow(fired))!;
  assert.equal(f.state, 'revealed');
  assert.equal(BigInt(f.recovered!), 0n, 'sem prova não recupera nada');
  assert.equal(BigInt(f.fine!), BigInt(f.diverted), 'multa inteira');
  assert.equal((await db.query<{ n: string }>(`SELECT count(*) n FROM executives.executive WHERE club_id = $1 AND role = 'director' AND state = 'active'`, [fired])).rows[0]!.n, '0', 'diretor saiu');
  assert.equal((await db.query<{ n: string }>(`SELECT count(*) n FROM executives.move WHERE club_id = $1 AND kind = 'dismissed' AND fee > 0`, [fired])).rows[0]!.n, '1', 'com rescisão normal');

  // Ignorar: o sinal fica parado e a revelação vem sozinha depois de seis meses.
  for (day = '2027-02-01'; (await caseRow(ignored)) === undefined || (await caseRow(ignored))!.state !== 'signal'; day = plus(day, 1)) await monthly(day);
  const signalOn = (await caseRow(ignored))!.signal_on!;
  await monthly(plus(signalOn, 5));
  assert.equal((await caseRow(ignored))!.state, 'signal', 'ainda dentro dos seis meses');
  await monthly(plus(signalOn, 6));
  assert.equal((await caseRow(ignored))!.state, 'revealed', 'revelado sozinho depois de seis meses');
  assert.equal((await scandalOf(db, ownerB, ignored)).case?.state, 'revealed', 'a revelação aparece para a pessoa');
});
