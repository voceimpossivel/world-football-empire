import test from 'node:test';
import assert from 'node:assert/strict';
import { WATCH } from '../src/modules/academy/watch.ts';
import { smallUniverse } from '../src/app/universe/generate.ts';
import { foundUniverse } from '../src/app/world/found.ts';
import { renewWatches } from '../src/app/watch.ts';
import { inTx } from '../src/platform/db.ts';
import { start } from './api-support.ts';

test('a observação segue sozinha até parar; parar ou esgotar os períodos encerra a cobrança', async (t) => {
  const x = await start(t), { db } = x, { universeId: u } = await foundUniverse(db, { ...smallUniverse, countries: 1, confederations: 1, clubsPerDivision: 4 }, 7);
  const club = (await db.query<{ id: string }>('SELECT id FROM clubs.club WHERE universe_id = $1 ORDER BY reputation DESC, id LIMIT 1', [u])).rows[0]!.id;
  const token = await x.login('dono');
  assert.equal((await x.call('POST', `/v1/clubs/${club}/claim`, { token })).status, 200);
  const kid = (await db.query<{ id: string }>(`SELECT p.id FROM academy.squad_member s JOIN clubs.team t ON t.id = s.team_id JOIN players.player p ON p.id = s.player_id
    WHERE t.club_id = $1 AND t.category = 'men_u17' AND upper_inf(s.period) ORDER BY p.id LIMIT 1`, [club])).rows[0]!.id;
  const get = async () => (await x.call('GET', `/v1/players/${kid}`, { token })).body['watch'];
  const periods = async () => Number((await db.query<{ n: string }>('SELECT count(*)::text n FROM academy.potential_watch WHERE club_id = $1 AND player_id = $2', [club, kid])).rows[0]!.n);
  const standing = async () => (await db.query<{ active: boolean }>('SELECT active FROM academy.potential_watch_standing WHERE club_id = $1 AND player_id = $2', [club, kid])).rows[0]?.active ?? null;
  // O dia do jogo é 10/01/2027. Para testar a virada, o período atual é trazido para acabar nesse dia e renova-se nele (o caixa existe nesse dia).
  const rewindAndRenew = async () => {
    const n = await periods();
    await db.query(`UPDATE academy.potential_watch SET started_on = DATE '2026-06-01' + $3::int, ends_on = DATE '2027-01-10'
      WHERE club_id = $1 AND player_id = $2 AND started_on = (SELECT max(started_on) FROM academy.potential_watch WHERE club_id = $1 AND player_id = $2 AND ends_on = (SELECT max(ends_on) FROM academy.potential_watch WHERE club_id = $1 AND player_id = $2))`, [club, kid, n]);
    await inTx(db, (tx) => renewWatches(tx, u, '2027-01-10'));
  };

  const before = await get();
  const ok = await x.call('POST', `/v1/clubs/${club}/players/${kid}/watch`, { token, body: { costCents: before.costCents } });
  assert.equal(ok.status, 200);
  assert.equal(await standing(), true, 'comprar liga a observação');
  assert.equal((await get()).watching, true);
  assert.equal(await periods(), 1);

  await rewindAndRenew();
  assert.equal(await periods(), 2, 'renova sozinho no fim do período');
  assert.equal(await standing(), true);

  const stop = await x.call('POST', `/v1/clubs/${club}/players/${kid}/watch/stop`, { token });
  assert.equal(stop.status, 200);
  assert.equal(stop.body['stopped'], true);
  assert.equal(await standing(), false);
  assert.equal((await get()).watching, false);
  await rewindAndRenew();
  assert.equal(await periods(), 2, 'parado não cobra mais');

  // Volta a ligar a observação (sem nova compra no mesmo dia) e deixa o período no mínimo: a renovação para sozinha.
  await db.query('UPDATE academy.potential_watch_standing SET active = true WHERE club_id = $1 AND player_id = $2', [club, kid]);
  await db.query(`INSERT INTO academy.potential_watch SELECT w.universe_id, w.club_id, w.player_id, DATE '2025-01-01' + 40 * n, DATE '2025-01-01' + 40 * n + 30, w.cost_cents FROM (SELECT * FROM academy.potential_watch WHERE club_id = $1 AND player_id = $2 LIMIT 1) w, generate_series(1, ${WATCH.periods - 2}) n`, [club, kid]);
  const full = await periods();
  await rewindAndRenew();
  assert.equal(await periods(), full, 'no mínimo não cobra de novo');
  assert.equal(await standing(), false, 'no mínimo encerra');
});
