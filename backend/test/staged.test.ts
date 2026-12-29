import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { inTx, type Db } from '../src/platform/db.ts';
import { publish } from '../src/platform/events.ts';
import { runConsumers } from '../src/app/consumers.ts';
import { createRegulation, createStagedEdition, linkAward, regulations, stagedProgress, stageSizes, datesOf, type Place, type Regulation } from '../src/modules/competitions/contract.ts';
import { scheduleEdition } from '../src/modules/calendar/contract.ts';
import { hash64 } from '../src/modules/competitions/draw.ts';
import { editionStandings } from '../src/app/reads.ts';
import { Standings } from '../src/api/v1.ts';
import { exportUniverse, importUniverse } from '../src/app/universe-transfer.ts';
import { freshDb, walkTo } from './support.ts';

const id = async (db: Db, sql: string, args: unknown[] = []): Promise<string> => (await db.query<{ id: string }>(sql, args)).rows[0]!.id;
const bad = (field: string) => (e: { code?: string; fields?: string[] }) => e.code === 'invalid_request' && e.fields!.includes(field);
const day = (n: number): string => new Date(Date.parse('2027-01-10T00:00:00Z') + n * 86_400_000).toISOString().slice(0, 10);

async function world(db: Db, clubs: number) {
  const universe = await id(db, `INSERT INTO world.universe (name, kind, current_day) VALUES ('Teste','official','2027-01-01') RETURNING id`);
  const country = await id(db, `INSERT INTO world.country (universe_id, code, name) VALUES ($1,'AUR','Aurora') RETURNING id`, [universe]);
  const teams = (await db.query<{ id: string }>(`WITH c AS (INSERT INTO clubs.club (universe_id, country_id, name, short_name, control, content_origin)
    SELECT $1, $2, 'Clube ' || n, 'C' || n, 'ai', 'procedural' FROM generate_series(1, $3) n RETURNING id)
    INSERT INTO clubs.team (universe_id, club_id, category) SELECT $1, id, 'men_first' FROM c RETURNING id`, [universe, country, clubs])).rows.map((r) => r.id);
  const ruleSetId = await id(db, `INSERT INTO competitions.rule_set (name, version, half_seconds, max_substitutions, pitch_length_m, pitch_width_m) VALUES ('padrão',1,60,5,105,68) RETURNING id`);
  const competition = (name: string) => id(db, `INSERT INTO competitions.competition (universe_id, name, category, format) VALUES ($1,$2,'men_first','staged') RETURNING id`, [universe, name]);
  return { universe, teams, ruleSetId, competition };
}
type World = Awaited<ReturnType<typeof world>>;

/** Datas de todas as fases, em sequência, a cada quatro dias. */
function calendarOf(reg: Regulation, start = 0) {
  const sizes = stageSizes(reg); let d = start;
  const stages = Object.fromEntries(reg.stages.map((s) => [s.key, Array.from({ length: datesOf(s, sizes.get(s.key)!) }, () => day((d += 4)))]));
  return { from: day(start), to: day(d), stages };
}
async function open(db: Db, w: World, reg: Regulation, pools: Record<string, Place[]>, start = 0): Promise<string> {
  const competitionId = await w.competition(reg.name);
  return inTx(db, async (tx) => {
    const n = { competitionId, season: '2027', ruleSetId: w.ruleSetId, regulationId: await createRegulation(tx, reg), drawSeed: 11n, pools };
    const { editionId } = await createStagedEdition(tx, n);
    assert.deepEqual(await createStagedEdition(tx, n), { editionId, created: false });
    await scheduleEdition(tx, editionId, calendarOf(reg, start));
    return editionId;
  });
}
interface Fx { id: string; edition_id: string; round: number; slot: number; attempt: number; day: string; stage: string }
/** Joga tudo o que está marcado, dia a dia, até não haver mais nada ou chegar ao dia pedido. */
async function playAll(db: Db, universe: string, stop = '9999-12-31'): Promise<void> {
  const done = new Set<string>();
  for (let n = 0; n < 500; n++) {
    const next = (await db.query<Fx>(`SELECT id, edition_id, round, slot, attempt, world_day::text "day", stage FROM calendar.fixture WHERE universe_id = $1 AND NOT (id = ANY($2)) ORDER BY world_day, id`, [universe, [...done]])).rows;
    if (!next.length || next[0]!.day > stop) return;
    const today = next.filter((f) => f.day === next[0]!.day);
    await walkTo(db, universe, today[0]!.day);
    await inTx(db, async (tx) => {
      for (const f of today) await publish(tx, {
        type: 'matches.match_completed', version: 1, source: 'test', dedupeKey: `match-completed:${f.id}`,
        data: { matchId: f.id, fixtureId: f.id, hash: '0', score: [Number(hash64(5n, f.round, f.slot, f.attempt) % 3n), Number(hash64(6n, f.round, f.slot, f.attempt) % 3n)] },
      });
    });
    await runConsumers(db);
    today.forEach((f) => done.add(f.id));
  }
}
const places = (ids: readonly string[], country = 'BRA', region?: string): Place[] => ids.map((teamId) => ({ teamId, country, ...(region ? { region } : {}) }));

