import test from 'node:test';
import assert from 'node:assert/strict';
import { claimClub } from '../src/app/claims.ts';
import { smallUniverse } from '../src/app/universe/generate.ts';
import { Rng } from '../src/app/universe/rng.ts';
import { proposeTransfer } from '../src/app/transfers.ts';
import { academyChoice, closeBooks, dealState, newDeal, payrollTarget, RECOVERY, scheduled, suggestedPayroll, type Books, type ClubEconomy, type Month } from '../src/app/world/economy.ts';
import { closeMonth, turnAcademies } from '../src/app/world/finance.ts';
import { foundUniverse } from '../src/app/world/found.ts';
import { payrollFactors, turnReputation } from '../src/app/world/health.ts';
import { openMarket } from '../src/app/world/market.ts';
import { REPUTATION, shape, turnReputations, type Subject } from '../src/app/world/reputation.ts';
import { balanceDrift, postTransaction, startRecovery } from '../src/modules/finance/contract.ts';
import { currentWindow } from '../src/modules/transfers/contract.ts';
import { lockUniverse } from '../src/modules/world/contract.ts';
import { AppError } from '../src/platform/errors.ts';
import { inTx, type Db, type Tx } from '../src/platform/db.ts';
import { start } from './api-support.ts';
import { freshDb, walkTo } from './support.ts';

const TINY = { ...smallUniverse, countries: 1, confederations: 1, clubsPerDivision: 2, squads: { ...smallUniverse.squads, men_first: 24 } };
const rows = async <T extends object>(db: Db | Tx, sql: string, args: unknown[] = []): Promise<T[]> => (await db.query<T>(sql, args)).rows;
const monthEnds = (from: number, n: number): string[] => Array.from({ length: n }, (_, i) => new Date(Date.UTC(2027, from + i + 1, 0)).toISOString().slice(0, 10));

test('reputação: cinquenta anos sem inflar nem achatar, com inércia, limites e partes que explicam a mudança', () => {
  for (const skill of [0, .06]) {
    const r = new Rng(`reputação/${skill}`), clubs = Array.from({ length: 24 }, (_, i) => ({ key: `Clube ${String.fromCharCode(65 + i)}`, country: i % 2 ? 'x' : 'y', exact: 8800 - 280 * i, tier: i < 12 ? 1 : 2 }));
    const start = new Map(['x', 'y'].map((k) => [k, shape(clubs.filter((c) => c.country === k).map((c) => c.exact))])), order = clubs.map((c) => c.key);
    for (let year = 0; year < 50; year++) {
      const subjects: Subject[] = [], moves: (() => void)[] = [];
      for (const country of ['x', 'y']) for (const tier of [1, 2]) {
        const l = clubs.filter((c) => c.country === country && c.tier === tier).map((c) => [c, skill * c.exact / 100 + r.gauss()] as const).sort((a, b) => b[1] - a[1]).map(([c]) => c);
        for (const [i, c] of l.entries()) {
          const outcome = tier === 2 && i === 0 ? 'promoted' as const : tier === 1 && i === l.length - 1 ? 'relegated' as const : null;
          subjects.push({ key: c.key, country, before: c.exact, cups: 0, recoveries: 0, broken: 0, season: { league: `${country}${tier}`, tier, clubs: l.length, position: i + 1, outcome } });
          if (outcome) moves.push(() => { c.tier = outcome === 'promoted' ? 1 : 2; });
        }
      }
      const out = turnReputations(subjects, start);
      assert.deepEqual(turnReputations([...subjects].reverse(), start), out, 'a ordem de entrada não importa');
      for (const x of out) {
        assert.equal(x.after, x.before + x.performance + x.titles + x.division + x.finance + x.adjustment);
        assert.ok(Number.isInteger(x.after) && Math.abs(x.after - x.before) <= REPUTATION.yearly && x.after >= REPUTATION.min && x.after <= REPUTATION.max);
        clubs.find((c) => c.key === x.key)!.exact = x.after;
      }
      for (const m of moves) m();
      for (const [k, s] of start) {
        const now = shape(clubs.filter((c) => c.country === k).map((c) => c.exact));
        assert.ok(Math.abs(now.mean - s.mean) < 150 && now.spread > .85 * s.spread && now.spread < 1.15 * s.spread, `${year} ${k}: ${JSON.stringify([now, s])}`);
      }
    }
    assert.notDeepEqual([...clubs].sort((a, b) => b.exact - a.exact).map((c) => c.key), order, 'alguém passou alguém');
  }
  // O mesmo ano, com e sem acordo: quem recorre aos credores perde nome, e quem rompe perde de novo.
  const year = (recoveries: number, broken: number, position = 1) => turnReputations([1, 2, 3, 4].map((n) => ({
    key: `C${n}`, country: 'x', before: 9000 - 1000 * n, cups: 0, recoveries: n === 1 ? recoveries : 0, broken: n === 1 ? broken : 0, season: { league: 'a', tier: 1, clubs: 4, position: n === 1 ? position : n === position ? 1 : n, outcome: null },
  })), new Map()).find((x) => x.key === 'C1')!;
  assert.ok(year(0, 0).after > year(1, 0).after && year(1, 0).after > year(1, 1).after && year(0, 0).after > year(0, 0, 4).after);
  assert.deepEqual([year(1, 1).finance, year(0, 0).expected], [REPUTATION.recovery + REPUTATION.broken, 1]);
});

