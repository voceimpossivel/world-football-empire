import test from 'node:test';
import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import { inTx, migrate, type Db, type Tx } from '../src/platform/db.ts';
import { publish } from '../src/platform/events.ts';
import { runConsumers } from '../src/app/consumers.ts';
import { defaultUniverse, generateUniverse, smallUniverse } from '../src/app/universe/generate.ts';
import { saveUniverse } from '../src/app/universe/save.ts';
import { closeMonth, financialHealth, matchdayRevenue } from '../src/app/world/finance.ts';
import { attendance, closeBooks, prize, projectedRevenue, referenceRevenue, RULES, sponsorship, tvShare, unseenLeague, type ClubEconomy, type Month } from '../src/app/world/economy.ts';
import { runLab } from '../src/app/world/economy-lab.ts';
import { createTableRule } from '../src/modules/competitions/contract.ts';
import { scheduleEdition } from '../src/modules/calendar/contract.ts';
import { balance, balanceDrift, postMany, postTransaction, type Posting } from '../src/modules/finance/contract.ts';
import { freshDb, seed, walkTo } from './support.ts';

const code = (c: string) => (e: { code?: string }) => { assert.equal(e.code, c); return true; };
const rows = async <T extends object>(db: Db, sql: string, args: unknown[] = []): Promise<T[]> => (await db.query<T>(sql, args)).rows;

/** Universo pequeno com semente e as duas divisões profissionais de cada país sorteadas e marcadas. */
async function world(db: Db, name: string, seedValue = '77') {
  const s = await saveUniverse(db, { ...generateUniverse(smallUniverse, 1), seed: seedValue }, { name });
  await inTx(db, async (tx) => {
    const rule = async (tier: number) => createTableRule(tx, { name: `divisão ${tier}`, version: 1, pointsWin: 3, pointsDraw: 1, tiebreakers: ['goal_difference'], promotionSlots: tier - 1, relegationSlots: 2 - tier });
    for (const l of s.leagues.filter((x) => x.category === 'men_first')) {
      await tx.query('UPDATE competitions.edition SET table_rule_id = $2, draw_seed = 5 WHERE id = $1', [l.editionId, await rule(l.tier)]);
      await tx.query(`INSERT INTO competitions.entry (edition_id, universe_id, category, team_id, seed) SELECT $1, $2, 'men_first', t, n FROM unnest($3::bigint[]) WITH ORDINALITY x(t, n)`, [l.editionId, s.universeId, l.teamIds]);
      await scheduleEdition(tx, l.editionId, { from: '2027-02-06', to: '2027-03-20' });
    }
  });
  return s;
}
/** Conclui os jogos do dia sem motor: o placar depende só do lugar do jogo na tabela. */
async function play(db: Db, universeId: string, day: string): Promise<number> {
  return inTx(db, async (tx) => {
    const { rows: f } = await tx.query<{ id: string; m: string; round: number; slot: number }>(
      `WITH m AS (INSERT INTO matches.match (fixture_id, engine_rules_version, seed, half_seconds, max_substitutions, pitch_length_m, pitch_width_m, surface, status, final_hash, final_tick, completed_at, state_format, engine_version, engine_build)
         SELECT id, 1, 1, 2700, 5, 105, 68, 'dry_grass', 'completed', '0', 1, now(), 1, 'teste', 'teste' FROM calendar.fixture WHERE universe_id = $1 AND world_day = $2 RETURNING id, fixture_id)
       SELECT f.id, m.id m, f.round, f.slot FROM m JOIN calendar.fixture f ON f.id = m.fixture_id ORDER BY f.id`, [universeId, day]);
    for (const x of f) await publish(tx, { type: 'matches.match_completed', version: 1, source: 'test', data: { matchId: x.m, fixtureId: x.id, hash: '0', score: x.round === null ? [1, 0] : [(x.round * 7 + x.slot) % 4, (x.round + x.slot) % 3] }, dedupeKey: `match-completed:${x.m}` });
    return f.length;
  });
}
const daysWithGames = async (db: Db, u: string): Promise<string[]> => (await rows<{ d: string }>(db, 'SELECT DISTINCT world_day::text d FROM calendar.fixture WHERE universe_id = $1 ORDER BY 1', [u])).map((r) => r.d);
/** Tudo que o razão diz de um universo, sem ids. */
const ledger = (db: Db, u: string) => rows(db,
  `SELECT c.name, t.world_day::text "day", regexp_replace(t.idempotency_key, '(gate|prize):.*', '\\1') "key", t.description, a.code, e.amount_cents::text v FROM finance.transaction t JOIN clubs.club c ON c.id = t.club_id
   JOIN finance.entry e ON e.transaction_id = t.id JOIN finance.account a ON a.id = e.account_id WHERE c.universe_id = $1 ORDER BY 1, 2, 3, 5, 6`, [u]);
