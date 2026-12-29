import test from 'node:test';
import assert from 'node:assert/strict';
import { completeMatch, verifyReplay } from '../src/modules/matches/contract.ts';
import { freshDb, seed } from './support.ts';

const real = process.env['WFE_MATCH_RUNNER'];
const score = async (db: Awaited<ReturnType<typeof freshDb>>) => (await db.query('SELECT home_score h, away_score a FROM matches.match')).rows[0];

test('placar vem do motor, é gravado e publicado; sem gols no motor, fica nulo', async (t) => {
  t.after(() => { process.env['WFE_MATCH_RUNNER'] = real; });
  process.env['WFE_MATCH_RUNNER'] = new URL('./fake-engine.mjs', import.meta.url).pathname;
  const db = await freshDb(t), s = await seed(db);
  await assert.rejects(db.query('UPDATE matches.match SET home_score = 1, away_score = 0'), /score_after_end/);
  await completeMatch(db, s.match);
  const r = await score(db);
  const goals = (await db.query<{ side: number }>(`SELECT side FROM matches.match_event WHERE type = 'goal'`)).rows;
  assert.deepEqual([r.h, r.a], [goals.filter((g) => g.side === 0).length, goals.filter((g) => g.side === 1).length]);
  const e = (await db.query(`SELECT data FROM platform.event WHERE type = 'matches.match_completed'`)).rows[0].data;
  assert.deepEqual([e.score, e.fixtureId], [[r.h, r.a], s.fixture]);
  assert.equal((await verifyReplay(db, s.match)).ok, true);
});
