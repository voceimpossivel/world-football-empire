import test from 'node:test';
import assert from 'node:assert/strict';
import { compareReports, findSignals, gini, report, type Report } from '../src/app/balance.ts';
import { postTransaction } from '../src/modules/finance/contract.ts';
import { inTx, type Db } from '../src/platform/db.ts';
import { freshDb } from './support.ts';

const CLUBS = 10, PER_CLUB = 20;
/** Mundo de laboratório, com números escolhidos para que cada indicador tenha resposta conhecida. */
async function world(db: Db) {
  const u = (await db.query(`INSERT INTO world.universe (name, kind, current_day) VALUES ('Lab','custom','2030-12-31') RETURNING id`)).rows[0].id as string;
  const c = (await db.query(`INSERT INTO world.country (universe_id, code, name) VALUES ($1,'LAB','Lab') RETURNING id`, [u])).rows[0].id;
  await db.query(`INSERT INTO clubs.club (universe_id, country_id, name, short_name, control, content_origin) SELECT $1, $2, 'Clube ' || i, 'C' || i, 'ai', 'procedural' FROM generate_series(1, $3::int) i`, [u, c, CLUBS]);
  const clubs = (await db.query<{ id: string }>('SELECT id FROM clubs.club WHERE universe_id = $1 ORDER BY id', [u])).rows.map((r) => r.id);
  for (const id of clubs) await db.query(`INSERT INTO finance.account (club_id, code, kind) VALUES ($1,'cash','asset'), ($1,'tickets','revenue'), ($1,'wages','expense'), ($1,'payables','liability')`, [id]);
  // Um atleta de cada idade de 17 a 36 por clube, em 31/12/2027.
  await db.query(`INSERT INTO players.player (universe_id, country_id, full_name, birth_date, gender, preferred_foot, height_cm)
    SELECT $1, $2, 'A' || k || '-' || a, make_date(2027 - 17 - a, 6, 1), 'men', 'right', 180 FROM generate_series(0, $3::int - 1) k, generate_series(0, $4::int - 1) a ORDER BY k, a`, [u, c, CLUBS, PER_CLUB]);
  const players = (await db.query<{ id: string }>('SELECT id FROM players.player WHERE universe_id = $1 ORDER BY id', [u])).rows.map((r) => r.id);
  await db.query(`INSERT INTO contracts.contract (universe_id, club_id, player_id, period, wage_cents_month) SELECT $1, c, p, '[2027-01-01,2031-01-01)', 100000 FROM unnest($2::bigint[], $3::bigint[]) x(p, c)`, [u, players, players.map((_, i) => clubs[Math.floor(i / PER_CLUB)])]);
  /** Todos os atributos iguais ao nível: a média é o próprio número. */
  const level = (day: string, of: (i: number) => number) => db.query(`INSERT INTO players.attribute_history SELECT p, $1::date, l, l, l, l, l, l, l, l, l, 1, l FROM unnest($2::bigint[], $3::smallint[]) x(p, l)`, [day, players, players.map((_, i) => of(i))]);
  const pay = (club: number, day: string, cents: number, key: string) => inTx(db, (tx) => postTransaction(tx, { clubId: clubs[club]!, worldDay: day, description: key, idempotencyKey: key, entries: cents > 0 ? [{ account: 'cash', cents: BigInt(cents) }, { account: 'tickets', cents: BigInt(-cents) }] : [{ account: key === 'w28' ? 'payables' : 'cash', cents: BigInt(cents) }, { account: 'wages', cents: BigInt(-cents) }] }));
  return { u, clubs, players, level, pay };
}

test('gini: igualdade, concentração total e valor conhecido', () => {
  assert.equal(gini([5, 5, 5, 5]), 0);
  assert.equal(gini([0, 0, 0, 8]), 0.75);
  assert.ok(Math.abs(gini([1, 3]) - 0.25) < 1e-12);
  assert.equal(gini([]), 0);
});

test('mundo equilibrado não dispara alarme; cada desequilíbrio dispara o seu, no ano certo', async (t) => {
  const db = await freshDb(t), w = await world(db);
  // 2027: nível 50 em todos, com 5% de destaques espalhados, um por clube. Receita cobre a folha.
  await w.level('2027-01-01', (i) => (i % PER_CLUB === 5 ? 80 : 50));
  for (let k = 0; k < CLUBS; k++) { await w.pay(k, '2027-06-01', 30_000_000, 'r27'); await w.pay(k, '2027-12-01', -24_000_000, 'w27'); }
  const r = await report(db, w.u, 2026, 2027), y = r.years[1]!;
  assert.deepEqual(r.signals, []);
  assert.deepEqual([r.years[0]!.players, r.years[0]!.level, r.years[0]!.cash, r.years[0]!.wages], [0, null, null, null], 'antes de existir dado, nada é inventado');
  assert.deepEqual([y.players, y.meanAge, y.under21, y.over32], [200, 26.5, 0.25, 0.25]);
  assert.deepEqual([y.level!.mean, y.level!.max, y.talentShare], [51.5, 80, 0.1]);
  assert.deepEqual(y.wages, { totalCents: 20_000_000, medianCents: 2_000_000, gini: 0 });
  assert.deepEqual(y.cash, { totalCents: 60_000_000, negativeClubs: 0, gini: 0 });
  assert.deepEqual([y.flow!.revenueCents, y.flow!.expenseCents], [300_000_000, 240_000_000]);
  assert.ok(r.missing.some((m) => /títulos/.test(m)));

  // 2028: o clube 0 fica com todos os destaques; os jovens evoluem 4 pontos; dois clubes quebram; e um recebe dinheiro do nada.
  await w.level('2028-06-01', (i) => (i < 10 ? 90 : i % PER_CLUB < 5 ? 54 : 50));
  for (const k of [3, 4]) await w.pay(k, '2028-07-01', -9_000_000, 'w28');
  await w.pay(0, '2028-07-01', 900_000_000, 'r28');
  const r2 = await report(db, w.u, 2027, 2028), z = r2.years[1]!;
  assert.equal(z.talentShare, 1);
  assert.deepEqual([z.cash!.negativeClubs, z.cash!.totalCents], [2, 942_000_000]);
  assert.deepEqual(r2.signals.map((s) => [s.year, s.rule]), [[2028, 'money_growth'], [2028, 'insolvency'], [2028, 'wealth_inequality'], [2028, 'talent_concentration'], [2028, 'level_drift']]);
  assert.equal(z.level!.mean, 52.9);
  assert.ok(z.youthGrowth! > 4);

  // 2030: ninguém novo entrou e ninguém parou.
  const late = findSignals((await report(db, w.u, 2030, 2030)).years).map((s) => s.rule);
  assert.ok(late.includes('aging'));
  await db.query(`UPDATE players.player SET retired_on = '2030-01-01' WHERE birth_date < '1998-12-31'`);
  assert.ok(!findSignals((await report(db, w.u, 2030, 2030)).years).some((s) => s.rule === 'aging'), 'aposentado sai da conta');
  await assert.rejects(report(db, '999', 2027, 2027), /não existe/);
});

