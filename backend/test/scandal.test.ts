import test from 'node:test';
import assert from 'node:assert/strict';
import { smallUniverse } from '../src/app/universe/generate.ts';
import { foundUniverse } from '../src/app/world/found.ts';
import { auditScandal, scandalMonth, scandalOf, scandalSponsorFactor } from '../src/app/scandal.ts';
import { postMany } from '../src/modules/finance/contract.ts';
import { inTx } from '../src/platform/db.ts';
import { freshDb } from './support.ts';
import { fakeEngine } from './world-support.ts';

// Um caso de ponta a ponta: diretor desonesto desvia por meses, o sinal aparece, a pessoa audita, a revelação cobra.
// Um segundo clube ignora o sinal e a imprensa revela depois de seis meses.
test('escândalo: desvio, sinal, auditoria, revelação e consequências; sem auditoria a revelação vem sozinha', async (t) => {
  fakeEngine(t);
  const db = await freshDb(t), { universeId } = await foundUniverse(db, { ...smallUniverse, clubsPerDivision: 8 }, 13);
  const clubs = (await db.query<{ id: string }>(`SELECT id::text FROM clubs.club WHERE universe_id = $1 ORDER BY reputation DESC, id LIMIT 2`, [universeId])).rows.map((r) => r.id);
  const [audited, ignored] = clubs as [string, string];
  const owner = async (club: string, handle: string) => {
    const user = (await db.query<{ id: string }>(`INSERT INTO identity.app_user (handle) VALUES ($1) RETURNING id::text`, [handle])).rows[0]!.id;
    await db.query(`INSERT INTO permissions.club_role VALUES ($1,$2,'owner')`, [user, club]);
    return user;
  };
  const ownerA = await owner(audited, 'dono-escandalo-a'), ownerB = await owner(ignored, 'dono-escandalo-b');
  // Caixa de sobra nos dois clubes e diretor financeiro desonesto.
  for (const club of [audited, ignored]) {
    await inTx(db, (tx) => postMany(tx, [{ clubId: club, worldDay: '2027-01-02', description: 'Caixa de teste', idempotencyKey: `test:cash:${club}`,
      entries: [{ account: 'cash', cents: 5_000_000_000n }, { account: 'sponsorship', cents: -5_000_000_000n }] }]));
    await db.query(`UPDATE executives.executive SET honesty = 10 WHERE club_id = $1 AND role = 'director' AND state = 'active'`, [club]);
  }
  const months = ['2027-02-01', '2027-03-01', '2027-04-01', '2027-05-01', '2027-06-01', '2027-07-01', '2027-08-01', '2027-09-01', '2027-10-01'];
  const monthly = async (day: string) => inTx(db, (tx) => scandalMonth(tx, universeId, day));
  const caseRow = async (club: string) => (await db.query<{ state: string; diverted: string; audit_on: string | null; revealed_on: string | null }>(
    `SELECT state, diverted_cents::text diverted, audit_on::text audit_on, revealed_on::text revealed_on FROM executives.scandal WHERE club_id = $1 ORDER BY id DESC LIMIT 1`, [club])).rows[0];

  // Escondido: desvia mês a mês, a pessoa não vê nada.
  let signalMonth = -1;
  for (const [i, day] of months.entries()) {
    await monthly(day);
    const row = await caseRow(audited);
    assert.ok(row, 'caso aberto no primeiro desvio');
    if (row.state === 'hidden') assert.equal((await scandalOf(db, ownerA, audited)).case, null, 'escondido não aparece');
    if (row.state !== 'hidden' && signalMonth < 0) { signalMonth = i; break; }
  }
  assert.ok(signalMonth > 0, 'o sinal aparece depois de alguns meses de desvio');
  const sign = await scandalOf(db, ownerA, audited);
  assert.equal(sign.case?.state, 'signal', 'a pessoa vê o sinal');
  assert.ok(sign.case!.divertedThousands > 0 && sign.case!.director, 'sinal mostra total desviado e o diretor');

  // Auditoria: paga, para o desvio e revela no mês seguinte.
  const before = await caseRow(audited);
  await auditScandal(db, ownerA, audited);
  assert.equal((await caseRow(audited))!.state, 'audit', 'auditoria em curso');
  await monthly('2027-11-01');
  assert.equal((await caseRow(audited))!.diverted, before!.diverted, 'desvio para durante a auditoria');
  const revealed = await caseRow(audited);
  assert.equal(revealed!.state, 'revealed', 'revelado no mês seguinte');
  const caseNow = (await db.query<{ fans: number; fine: string; recovered: string; diverted: string }>(
    `SELECT fans_effect fans, fine_cents::text fine, recovered_cents::text recovered, diverted_cents::text diverted FROM executives.scandal WHERE club_id = $1 ORDER BY id DESC LIMIT 1`, [audited])).rows[0]!;
  assert.equal(caseNow.fans, -20, 'torcida cai 20 pontos');
  assert.equal(BigInt(caseNow.fine), BigInt(Math.round(Number(caseNow.diverted) * 0.5)), 'multa pela metade depois de auditoria');
  assert.equal(BigInt(caseNow.recovered), BigInt(Math.round(Number(caseNow.diverted) * 0.4)), '40% volta ao caixa');
  const fired = await db.query<{ n: string }>(`SELECT count(*) n FROM executives.executive WHERE club_id = $1 AND role = 'director' AND state = 'active'`, [audited]);
  assert.equal(Number(fired.rows[0]!.n), 0, 'o diretor saiu');
  assert.equal((await db.query<{ n: string }>(`SELECT count(*) n FROM executives.move WHERE club_id = $1 AND kind = 'dismissed' AND fee = 0`, [audited])).rows[0]!.n, '1', 'demissão sem multa de rescisão');
  assert.equal(await inTx(db, (tx) => scandalSponsorFactor(tx, audited, '2027-12-01')), 0.7, 'patrocínio cai por um ano');
  assert.equal(await inTx(db, (tx) => scandalSponsorFactor(tx, audited, '2029-01-01')), 1, 'patrocínio volta depois');

  // Sem auditoria: o sinal fica parado e a revelação vem sozinha depois de seis meses.
  let ignoredSignal = -1;
  for (const [i, day] of months.entries()) {
    await inTx(db, (tx) => scandalMonth(tx, universeId, day));
    if ((await caseRow(ignored))?.state === 'signal') { ignoredSignal = i; break; }
  }
  assert.ok(ignoredSignal >= 0, 'o segundo clube também chega ao sinal');
  assert.equal((await scandalOf(db, ownerB, ignored)).case?.state, 'signal', 'o sinal aparece para quem olha');
  const ignoredPrice = await db.query<{ n: string }>(`SELECT count(*) n FROM executives.move WHERE club_id = $1 AND kind = 'dismissed'`, [ignored]);
  assert.equal(ignoredPrice.rows[0]!.n, '0', 'sem decisão, ninguém foi demitido ainda');
  const signalOn = (await db.query<{ d: string }>(`SELECT signal_on::text d FROM executives.scandal WHERE club_id = $1 ORDER BY id DESC LIMIT 1`, [ignored])).rows[0]!.d;
  const plus = (n: number) => { const [y, m] = signalOn.slice(0, 7).split('-').map(Number) as [number, number]; const k = m - 1 + n; return `${y + Math.floor(k / 12)}-${String((k % 12) + 1).padStart(2, '0')}-01`; };
  await monthly(plus(5));
  assert.equal((await caseRow(ignored))!.state, 'signal', 'ainda dentro dos seis meses');
  await monthly(plus(6));
  assert.equal((await caseRow(ignored))!.state, 'revealed', 'revelado sozinho depois de seis meses');
  assert.equal((await scandalOf(db, ownerB, ignored)).case?.state, 'revealed', 'a revelação aparece para a pessoa');
});
