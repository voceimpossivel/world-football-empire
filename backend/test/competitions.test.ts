import test from 'node:test';
import assert from 'node:assert/strict';
import { inTx, type Db } from '../src/platform/db.ts';
import { publish } from '../src/platform/events.ts';
import { fingerprint } from '../src/platform/fingerprint.ts';
import { runConsumers } from '../src/app/consumers.ts';
import { completeMatch } from '../src/modules/matches/contract.ts';
import { bracket, closeEdition, createEdition, createTableRule, standings, type Tiebreaker } from '../src/modules/competitions/contract.ts';
import { scheduleEdition, startNextSeason } from '../src/modules/calendar/contract.ts';
import { freshDb, walkTo } from './support.ts';
import { RULES } from './rules.ts';

const id = async (db: Db, sql: string, args: unknown[] = []): Promise<string> => (await db.query<{ id: string }>(sql, args)).rows[0]!.id;
const bad = (field: string) => (e: { code?: string; fields?: string[] }) => e.code === 'invalid_request' && e.fields!.includes(field);
const tiebreakers: Tiebreaker[] = ['goal_difference', 'goals_for', 'wins', 'head_to_head'];

async function world(db: Db, clubs: number) {
  const universe = await id(db, `INSERT INTO world.universe (name, kind, current_day) VALUES ('Teste','official','2027-01-01') RETURNING id`);
  const country = await id(db, `INSERT INTO world.country (universe_id, code, name) VALUES ($1,'AUR','Aurora') RETURNING id`, [universe]);
  const made = await db.query<{ id: string }>(`INSERT INTO clubs.club (universe_id, country_id, name, short_name, control, content_origin)
    SELECT $1, $2, 'Clube ' || n, 'C' || n, 'ai', 'procedural' FROM generate_series(1, $3) n RETURNING id`, [universe, country, clubs]);
  const team = async (category: string) => (await db.query<{ id: string }>(`INSERT INTO clubs.team (universe_id, club_id, category) SELECT $1, x, $3 FROM unnest($2::bigint[]) x RETURNING id`,
    [universe, made.rows.map((r) => r.id), category])).rows.map((r) => r.id);
  const [teams, youth] = [await team('men_first'), await team('men_u20')];
  const ruleSetId = await id(db, `INSERT INTO competitions.rule_set (name, version, half_seconds, max_substitutions, pitch_length_m, pitch_width_m) VALUES ('padrão',1,60,5,105,68) RETURNING id`);
  const competition = (name: string, format: 'league' | 'cup', tier: number | null) =>
    id(db, `INSERT INTO competitions.competition (universe_id, country_id, name, category, tier, format) VALUES ($1,$2,$3,'men_first',$4,$5) RETURNING id`, [universe, country, name, tier, format]);
  const rule = (name: string, promotionSlots: number, relegationSlots: number, extra = {}) =>
    inTx(db, (tx) => createTableRule(tx, { name, version: 1, pointsWin: 3, pointsDraw: 1, tiebreakers, promotionSlots, relegationSlots, ...extra }));
  return { universe, country, teams, youth, ruleSetId, competition, rule };
}
type World = Awaited<ReturnType<typeof world>>;
const window = { from: '2027-01-02', to: '2027-11-30' };

/** Liga ou copa pronta, com jogos marcados. */
async function edition(db: Db, w: World, format: 'league' | 'cup', teamIds: string[], drawSeed = 7n, dates = window) {
  const competitionId = await w.competition(`${format}-${drawSeed}`, format, null);
  const tableRuleId = await w.rule('sem vagas', 0, 0);
  return inTx(db, async (tx) => {
    const { editionId } = await createEdition(tx, { competitionId, season: '2027', ruleSetId: w.ruleSetId, ...(format === 'league' ? { tableRuleId } : {}), drawSeed, teamIds });
    await scheduleEdition(tx, editionId, dates);
    return editionId;
  });
}