test('acordo: prazo cabe na receita, desconto não paga gastança, parcelas saem do caixa e o que atrasa demais rompe', () => {
  const base = 100_000n, books = (loans: bigint, payables: bigint): Books => ({ cash: 0n, loans, payables });
  const light = newDeal(books(10_000n, 5_000n), base, 800n, false);
  assert.deepEqual([light.discount, light.total, light.months], [800n, 14_200n, RECOVERY.minYears * 12]);
  assert.equal(newDeal(books(10_000n, 5_000n), base, 800n, true).discount, 0n, 'segundo pedido em pouco tempo não tem desconto');
  // Dívida que cabe no plano: quem gastou mais deve exatamente isso a mais. Gastar de propósito nunca sai de graça.
  assert.equal(newDeal(books(10_000n, 45_000n), base, 800n, false).total - newDeal(books(10_000n, 25_000n), base, 800n, false).total, 20_000n);
  const heavy = newDeal(books(60_000n, 900_000n), base, 200_000n, false);
  assert.equal(heavy.months, RECOVERY.maxYears * 12);
  assert.ok(heavy.total / 15n + heavy.total * 5n / 100n <= 15_000n && heavy.total > 100_000n, 'impagável vira o máximo que se paga em quinze anos, mais de um ano de receita');
  assert.ok(newDeal(books(60_000n, 10n), 0n, 0n, false).total > 0n);

  const n = light.graceMonths;
  assert.deepEqual([scheduled(light, 0), scheduled(light, n), scheduled(light, n + 18), scheduled(light, n + 36), scheduled(light, n + 99)], [14_200n, 14_200n, 7_100n, 0n, 0n]);
  assert.deepEqual([dealState(light, n, 14_200n), dealState(light, n + 3, 14_200n), dealState(light, n + 4, 14_200n), dealState(light, 1, 0n), dealState(light, n + 39, 1n)], ['running', 'running', 'broken', 'completed', 'broken']);

  const month = (over: Partial<Month> = {}): Month => ({ label: '2028-01', tv: 0n, sponsorship: 0n, prizes: [], wages: 1_000n, stadium: 0n, operations: 0n, academy: 0n, creditLimit: 0n, ...over });
  const after = (b: Books, m: Month) => { const s: Record<string, bigint> = { cash: b.cash, payables: -b.payables, settlement: -(b.settlement ?? 0n) }; for (const d of closeBooks(b, m)) { assert.equal(d.entries.reduce((x, e) => x + e.cents, 0n), 0n); for (const e of d.entries) s[e.account] = (s[e.account] ?? 0n) + e.cents; } return s; };
  const b: Books = { cash: 1_500n, loans: 0n, payables: 100n, settlement: 14_200n, deal: light };
  // Juros de 5% ao ano, salário, atraso e só então a parcela, com o que sobrou.
  assert.deepEqual(after(b, month({ installment: 394n })), { cash: 0n, payables: 0n, settlement: -13_860n, wages: 1_000n, interest: 60n });
  assert.equal(after({ ...b, cash: 50_000n }, month({ installment: 394n }))['settlement']! > -13_806n, true, 'com caixa de sobra, adianta');
  // Defeito real: à frente do prazo, a parcela saía negativa e devolvia ao caixa o que o clube tinha adiantado no mês anterior.
  const ahead = { ...b, cash: 1_060n, payables: 0n };
  assert.equal(after(ahead, month({ installment: -5_000n }))['settlement'], -14_200n, 'adiantado não recebe de volta');
  assert.ok(!('loans' in after({ ...b, cash: 0n }, month())), 'em acordo ninguém empresta');

  const c: ClubEconomy = { reputation: 60, profile: 'traditional', tier: 1, capacity: 20_000, market: 1 }, money: Books = { cash: 0n, loans: 0n, payables: 0n };
  const big = 8_000_000_000n, free = suggestedPayroll(c, big, money);
  assert.ok(suggestedPayroll(c, big, { ...money, payables: big / 2n }) > 0n, 'um atraso grande não zera mais a folha sugerida');
  assert.ok(suggestedPayroll(c, big, { ...money, settlement: big, deal: { total: big, months: 180, graceMonths: 12, interestBp: 500n } }) < free);
  const now = { reputation: 60, tier: 1, profile: 'investor' as const }, calm = { suggested: 10, base: 1200, cash: 0, troubled: false };
  assert.equal(payrollTarget(60, now, now, calm), 60, 'sem dívida nem sobra, a folha de referência');
  assert.ok(payrollTarget(60, now, { ...now, tier: 2 }, calm) === 45 && payrollTarget(60, now, { ...now, reputation: 70 }, calm) > 80);
  assert.ok(payrollTarget(60, now, now, { ...calm, cash: 1200 }) > 60);
  // Nome pequeno com receita de verdade: a folha não fica abaixo de metade dela, nem passa do que as contas sustentam.
  const tiny = { ...now, reputation: 5 };
  assert.ok(payrollTarget(60, now, tiny, calm) < 15);
  assert.deepEqual([payrollTarget(60, now, tiny, { ...calm, suggested: 70 }), payrollTarget(60, now, tiny, { ...calm, suggested: 30 })], [50, 30]);
  // O teto é o dobro da folha, menos para quem tem muitos anos de receita guardados.
  const buyer = { ...now, profile: 'buyer' as const };
  assert.equal(payrollTarget(60, now, buyer, { ...calm, cash: 3000 }), 120);
  assert.ok(payrollTarget(60, now, buyer, { ...calm, cash: 24_000 }) > 250);
  // O clube da IA corta antes de atrasar, no máximo um quinto por ano; com caixa, segura a folha; quem cabe no que ganha não muda.
  const ai = { ...calm, careful: true };
  assert.deepEqual([payrollTarget(60, now, now, { ...ai, suggested: 50 }), payrollTarget(60, now, now, ai), payrollTarget(60, now, now, { ...ai, suggested: 70 })], [50, 48, 60]);
  assert.ok(payrollTarget(60, now, now, { ...ai, suggested: 50, cash: 180 }) === 55 && payrollTarget(60, now, now, { ...ai, suggested: 50, cash: 290 }) === 60);
  assert.deepEqual([payrollTarget(60, now, now, { ...calm, suggested: 40, troubled: true }), payrollTarget(60, now, now, { ...calm, troubled: true })], [40, 30]);
});

