import test from 'node:test';
import assert from 'node:assert/strict';
import { smallUniverse } from '../src/app/universe/generate.ts';
import { clubContracts, listPlayer } from '../src/app/contracts.ts';
import { foundUniverse } from '../src/app/world/found.ts';
import { advanceDay } from '../src/app/world/clock.ts';
import { AppError } from '../src/platform/errors.ts';
import { start } from './api-support.ts';

const CONFIG = { ...smallUniverse, clubsPerDivision: 6, squads: { men_first: 24, men_u20: 20, men_u17: 20 } };

test('quem está à venda recebe proposta dos clubes da IA, e só o dono do atleta o põe à venda', async (t) => {
  const x = await start(t), { db } = x, { universeId: u } = await foundUniverse(db, CONFIG, 7);
  const [club, other] = (await db.query<{ id: string }>('SELECT id FROM clubs.club WHERE universe_id = $1 ORDER BY reputation DESC, id LIMIT 2', [u])).rows.map((r) => r.id) as [string, string];
  const token = await x.login('treinador'), who = (await x.call('GET', '/v1/me', { token })).body['id'] as string;
  assert.equal((await x.call('POST', `/v1/clubs/${club}/claim`, { token })).status, 200);
  const squad = async (of: string) => (await db.query<{ id: string }>(`SELECT player_id id FROM contracts.contract WHERE club_id = $1 AND period @> (SELECT current_day FROM world.universe WHERE id = $2) ORDER BY wage_cents_month, player_id`, [of, u])).rows.map((r) => r.id);
  const men = (await clubContracts(db, who, club)).contracts.filter((c) => c.category === 'men_first' && c.player.age >= 20);
  assert.ok(men.every((c) => !c.listed));
  const sale = [...men].sort((a, b) => Number(BigInt(a.wageCentsMonth) - BigInt(b.wageCentsMonth))).slice(0, 4).map((c) => c.player.id);
  await assert.rejects(listPlayer(db, who, club, { playerId: (await squad(other))[0]!, listed: true }), AppError);
  for (const playerId of sale) await listPlayer(db, who, club, { playerId, listed: true });
  await listPlayer(db, who, club, { playerId: sale[3]!, listed: false });
  assert.deepEqual((await clubContracts(db, who, club)).contracts.filter((c) => c.listed).map((c) => c.player.id).sort(), sale.slice(0, 3).sort());
  // O dia em que foi posto à venda; quem saiu da lista não tem dia.
  const rows = (await clubContracts(db, who, club)).contracts;
  assert.ok(rows.every((c) => c.listed ? /^\d{4}-\d{2}-\d{2}$/.test(c.listedOn!) : c.listedOn === null));
  const offers = async () => (await db.query<{ p: string }>('SELECT player_id p FROM transfers.negotiation WHERE seller_club_id = $1', [club])).rows.map((r) => r.p);
  for (let i = 0; i < 40; i++) await advanceDay(db, u);
  const got = await offers();
  assert.ok(got.filter((p) => sale.slice(0, 3).includes(p)).length >= 2, `propostas por quem está à venda: ${got.length}`);
});
