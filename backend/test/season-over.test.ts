import assert from 'node:assert/strict';
import { test } from 'node:test';
import { smallUniverse } from '../src/app/universe/generate.ts';
import { foundUniverse } from '../src/app/world/found.ts';
import { pressDay } from '../src/app/world/press.ts';
import { newsOf } from '../src/modules/press/contract.ts';
import { inTx } from '../src/platform/db.ts';
import { freshDb } from './support.ts';

test('clube de pessoa é avisado uma vez, sete dias depois do último jogo marcado', async (t) => {
  const db = await freshDb(t), u: any = await foundUniverse(db, smallUniverse, 3, { name: 'Fim' }), universeId: string = u.universeId ?? u.id;
  const { rows: [club] } = await db.query<{ id: string; last: string; early: string; due: string }>(
    `SELECT k.id, max(d.world_day)::text last, (max(d.world_day) + 6)::text early, (max(d.world_day) + 7)::text due FROM clubs.club k JOIN clubs.team t ON t.club_id = k.id AND t.category = 'men_first'
     JOIN calendar.team_day d ON d.team_id = t.id WHERE k.universe_id = $1 GROUP BY k.id ORDER BY k.id LIMIT 1`, [universeId]);
  const notices = async (day: string) => {
    await inTx(db, (tx) => pressDay(tx, { id: universeId, day } as any));
    return (await newsOf(db, { clubId: club!.id }, { minImportance: 1, limit: 50 } as any)).filter((n) => n.code === 'season_over').length;
  };
  assert.equal(await notices(club!.due), 0, 'clube sem dono não é avisado');
  await db.query(`UPDATE clubs.club SET control = 'human' WHERE id = $1`, [club!.id]);
  assert.equal(await notices(club!.early), 0);
  assert.equal(await notices(club!.due), 1);
  assert.equal(await notices(club!.due), 1);
});