async function conserved(db: Db): Promise<void> {
  assert.deepEqual(await rows(db, 'SELECT club_id FROM finance.entry GROUP BY club_id HAVING sum(amount_cents) <> 0'), []);
  assert.deepEqual(await rows(db, 'SELECT club_id FROM finance.account GROUP BY club_id HAVING sum(balance_cents) <> 0'), []);
  assert.deepEqual(await inTx(db, (tx) => balanceDrift(tx)), []);
}

test('temporada curta: bilheteria, meses e prêmios, repetidos sem efeito, em dois universos que não se tocam', async (t) => {
  const db = await freshDb(t), a = await world(db, 'A'), b = await world(db, 'B');
  const before = await ledger(db, b.universeId);
  const days = await daysWithGames(db, a.universeId);
  const run = async (u: string) => {
    for (const month of ['01-31', '02-28', '03-31'].map((m) => `2027-${m}`)) {
      for (const day of days.filter((d) => d <= month && d.slice(0, 7) === month.slice(0, 7))) {
        assert.ok(await play(db, u, day) > 0);
        await runConsumers(db);
        assert.ok((await inTx(db, (tx) => matchdayRevenue(tx, u, day))).matches > 0);
      }
      assert.equal((await inTx(db, (tx) => closeMonth(tx, u, month))).closed, true);
    }
  };
  await run(a.universeId);
  // B dividiu o banco com A o tempo todo e não foi tocado.
  assert.deepEqual(await ledger(db, b.universeId), before);
  assert.deepEqual(await rows(db, 'SELECT 1 FROM finance.closing WHERE universe_id = $1', [b.universeId]), []);
  const after = await ledger(db, a.universeId), events = await rows(db, 'SELECT 1 FROM platform.event');
  for (const day of days) assert.deepEqual(await inTx(db, (tx) => matchdayRevenue(tx, a.universeId, day)), { matches: 0, spectators: 0 });
  for (const m of ['2027-01-31', '2027-03-31']) assert.deepEqual(await inTx(db, (tx) => closeMonth(tx, a.universeId, m)), { closed: false, postings: 0 });
  assert.deepEqual(await ledger(db, a.universeId), after);
  assert.equal((await rows(db, 'SELECT 1 FROM platform.event')).length, events.length);
  // Mesma semente, mesmo mundo, ids diferentes: mesmo dinheiro, centavo por centavo.
  await run(b.universeId);
  assert.deepEqual(await ledger(db, b.universeId), after);
  await conserved(db);

  // Público: um registro por jogo, dentro da capacidade. A receita é a do borderô: cadeira a preço inteiro, e a média muda com a mistura de setores.
  const gates = await rows<{ capacity: number; stadium: number; spectators: number; cents: string; price: string; booked: string }>(db, `SELECT x.capacity, c.stadium_capacity stadium, x.spectators, e.amount_cents::text cents, g.price_cents::text price, g.revenue_cents::text booked
    FROM matches.attendance x JOIN matches.gate_report g ON g.match_id = x.match_id JOIN matches.match m ON m.id = x.match_id JOIN calendar.fixture f ON f.id = m.fixture_id JOIN clubs.team h ON h.id = f.home_team_id JOIN clubs.club c ON c.id = h.club_id
    JOIN finance.transaction t ON t.club_id = c.id AND t.idempotency_key = 'gate:' || m.id JOIN finance.entry e ON e.transaction_id = t.id AND e.amount_cents > 0`);
  assert.equal(gates.length, 2 * 4 * 12);
  for (const g of gates) {
    assert.ok(g.spectators > 0 && g.spectators <= g.capacity && g.capacity === g.stadium);
    assert.equal(g.cents, g.booked);
    assert.equal(BigInt(g.price) % 100n, 0n);
    const mix = Number(g.cents) / (g.spectators * Number(g.price));
    assert.ok(mix > .7 && mix < 1.8, `ingresso médio sobre a cadeira: ${mix}`);
  }
  assert.ok(new Set(gates.map((g) => g.spectators)).size > 40, 'o público varia');
  // Prêmios: um por clube de cada liga encerrada, maior para quem terminou na frente.
  const paid = await rows<{ e: string; position: number; v: string }>(db, `SELECT s.edition_id e, s.position, -x.amount_cents::bigint v FROM competitions.final_standing s JOIN clubs.team t ON t.id = s.team_id
    JOIN competitions.edition d ON d.id = s.edition_id JOIN competitions.competition k ON k.id = d.competition_id JOIN finance.transaction p ON p.club_id = t.club_id AND p.idempotency_key = 'prize:' || d.season || ':' || k.name JOIN finance.entry x ON x.transaction_id = p.id AND x.amount_cents < 0 ORDER BY 1, 2`);
  assert.equal(paid.length, 32);
  for (const [i, p] of paid.entries()) if (p.position > 1) assert.ok(BigInt(p.v) < BigInt(paid[i - 1]!.v));
});