test('clube de pessoa em aperto: avisos, acordo, proibição de comprar, quebra, novo acordo sem desconto e quitação', async (t) => {
  const x = await start(t), { db } = x, { universeId: u, clubIds } = await foundUniverse(db, TINY, 21);
  const token = await x.login('dona'), user = (await x.call('GET', '/v1/me', { token })).body['id'], club = clubIds[1]!, other = clubIds[0]!;
  await claimClub(db, user, club);
  const health = async () => { const r = await x.call('GET', `/v1/clubs/${club}/finance`, { token }); assert.equal(r.status, 200, JSON.stringify(r.body)); return r.body['health']; };
  const close = async (days: string[]) => { for (const d of days) { await walkTo(db, u, d); await inTx(db, (tx) => closeMonth(tx, u, d)); } };
  const told = async () => (await rows<{ e: string }>(db, `SELECT substr(type, 9) || ' ' || coalesce(data->>'outcome', '') e FROM platform.event WHERE type ~ '^finance.(distress|recovery)' AND data->>'clubId' = $1 ORDER BY position`, [club])).map((r) => r.e.trim());
  const accounts = async () => Object.fromEntries((await rows<{ code: string; v: string }>(db, 'SELECT code, balance_cents::text v FROM finance.account WHERE club_id = $1', [club])).map((r) => [r.code, BigInt(r.v)]));
  assert.deepEqual([(await health()).status, (await health()).distress], ['normal', null]);

  // A pessoa gasta o caixa e fica com uma folha que a receita não paga.
  const pay = (key: string, day: string, cents: bigint) => inTx(db, (tx) => postTransaction(tx, { clubId: club, worldDay: day, description: key, idempotencyKey: key, entries: [{ account: 'cash', cents }, { account: 'equity', cents: -cents }] }));
  await pay('gasto', '2027-01-10', -(await accounts())['cash']!);
  await db.query('UPDATE contracts.contract SET wage_cents_month = wage_cents_month * 6 WHERE club_id = $1', [club]);
  await db.query(`UPDATE contracts.contract SET period = daterange(lower(period), '2040-01-01') WHERE universe_id = $1`, [u]);
  const ends = monthEnds(0, 60);
  const before_ = await health();
  assert.ok(BigInt(before_.expectedRevenueCentsYear) > 0n);
  assert.equal(before_.revenueStillDueCents, before_.expectedRevenueCentsYear, 'nada entrou ainda neste ano');
  let i = 0;
  await close([ends[i++]!]);
  const afterMonth = await health();
  assert.ok(BigInt(afterMonth.revenueStillDueCents) < BigInt(afterMonth.expectedRevenueCentsYear), 'o que já entrou sai do que falta');
  while ((await health()).status === 'normal') await close([ends[i++]!]);
  const warning = (await health()).distress;
  assert.equal(warning.since, ends[i - 1]);
  assert.equal(warning.agreementFrom, ends[i + 5], 'a data do acordo é conhecida desde o primeiro dia');
  await close(ends.slice(i, i + 5));
  assert.deepEqual([(await health()).status, await told()], ['distress', ['distress_started', 'recovery_warning']]);
  const before = await accounts(), interest = (await rows<{ v: string }>(db, `SELECT sum(e.amount_cents)::text v FROM finance.entry e JOIN finance.account a ON a.id = e.account_id JOIN finance.transaction t ON t.id = e.transaction_id WHERE a.club_id = $1 AND a.code = 'interest' AND t.world_day >= $2`, [club, warning.since]))[0]!.v;
  await close([ends[i += 5]!]);
  const deal = (await health()).agreement;
  assert.deepEqual(await told(), ['distress_started', 'recovery_warning', 'recovery_started', 'distress_ended']);
  assert.deepEqual([(await health()).status, (await health()).distress, deal.startedOn, deal.canBuyPlayers], ['agreement', null, ends[i], false]);
  const a = await accounts();
  assert.deepEqual([a['loans'], a['payables'], a['settlement'], a['debt_relief']], [0n, 0n, -BigInt(deal.totalCents), -BigInt(deal.discountCents)]);
  assert.ok(BigInt(deal.totalCents) + BigInt(deal.discountCents) > -before['loans']! - before['payables']! && BigInt(deal.discountCents) >= BigInt(interest));
  // Desconto não é receita de futebol: não ampara crédito nem folha.
  assert.ok(BigInt(deal.discountCents) > 0n);

  const january = `${Number(ends[i]!.slice(0, 4)) + 1}-01-10`;
  while (ends[i + 1]! < january) await close([ends[++i]!]);
  assert.equal((await health()).status, 'agreement');
  await t.test('com dinheiro na mão e a janela aberta, não compra; o banco também não deixa', async () => {
    await walkTo(db, u, january);
    const rich = BigInt(deal.totalCents);
    await pay('aporte', january, rich);
    const target = await inTx(db, async (tx) => { const c = await lockUniverse(tx, u); return (await openMarket(tx, c, (await currentWindow(tx, u, c.day))!)).squads.get(other)!.find((p) => p.category === 'men_first' && p.age > 20 && p.position === 'CM')!; });
    await assert.rejects(proposeTransfer(db, user, club, { playerId: target.id, feeCents: '100000', wageCentsMonth: '99900000', seasons: 2, category: 'men_first' }), (e) => e instanceof AppError && e.code === 'insufficient_funds' && e.fields?.[0] === 'debt_agreement');
    await assert.rejects(db.query(`INSERT INTO transfers.transfer (negotiation_id, universe_id, player_id, from_club_id, to_club_id, season, window_code, completed_on, fee_cents, from_category, to_category, old_wage_cents_month, new_wage_cents_month, old_contract_until, new_contract_until, sale_transaction_id, purchase_transaction_id)
      VALUES (1,$1,$2,$3,$4,$5,'preseason',$6,1,'men_first','men_first',1,1,'2040-01-01','2040-01-01',1,1)`, [u, target.id, other, club, january.slice(0, 4), january]), /under a debt agreement/);
    await pay('retirada', january, -rich);
  });
  // Dívida some e aparece só pelo razão, e as regras do acordo não mudam à mão.
  const post = (entries: { account: string; cents: bigint }[]) => inTx(db, (tx) => postTransaction(tx, { clubId: club, worldDay: january, description: 'x', idempotencyKey: 'fora', entries }));
  await assert.rejects(post([{ account: 'settlement', cents: 5n }, { account: 'debt_relief', cents: -5n }]), /do not match/);
  await assert.rejects(post([{ account: 'cash', cents: 5n }, { account: 'loans', cents: -5n }]), /do not match/);
  await assert.rejects(db.query('UPDATE finance.recovery SET total_cents = 1, loans_cents = 0, arrears_cents = 1, discount_cents = 0'), /can only end/);
  await assert.rejects(db.query(`UPDATE finance.recovery SET ended_on = since + 1, outcome = 'completed', returned_cents = 0`), /do not match/);

  while ((await health()).status === 'agreement') await close([ends[++i]!]);
  const broken = await health();
  assert.deepEqual([broken.status, broken.pastAgreements[0].outcome, broken.agreement], ['distress', 'broken', null]);
  assert.ok((await told()).includes('recovery_ended broken'));
  assert.equal((await accounts())['settlement'], 0n);
  const brokenAt = i;
  while ((await health()).status === 'distress') await close([ends[++i]!]);
  assert.equal(i - brokenAt, RECOVERY.waitMonths);
  assert.equal((await health()).agreement.discountCents, '0');
  // Nem com o código errado: o banco lembra do primeiro desconto.
  await assert.rejects(inTx(db, async (tx) => {
    const day = ends[i]!;
    await tx.query(`UPDATE finance.recovery SET ended_on = since + 1, outcome = 'completed', returned_cents = 0 WHERE ended_on IS NULL`);
    await postTransaction(tx, { clubId: club, worldDay: '2028-01-31', description: 'x', idempotencyKey: 'y', entries: [{ account: 'payables', cents: -50n }, { account: 'operations', cents: 50n }] });
    await startRecovery(tx, { universeId: u, clubId: club, distressSince: '2028-01-31', on: day, loans: 0n, arrears: 50n, discount: 10n, total: 40n, graceMonths: 1, months: 1, interestBp: 0n });
  }), /already had a discount|not in distress/);

  // Folha de volta ao normal e um aporte: o plano é quitado, e o clube volta a poder tudo.
  await db.query('UPDATE contracts.contract SET wage_cents_month = wage_cents_month / 6 WHERE club_id = $1', [club]);
  await pay('resgate', ends[i]!, 100n * BigInt((await health()).agreement.totalCents));
  await close([ends[++i]!]);
  const done = await health();
  assert.deepEqual([done.status, done.agreement, done.distress, done.pastAgreements.map((p: { outcome: string }) => p.outcome)], ['normal', null, null, ['completed', 'broken']]);
  assert.deepEqual(await rows(db, 'SELECT club_id FROM finance.account GROUP BY club_id HAVING sum(balance_cents) <> 0'), []);
  assert.deepEqual(await inTx(db, (tx) => balanceDrift(tx)), []);
  assert.deepEqual(x.logged, []);
});