interface Fx { id: string; h: string; a: string; round: number; slot: number; attempt: number; day: string }
const fixtures = async (db: Db, e: string) => (await db.query<Fx>(`SELECT id, home_team_id h, away_team_id a, round, slot, attempt, world_day::text "day" FROM calendar.fixture WHERE edition_id = $1 ORDER BY round, slot, attempt`, [e])).rows;
/** Publica o evento que matches publicaria. */
const report = (db: Db, list: { id: string; score: [number, number] | null; penalties?: [number, number] }[]) => inTx(db, async (tx) => {
  for (const f of list) await publish(tx, { type: 'matches.match_completed', version: 1, source: 'test', data: { matchId: f.id, fixtureId: f.id, hash: '0', score: f.score, ...(f.penalties ? { penalties: f.penalties } : {}) }, dedupeKey: `match-completed:${f.id}` });
});
const events = async (db: Db, type: string) => (await db.query<{ data: Record<string, unknown> }>('SELECT data FROM platform.event WHERE type = $1 ORDER BY position', [type])).rows.map((r) => r.data);
const minRest = async (db: Db) => (await db.query<{ d: number }>(`SELECT min(x)::int d FROM (SELECT world_day - lag(world_day) OVER (PARTITION BY team_id ORDER BY world_day) x FROM calendar.team_day) y`)).rows[0]!.d;

test('uma equipe não tem dois jogos no mesmo dia, nem em transações simultâneas', async (t) => {
  const db = await freshDb(t), w = await world(db, 6);
  const add = 'INSERT INTO calendar.fixture (universe_id, home_team_id, away_team_id, world_day) VALUES ($1,$2,$3,$4) RETURNING id';
  const [a, b, c, d] = w.teams as [string, string, string, string];
  // Duas transações abertas ao mesmo tempo: a segunda espera e perde.
  const [x, y] = [await db.connect(), await db.connect()];
  await x.query('BEGIN'); await y.query('BEGIN');
  await x.query(add, [w.universe, a, b, '2027-03-01']);
  const second = y.query(add, [w.universe, c, a, '2027-03-01']).then(() => 'entrou', (e: Error) => e.message);
  while (!(await db.query('SELECT 1 FROM pg_locks WHERE NOT granted AND pid <> pg_backend_pid()')).rowCount) await new Promise((r) => setTimeout(r, 5));
  await x.query('COMMIT');
  assert.match(await second, /team_day_pkey/);
  await y.query('ROLLBACK'); x.release(); y.release();
  // Corrida em massa: 12 jogos com a equipe a, um dia só.
  const many = await Promise.allSettled(Array.from({ length: 12 }, (_, i) => db.query(add, i % 2 ? [w.universe, a, w.teams[1 + i % 5], '2027-03-02'] : [w.universe, w.teams[1 + i % 5], a, '2027-03-02'])));
  assert.equal(many.filter((r) => r.status === 'fulfilled').length, 1);
  // Adiar também respeita a regra; apagar libera o dia.
  const later = await id(db, add, [w.universe, a, c, '2027-03-05']);
  await assert.rejects(db.query(`UPDATE calendar.fixture SET world_day = '2027-03-01' WHERE id = $1`, [later]), /team_day_pkey/);
  await db.query(`UPDATE calendar.fixture SET world_day = '2027-03-06' WHERE id = $1`, [later]);
  await db.query(add, [w.universe, a, d, '2027-03-05']);
  await db.query('DELETE FROM calendar.fixture WHERE id = $1', [later]);
  await db.query(add, [w.universe, c, a, '2027-03-06']);
  await assert.rejects(db.query('UPDATE calendar.fixture SET home_team_id = $1 WHERE world_day = $2', [b, '2027-03-05']), /only the day/);
  // Ninguém contorna escrevendo na tabela de apoio.
  await assert.rejects(db.query('DELETE FROM calendar.team_day'), /follows/);
  await assert.rejects(db.query('TRUNCATE calendar.team_day'), /append-only/);
  // É o gatilho que garante a regra: sem ele, o jogo duplicado entraria.
  await db.query('DROP TRIGGER book_teams ON calendar.fixture');
  await db.query(add, [w.universe, a, b, '2027-03-01']);
});

