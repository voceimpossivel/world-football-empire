import test from 'node:test';
import assert from 'node:assert/strict';
import { spotOf, WATCH, watchBand } from '../src/modules/academy/watch.ts';
import { smallUniverse } from '../src/app/universe/generate.ts';
import { foundUniverse } from '../src/app/world/found.ts';
import { start } from './api-support.ts';

test('a faixa estreita a cada período até 10 pontos, cada uma cabe na anterior e o piso fica logo abaixo do que o uso normal alcança', () => {
  for (let i = 0; i < 2000; i++) {
    const target = 30 + (i % 61) + (i % 7) / 10, spot = spotOf('7', 'clube', `g${i}`);
    let last = watchBand(target, 0, spot);
    for (let n = 1; n <= WATCH.periods; n++) {
      const b = watchBand(target, n, spot);
      assert.ok(b.low >= last.low && b.high <= last.high, `${target} ${n} ${JSON.stringify([last, b])}`);
      last = b;
    }
    assert.ok(last.high - last.low <= WATCH.narrowest && last.low <= target - 2.5 && last.low >= target - 5.5 && last.high >= Math.min(99, target + 4), JSON.stringify([target, last]));
  }
});

test('observar custa, só estreita quando o período acaba, e a ficha mostra a faixa', async (t) => {
  const x = await start(t), { db } = x, { universeId: u } = await foundUniverse(db, { ...smallUniverse, countries: 1, confederations: 1, clubsPerDivision: 4 }, 7);
  const club = (await db.query<{ id: string }>('SELECT id FROM clubs.club WHERE universe_id = $1 ORDER BY reputation DESC, id LIMIT 1', [u])).rows[0]!.id;
  const token = await x.login('dono');
  assert.equal((await x.call('POST', `/v1/clubs/${club}/claim`, { token })).status, 200);
  const kid = (await db.query<{ id: string }>(`SELECT p.id FROM academy.squad_member s JOIN clubs.team t ON t.id = s.team_id JOIN players.player p ON p.id = s.player_id
    WHERE t.club_id = $1 AND t.category = 'men_u17' AND upper_inf(s.period) ORDER BY p.id LIMIT 1`, [club])).rows[0]!.id;
  const get = async () => (await x.call('GET', `/v1/players/${kid}`, { token })).body['watch'];
  const before = await get();
  assert.deepEqual([before.low, before.high, before.daysWatched, before.blocked, before.costCents], [null, null, 0, null, String(WATCH.ownCents)]);
  const buy = (costCents: string) => x.call('POST', `/v1/clubs/${club}/players/${kid}/watch`, { token, body: { costCents } });
  assert.equal((await buy('1')).status, 409);
  const ok = await buy(before.costCents);
  assert.deepEqual([ok.status, ok.body['replayed'], ok.body['paidCents']], [200, false, before.costCents]);
  assert.equal((await buy(before.costCents)).body['replayed'], true);
  assert.equal((await get()).low, null);
  await db.query(`UPDATE academy.potential_watch SET started_on = started_on - 91, ends_on = ends_on - 91`);
  const seen = await get();
  assert.ok(seen.low !== null && seen.high - seen.low <= 25 && seen.low >= seen.initialLow && seen.high <= seen.initialHigh, JSON.stringify(seen));
});