test('virada: a reputação só muda pelo histórico, e a folha acompanha o clube e as dívidas', async (t) => {
  const db = await freshDb(t), { universeId: u, clubIds } = await foundUniverse(db, TINY, 5);
  await assert.rejects(db.query('UPDATE clubs.club SET reputation = 99 WHERE id = $1', [clubIds[0]]), /follows clubs.reputation_change/);
  await assert.rejects(inTx(db, (tx) => turnReputation(tx, u, '2027-12-31')), /not ending today/);
  // Encerra as duas divisões com o favorito em último.
  await inTx(db, async (tx) => {
    const { recordResult, closeEdition } = await import('../src/modules/competitions/contract.ts');
    const games = await rows<{ e: string; round: number; slot: number; h: string; a: string; rh: number; ra: number }>(tx, `SELECT f.edition_id e, f.round, f.slot, h.id h, a.id a, x.reputation rh, y.reputation ra FROM calendar.fixture f JOIN clubs.team h ON h.id = f.home_team_id JOIN clubs.team a ON a.id = f.away_team_id
      JOIN clubs.club x ON x.id = h.club_id JOIN clubs.club y ON y.id = a.club_id WHERE f.category = 'men_first' AND f.phase = 'league' ORDER BY 1, 2, 3`);
    for (const g of games) await recordResult(tx, { editionId: g.e, round: g.round, slot: g.slot, attempt: 1, homeTeamId: g.h, awayTeamId: g.a, homeScore: g.rh < g.ra ? 2 : 0, awayScore: g.rh < g.ra ? 0 : 2 });
    for (const e of new Set(games.map((g) => g.e))) assert.equal((await closeEdition(tx, e)).closed, true);
  });
  await walkTo(db, u, '2027-12-31');
  const shown = async () => rows<{ id: string; reputation: number }>(db, 'SELECT id, reputation FROM clubs.club ORDER BY id'), first = await shown();
  await inTx(db, (tx) => turnReputation(tx, u, '2027-12-31'));
  const history = await rows<{ club_id: string; before: number; after: number; tier: number; position: number; expected: number; performance: number }>(db, 'SELECT * FROM clubs.reputation_change ORDER BY club_id'), now = await shown();
  assert.equal(history.length, 4);
  for (const [i, h] of history.entries()) {
    assert.deepEqual([h.before, now[i]!.reputation], [first[i]!.reputation * 100, Math.floor((h.after + 50) / 100)]);
    assert.deepEqual([h.position, Math.sign(h.performance)], [3 - h.expected, h.expected === 1 ? -1 : 1]);
  }
  await assert.rejects(inTx(db, (tx) => turnReputation(tx, u, '2027-12-31')), /duplicate key|continue its history/);
  await assert.rejects(db.query('UPDATE clubs.reputation_change SET after = 1'), /append-only/);

  // Folha: o rebaixado encolhe, o promovido cresce; o endividado cai até o que sustenta, e os outros não.
  const clubs = (await rows<{ id: string; name: string }>(db, `SELECT id, name, control, reputation, profile FROM clubs.club ORDER BY id`)).map((c) => ({ ...c, budget: { men_first: 1e9, men_u20: 0, men_u17: 0 } }) as never as Parameters<typeof payrollFactors>[4][number]);
  const factors = () => inTx(db, (tx) => payrollFactors(tx, u, '2027-12-31', '2027-12-31', clubs));
  for (const c of clubs) Object.assign(c, { control: 'human' }); // sem a parte que depende do caixa
  const calm = await factors(), outcome = new Map((await rows<{ c: string; o: string }>(db, `SELECT t.club_id c, s.outcome o FROM competitions.final_standing s JOIN clubs.team t ON t.id = s.team_id WHERE t.category = 'men_first'`)).map((r) => [r.c, r.o]));
  for (const [id, o] of outcome) if (o) assert.ok(o === 'promoted' ? calm.get(id)! > 1 : calm.get(id)! < .8, `${o} ${calm.get(id)}`);
  const debtor = clubIds.find((c) => outcome.get(c) === 'promoted')!;
  await inTx(db, (tx) => postTransaction(tx, { clubId: debtor, worldDay: '2027-12-31', description: 'x', idempotencyKey: 'x', entries: [{ account: 'payables', cents: -900_000_000_000n }, { account: 'operations', cents: 900_000_000_000n }] }));
  const hard = await factors();
  assert.ok(hard.get(debtor)! < calm.get(debtor)!, `${hard.get(debtor)} ${calm.get(debtor)}`);
  for (const c of clubIds) if (c !== debtor) assert.equal(hard.get(c), calm.get(c));
});