test('dia e mês: base e amistoso, datas inválidas, universo sem semente, repetição simultânea', async (t) => {
  const db = await freshDb(t), s = await world(db, 'A'), u = s.universeId;
  const pick = async (category: string) => (await rows<{ id: string }>(db, 'SELECT id FROM clubs.team WHERE universe_id = $1 AND category = $2 ORDER BY id LIMIT 4', [u, category])).map((r) => r.id);
  const [pro, youth] = [await pick('men_first'), await pick('men_u20')];
  await db.query(`INSERT INTO calendar.fixture (universe_id, home_team_id, away_team_id, world_day) VALUES ($1,$2,$3,'2027-01-20'), ($1,$4,$5,'2027-01-20'), ($1,$6,$7,'2027-01-20')`, [u, pro[0], pro[1], youth[2], youth[3], pro[2], pro[3]]);
  await db.query('UPDATE clubs.club SET stadium_name = NULL, stadium_capacity = NULL WHERE id = (SELECT club_id FROM clubs.team WHERE id = $1)', [pro[2]]);
  // Antes de a partida acabar não há público, nem à força.
  const live = (await rows<{ id: string }>(db, `INSERT INTO matches.match (fixture_id, engine_rules_version, seed, half_seconds, max_substitutions, pitch_length_m, pitch_width_m, surface)
    SELECT id, 1, 1, 2700, 5, 105, 68, 'dry_grass' FROM calendar.fixture WHERE home_team_id = $1 AND edition_id IS NULL RETURNING id`, [pro[0]]))[0]!.id;
  assert.equal((await inTx(db, (tx) => matchdayRevenue(tx, u, '2027-01-20'))).matches, 0);
  await assert.rejects(db.query('INSERT INTO matches.attendance VALUES ($1, 10, 5)', [live]), /not completed/);
  await db.query(`UPDATE matches.match SET status = 'completed', final_hash = '0', final_tick = 1, completed_at = now(), state_format = 1, engine_version = 'x', engine_build = 'x' WHERE id = $1`, [live]);
  await db.query(`INSERT INTO matches.match (fixture_id, engine_rules_version, seed, half_seconds, max_substitutions, pitch_length_m, pitch_width_m, surface, status, final_hash, final_tick, completed_at, state_format, engine_version, engine_build)
    SELECT id, 1, 1, 2700, 5, 105, 68, 'dry_grass', 'completed', '0', 1, now(), 1, 'x', 'x' FROM calendar.fixture WHERE world_day = '2027-01-20' AND home_team_id <> $1`, [pro[0]]);
  // Dois processos no mesmo dia: um espera o outro e nada dobra. Só o amistoso com estádio conhecido rende.
  const twice = await Promise.allSettled([1, 2].map(() => inTx(db, (tx) => matchdayRevenue(tx, u, '2027-01-20'))));
  assert.ok(twice.some((r) => r.status === 'fulfilled'));
  assert.equal((await rows(db, `SELECT 1 FROM finance.transaction WHERE idempotency_key LIKE 'gate:%'`)).length, 1);
  assert.deepEqual((await rows<{ m: string }>(db, 'SELECT match_id m FROM matches.attendance')).map((r) => r.m), [live]);
  await assert.rejects(db.query('UPDATE matches.attendance SET spectators = 1'), /append-only/);

  for (const bad of ['2027-01-30', '2027-02-29', '2027-02-31', 'x']) await assert.rejects(inTx(db, (tx) => closeMonth(tx, u, bad)), RangeError, bad);
  const both = await Promise.all([1, 2, 3].map(() => inTx(db, (tx) => closeMonth(tx, u, '2027-01-31'))));
  assert.equal(both.filter((r) => r.closed).length, 1);
  // Fechamento desfeito com a transação: o mês volta a estar aberto.
  await assert.rejects(inTx(db, async (tx) => { await closeMonth(tx, u, '2027-02-28'); throw new Error('queda'); }), /queda/);
  assert.equal((await inTx(db, (tx) => closeMonth(tx, u, '2027-02-28'))).closed, true);
  await conserved(db);

  const old = await saveUniverse(db, { ...generateUniverse(smallUniverse, 2), seed: null as never }, { name: 'sem semente' });
  const [h, v] = (await rows<{ id: string }>(db, `SELECT id FROM clubs.team WHERE universe_id = $1 AND category = 'men_first' ORDER BY id LIMIT 2`, [old.universeId])).map((r) => r.id);
  await db.query(`INSERT INTO calendar.fixture (universe_id, home_team_id, away_team_id, world_day) VALUES ($1,$2,$3,'2027-01-20')`, [old.universeId, h, v]);
  await play(db, old.universeId, '2027-01-20');
  await assert.rejects(inTx(db, (tx) => matchdayRevenue(tx, old.universeId, '2027-01-20')), /has no seed/);
});