test('comparação entre versões mostra só o que mudou e os alarmes novos', async (t) => {
  const db = await freshDb(t), w = await world(db);
  await w.level('2027-01-01', () => 50);
  const a = await report(db, w.u, 2027, 2028);
  await w.level('2028-01-01', () => 60);
  const b: Report = { ...(await report(db, w.u, 2027, 2028)), rulesVersion: 2 };
  const c = compareReports(a, b);
  assert.deepEqual([c.year, c.versions, c.newSignals, c.goneSignals], [2028, [1, 2], ['level_drift'], []]);
  assert.deepEqual(c.changes.map((x) => x.indicator).sort(), ['level.max', 'level.mean', 'level.p95', 'youthGrowth']);
  assert.deepEqual(c.changes.find((x) => x.indicator === 'level.mean'), { indicator: 'level.mean', before: 50, after: 60 });
});

test('clube sem caixa conta como zero, folha sem receita alarma e ano futuro é recusado', async (t) => {
  const db = await freshDb(t), w = await world(db);
  await w.pay(0, '2027-06-01', 100, 'r');
  await w.pay(0, '2027-06-02', -1, 'w');
  let r = await report(db, w.u, 2027, 2027);
  assert.ok(Math.abs(r.years[0]!.cash!.gini - 0.9) < 1e-9);
  assert.ok(r.signals.some((s) => s.rule === 'wealth_inequality'));
  await w.pay(0, '2028-06-01', -5, 'w28');
  r = await report(db, w.u, 2028, 2028);
  assert.equal(r.years[0]!.flow!.revenueCents, 0);
  assert.ok(r.signals.some((s) => s.rule === 'wages_over_revenue'));
  await assert.rejects(report(db, w.u, 2030, 2031), /só anos completos/);
});

test('domínio de títulos: só com dez edições encerradas, só primeira divisão do profissional, e alarma quando um clube leva quase tudo', async (t) => {
  const db = await freshDb(t), w = await world(db);
  // Só o histórico de campeões importa aqui: os gatilhos que exigem jogos e inscrições ficam de fora.
  const win = (tier: number, category: string, years: number[], club: (y: number) => number) => inTx(db, async (tx) => {
    await tx.query('SET LOCAL session_replication_role = replica');
    const comp = (await tx.query(`INSERT INTO competitions.competition (universe_id, country_id, name, category, format, tier) SELECT $1, id, $4, $2, 'league', $3 FROM world.country WHERE universe_id = $1 RETURNING id`, [w.u, category, tier, `${category} ${tier}`])).rows[0].id;
    for (const y of years) {
      const k = w.clubs[club(y)]!;
      const team = (await tx.query(`INSERT INTO clubs.team (universe_id, club_id, category) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING RETURNING id`, [w.u, k, category])).rows[0]?.id
        ?? (await tx.query('SELECT id FROM clubs.team WHERE club_id = $1 AND category = $2', [k, category])).rows[0].id;
      await tx.query(`INSERT INTO competitions.edition (universe_id, competition_id, category, season, rule_set_id, state, draw_seed, entrants, champion_team_id) VALUES ($1,$2,$3,$4,1,'finished',1,2,$5)`, [w.u, comp, category, String(y), team]);
    }
  });
  const years = Array.from({ length: 11 }, (_, i) => 2020 + i);
  // O clube 0 vence todas até 2026; de 2027 a 2030, um clube novo por ano. Segunda divisão e base não contam.
  await win(1, 'men_first', years, (y) => (y <= 2026 ? 0 : y - 2026));
  await win(2, 'men_first', years, () => 9);
  await win(1, 'men_u20', years, () => 9);
  const r = await report(db, w.u, 2028, 2030);
  assert.deepEqual(r.years.map((y) => y.titles), [null, { competitions: 1, topShare: 0.7, champions: 4 }, { competitions: 1, topShare: 0.6, champions: 5 }]);
  assert.deepEqual(r.signals.filter((s) => s.rule === 'title_dominance').map((s) => [s.year, s.value]), [[2029, 0.7]]);
});
