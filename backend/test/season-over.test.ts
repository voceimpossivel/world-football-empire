import assert from 'node:assert/strict';
import { test } from 'node:test';
import { smallUniverse } from '../src/app/universe/generate.ts';
import { foundUniverse } from '../src/app/world/found.ts';
import { pressDay } from '../src/app/world/press.ts';
import { newsOf, render } from '../src/modules/press/contract.ts';
import { inTx } from '../src/platform/db.ts';
import { freshDb } from './support.ts';

test('clube de pessoa é avisado uma vez, no dia em que acaba a fase do último jogo marcado', async (t) => {
  const db = await freshDb(t), u: any = await foundUniverse(db, smallUniverse, 3, { name: 'Fim' }), universeId: string = u.universeId ?? u.id;
  // O clube cujo último jogo marcado é o último da própria fase.
  const { rows: [club] } = await db.query<{ id: string; early: string; due: string }>(
    `SELECT k.id, (x.world_day - 1)::text early, x.world_day::text due FROM clubs.club k JOIN clubs.team t ON t.club_id = k.id AND t.category = 'men_first'
     JOIN LATERAL (SELECT f.edition_id, f.stage, f.world_day FROM calendar.team_day d JOIN calendar.fixture f ON f.id = d.fixture_id WHERE d.team_id = t.id ORDER BY d.world_day DESC LIMIT 1) x ON true
     WHERE k.universe_id = $1 AND x.world_day = (SELECT max(world_day) FROM calendar.fixture f WHERE f.edition_id = x.edition_id AND f.stage IS NOT DISTINCT FROM x.stage) ORDER BY k.id LIMIT 1`, [universeId]);
  const notices = async (day: string) => {
    await inTx(db, (tx) => pressDay(tx, { id: universeId, day } as any));
    return (await newsOf(db, { clubId: club!.id }, { minImportance: 1, limit: 50 } as any)).filter((n) => n.code.startsWith('season_over'));
  };
  assert.equal((await notices(club!.due)).length, 0, 'clube sem dono não é avisado');
  await db.query(`UPDATE clubs.club SET control = 'human' WHERE id = $1`, [club!.id]);
  assert.equal((await notices(club!.early)).length, 0);
  const [n, ...more] = await notices(club!.due);
  assert.deepEqual([more.length, n!.params['next']], [0, String(Number(club!.due.slice(0, 4)) + 1)]);
  assert.equal((await notices(club!.due)).length, 1);
  t.diagnostic(`${render('pt-BR', n!.code as any, n!.params as any).headline} | ${render('pt-BR', n!.code as any, n!.params as any).body}`);
});