test('folha: igual à conta feita contrato por contrato, inclusive os que começam ou terminam no meio do mês', async (t) => {
  const db = await freshDb(t), s = await world(db, 'A'), club = s.clubIds[0]!;
  const players = (await rows<{ p: string }>(db, 'SELECT player_id p FROM contracts.contract WHERE club_id = $1 ORDER BY player_id LIMIT 3', [club])).map((r) => r.p);
  // Um sai no dia 10 (último dia de vigência), um só chega no dia 20, e outro troca de salário no meio do mês.
  await db.query(`UPDATE contracts.contract SET period = daterange(lower(period), '2027-04-11') WHERE player_id = $1`, [players[0]]);
  await db.query(`UPDATE contracts.contract SET period = '[2027-04-20,2029-01-01)' WHERE player_id = $1`, [players[1]]);
  await db.query(`UPDATE contracts.contract SET period = daterange(lower(period), '2027-04-16'), wage_cents_month = 3000001 WHERE player_id = $1`, [players[2]]);
  await db.query(`INSERT INTO contracts.contract (universe_id, club_id, player_id, period, wage_cents_month) VALUES ($1,$2,$3,'[2027-04-16,2030-01-01)',7000003)`, [s.universeId, club, players[2]]);
  // A comissão dos clubes da IA entra na mesma conta da folha: aqui nenhum contrata.
  await db.query('INSERT INTO staff.ai_crew (universe_id, club_id, year, level) SELECT universe_id, id, 2027, 0 FROM clubs.club');
  await inTx(db, (tx) => closeMonth(tx, s.universeId, '2027-04-30'));
  // Outro caminho: conta dia a dia, não por interseção de períodos.
  const expected = await rows<{ c: string; v: string }>(db, `SELECT c, sum(v)::text v FROM (
      SELECT k.club_id c, floor(k.wage_cents_month * count(*) / 30.0) v FROM contracts.contract k JOIN generate_series('2027-04-01'::date, '2027-04-30', '1 day') d ON k.period @> d::date GROUP BY k.id) x GROUP BY c ORDER BY c::bigint`);
  const posted = await rows<{ c: string; v: string }>(db, `SELECT a.club_id c, a.balance_cents::text v FROM finance.account a WHERE a.code = 'wages' ORDER BY a.club_id`);
  assert.equal(posted.length, 16);
  assert.deepEqual(posted, expected);
  const single = async (p: string) => BigInt((await rows<{ w: string }>(db, 'SELECT wage_cents_month w FROM contracts.contract WHERE player_id = $1', [p]))[0]!.w);
  const full = (await rows<{ v: string }>(db, `SELECT sum(wage_cents_month)::text v FROM contracts.contract WHERE club_id = $1 AND period @> '[2027-04-01,2027-05-01)'::daterange`, [club]))[0]!.v;
  assert.equal(BigInt(posted[0]!.v), BigInt(full) + await single(players[0]!) * 10n / 30n + await single(players[1]!) * 11n / 30n + 1500000n + 3500001n);
});