test('investimento na base da IA: só com sobra, conforme o perfil, e volta ao usual sem ela', async (t) => {
  const costs = [.5, 1, 1.5, 2.2, 3], pick = (profile: 'developer' | 'conservative' | 'buyer', cash: number, troubled = false) => academyChoice(profile, costs, 1, { base: 200, cash, troubled });
  assert.deepEqual([0, 50, 73, 75, 110, 150, 5000].map((c) => pick('conservative', c)), [1, 1, 1, 2, 3, 4, 4]);
  assert.deepEqual([pick('developer', 80), pick('conservative', 80), pick('buyer', 80)], [3, 2, 1]);
  assert.equal(pick('developer', 5000, true), 1);

  const db = await freshDb(t), { universeId: u, clubIds } = await foundUniverse(db, TINY, 5), [rich, owned, poor] = clubIds as [string, string, string];
  await db.query('UPDATE clubs.club SET control = $2 WHERE id = $1', [owned, 'human']);
  await walkTo(db, u, '2027-12-31');
  const cash = (club: string, key: string, cents: bigint) => inTx(db, (tx) => postTransaction(tx, { clubId: club, worldDay: '2027-12-31', description: key, idempotencyKey: key, entries: [{ account: 'cash', cents }, { account: 'operations', cents: -cents }] }));
  const held = BigInt((await rows<{ b: string }>(db, `SELECT balance_cents b FROM finance.account WHERE club_id = $1 AND code = 'cash'`, [poor]))[0]!.b);
  await cash(rich, 'a', 10n ** 12n); await cash(owned, 'b', 10n ** 12n); if (held) await cash(poor, 'c', -held);
  const turn = () => inTx(db, (tx) => turnAcademies(tx, u, '2027-12-31')), list = () => rows<{ club_id: string; d: string; level: number }>(db, 'SELECT club_id, starts_on::text d, level FROM academy.investment WHERE club_id = ANY($1) ORDER BY club_id', [[rich, owned, poor]]);
  await turn();
  assert.deepEqual(await list(), [{ club_id: rich, d: '2028-01-01', level: 5 }], 'a pessoa decide pelo próprio clube, e quem não tem sobra não grava nada');
  await turn();
  assert.equal((await list()).length, 1);
  const works = await rows<{ club_id: string; cost_cents: string }>(db, 'SELECT club_id, cost_cents::text FROM academy.pitch_work ORDER BY club_id');
  assert.ok(works.every((w) => w.club_id !== owned && w.club_id !== poor), 'obra só de clube da IA com folga');
});