test('inscrição: categoria, quantidade, repetição, vagas e regulamento são conferidos', async (t) => {
  const db = await freshDb(t), w = await world(db, 8);
  const [one, two, cup] = [await w.competition('Primeira', 'league', 1), await w.competition('Segunda', 'league', 2), await w.competition('Copa', 'cup', null)];
  const [top, low, wrong] = [await w.rule('primeira', 0, 1), await w.rule('segunda', 1, 0), await w.rule('duas vagas', 2, 0)];
  const make = (competitionId: string, teamIds: string[], tableRuleId?: string, drawSeed = 1n) =>
    inTx(db, (tx) => createEdition(tx, { competitionId, season: '2027', ruleSetId: w.ruleSetId, drawSeed, teamIds, ...(tableRuleId ? { tableRuleId } : {}) }));
  const [a, b] = [w.teams.slice(0, 4), w.teams.slice(4)];
  for (const list of [[...a.slice(0, 3), w.youth[3]!], [a[0]!], [a[0]!, a[0]!], [a[0]!, '999999']]) await assert.rejects(make(one, list, top), bad('teamIds'));
  await assert.rejects(make(one, a), bad('tableRuleId'));
  await assert.rejects(make(cup, a, top), bad('tableRuleId'));
  const first = await make(one, a, top);
  assert.deepEqual(await make(one, a, top), { ...first, created: false });
  await assert.rejects(make(one, [...a].reverse(), top), bad('season'));
  await assert.rejects(make(two, b, wrong), bad('tableRuleId')); // cai 1, subiriam 2
  await assert.rejects(make(two, [a[0]!, ...b.slice(1)], low), /one_division_per_season/);
  await make(two, b, low);
  await make(cup, w.teams); // copa aceita equipes das duas divisões
  await assert.rejects(w.competition('Outra primeira', 'league', 1), /one_league_per_tier/);
  // Regulamento: mesma versão não muda de conteúdo; critério desconhecido ou repetido não existe.
  assert.equal(await w.rule('primeira', 0, 1), top);
  await assert.rejects(w.rule('primeira', 0, 2), bad('version'));
  await assert.rejects(db.query('UPDATE competitions.table_rule SET points_win = 2'), /append-only/);
  for (const list of [['wins', 'wins'], ['coin']]) await assert.rejects(w.rule('ruim', 0, 0, { tiebreakers: list }), /check constraint/);
  // Sorteados os jogos, inscrições e regras ficam fixas.
  const e = first.editionId;
  await assert.rejects(inTx(db, (tx) => scheduleEdition(tx, e, { from: '2026-12-31', to: '2027-05-01' })), bad('from'));
  await assert.rejects(inTx(db, (tx) => scheduleEdition(tx, e, { from: '2027-01-02', to: '2027-01-16' })), bad('to')); // 6 rodadas pedem 16 dias
  assert.deepEqual(await inTx(db, (tx) => scheduleEdition(tx, e, { from: '2027-01-02', to: '2027-01-17' })), { scheduled: 12 });
  assert.deepEqual(await inTx(db, (tx) => scheduleEdition(tx, e, window)), { scheduled: 0 });
  await assert.rejects(db.query('INSERT INTO competitions.entry (edition_id, universe_id, category, team_id, seed) VALUES ($1,$2,$3,$4,9)', [e, w.universe, 'men_first', b[0]]), /closed/);
  await assert.rejects(db.query('UPDATE competitions.edition SET draw_seed = 2 WHERE id = $1', [e]), /fixed/);
  await assert.rejects(db.query('UPDATE competitions.competition SET tier = 3 WHERE id = $1', [one]), /already has editions/);
});