test('clube sem caixa: empréstimo até o limite, depois atraso registrado, depois recuperação', async (t) => {
  const db = await freshDb(t), s = await world(db, 'A'), u = s.universeId;
  await inTx(db, (tx) => closeMonth(tx, u, '2027-01-31'));
  const club = (await rows<{ id: string }>(db, `SELECT a.club_id id FROM finance.account a WHERE a.code = 'loans' ORDER BY -a.balance_cents, 1 LIMIT 1`))[0]!.id;
  const health = async () => (await inTx(db, (tx) => financialHealth(tx, [club]))).get(club)!;
  const move = (key: string, cents: bigint, other = 'equity') => inTx(db, (tx) => postTransaction(tx, { clubId: club, worldDay: '2027-02-01', description: 'teste', idempotencyKey: key, entries: [{ account: 'cash', cents }, { account: other, cents: -cents }] }));
  const start = await health();
  assert.equal(start.distressSince, null);
  // Nem um centavo além do que há em caixa, nem pagar mais do que se deve.
  await assert.rejects(move('over', -start.cashCents - 1n), code('23514'));
  await move('drain', -start.cashCents);
  // Salários que a receita do clube não cobre.
  await db.query('UPDATE contracts.contract SET wage_cents_month = wage_cents_month * 8 WHERE club_id = $1', [club]);
  await walkTo(db, u, '2027-02-28');
  await inTx(db, (tx) => closeMonth(tx, u, '2027-02-28'));
  const poor = await health();
  assert.equal(poor.cashCents, 0n);
  assert.ok(poor.loansCents > start.loansCents, 'tomou empréstimo');
  await walkTo(db, u, '2027-05-31');
  for (const d of ['2027-03-31', '2027-04-30', '2027-05-31']) await inTx(db, (tx) => closeMonth(tx, u, d));
  const broke = await health();
  // O limite: 60% da receita projetada enquanto não há um ano de história.
  assert.equal(broke.loansCents, broke.projectedRevenueCents * 600n / 1000n);
  assert.ok(broke.payablesCents > 0n && broke.cashCents === 0n && broke.debtCents === broke.loansCents + broke.payablesCents);
  const [open] = await rows<{ since: string; until: string | null; peak: string }>(db, 'SELECT since::text, until::text, peak_cents::text peak FROM finance.distress WHERE club_id = $1', [club]);
  assert.deepEqual(open, { since: broke.distressSince, until: null, peak: broke.payablesCents.toString() });
  assert.ok(broke.payrollCents > broke.suggestedPayrollCents);
  await conserved(db);
  // Ninguém esconde o aperto nem mexe no saldo por fora do razão.
  await assert.rejects(db.query(`UPDATE finance.distress SET until = '2027-06-01'`), /follows/);
  await assert.rejects(db.query('DELETE FROM finance.distress'), /follows/);
  await assert.rejects(db.query(`UPDATE finance.account SET balance_cents = 0 WHERE code = 'payables'`), /follows/);
  await assert.rejects(db.query('TRUNCATE finance.distress'), /append-only/);

  // Um aporte paga tudo no fechamento seguinte, e o aperto termina.
  await db.query('UPDATE contracts.contract SET wage_cents_month = wage_cents_month / 8 WHERE club_id = $1', [club]);
  await move('rescue', broke.debtCents * 2n);
  await inTx(db, (tx) => closeMonth(tx, u, '2027-06-30'));
  const saved = await health();
  assert.deepEqual([saved.payablesCents, saved.distressSince], [0n, null]);
  assert.ok(saved.loansCents < broke.loansCents, 'amortizou');
  assert.equal((await rows<{ until: string }>(db, 'SELECT until::text FROM finance.distress WHERE club_id = $1', [club]))[0]!.until, '2027-06-30');
  await assert.rejects(move('overpay', -saved.loansCents - 1n, 'loans'), code('23514'));
  await conserved(db);
});