test('Série B inteira no banco: liga, playoff de acesso, calendário e vagas', async (t) => {
  const db = await freshDb(t), w = await world(db, 20), e = await open(db, w, regulations.SERIE_B, { clubes: places(w.teams) });
  assert.equal((await db.query('SELECT 1 FROM calendar.fixture')).rowCount, 380, 'o playoff só é marcado quando a liga acaba');
  await playAll(db, w.universe);
  const p = await inTx(db, (tx) => stagedProgress(tx, e)), row = (await db.query('SELECT state, champion_team_id c FROM competitions.edition WHERE id = $1', [e])).rows[0];
  assert.deepEqual([row.state, row.c], ['finished', p.championTeamId]);
  const awards = (await db.query<{ award: string; team_id: string }>('SELECT award, team_id FROM competitions.award ORDER BY award, place')).rows;
  assert.deepEqual(awards.filter((a) => a.award === 'promoted').map((a) => a.team_id), p.awards['promoted']);
  assert.deepEqual([4, 4], ['promoted', 'relegated'].map((k) => p.awards[k]!.length));
  const ties = (await db.query('SELECT decided_by d, winner_team_id w FROM competitions.tie')).rows;
  assert.ok(ties.length === 2 && ties.every((x) => x.w && ['aggregate', 'merit'].includes(x.d)));
  const gap = (await db.query('SELECT min(d)::int n FROM (SELECT world_day - lag(world_day) OVER (PARTITION BY team_id ORDER BY world_day) d FROM calendar.team_day) x')).rows[0].n;
  assert.ok(gap >= 3);
  // Ida antes da volta.
  assert.equal((await db.query(`SELECT 1 FROM calendar.fixture a JOIN calendar.fixture b USING (edition_id, round, slot) WHERE a.stage = 'playoff' AND a.attempt = 1 AND b.attempt = 2 AND b.world_day <= a.world_day`)).rowCount, 0);
  await assert.rejects(db.query('UPDATE competitions.award SET place = 9'), /append|change|immutable/i);
});

/** Dois torneios pequenos ligados: quem perde a primeira fase de um entra na segunda fase do outro. */
const big: Regulation = { name: 'Copa Maior', version: 1, pools: { todos: 8 }, champion: { stage: 'final', take: 'winners' }, awards: { caidos: [{ stage: 'quartas', take: 'losers' }] },
  stages: [{ key: 'quartas', kind: 'knockout', from: [{ pool: 'todos' }], legs: 2, tie: ['penalties'], pairing: 'seeded', host: 'merit' },
    { key: 'semi', kind: 'knockout', from: [{ stage: 'quartas', take: 'winners' }], legs: 2, tie: ['penalties'], pairing: 'bracket', host: 'merit' },
    { key: 'final', kind: 'knockout', from: [{ stage: 'semi', take: 'winners' }], legs: 1, tie: ['penalties'], pairing: 'bracket', host: 'merit' }] };
