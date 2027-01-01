import test from 'node:test';
import assert from 'node:assert/strict';
import { spotOf, WATCH, watchBand, watchCost } from '../src/modules/academy/watch.ts';
import { smallUniverse } from '../src/app/universe/generate.ts';
import { foundUniverse } from '../src/app/world/found.ts';
import { start } from './api-support.ts';

test('a faixa estreita até 10 pontos, cada uma cabe na anterior, o teto fica dentro e o prodígio custa mais', () => {
  for (let i = 0; i < 2000; i++) {
    const ceiling = 30 + (i % 61) + (i % 7) / 10, spot = spotOf('7', 'clube', `g${i}`), level = i % 2 ? ceiling - 30 : ceiling - 4;
    let last = watchBand(ceiling, 0, spot);
    for (let n = 1; n <= WATCH.periods; n++) {
      const b = watchBand(ceiling, n, spot), up = watchBand(ceiling, n, spot, level);
      assert.ok(b.high - b.low <= Math.round(20 - 10 * (n - 1) / 11) && b.high - b.low >= 10 && up.high - up.low <= Math.round(20 - 10 * (n - 1) / 11), `${n} ${b.high - b.low}`);
      assert.ok(b.low >= last.low && b.high <= last.high && b.high >= Math.min(99, ceiling + 1) && up.high >= b.high, `${ceiling} ${n} ${JSON.stringify([last, b, up])}`);
      last = b;
    }
  }
  assert.ok(watchCost(true, 60, 15) > watchCost(true, 40, 15) && watchCost(false, 40, 15) > watchCost(true, 40, 15));
  assert.equal(watchCost(true, 99, 14), BigInt(4 * WATCH.ownCents));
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
  assert.deepEqual([before.low, before.high, before.daysWatched, before.blocked, before.costCents], [null, null, 0, null, before.costCents]);
  assert.ok(Number(before.costCents) >= WATCH.ownCents / 12 - 100);
  const buy = (costCents: string) => x.call('POST', `/v1/clubs/${club}/players/${kid}/watch`, { token, body: { costCents } });
  assert.equal((await buy('1')).status, 409);
  const ok = await buy(before.costCents);
  assert.deepEqual([ok.status, ok.body['replayed'], ok.body['paidCents']], [200, false, before.costCents]);
  assert.equal((await buy(before.costCents)).body['replayed'], true);
  assert.equal((await get()).low, null);
  await db.query(`UPDATE academy.potential_watch SET started_on = started_on - 14, ends_on = ends_on - 14`);
  const seen = await get();
  assert.deepEqual([seen.high - seen.low, seen.initialHigh - seen.initialLow, seen.narrowsBy, seen.periodsToNarrowest], [20, 30, 1, 11], JSON.stringify(seen));
  await db.query(`INSERT INTO academy.potential_watch SELECT universe_id, club_id, player_id, started_on - 30 * n, ends_on - 30 * n, cost_cents FROM academy.potential_watch, generate_series(1, 11) n`);
  const full = await get();
  assert.deepEqual([full.high - full.low, full.narrowsBy, full.periodsToNarrowest, full.blocked], [10, 0, 0, 'narrowest'], JSON.stringify(full));
});