test('postMany: poucas consultas, repetidos antes e dentro da lista, corrida, erros desfazem tudo', async (t) => {
  const db = await freshDb(t), { clubs } = await seed(db);
  const p = (club: number, key: string, cents = 5n): Posting => ({ clubId: clubs[club]!, worldDay: '2027-01-10', description: key, idempotencyKey: key, entries: [{ account: 'cash', cents }, { account: 'tickets', cents: -cents }] });
  const list = [p(0, 'a'), p(1, 'a'), p(0, 'b'), p(0, 'a', 99n)];
  let queries = 0;
  const counted = (tx: Tx): Tx => new Proxy(tx, { get: (o, k) => (k === 'query' ? (...a: unknown[]) => { queries++; return (o.query as (...x: unknown[]) => unknown)(...a); } : Reflect.get(o, k)) });
  const runs = await Promise.all(Array.from({ length: 6 }, (_, i) => inTx(db, (tx) => postMany(tx, i % 2 ? [...list].reverse() : list))));
  const total = async () => (await rows<{ t: number; e: number; v: number }>(db, `SELECT (SELECT count(*)::int FROM finance.transaction) t, (SELECT count(*)::int FROM finance.entry) e, (SELECT count(*)::int FROM platform.event WHERE type = 'finance.transaction_posted') v`))[0]!;
  assert.deepEqual(await total(), { t: 3, e: 6, v: 3 });
  assert.equal(runs.flat().filter((r) => !r.replayed).length, 3);
  for (const [i, r] of runs.entries()) { const ids = (i % 2 ? [...r].reverse() : r).map((x) => x.id); assert.equal(ids[0], ids[3]); assert.equal(new Set(ids).size, 3); }
  assert.deepEqual(await inTx(db, (tx) => postMany(tx, [])), []);
  for (const n of [1, 300]) { queries = 0; await inTx(db, (tx) => postMany(counted(tx), Array.from({ length: n }, (_, i) => p(i % 2, `n${n}-${i}`)))); assert.equal(queries, 3, `${n} lançamentos`); }
  const before = await total(), cash = await inTx(db, (tx) => balance(tx, clubs[0]!, 'cash'));
  await assert.rejects(inTx(db, (tx) => postMany(tx, [p(0, 'ok'), { ...p(1, 'nope'), entries: [{ account: 'cash', cents: 1n }, { account: 'lost', cents: -1n }] }])), /unknown account lost/);
  await assert.rejects(inTx(db, (tx) => postMany(tx, [p(0, 'ok'), { ...p(1, 'torto'), entries: [{ account: 'cash', cents: 1n }] }])), code('23514'));
  await assert.rejects(inTx(db, (tx) => postMany(tx, [{ ...p(1, 'vazio'), entries: [] }])), code('23514'));
  assert.deepEqual([await total(), await inTx(db, (tx) => balance(tx, clubs[0]!, 'cash'))], [before, cash]);
  await conserved(db);
  // A conferência enxerga um saldo que parou de seguir as partidas: é o gatilho que o mantém.
  await db.query('ALTER TABLE finance.entry DISABLE TRIGGER apply_entries');
  await inTx(db, (tx) => postTransaction(tx, p(0, 'sem gatilho')));
  assert.equal((await inTx(db, (tx) => balanceDrift(tx))).length, 2);
});

