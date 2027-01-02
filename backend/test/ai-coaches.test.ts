import test from 'node:test';
import assert from 'node:assert/strict';
import { smallUniverse } from '../src/app/universe/generate.ts';
import { foundUniverse } from '../src/app/world/found.ts';
import { replaceCoach, replacementCoach } from '../src/app/ai-coaches.ts';
import { inTx } from '../src/platform/db.ts';
import { freshDb } from './support.ts';

test('treinador da IA demitido: sai um inventado no mesmo registro, e o sorteio é o mesmo para a mesma semente', async (t) => {
  const db = await freshDb(t), { universeId: u } = await foundUniverse(db, { ...smallUniverse, clubsPerDivision: 8 }, 31);
  const seed = (await db.query<{ seed: string }>('SELECT seed::text FROM world.universe WHERE id = $1', [u])).rows[0]!.seed;
  const club = (await db.query<{ id: string; name: string; country_id: string; reputation: number }>(
    `SELECT c.id::text, c.name, c.country_id::text, c.reputation FROM clubs.club c WHERE c.universe_id = $1 AND c.control = 'ai' ORDER BY c.id LIMIT 1`, [u])).rows[0]!;
  const before = (await db.query<{ id: string; name: string }>('SELECT id::text, name FROM staff.coach WHERE club_id = $1', [club.id])).rows[0]!;
  const fresh = { id: club.id, name: club.name, countryId: club.country_id, reputation: club.reputation };
  const a = await inTx(db, (tx) => replacementCoach(tx, u, seed, fresh, '2027-07-31'));
  const b = await inTx(db, (tx) => replacementCoach(tx, u, seed, fresh, '2027-07-31'));
  assert.deepEqual(a, b, 'mesma semente, mesmo sorteio');
  const name = await inTx(db, (tx) => replaceCoach(tx, u, seed, fresh, '2027-07-31'));
  const after = (await db.query<{ id: string; name: string; content_origin: string }>('SELECT id::text, name, content_origin FROM staff.coach WHERE club_id = $1', [club.id])).rows[0]!;
  assert.equal(after.id, before.id, 'mesmo registro: o histórico de planos continua apontando para ele');
  assert.equal(after.name, name);
  assert.equal(after.content_origin, 'procedural', 'treinador inventado');
});
