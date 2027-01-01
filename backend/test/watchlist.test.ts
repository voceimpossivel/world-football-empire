import test from 'node:test';
import assert from 'node:assert/strict';
import { smallUniverse } from '../src/app/universe/generate.ts';
import { foundUniverse } from '../src/app/world/found.ts';
import { watchDay } from '../src/app/watchlist.ts';
import { recordListing } from '../src/modules/transfers/contract.ts';
import { inTx } from '../src/platform/db.ts';
import { start } from './api-support.ts';

const CONFIG = { ...smallUniverse, clubsPerDivision: 4, squads: { men_first: 24, men_u20: 20, men_u17: 20 } };

test('observados: acompanha, avisa o que mudou uma vez só, e só quem manda no clube vê', async (t) => {
  const x = await start(t), { db } = x, { universeId: u } = await foundUniverse(db, CONFIG, 7);
  const token = await x.login('dono'), other = await x.login('outro');
  const [mine, theirs] = (await db.query<{ id: string }>('SELECT id FROM clubs.club ORDER BY reputation DESC, id LIMIT 2')).rows.map((r) => r.id) as [string, string];
  assert.equal((await x.call('POST', `/v1/clubs/${mine}/claim`, { token })).status, 200);
  const squad = async (club: string) => (await db.query<{ id: string }>(`SELECT c.player_id id FROM contracts.contract c WHERE c.club_id = $1 AND c.period @> '2027-01-10'::date ORDER BY c.player_id`, [club])).rows.map((r) => r.id);
  const [p] = await squad(theirs), [own] = await squad(mine), url = `/v1/clubs/${mine}/watchlist`;
  assert.equal((await x.call('POST', url, { token, body: { playerId: own } })).status, 409, 'o próprio atleta não se observa');
  assert.equal((await x.call('GET', url, { token: other })).status, 403);
  const added = await x.call('POST', url, { token, body: { playerId: p } });
  assert.equal(added.status, 200, JSON.stringify(added.body));
  const item = (added.body as any).items[0];
  assert.deepEqual([item.player.id, item.club.clubId, item.listed, item.changes], [p, theirs, false, []]);
  assert.match(item.player.birthDate, /^\d{4}-\d{2}-\d{2}$/);
  await inTx(db, (tx) => recordListing(tx, { universeId: u, clubId: theirs, playerId: p!, on: '2027-01-10', listed: true }));
  assert.equal(await inTx(db, (tx) => watchDay(tx, u, '2027-01-10')), 1);
  assert.equal(await inTx(db, (tx) => watchDay(tx, u, '2027-01-11')), 0, 'não repete');
  assert.deepEqual(((await x.call('GET', url, { token })).body as any).items[0].changes, [{ day: '2027-01-10', kind: 'listed' }]);
  assert.deepEqual(((await x.call('DELETE', `${url}/${p}`, { token })).body as any).items, []);
  assert.equal((await db.query('SELECT 1 FROM transfers.watch_change')).rowCount, 0);
});