test('regras puras: público, cotas e fechamento respeitam os limites', () => {
  const club = (over: Partial<ClubEconomy> = {}): ClubEconomy => ({ reputation: 60, profile: 'traditional', tier: 1, capacity: 20_000, market: 1, ...over });
  const gate = (over = {}) => attendance({ home: club(), awayReputation: 50, homeForm: .5, awayForm: .5, friendly: false, luck: .5, ...over });
  assert.ok(gate({ homeForm: .9 }) > gate() && gate() > gate({ homeForm: .1 }) && gate({ awayReputation: 90 }) > gate() && gate({ luck: .99 }) > gate({ luck: 0 }));
  assert.equal(attendance({ home: club({ reputation: 100 }), awayReputation: 100, homeForm: 1, awayForm: 1, friendly: false, luck: .999 }), 20_000);
  assert.ok(attendance({ home: club({ reputation: 1 }), awayReputation: 1, homeForm: 0, awayForm: 0, friendly: false, luck: 0 }) >= 1000);
  for (const n of [2, 14, 20]) for (const share of [tvShare, prize]) {
    const league = { clubs: n, pot: 1e9 }, list = Array.from({ length: n }, (_, i) => share(league, i + 1));
    assert.ok(Math.abs(list.reduce((a, b) => a + b) - (share === tvShare ? 3e8 : 4e7)) < 1, 'reparte o bolo inteiro');
    for (let i = 1; i < n; i++) assert.ok(list[i]! < list[i - 1]!);
  }
  // Qualquer situação: cada lançamento soma zero, o caixa nunca fica negativo e a dívida nunca fica a favor do clube.
  const v = [0n, 1n, 999n, 100_000n, 7_654_321n];
  const pick = (i: number, k: number) => v[Math.floor(i / 5 ** k) % 5]!;
  for (let i = 0; i < 5 ** 6; i++) {
    const books = { cash: pick(i, 0), loans: pick(i, 1), payables: pick(i, 2) };
    const m: Month = { label: '2027-01', tv: pick(i, 3), sponsorship: 10n, prizes: [], wages: pick(i, 4), stadium: 50n, operations: 7n, academy: 3n, creditLimit: pick(i, 5) };
    const sum = { cash: books.cash, loans: -books.loans, payables: -books.payables } as Record<string, bigint>;
    for (const d of closeBooks(books, m)) {
      assert.equal(d.entries.reduce((n, e) => n + e.cents, 0n), 0n);
      for (const e of d.entries) sum[e.account] = (sum[e.account] ?? 0n) + e.cents;
    }
    assert.ok(sum['cash']! >= 0n && sum['loans']! <= 0n && sum['payables']! <= 0n);
    assert.equal(sum['wages'] ?? 0n, m.wages);
    // Só atrasa quem esgotou o caixa e o crédito.
    if (sum['payables']! < 0n) assert.ok(sum['cash'] === 0n && -sum['loans']! >= m.creditLimit);
  }
});

test('laboratório: dez temporadas com maioria viável, sem riqueza explosiva, e a segunda divisão sobrevive', () => {
  const r = runLab(defaultUniverse, 2027, 10, 'adaptive'), end = r.seasons.at(-1)!;
  assert.deepEqual(runLab(defaultUniverse, 2027, 10, 'adaptive'), r);
  assert.equal(r.ledgerSum, 0n);
  assert.equal(r.clubs, 168);
  assert.ok(r.insolvent < r.clubs * .1, `insolventes ${r.insolvent}`);
  assert.ok(end.distressedTier2 < .1 && end.distressedTier1 < .1);
  assert.ok(r.cashToRevenue.median > .2 && r.cashToRevenue.median < 1 && r.cashToRevenue.max < 4, JSON.stringify(r.cashToRevenue));
  assert.ok(end.cashTop10 < .4 && end.payrollShare > .5 && end.payrollShare < .8);
  // Mesmo no pior caso, com salários que nunca se ajustam, a maioria não quebra.
  const fixed = runLab(defaultUniverse, 2027, 10, 'fixed');
  assert.ok(fixed.insolvent < fixed.clubs * .25 && fixed.ledgerSum === 0n, `insolventes ${fixed.insolvent}`);
});