test('campo novo da IA: quem está abaixo do que quer constrói um, paga uma vez e não repete com a obra aberta', async (t) => {
  const db = await freshDb(t), { universeId: u, clubIds } = await foundUniverse(db, TINY, 5), club = clubIds[0]!;
  await db.query(`UPDATE clubs.club SET profile = 'developer' WHERE id = $1`, [club]);
  await walkTo(db, u, '2027-12-31');
  await inTx(db, (tx) => postTransaction(tx, { clubId: club, worldDay: '2027-12-31', description: 'a', idempotencyKey: 'a', entries: [{ account: 'cash', cents: 10n ** 12n }, { account: 'operations', cents: -(10n ** 12n) }] }));
  const academy = async () => BigInt((await rows<{ b: string }>(db, `SELECT balance_cents::text b FROM finance.account WHERE club_id = $1 AND code = 'academy'`, [club]))[0]?.b ?? 0), before = await academy();
  const works = () => rows<{ ready: string; cost: string }>(db, 'SELECT ready_on::text ready, cost_cents::text cost FROM academy.pitch_work WHERE club_id = $1', [club]);
  await inTx(db, (tx) => turnAcademies(tx, u, '2027-12-31'));
  const [first] = await works();
  assert.deepEqual([first!.ready, await academy() - before], ['2028-04-29', BigInt(first!.cost)]);
  await inTx(db, (tx) => turnAcademies(tx, u, '2027-12-31'));
  assert.equal((await works()).length, 1);
});
