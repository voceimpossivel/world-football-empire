import test from 'node:test';
import assert from 'node:assert/strict';
import { attributeHistory } from '../src/modules/players/contract.ts';
import { rating } from '../src/modules/academy/growth.ts';
import { smallUniverse } from '../src/app/universe/generate.ts';
import { foundUniverse } from '../src/app/world/found.ts';
import { start } from './api-support.ts';

// Rota de verdade: observar um atleta de outro clube, avançar um período e ler a ficha.
test('observação: a faixa de nível contém o valor real, estreita e nunca mostra o número exato nem o teto', async (t) => {
  const x = await start(t), { db } = x, { universeId: u } = await foundUniverse(db, { ...smallUniverse, countries: 1, confederations: 1, clubsPerDivision: 4 }, 11);
  const clubs = (await db.query<{ id: string }>('SELECT id FROM clubs.club WHERE universe_id = $1 ORDER BY reputation DESC, id', [u])).rows.map((r) => r.id);
  const club = clubs[0]!;
  const token = await x.login('observador');
  assert.equal((await x.call('POST', `/v1/clubs/${club}/claim`, { token })).status, 200);
  const kid = (await db.query<{ id: string; gk: boolean }>(`SELECT p.id, p.position = 'GK' gk FROM academy.squad_member s JOIN clubs.team t ON t.id = s.team_id JOIN players.player p ON p.id = s.player_id
    WHERE t.club_id <> $1 AND t.category = 'men_u17' AND upper_inf(s.period) ORDER BY p.id LIMIT 1`, [club])).rows[0]!;
  const day = (await db.query<{ d: string }>('SELECT current_day::text d FROM world.universe WHERE id = $1', [u])).rows[0]!.d;
  const real = rating((await attributeHistory(db, kid.id, day, 1))[0]!, kid.gk);
  const get = async () => (await x.call('GET', `/v1/players/${kid.id}`, { token })).body;
  const before = await get();
  assert.equal(before.growth.pace, 'unknown');
  assert.equal(before.watch.observedLevel, null);
  const buy = await x.call('POST', `/v1/clubs/${club}/players/${kid.id}/watch`, { token, body: { costCents: before.watch.costCents } });
  assert.equal(buy.status, 200);
  await db.query('UPDATE academy.potential_watch SET started_on = started_on - 91, ends_on = ends_on - 91');
  const one = await get();
  const [lo, hi] = [one.watch.observedLevel.low, one.watch.observedLevel.high];
  assert.ok(lo <= real && real <= hi, `faixa ${lo}-${hi} sem o nível real ${real}`);
  assert.ok(hi - lo < 30 && hi - lo >= 1, 'a faixa é estreita e não é um ponto');
  assert.deepEqual(Object.keys(one.watch.observedLevel).sort(), ['high', 'low']);
  assert.equal(one.attributeHistory, null, 'o histórico exato não sai para quem observa de fora');
  assert.equal(one.watch.clubId, club);
  assert.ok(!JSON.stringify(one).includes(`"ceiling"`), 'o teto oculto não sai');
  assert.notEqual(one.growth.pace, 'unknown');
  await db.query('UPDATE academy.potential_watch SET started_on = started_on - 91, ends_on = ends_on - 91');
  const two = await get();
  assert.ok(two.watch.observedLevel.high - two.watch.observedLevel.low <= hi - lo, 'estreita com o segundo período');
  assert.ok(two.watch.observedLevel.low <= real && real <= two.watch.observedLevel.high);
});
