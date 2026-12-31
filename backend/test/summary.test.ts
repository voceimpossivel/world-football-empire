import test from 'node:test';
import assert from 'node:assert/strict';
import { foundUniverse } from '../src/app/world/found.ts';
import { advanceDay } from '../src/app/world/clock.ts';
import { verifyReplay } from '../src/modules/matches/contract.ts';
import { freshDb } from './support.ts';
import { smallUniverse } from '../src/app/universe/generate.ts';

test('partida resumida: só no mundo que a liga, nunca no jogo de clube com gente, e refaz igual', async (t) => {
  const db = await freshDb(t), u = await foundUniverse(db, smallUniverse, 3);
  await db.query('UPDATE world.universe SET summary_matches = true WHERE id = $1', [u.universeId]);
  const human = (await db.query<{ id: string }>('SELECT id FROM clubs.club WHERE universe_id = $1 ORDER BY name LIMIT 1', [u.universeId])).rows[0]!.id;
  await db.query(`UPDATE clubs.club SET control = 'human' WHERE id = $1`, [human]);
  const played = async (): Promise<{ id: string; version: string; human: boolean }[]> => (await db.query<{ id: string; version: string; human: boolean }>(
    `SELECT m.id, m.engine_version version, $2 IN (h.club_id, a.club_id) human FROM matches.match m JOIN calendar.fixture f ON f.id = m.fixture_id
       JOIN clubs.team h ON h.id = f.home_team_id JOIN clubs.team a ON a.id = f.away_team_id WHERE f.universe_id = $1 AND m.status = 'completed'`, [u.universeId, human])).rows;
  let matches = await played();
  for (let d = 0; d < 60 && !(matches.some((m) => m.human) && matches.some((m) => !m.human)); d++) { await advanceDay(db, u.universeId); matches = await played(); }
  assert.ok(matches.some((m) => m.human) && matches.some((m) => !m.human), 'faltaram os dois tipos de jogo');
  for (const m of matches) assert.equal(m.version.startsWith('summary-'), !m.human);
  assert.ok((await verifyReplay(db, matches.find((m) => !m.human)!.id)).ok);
});