const small: Regulation = { name: 'Copa Menor', version: 1, pools: { grupos: 8, vindos: 4 }, champion: { stage: 'final', take: 'winners' },
  stages: [{ key: 'grupos', kind: 'groups', from: [{ pool: 'grupos' }], groups: 4, legs: 1, table: { pointsWin: 3, pointsDraw: 1, tiebreakers: ['goal_difference'] } },
    { key: 'playoff', kind: 'knockout', from: [{ stage: 'grupos', from: 1, to: 1 }, { pool: 'vindos' }], legs: 2, tie: ['penalties'], pairing: 'seeded', host: 'merit' },
    { key: 'semi', kind: 'knockout', from: [{ stage: 'playoff', take: 'winners' }], legs: 1, tie: ['penalties'], pairing: 'bracket', host: 'merit' },
    { key: 'final', kind: 'knockout', from: [{ stage: 'semi', take: 'winners' }], legs: 1, tie: ['penalties'], pairing: 'bracket', host: 'merit' }] };

test('vaga passa de um torneio ao outro, com os dois calendários em dia', async (t) => {
  const db = await freshDb(t), w = await world(db, 16);
  const [a, b] = [await open(db, w, big, { todos: places(w.teams.slice(0, 8), 'ARG') }, 20), await open(db, w, small, { grupos: places(w.teams.slice(8)) })];
  await assert.rejects(inTx(db, (tx) => linkAward(tx, a, 'caidos', b, 'grupos')), bad('award'));
  await inTx(db, (tx) => linkAward(tx, a, 'caidos', b, 'vindos'));
  await playAll(db, w.universe);
  const lost = (await db.query<{ t: string }>('SELECT team_id t FROM competitions.award ORDER BY place')).rows.map((r) => r.t);
  const entered = (await db.query<{ t: string; country: string; seed: number }>(`SELECT team_id t, country, seed FROM competitions.entry WHERE pool = 'vindos' ORDER BY seed`)).rows;
  assert.deepEqual(entered.map((x) => x.t), lost);
  assert.deepEqual(entered.map((x) => [x.country, x.seed]), [9, 10, 11, 12].map((n) => ['ARG', n]));
  assert.deepEqual((await db.query('SELECT state FROM competitions.edition')).rows.map((r) => r.state), ['finished', 'finished']);
  await assert.rejects(db.query(`INSERT INTO competitions.entry (edition_id, universe_id, category, team_id, seed, pool, country) VALUES ($1,$2,'men_first',$3,99,'vindos','ARG')`, [b, w.universe, w.teams[0]]), /closed/);
});

