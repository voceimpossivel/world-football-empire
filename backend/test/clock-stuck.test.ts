import test from 'node:test';
import assert from 'node:assert/strict';
import { smallUniverse } from '../src/app/universe/generate.ts';
import { foundUniverse } from '../src/app/world/found.ts';
import { advanceDay } from '../src/app/world/clock.ts';
import { runConsumers } from '../src/app/consumers.ts';
import type { Db } from '../src/platform/db.ts';
import { freshDb, walkTo } from './support.ts';
import { fakeEngine, today } from './world-support.ts';

const one = async <T = string>(db: Db, sql: string, args: unknown[] = []): Promise<T> => Object.values((await db.query(sql, args)).rows[0]!)[0] as T;
const TINY = { ...smallUniverse, countries: 1, confederations: 1 };
const poison = (db: Db, type: string, universe: string | null, data: object) =>
  db.query(`INSERT INTO platform.event (type, version, source, universe_id, data) VALUES ($1, 1, 'teste', $2, $3)`, [type, universe, data]);

test('jogo de uma edição que nunca foi sorteada não prende o dia', async (t) => {
  fakeEngine(t);
  const db = await freshDb(t), { universeId: u } = await foundUniverse(db, TINY, 3), day = await today(db, u);
  const edition = await one(db, `INSERT INTO competitions.edition (universe_id, competition_id, category, season, rule_set_id)
    SELECT universe_id, competition_id, category, '2026', rule_set_id FROM competitions.edition WHERE universe_id = $1 AND category = 'men_first' ORDER BY id LIMIT 1 RETURNING id`, [u]);
  const [home, away] = (await db.query<{ id: string }>(`SELECT id FROM clubs.team WHERE universe_id = $1 AND category = 'men_first' ORDER BY id LIMIT 2`, [u])).rows.map((r) => r.id);
  await db.query(`INSERT INTO competitions.entry (edition_id, universe_id, category, team_id, seed) VALUES ($1,$2,'men_first',$3,1), ($1,$2,'men_first',$4,2)`, [edition, u, home, away]);
  await db.query(`INSERT INTO calendar.fixture (universe_id, edition_id, category, phase, round, slot, attempt, home_team_id, away_team_id, world_day) VALUES ($1,$2,'men_first','league',1,1,1,$3,$4,$5)`, [u, edition, home, away, day]);
  const r = await advanceDay(db, u);
  assert.deepEqual([r.closedDay, r.played], [day, 1]);
  assert.equal(await one(db, 'SELECT count(*)::int FROM competitions.result WHERE edition_id = $1', [edition]), 0);
});

test('evento com defeito de outra fila ou de outro universo não para o mundo; o do próprio universo para e diz por quê', async (t) => {
  fakeEngine(t);
  const db = await freshDb(t), a = (await foundUniverse(db, TINY, 3)).universeId, b = (await foundUniverse(db, { ...TINY, name: 'Outro' } as typeof TINY, 4)).universeId;
  const day = await one(db, `SELECT min(world_day)::text FROM calendar.fixture WHERE universe_id = $1 AND edition_id IS NOT NULL`, [a]);
  await walkTo(db, a, day);
  await poison(db, 'identity.user_deleted', null, { userId: 'nenhum' });
  await poison(db, 'matches.match_completed', b, { fixtureId: 'nenhum', score: [1, 0] });
  const r = await advanceDay(db, a);
  assert.ok(r.played > 0);
  assert.equal(await one(db, `SELECT count(*)::int FROM competitions.result r JOIN competitions.edition e ON e.id = r.edition_id WHERE e.universe_id = $1`, [a]), r.played);
  await assert.rejects(runConsumers(db), /nenhum/, 'o defeito continua à vista');

  // No próprio universo a ordem vale: sem os resultados o dia não fecha, e o erro é o do consumidor.
  await poison(db, 'matches.match_completed', a, { fixtureId: 'quebrado', score: [1, 0] });
  const next = await one(db, `SELECT min(world_day)::text FROM calendar.fixture WHERE universe_id = $1 AND edition_id IS NOT NULL AND world_day > $2`, [a, day]);
  await walkTo(db, a, next);
  await assert.rejects(advanceDay(db, a), /quebrado/);
  assert.equal(await today(db, a), next);
});
