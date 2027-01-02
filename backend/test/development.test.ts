import { coachDrill } from '../src/modules/academy/drill.ts';
import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { inTx, type Db } from '../src/platform/db.ts';
import { fingerprint, compare } from '../src/platform/fingerprint.ts';
import { ATTRIBUTES, recordAttributes, type AttributeValues } from '../src/modules/players/contract.ts';
import * as academy from '../src/modules/academy/contract.ts';
import { advanceWeek, constant, drawCeiling, drawTraits, rating } from '../src/modules/academy/growth.ts';
import { conditionOf, nextFatigue, recoveryOf } from '../src/modules/academy/condition.ts';
import { freshDb, seed } from './support.ts';

const MONDAY = '2027-01-04';
const days = (from: string, n: number): string[] => Array.from({ length: n }, (_, i) => new Date(Date.parse(from) + i * 86_400_000).toISOString().slice(0, 10));
const state = (db: Db) => inTx(db, async (tx) => { await tx.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ'); return fingerprint(tx); });
const week = (db: Db, universe: string, monday: string, ...rest: [academy.WeekModifiers?, number?]) => inTx(db, async (tx) => {
  for (const d of days(monday, 7)) await academy.processDay(tx, universe, d);
  return academy.processWeek(tx, universe, monday, ...rest);
});

/** Elencos do cenário comum: 32 atletas de 18 anos nos profissionais, com perfil e atributos. */
async function world(t: TestContext) {
  const db = await freshDb(t), s = await seed(db), all = s.squads.flat();
  await inTx(db, async (tx) => {
    for (const side of [0, 1]) for (const p of s.squads[side]!)
      await tx.query(`INSERT INTO academy.squad_member (universe_id, team_id, player_id, period) VALUES ($1,$2,$3,'[2026-07-01,)')`, [s.universe, s.teams[side], p]);
    assert.equal(await recordAttributes(tx, '2027-01-01', all.map((playerId) => ({ playerId, values: constant(50) }))), 32);
    assert.equal(await academy.createGrowthProfiles(tx, s.universe, MONDAY, all.map((playerId, i) => ({ playerId, seed: 1000 + i, goalkeeper: i % 16 === 0 }))), 32);
  });
  return { db, ...s, all };
}
/** Outro universo com n atletas de 12 a 31 anos em equipes de 25, criado em lote. */
async function bigUniverse(db: Db, n: number): Promise<{ universe: string; players: string[] }> {
  const id = async (sql: string, args: unknown[]) => (await db.query<{ id: string }>(sql, args)).rows.map((r) => r.id);
  const [universe] = await id(`INSERT INTO world.universe (name, kind, current_day) VALUES ('Grande','custom','2027-01-04') RETURNING id`, []);
  const [country] = await id(`INSERT INTO world.country (universe_id, code, name) VALUES ($1,'BOR','Boreal') RETURNING id`, [universe]);
  await id(`INSERT INTO clubs.club (universe_id, country_id, name, short_name, control, content_origin) SELECT $1, $2, 'Clube ' || i, 'CL', 'ai', 'procedural' FROM generate_series(1, $3::int) i RETURNING id`, [universe, country, Math.ceil(n / 25)]);
  await db.query(`INSERT INTO clubs.team (universe_id, club_id, category) SELECT universe_id, id, 'men_first' FROM clubs.club WHERE universe_id = $1 ORDER BY id`, [universe]);
  const players = await id(
    `INSERT INTO players.player (universe_id, country_id, full_name, birth_date, gender, preferred_foot, height_cm)
     SELECT $1, $2, 'Atleta ' || i, '1995-03-01'::date + i % 7000, 'men', 'right', 178 FROM generate_series(1, $3::int) i RETURNING id`, [universe, country, n]);
  await db.query(
    `INSERT INTO academy.squad_member (universe_id, team_id, player_id, period)
     SELECT $1, t.id, p.id, '[2026-07-01,)' FROM (SELECT id, row_number() OVER (ORDER BY id) - 1 k FROM players.player WHERE universe_id = $1) p
     JOIN (SELECT id, row_number() OVER (ORDER BY id) - 1 k FROM clubs.team WHERE universe_id = $1) t ON t.k = p.k / 25`, [universe]);
  await inTx(db, async (tx) => {
    await recordAttributes(tx, '2027-01-01', players.map((playerId) => ({ playerId, values: constant(50) })));
    await academy.createGrowthProfiles(tx, universe!, MONDAY, players.map((playerId, i) => ({ playerId, seed: i, goalkeeper: i % 11 === 0 })));
  });
  return { universe: universe!, players };
}

test('semana: igual ao modelo puro, aplicada uma vez mesmo repetida ou em corrida', async (t) => {
  const w = await world(t), { db } = w;
  await inTx(db, async (tx) => {
    await academy.setTrainingPlan(tx, { teamId: w.teams[0]!, weekStart: MONDAY, focus: 'technical', intensity: 80 });
    assert.equal(await academy.recordMinutes(tx, w.match, [{ playerId: w.all[3]!, minutes: 90 }], '2027-01-10'), 1);
  });
  const runs = await Promise.all(Array.from({ length: 4 }, () => week(db, w.universe, MONDAY)));
  assert.equal(runs.filter((r) => !r.replayed).length, 1);
  assert.equal(runs.find((r) => !r.replayed)!.athletes, 32);
  const once = await state(db);
  assert.equal((await week(db, w.universe, MONDAY)).replayed, true);
  assert.deepEqual(compare(once, await state(db)), []);

  const { rows } = await db.query<{ player_id: string; age: number; position: string } & AttributeValues>(`SELECT r.*, p.position, '2027-01-10'::date - birth_date age FROM academy.progress r JOIN players.player p ON p.id = r.player_id ORDER BY r.player_id`);
  let changed = 0;
  for (const r of rows) {
    const i = w.all.indexOf(r.player_id), first = i < 16, who = { ...drawTraits(1000 + i), seed: 1000 + i, goalkeeper: i % 16 === 0 };
    const expected = advanceWeek({ ...who, ceiling: drawCeiling(who, 50, r.age) },
      { ageDays: r.age, week: 2974, focus: first ? 'technical' : 'balanced', intensity: first ? 80 : 50, minutes: i === 3 ? 90 : 0, senior: true, environment: 1, motivation: 1,
        drill: first ? null : coachDrill(r.position, constant(50)) }, constant(50), constant(0)); // no clube do computador o treinador escolhe o treino individual
    assert.deepEqual(Object.fromEntries(ATTRIBUTES.map((a) => [a, r[a]])), expected.carry);
    if (expected.changed) changed++;
  }
  const history = await db.query('SELECT 1 FROM players.attribute_history WHERE effective_on > $1', ['2027-01-01']);
  assert.equal(history.rowCount, changed);
});

test('temporada: histórico só com mudanças reais, e o tamanho do lote não altera nada', async (t) => {
  const run = async (batch: number) => {
    const w = await world(t);
    let changed = 0;
    for (const monday of days(MONDAY, 7 * 26).filter((_, i) => i % 7 === 0)) changed += (await week(w.db, w.universe, monday, {}, batch)).changed;
    const { rows } = await w.db.query(`SELECT ${ATTRIBUTES.join(', ')} FROM players.attribute_history ORDER BY player_id, effective_on`);
    const flat = await w.db.query(`SELECT 1 FROM (SELECT (${ATTRIBUTES.join(', ')}) = lag((${ATTRIBUTES.join(', ')})) OVER (PARTITION BY player_id ORDER BY effective_on) same FROM players.attribute_history) x WHERE same`);
    assert.equal(flat.rowCount, 0);
    assert.equal(rows.length, 32 + changed);
    return { rows, carry: (await w.db.query('SELECT * FROM academy.progress ORDER BY player_id')).rows };
  };
  const [a, b] = await Promise.all([run(5000), run(7)]);
  // Só um piso para a comparação não ser vazia: este mundo não tem jogo, e quem não joga evolui menos.
  assert.ok(a.rows.length > 60);
  assert.deepEqual(a, b);
});

test('queda no meio desfaz tudo e a repetição chega ao mesmo resultado', async (t) => {
  const w = await world(t), { db } = w, before = await state(db);
  // O servidor corta a conexão depois de todo o trabalho e antes do COMMIT.
  await assert.rejects(inTx(db, async (tx) => {
    for (const d of days(MONDAY, 7)) await academy.processDay(tx, w.universe, d);
    assert.ok((await academy.processWeek(tx, w.universe, MONDAY)).changed > 0);
    const { pid } = (await tx.query<{ pid: number }>('SELECT pg_backend_pid() pid')).rows[0]!;
    await db.query('SELECT pg_terminate_backend($1, 5000)', [pid]);
  }));
  assert.deepEqual(compare(before, await state(db)), []);
  // Erro no segundo lote, com o primeiro já gravado na transação.
  await inTx(db, async (tx) => { for (const d of days(MONDAY, 7)) await academy.processDay(tx, w.universe, d); });
  const ready = await state(db);
  await db.query(`CREATE FUNCTION pg_temp_fail() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.player_id = ${w.all[20]} THEN RAISE EXCEPTION 'queda simulada'; END IF; RETURN NEW; END $$;
    CREATE TRIGGER fail BEFORE UPDATE ON academy.progress FOR EACH ROW EXECUTE FUNCTION pg_temp_fail()`);
  await assert.rejects(week(db, w.universe, MONDAY, {}, 10), /queda simulada/);
  assert.deepEqual(compare(ready, await state(db)), []);
  await db.query('DROP TRIGGER fail ON academy.progress');
  assert.equal((await week(db, w.universe, MONDAY, {}, 10)).athletes, 32);
  const calm = await world(t);
  await week(calm.db, calm.universe, MONDAY);
  assert.deepEqual(compare(await state(db), await state(calm.db)).filter((x) => /^(academy|players)\./.test(x)), []);
});

test('ordem: não pula dia nem semana, não fecha semana incompleta, e o banco recusa voltar o relógio', async (t) => {
  const w = await world(t), { db } = w;
  await inTx(db, (tx) => academy.processDay(tx, w.universe, MONDAY));
  await assert.rejects(inTx(db, (tx) => academy.processDay(tx, w.universe, '2027-01-06')), /cannot follow/);
  await assert.rejects(inTx(db, (tx) => academy.processWeek(tx, w.universe, MONDAY)), /is not over/);
  await assert.rejects(inTx(db, (tx) => academy.processWeek(tx, w.universe, '2027-01-05')), /invalid_request/);
  await week(db, w.universe, MONDAY);
  for (const d of ['2027-01-11', '2027-01-18']) await inTx(db, async (tx) => { for (const x of days(d, 7)) await academy.processDay(tx, w.universe, x); });
  await assert.rejects(inTx(db, (tx) => academy.processWeek(tx, w.universe, '2027-01-18')), /cannot follow/);
  for (const set of [`last_day = '2027-01-04'`, `last_day = last_day + 2`, `last_week = '2026-12-28'`, 'last_day = NULL', 'last_week = NULL'])
    await assert.rejects(db.query(`UPDATE academy.clock SET ${set}`), /only advances one step/);
  await assert.rejects(db.query('DELETE FROM academy.clock'), /only advances one step/);
  await assert.rejects(db.query('UPDATE academy.growth_profile SET technical = 2000'), /append-only/);
});

test('condição: o banco faz a mesma conta do modelo; jogo cansa mais que treino e a recuperação é diária', async (t) => {
  const w = await world(t), { db } = w, [player, mate, free] = [w.all[1]!, w.all[2]!, w.all[3]!];
  await db.query('DELETE FROM academy.squad_member WHERE player_id = $1', [free]);
  await inTx(db, async (tx) => {
    await academy.setTrainingPlan(tx, { teamId: w.teams[0]!, weekStart: MONDAY, focus: 'physical', intensity: 87 });
    await academy.recordMinutes(tx, '900', [{ playerId: player, minutes: 77 }], '2027-01-06');
    await recordAttributes(tx, '2027-01-07', [{ playerId: mate, values: { ...constant(50), stamina: 91 } }]); // no meio da semana ele ganha fôlego
  });
  const rest = async (id: string, d: string): Promise<number> => (await db.query<{ age: number; stamina: number }>(
    `SELECT $2::date - p.birth_date age, h.stamina FROM players.player p JOIN players.attribute_history h ON h.player_id = p.id WHERE p.id = $1 AND h.effective_on <= $2::date ORDER BY h.effective_on DESC LIMIT 1`, [id, d])).rows.map((r) => recoveryOf(r.age, r.stamina))[0]!;
  let [a, b] = [0, 0];
  for (const d of days(MONDAY, 7)) {
    await inTx(db, (tx) => academy.processDay(tx, w.universe, d));
    await inTx(db, (tx) => academy.processDay(tx, w.universe, d));
    a = nextFatigue(a, d === '2027-01-06' ? 77 : 0, 87, await rest(player, d)); b = nextFatigue(b, 0, 87, await rest(mate, d));
    const c = await inTx(db, (tx) => academy.conditionsOf(tx, [player, mate, free, '999999']));
    assert.deepEqual([...c], [[player, conditionOf(a)], [mate, conditionOf(b)], [free, 1]]);
    if (d === '2027-01-06') assert.ok(c.get(player)! < 0.72 && c.get(mate)! > 0.9);
  }
  // Todos os casos de arredondamento, no SQL e no modelo.
  for (let f = 0; f <= 10_000; f += 37) for (const [m, i] of [[0, 0], [0, 33], [1, 0], [150, 100]] as const) { const n = nextFatigue(f, m, i, 26); assert.ok(Number.isInteger(n) && n >= 0 && n <= 10_000); }
  // Fôlego acelera e idade atrasa, dentro dos limites; semanas só de treino deixam qualquer um acima de 0,9.
  assert.deepEqual([[25, 60], [25, 90], [36, 60], [36, 30], [18, 100], [40, 1], [27, 58]].map(([y, s]) => recoveryOf(y! * 366, s!)), [42, 48, 38, 32, 50, 30, 42]);
  for (const pct of [18, 26, 34]) { let f = 10_000; for (let i = 0; i < 60; i++) f = nextFatigue(f, 0, 50, pct); assert.ok(conditionOf(f) > .9 && conditionOf(f) < .97, `${pct}: ${conditionOf(f)}`); }
  // Parado por lesão: a mesma conta nos dois lados, e só para quem está na lista.
  await inTx(db, (tx) => academy.processDay(tx, w.universe, '2027-01-11', [player]));
  assert.deepEqual([...await inTx(db, (tx) => academy.conditionsOf(tx, [player, mate]))], [[player, conditionOf(nextFatigue(a, 0, 87, await rest(player, '2027-01-11'), true))], [mate, conditionOf(nextFatigue(b, 0, 87, await rest(mate, '2027-01-11')))]]);
});

test('minutos: idempotentes, sem conflito calado, e aviso atrasado conta no próximo dia', async (t) => {
  const w = await world(t), { db } = w, p = w.all[5]!;
  const record = (match: string, minutes: number, day: string, player = p) => inTx(db, (tx) => academy.recordMinutes(tx, match, [{ playerId: player, minutes }], day));
  const race = await Promise.all([record('1', 90, '2027-01-10'), record('1', 90, '2027-01-10'), record('1', 90, '2027-01-10')]);
  assert.equal(race.reduce((x, y) => x + y), 1);
  await assert.rejects(record('1', 45, '2027-01-10'), /other values/);
  await assert.rejects(record('2', 151, '2027-01-10'), /invalid_request/);
  await assert.rejects(record('2', 10, '2027-02-30'), /invalid_request/);
  await assert.rejects(record('2', 10, '2027-01-10', '999999'), /invalid_request/);
  await inTx(db, async (tx) => { for (const d of days(MONDAY, 7)) await academy.processDay(tx, w.universe, d); });
  await record('3', 60, '2027-01-08');
  assert.equal(await record('1', 90, '2027-01-10'), 0, 'repetir depois do processamento também não soma');
  const { rows } = await db.query('SELECT match_id, counts_on::text FROM academy.match_minutes ORDER BY match_id');
  assert.deepEqual(rows, [{ match_id: '1', counts_on: '2027-01-10' }, { match_id: '3', counts_on: '2027-01-11' }]);
});

test('plano de treino: vale até o próximo, não muda semana começada e recusa valores inválidos', async (t) => {
  const w = await world(t), { db } = w;
  const plan = (weekStart: string, intensity: number, focus = 'balanced', teamId = w.teams[0]!) => inTx(db, (tx) => academy.setTrainingPlan(tx, { teamId, weekStart, focus: focus as academy.Focus, intensity }));
  await plan(MONDAY, 100); await plan(MONDAY, 0);
  await week(db, w.universe, MONDAY); await week(db, w.universe, '2027-01-11');
  const c = await inTx(db, (tx) => academy.conditionsOf(tx, [w.squads[0]![0]!, w.squads[1]![0]!]));
  assert.equal(c.get(w.squads[0]![0]!), 1, 'intensidade 0 seguiu valendo na segunda semana');
  assert.ok(c.get(w.squads[1]![0]!)! < 0.98, 'equipe sem plano usa o padrão');
  await assert.rejects(plan('2027-01-11', 60), /invalid_request/);
  await plan('2027-01-18', 60);
  await Promise.all([plan('2027-01-19', 60), plan('2027-01-25', 101), plan('2027-01-25', 60, 'sorte'), plan('2027-01-25', 60, 'balanced', '999999')].map((bad) => assert.rejects(bad, /invalid_request/)));
});

test('modificadores: academia e motivação entram por parâmetro e têm limite', async (t) => {
  const w = await world(t), { db } = w, twin = await world(t);
  await week(db, w.universe, MONDAY, { environmentByTeam: new Map([[w.teams[0]!, 1.5]]), motivationByPlayer: new Map([[w.all[20]!, 0.5]]) });
  await week(twin.db, twin.universe, MONDAY);
  const get = async (d: Db) => (await d.query<{ passing: number }>('SELECT r.passing + 1000000 * h.passing passing FROM academy.progress r JOIN LATERAL (SELECT passing FROM players.attribute_history h WHERE h.player_id = r.player_id ORDER BY effective_on DESC LIMIT 1) h ON true ORDER BY r.player_id')).rows.map((r) => r.passing);
  const [a, b] = [await get(db), await get(twin.db)];
  assert.ok(a.slice(0, 16).every((x, i) => x > b[i]!));
  assert.ok(a[20]! < b[20]!);
  assert.deepEqual(a.slice(21), b.slice(21));
  for (const bad of [0, 1.6, NaN]) await assert.rejects(week(db, w.universe, '2027-01-11', { motivationByPlayer: new Map([[w.all[0]!, bad]]) }), /invalid_request/);
});

test('universos isolados, perfil repetido ignorado e desempenho com 10 mil atletas', async (t) => {
  const w = await world(t), { db } = w, before = await state(db);
  const time = async <T>(name: string, f: () => Promise<T>): Promise<T> => { const s = performance.now(), r = await f(); took[name] = Math.round(performance.now() - s); return r; };
  const took: Record<string, number> = {};
  const big = await time('criação do cenário', () => bigUniverse(db, 10_000));
  await inTx(db, (tx) => academy.recordMinutes(tx, '77', big.players.slice(0, 4000).map((playerId) => ({ playerId, minutes: 90 })), '2027-01-09'));
  await inTx(db, async (tx) => {
    await time('processDay', () => academy.processDay(tx, big.universe, MONDAY));
    for (const d of days('2027-01-05', 6)) await academy.processDay(tx, big.universe, d);
    const r = await time('processWeek', () => academy.processWeek(tx, big.universe, MONDAY));
    assert.equal(r.athletes, 10_000);
    const n = await time('updateEstimates', () => academy.updateEstimates(tx, big.universe, '2027-01-11', 9));
    assert.ok(n > 4000 && n < 10_000);
  });
  t.diagnostic(`10 mil atletas, ms: ${JSON.stringify(took)}`);
  assert.ok(took['processDay']! < 3000 && took['processWeek']! < 5000 && took['updateEstimates']! < 5000);
  // O universo pequeno não se mexeu: seu relógio nem existe ainda.
  const mine = await db.query('SELECT 1 FROM academy.condition WHERE universe_id = $1 AND fatigue > 0', [w.universe]);
  assert.equal(mine.rowCount, 0);
  assert.equal((await db.query('SELECT 1 FROM academy.clock WHERE universe_id = $1', [w.universe])).rowCount, 0);
  assert.equal(before['players.attribute_history']!.rows, '32');
  assert.equal((await db.query('SELECT 1 FROM players.attribute_history h JOIN players.player p ON p.id = h.player_id WHERE p.universe_id = $1', [w.universe])).rowCount, 32);
  const loose = (await db.query<{ id: string }>(`INSERT INTO players.player (universe_id, country_id, full_name, birth_date, gender, preferred_foot, height_cm) VALUES ($1,$2,'P','2010-01-01','men','left',170) RETURNING id`, [w.universe, w.country])).rows[0]!.id;
  await assert.rejects(inTx(db, (tx) => academy.createGrowthProfiles(tx, big.universe, MONDAY, [{ playerId: loose, seed: 1, goalkeeper: false }])), /foreign key/);
  assert.equal(await inTx(db, (tx) => academy.createGrowthProfiles(tx, w.universe, MONDAY, [{ playerId: w.all[0]!, seed: 999, goalkeeper: true }])), 0);
  assert.equal((await db.query('SELECT seed FROM academy.growth_profile WHERE player_id = $1', [w.all[0]])).rows[0].seed, '1000');
  await assert.rejects(inTx(db, (tx) => academy.recordMinutes(tx, '78', [{ playerId: w.all[0]!, minutes: 9 }, { playerId: big.players[0]!, minutes: 9 }], '2027-01-20')), /invalid_request/);
});

test('estimativas: por clube, repetíveis, mais estreitas com o tempo e sem depender do perfil oculto', async (t) => {
  const w = await world(t), { db } = w, twin = await world(t);
  const update = (d: Db, universe: string, day: string) => inTx(d, (tx) => academy.updateEstimates(tx, universe, day, 7));
  const read = async (d: Db, day: string) => (await d.query<{ low: number; high: number; confidence: number }>('SELECT club_id, player_id, low, high, confidence FROM academy.potential_estimate WHERE estimated_on = $1 ORDER BY 1, 2', [day])).rows;
  // No gêmeo, os fatores ocultos são outros; o que o clube vê é igual.
  await twin.db.query('ALTER TABLE academy.growth_profile DISABLE TRIGGER append_only; UPDATE academy.growth_profile SET technical = 2200, physical = 2200, seed = seed + 1');
  assert.equal(await update(db, w.universe, MONDAY), 32);
  assert.equal(await update(db, w.universe, MONDAY), 0);
  await update(twin.db, twin.universe, MONDAY);
  const first = await read(db, MONDAY);
  assert.deepEqual(first, await read(twin.db, MONDAY));
  await inTx(db, (tx) => academy.recordMinutes(tx, '5', w.all.map((playerId) => ({ playerId, minutes: 90 })), '2027-06-01'));
  await update(db, w.universe, '2027-12-27');
  const later = await read(db, '2027-12-27');
  assert.ok(first.every((e, i) => e.confidence < 1 && later[i]!.confidence > e.confidence && later[i]!.high - later[i]!.low < e.high - e.low));
});

test('fatores ocultos não saem do módulo', () => {
  const read = (f: string) => readFileSync(new URL(`../src/${f}`, import.meta.url), 'utf8');
  const hidden = /growth_profile|growth_ceiling|\.ceiling\b|GrowthTraits|drawTraits|drawCeiling|maturation|longevity|Athlete\b(?<!NewAthlete)/;
  for (const f of ['modules/academy/contract.ts', 'modules/academy/read.ts', 'app/reads.ts', 'app/management.ts', 'app/transfers.ts', 'app/contracts.ts', 'app/academy.ts', 'api/v1.ts', 'api/server.ts']) assert.doesNotMatch(read(f), hidden, f);
  assert.deepEqual(Object.keys(academy).sort(), ['CEILING_GAIN', 'DEFAULT_PLAN', 'DRILLS', 'FAMILY', 'FAMILY_ITEMS', 'FAMILY_MORALE', 'GROUND', 'INVESTMENT', 'LOADS', 'PREPARATION', 'TRYOUT_FOCUS', 'TRYOUT_REACH', 'USUAL_LEVEL', 'WATCH', 'addFamilyOffer', 'addWatch', 'assistantPlansFrom', 'athletePlansOn', 'ceilingGainAt', 'closeFamilyOffer', 'conditionCost', 'conditionOf', 'conditionsOf', 'createGrowthProfiles', 'drillForecasts', 'drillValues', 'drillsFor', 'drillsOn', 'dueFamilyOffers', 'estimatesBy', 'exactOn', 'familyCare', 'familyCost', 'familyDecides', 'familyMorale', 'familyOffersOf', 'formationDue', 'formationYears', 'groundGrowth', 'groundOf', 'intakeOf', 'investmentAt', 'investmentHistory', 'investmentOf', 'investmentsOn', 'leaveSquads', 'lendPlayer', 'loadsOn', 'markSigned', 'movePlayer', 'nextFatigue', 'openClock', 'orderPitch', 'outlookOf', 'packageValue', 'pendingDecisions', 'pitchesOn', 'planDays', 'plansOn', 'plansWithOwner', 'playedBetween', 'premiumOf', 'preparation', 'processDay', 'processWeek', 'raiseFamilyOffer', 'rating', 'recentLoad', 'recordMinutes', 'recordTryout', 'recoveryOf', 'restsEnded', 'rivalsOf', 'roomLeft', 'scoutedOf', 'seenPotential', 'setAssistantPlan', 'setAthletePlan', 'setDrill', 'setInvestment', 'setTrainingPlan', 'spotOf', 'squadOn', 'squadsOn', 'teamOn', 'tryoutNames', 'tryoutsOf', 'updateEstimates', 'usualPitches', 'watchBand', 'watchCost', 'watchesOf', 'widthAfter', 'worksOn']);

});

test('sem clube: o garoto treina por conta e não regride, mas rende menos do que quem está em um', async (t) => {
  const w = await world(t), { db } = w, free = w.all.slice(0, 16);
  await db.query('DELETE FROM academy.squad_member WHERE player_id = ANY($1)', [free]);
  for (const monday of days(MONDAY, 7 * 40).filter((_, i) => i % 7 === 0)) await week(db, w.universe, monday);
  const { rows } = await db.query<AttributeValues & { player_id: string }>('SELECT DISTINCT ON (player_id) * FROM players.attribute_history WHERE player_id = ANY($1) ORDER BY player_id, effective_on DESC', [w.all]);
  const gain = (ids: string[]) => ids.reduce((n, id) => n + rating(rows.find((r) => r.player_id === id)!, w.all.indexOf(id) % 16 === 0) - 50, 0) / ids.length;
  t.diagnostic(`sem clube ${gain(free).toFixed(2)}, com clube ${gain(w.all.slice(16)).toFixed(2)}`);
  assert.ok(gain(free) > -0.5 && gain(free) < gain(w.all.slice(16)));
});