test('inscrição e calendário que não cabem no regulamento são recusados', async (t) => {
  const db = await freshDb(t), w = await world(db, 16), competitionId = await w.competition('x');
  await inTx(db, async (tx) => {
    const regulationId = await createRegulation(tx, small);
    assert.equal(await createRegulation(tx, small), regulationId);
    // Regra corrigida sem mudar a versão: entra como a versão seguinte, e a antiga fica como estava.
    const fixed = { ...small, pools: { grupos: 8, vindos: 4 }, stages: small.stages.map((s) => (s.key === 'playoff' ? { ...s, legs: 1 as const } : s)) }, fixedId = await createRegulation(tx, fixed);
    assert.equal(await createRegulation(tx, fixed), fixedId);
    assert.deepEqual((await tx.query<{ id: string; version: number }>('SELECT id, version FROM competitions.regulation WHERE name = $1 ORDER BY version', [small.name])).rows,
      [{ id: regulationId, version: small.version }, { id: fixedId, version: small.version + 1 }]);
    const n = { competitionId, season: '2027', ruleSetId: w.ruleSetId, regulationId, drawSeed: 1n };
    await tx.query('SAVEPOINT s');
    await assert.rejects(createStagedEdition(tx, { ...n, pools: { grupos: places(w.teams.slice(0, 7)) } }), bad('pools.grupos'));
    await tx.query('ROLLBACK TO s');
    const { editionId } = await createStagedEdition(tx, { ...n, pools: { grupos: places(w.teams.slice(0, 8)) } });
    const good = calendarOf(small), { semi: _, ...missing } = good.stages;
    for (const stages of [missing, { ...good.stages, playoff: [good.stages['playoff']![1]!, good.stages['playoff']![0]!] }, { ...good.stages, final: [day(300)] }]) {
      await tx.query('SAVEPOINT s');
      await assert.rejects(scheduleEdition(tx, editionId, { ...good, stages }), bad('stages'));
      await tx.query('ROLLBACK TO s');
    }
    await tx.query('SAVEPOINT s');
    await assert.rejects(tx.query(`INSERT INTO competitions.entry (edition_id, universe_id, category, team_id, seed, pool, country) VALUES ($1,$2,'men_first',$3,99,'grupos','BRA')`, [editionId, w.universe, w.teams[9]]), /no place left/);
    await tx.query('ROLLBACK TO s');
    assert.equal((await scheduleEdition(tx, editionId, good)).scheduled, 4);
  });
});

test('leitura pública dos grupos e da chave, e o torneio pela metade continua igual em outro banco', async (t) => {
  const db = await freshDb(t), other = await freshDb(t), w = await world(db, 16), dir = await mkdtemp(join(tmpdir(), 'wfe-staged-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  // Ids diferentes no destino: a história não pode depender deles.
  await world(other, 5);
  const [a, b] = [await open(db, w, big, { todos: places(w.teams.slice(0, 8), 'ARG') }, 20), await open(db, w, small, { grupos: places(w.teams.slice(8), 'BRA', 'SP') })];
  await inTx(db, (tx) => linkAward(tx, a, 'caidos', b, 'vindos'));
  await playAll(db, w.universe, day(10));
  const user = await id(db, `INSERT INTO identity.app_user (handle) VALUES ('torcedor') RETURNING id`);
  const seen = Standings.parse(await editionStandings(db, user, b));
  assert.deepEqual([seen.table, seen.waitingFor, seen.stages!.length, seen.stages![0]!.groups.length], [null, 'playoff', 1, 4]);
  assert.ok(seen.stages![0]!.groups.every((g) => g.length === 2 && g[0]!.position === 1));

  await exportUniverse(db, w.universe, dir);
  const { universeId } = await importUniverse(other, dir);
  await playAll(db, w.universe); await playAll(other, universeId);
  const story = async (x: Db, u: string) => (await x.query(`SELECT c.name, h.name home, v.name away, r.round, r.slot, r.attempt, r.home_score, r.away_score, r.home_penalties, k.name champion
    FROM competitions.result r JOIN competitions.edition e ON e.id = r.edition_id JOIN competitions.competition c ON c.id = e.competition_id JOIN clubs.team ht ON ht.id = r.home_team_id JOIN clubs.club h ON h.id = ht.club_id
    JOIN clubs.team vt ON vt.id = r.away_team_id JOIN clubs.club v ON v.id = vt.club_id JOIN clubs.team kt ON kt.id = e.champion_team_id JOIN clubs.club k ON k.id = kt.club_id
    WHERE e.universe_id = $1 ORDER BY c.name, r.round, r.slot, r.attempt`, [u])).rows;
  const told = await story(db, w.universe);
  assert.ok(told.length > 20 && told.some((r) => r.home_penalties !== null));
  assert.deepEqual(await story(other, universeId), told);
  const end = Standings.parse(await editionStandings(db, user, b));
  assert.equal(end.edition.state, 'finished');
  assert.equal(end.bracket!.at(-1)!.winnerTeamId, end.edition.championTeamId);
  assert.ok(end.bracket!.filter((x) => x.round === 2).every((x) => x.games.length === 2));
});