test('a copa não mexe no equilíbrio: dez temporadas de três mundos, contra as regras de antes dela', () => {
  const measure = (cup: boolean) => [2027, 2028, 2029].map((seed) => runLab(defaultUniverse, seed, 10, 'world', cup)).flatMap((r) => { assert.equal(r.ledgerSum, 0n); return r.seasons; })
    .reduce((n, x) => ({ interest: n.interest + x.interest, revenue: n.revenue + x.revenue, cash: n.cash + x.cashMedian, distressed: n.distressed + x.distressed }), { interest: 0, revenue: 0, cash: 0, distressed: 0 });
  const now = measure(true), { prizes, operations } = RULES;
  Object.assign(RULES, { prizes: .05, operations: .1 });
  const before = (() => { try { return measure(false); } finally { Object.assign(RULES, { prizes, operations }); } })();
  for (const [k, limit] of [['interest', .1], ['revenue', .03], ['cash', .1], ['distressed', .15]] as const) assert.ok(Math.abs(now[k] / before[k] - 1) < limit, `${k}: ${before[k]} -> ${now[k]}`);
});

test('migração 0012 calcula o saldo do que já estava lançado', async (t) => {
  const db = await freshDb(t), dir = new URL('../migrations/', import.meta.url);
  await db.query(`DO $$ DECLARE s text; BEGIN FOR s IN SELECT nspname FROM pg_namespace WHERE nspname !~ '^pg_' AND nspname NOT IN ('information_schema', 'public') LOOP EXECUTE format('DROP SCHEMA %I CASCADE', s); END LOOP; END $$; DELETE FROM public.schema_migration`);
  for (const f of (await readdir(dir)).sort().filter((x) => x < '0012')) {
    await db.query(await readFile(new URL(f, dir), 'utf8'));
    await db.query('INSERT INTO public.schema_migration (name) VALUES ($1)', [f]);
  }
  const { clubs } = await seed(db);
  await db.query(`WITH t AS (INSERT INTO finance.transaction (club_id, world_day, description, idempotency_key) SELECT $1, '2027-01-10', 'x', n::text FROM generate_series(1, 3) n RETURNING id)
    INSERT INTO finance.entry (club_id, transaction_id, account_id, amount_cents) SELECT $1, t.id, a.id, CASE a.code WHEN 'cash' THEN 70 ELSE -70 END FROM t, finance.account a WHERE a.club_id = $1`, [clubs[0]]);
  assert.ok((await migrate(db)).includes('0012_club_economy.sql'));
  assert.equal(await inTx(db, (tx) => balance(tx, clubs[0]!, 'cash')), 210n);
  await conserved(db);
});

test('sem liga no jogo: quem joga um campeonato que não aparece recebe por ele; quem não joga nenhum vive de patrocínio', () => {
  const base: ClubEconomy = { reputation: 67, profile: 'conservative', tier: null, capacity: 49_000, market: .56 }, away = { ...base, unseenLeague: true };
  assert.deepEqual(unseenLeague(base), { tv: 0, tickets: 0 });
  assert.equal(projectedRevenue(base, null, 1), sponsorship(base));
  // Com liga de verdade a estimativa some, mesmo que a marca fique: ninguém recebe duas vezes.
  assert.deepEqual(unseenLeague({ ...away, tier: 1 }), { tv: 0, tickets: 0 });
  const u = unseenLeague(away), year = projectedRevenue(away, null, 1);
  assert.ok(u.tv > 0 && u.tickets > 0 && unseenLeague({ ...away, capacity: null }).tickets === 0);
  assert.equal(year, sponsorship(away) + u.tv + u.tickets);
  assert.ok(year > .75 * referenceRevenue(away) && year < 1.3 * referenceRevenue(away), `${year / referenceRevenue(away)}`);
  // No fechamento, entra como cota e bilheteria, e só quando existe.
  const m = (x: Partial<Month>): Month => ({ label: '2027-01', tv: 0n, sponsorship: 100n, wages: 0n, stadium: 0n, academy: 0n, operations: 0n, prizes: [], creditLimit: 0n, ...x }), books = { cash: 0n, loans: 0n, payables: 0n };
  assert.deepEqual(closeBooks(books, m({ unseen: { tv: 70n, tickets: 30n } })).map((d) => d.key), ['month:2027-01:unseen-broadcasting', 'month:2027-01:unseen-tickets', 'month:2027-01:sponsorship']);
  assert.deepEqual(closeBooks(books, m({ unseen: { tv: 0n, tickets: 0n } })).map((d) => d.key), ['month:2027-01:sponsorship']);
});