test('liga: só partida com placar conta, evento repetido não muda nada, encerra no último resultado', async (t) => {
  const db = await freshDb(t), w = await world(db, 5);
  const e = await edition(db, w, 'league', w.teams), list = await fixtures(db, e);
  assert.equal(list.length, 20);
  const state = async () => (await db.query('SELECT state FROM competitions.edition WHERE id = $1', [e])).rows[0].state;
  const table = () => inTx(db, (tx) => standings(tx, e));
  const friendly = await id(db, `INSERT INTO calendar.fixture (universe_id, home_team_id, away_team_id, world_day) VALUES ($1,$2,$3,'2027-12-20') RETURNING id`, [w.universe, w.teams[0], w.teams[1]]);
  const nil = list[0]!, scored = list.slice(1);
  await report(db, [{ id: nil.id, score: null }, { id: friendly, score: [9, 0] }]);
  await runConsumers(db);
  assert.equal(await state(), 'scheduled');
  assert.ok((await table()).every((s) => s.played === 0 && s.goalsFor === 0));
  await report(db, scored.map((f, i) => ({ id: f.id, score: [i % 4, i % 3] })));
  // Dois processos de consumo ao mesmo tempo.
  await Promise.all([runConsumers(db), runConsumers(db)]);
  assert.equal(await state(), 'running');
  assert.equal((await table()).reduce((n, s) => n + s.played, 0), 38);
  assert.deepEqual(await inTx(db, (tx) => closeEdition(tx, e)), { closed: false, championTeamId: null }, 'falta o jogo sem placar');
  await assert.rejects(db.query(`UPDATE calendar.fixture SET world_day = '2027-12-25' WHERE id = $1`, [scored[0]!.id]), /already has a result/);
  await assert.rejects(db.query('UPDATE competitions.result SET home_score = 9'), /append-only/);

  // Quando a partida que faltava ganha placar (evento distinto), a edição encerra.
  await inTx(db, (tx) => publish(tx, { type: 'matches.match_completed', version: 1, source: 'test', data: { fixtureId: nil.id, score: [2, 1] } }));
  await runConsumers(db);
  assert.equal(await state(), 'finished');
  const final = await table();
  const saved = await db.query('SELECT position, team_id "teamId", points, outcome FROM competitions.final_standing ORDER BY position');
  assert.deepEqual(saved.rows, final.map((s) => ({ position: s.position, teamId: s.teamId, points: s.points, outcome: null })));
  assert.deepEqual((await events(db, 'competitions.title_won')).map((d) => d['teamId']), [final[0]!.teamId]);

  // Reentrega de tudo e novo pedido de encerramento: nenhuma linha muda.
  const print = async () => { const f = await inTx(db, fingerprint); delete f['platform.event_consumption']; delete f['platform.event_cursor']; return f; };
  const before = await print();
  await db.query('DELETE FROM platform.event_consumption');
  assert.equal(await runConsumers(db), 22);
  assert.deepEqual(await inTx(db, (tx) => closeEdition(tx, e)), { closed: true, championTeamId: final[0]!.teamId });
  assert.deepEqual(await print(), before);
  await assert.rejects(db.query(`UPDATE competitions.edition SET champion_team_id = $1`, [final[4]!.teamId]), /finished/);
});

test('copa sem regulamento próprio: a disputa de pênaltis da partida decide, sem jogo de desempate', async (t) => {
  const db = await freshDb(t), w = await world(db, 2);
  const e = await edition(db, w, 'cup', w.teams, 11n, { from: '2027-02-01', to: '2027-02-20' }), final = (await fixtures(db, e))[0]!;
  await report(db, [{ id: final.id, score: [1, 1], penalties: [3, 4] }]);
  await runConsumers(db);
  assert.deepEqual((await inTx(db, (tx) => bracket(tx, e))).map((x) => [x.winnerTeamId, x.decidedBy]), [[final.a, 'penalties']]);
  assert.equal((await fixtures(db, e)).length, 1);
  assert.deepEqual((await db.query('SELECT state, champion_team_id c FROM competitions.edition WHERE id = $1', [e])).rows[0], { state: 'finished', c: final.a });
  assert.deepEqual((await db.query('SELECT home_penalties h, away_penalties a FROM competitions.result WHERE edition_id = $1', [e])).rows, [{ h: 3, a: 4 }]);
});

test('copa de 7: folga, empate gera desempate com mando invertido, segundo empate vai a sorteio registrado', async (t) => {
  const db = await freshDb(t), w = await world(db, 7);
  const dates = { from: '2027-02-01', to: '2027-02-20' };
  const e = await edition(db, w, 'cup', w.teams, 11n, dates);
  const play = async (f: Fx, score: [number, number]) => { await report(db, [{ id: f.id, score }]); await runConsumers(db); };
  const open = async () => { const done = new Set((await events(db, 'matches.match_completed')).map((d) => d['fixtureId'])); return (await fixtures(db, e)).filter((f) => !done.has(f.id)); };
  const tie = async (round: number, slot: number) => (await inTx(db, (tx) => bracket(tx, e))).find((x) => x.round === round && x.slot === slot)!;

  let games = await open();
  assert.equal(games.length, 3);
  assert.deepEqual((await inTx(db, (tx) => bracket(tx, e))).filter((x) => x.decidedBy === 'bye').map((x) => x.homeTeamId), [w.teams[0]]);
  const [g1, g2, g3] = games as [Fx, Fx, Fx];
  await play(g1, [1, 1]);
  let replay = (await open()).find((f) => f.attempt === 2)!;
  assert.deepEqual([replay.h, replay.a, replay.slot], [g1.a, g1.h, g1.slot]);
  assert.ok(replay.day > g1.day);
  await play(g2, [2, 0]);
  await play(g3, [0, 3]);
  assert.equal((await open()).length, 1, 'a fase seguinte espera o desempate');
  await play(replay, [0, 0]);
  const drawn = await tie(1, g1.slot);
  assert.equal(drawn.decidedBy, 'lot');
  assert.ok([g1.h, g1.a].includes(drawn.winnerTeamId!));

  games = await open();
  assert.deepEqual(games.map((f) => [f.round, f.slot]), [[2, 1], [2, 2]]);
  assert.ok(games.every((f) => f.day > replay.day));
  await play(games[0]!, [2, 2]);
  await play(games[1]!, [1, 0]);
  replay = (await open())[0]!;
  await play(replay, [4, 1]);
  assert.deepEqual([(await tie(2, 1)).decidedBy, (await tie(2, 1)).winnerTeamId], ['replay', replay.h]);
  const final = (await open())[0]!;
  // O mundo já passou do fim da janela: a final é marcada depois, em vez de travar.
  assert.equal(final.round, 3);
  await play(final, [0, 1]);
  assert.equal((await db.query('SELECT champion_team_id c FROM competitions.edition WHERE id = $1', [e])).rows[0].c, final.a);
  assert.deepEqual((await events(db, 'competitions.title_won')).map((d) => d['teamId']), [final.a]);
  assert.ok(await minRest(db) >= 3);
  await assert.rejects(db.query(`UPDATE competitions.tie SET winner_team_id = home_team_id, decided_by = 'match'`), /settled/);
});

test('copa atrasada: fase nova nunca cai no passado e passa do fim da janela se preciso', async (t) => {
  const db = await freshDb(t), w = await world(db, 4);
  const e = await edition(db, w, 'cup', w.teams, 3n, { from: '2027-02-01', to: '2027-02-06' });
  await walkTo(db, w.universe, '2027-04-10');
  await report(db, (await fixtures(db, e)).map((f) => ({ id: f.id, score: [1, 0] })));
  await runConsumers(db);
  assert.equal((await fixtures(db, e)).at(-1)!.day, '2027-04-11');
});

test('mesma semente, mesmos jogos e datas; outra semente, outra tabela', async (t) => {
  const runs: string[] = [];
  for (const seed of [5n, 5n, 6n]) {
    const db = await freshDb(t), w = await world(db, 8);
    const place = new Map(w.teams.map((x, i) => [x, i]));
    runs.push(JSON.stringify((await fixtures(db, await edition(db, w, 'league', w.teams, seed))).map((f) => [f.round, f.slot, f.day, place.get(f.h), place.get(f.a)])));
  }
  assert.equal(runs[0], runs[1]);
  assert.notEqual(runs[0], runs[2]);
});

test('temporada completa de duas divisões e copa, com placares do motor de teste, até a temporada seguinte', async (t) => {
  const real = process.env['WFE_MATCH_RUNNER'];
  t.after(() => { process.env['WFE_MATCH_RUNNER'] = real; });
  process.env['WFE_MATCH_RUNNER'] = new URL('./fake-engine.mjs', import.meta.url).pathname;
  const db = await freshDb(t), w = await world(db, 8);
  const [one, two, cup] = [await w.competition('Primeira', 'league', 1), await w.competition('Segunda', 'league', 2), await w.competition('Copa', 'cup', null)];
  const [top, low] = [await w.rule('primeira', 1, 1), await w.rule('segunda', 1, 1)]; // vagas sem divisão vizinha não valem
  const made: string[] = [];
  await inTx(db, async (tx) => {
    for (const [competitionId, teamIds, tableRuleId] of [[one, w.teams.slice(0, 4), top], [two, w.teams.slice(4), low], [cup, w.teams, undefined]] as const) {
      const { editionId } = await createEdition(tx, { competitionId, season: '2027', ruleSetId: w.ruleSetId, drawSeed: 21n, teamIds: [...teamIds], ...(tableRuleId ? { tableRuleId } : {}) });
      await scheduleEdition(tx, editionId, { from: '2027-01-02', to: '2027-04-30' });
      made.push(editionId);
    }
  });
  const next = { universeId: w.universe, countryId: w.country, category: 'men_first', season: '2027', nextSeason: '2028', drawSeed: 22n, from: '2028-01-08', to: '2028-05-30' };
  await assert.rejects(startNextSeason(db, next), (e: { code?: string }) => e.code === 'conflict');

  let played = 0;
  for (;;) {
    const day = (await db.query<{ d: string | null }>(`SELECT min(world_day)::text d FROM calendar.fixture f WHERE NOT EXISTS (SELECT 1 FROM matches.match m WHERE m.fixture_id = f.id)`)).rows[0]!.d;
    if (!day) break;
    assert.ok(day >= (await db.query('SELECT current_day::text d FROM world.universe')).rows[0].d, 'jogo marcado no passado');
    await walkTo(db, w.universe, day);
    const m = await db.query<{ id: string }>(`INSERT INTO matches.match (fixture_id, engine_rules_version, seed, half_seconds, max_substitutions, pitch_length_m, pitch_width_m, surface)
      SELECT id, ${RULES}, id * 7919, 60, 5, 105, 68, 'dry_grass' FROM calendar.fixture WHERE world_day = $1 RETURNING id`, [day]);
    await Promise.all(m.rows.map((r) => completeMatch(db, r.id)));
    played += m.rows.length;
    await runConsumers(db);
  }
  assert.ok(played >= 31, `${played} partidas`);
  assert.ok(await minRest(db) >= 3);
  assert.equal((await db.query(`SELECT count(*)::int n FROM competitions.edition WHERE state = 'finished'`)).rows[0].n, 3);

  // Conferência independente, direto das partidas oficiais, em SQL.
  const check = async (e: string) => (await db.query(
    `SELECT team "teamId", count(*)::int played, sum(CASE WHEN gf > ga THEN 3 WHEN gf = ga THEN 1 ELSE 0 END)::int points, sum(gf)::int "goalsFor", sum(ga)::int "goalsAgainst", count(*) FILTER (WHERE gf > ga)::int won
     FROM (SELECT home_team_id team, home_score gf, away_score ga FROM matches.match m JOIN calendar.fixture f ON f.id = m.fixture_id WHERE edition_id = $1
     UNION ALL SELECT away_team_id, away_score, home_score FROM matches.match m JOIN calendar.fixture f ON f.id = m.fixture_id WHERE edition_id = $1) x
     GROUP BY team ORDER BY 3 DESC, sum(gf) - sum(ga) DESC, 4 DESC, 6 DESC`, [e])).rows;
  const final: string[][] = [];
  for (const e of made.slice(0, 2)) {
    const table = await inTx(db, (tx) => standings(tx, e)), sql = await check(e);
    const numbers = (r: { points: number; goalsFor: number; goalsAgainst: number; won: number; played: number }) => [r.points, r.goalsFor - r.goalsAgainst, r.goalsFor, r.won, r.played];
    assert.deepEqual(table.map(numbers), sql.map(numbers));
    assert.deepEqual(new Map(table.map((s) => [s.teamId, numbers(s)])), new Map(sql.map((s) => [s.teamId, numbers(s)])));
    final.push(table.map((s) => s.teamId));
  }
  const [a, b] = final as [string[], string[]];
  const move = (await events(db, 'competitions.club_promoted')).concat(await events(db, 'competitions.club_relegated')).map((d) => [d['teamId'], d['fromTier'], d['toTier'], d['toCompetitionId']]);
  assert.deepEqual(move, [[b[0], 2, 1, one], [a[3], 1, 2, two]]);
  assert.equal((await events(db, 'competitions.title_won')).length, 3);

  // Temporada seguinte: pedidos simultâneos criam uma só, com os participantes certos.
  const runs = await Promise.all([startNextSeason(db, next), startNextSeason(db, next)]);
  assert.deepEqual(runs[0]!.map((e) => e.editionId), runs[1]!.map((e) => e.editionId));
  assert.deepEqual(runs.map((r) => r.filter((e) => e.created).length).sort(), [0, 3]);
  const teams = async (e: string) => (await db.query<{ t: string }>('SELECT team_id t FROM competitions.entry WHERE edition_id = $1 ORDER BY seed', [e])).rows.map((r) => r.t);
  const [x, y, z] = runs[0]!.map((e) => e.editionId) as [string, string, string];
  assert.deepEqual(await teams(x), [a[0], a[1], a[2], b[0]]);
  assert.deepEqual(await teams(y), [a[3], b[1], b[2], b[3]]);
  assert.deepEqual(await teams(z), [...a, ...b], 'cabeças de chave da copa seguem a classificação das ligas');
  assert.deepEqual([(await fixtures(db, x)).length, (await fixtures(db, y)).length, (await fixtures(db, z)).length], [12, 12, 4]);
  assert.ok(await minRest(db) >= 3);
  assert.deepEqual((await startNextSeason(db, next)).map((e) => e.created), [false, false, false]);
});
