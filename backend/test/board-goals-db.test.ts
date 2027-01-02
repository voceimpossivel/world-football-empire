import test from 'node:test';
import assert from 'node:assert/strict';
import { smallUniverse } from '../src/app/universe/generate.ts';
import { foundUniverse } from '../src/app/world/found.ts';
import { recordBoardCheckpoint } from '../src/app/board-goals.ts';
import { inTx } from '../src/platform/db.ts';
import { freshDb } from './support.ts';

test('metas da diretoria gravam a cobrança, uma vez por checkpoint, e a confiança no fim do ano', async (t) => {
  const db = await freshDb(t), { universeId: u } = await foundUniverse(db, { ...smallUniverse, clubsPerDivision: 8 }, 21);
  const club = (await db.query<{ id: string }>(`SELECT id::text FROM clubs.club WHERE universe_id = $1 ORDER BY id LIMIT 1`, [u])).rows[0]!.id;
  const rec = (kind: 'mid' | 'end', position: number) => inTx(db, (tx) => recordBoardCheckpoint(tx, u, club, 2027, kind, 1, 8, position));
  assert.equal(await rec('mid', 2), 'ontrack');
  assert.equal(await rec('mid', 2), 'ontrack');
  assert.equal(await rec('end', 1), 'met');
  assert.equal(await rec('end', 1), 'met', 'repetir não soma de novo');
  const conf = (await db.query<{ value: number }>(`SELECT value FROM executives.board_confidence WHERE club_id = $1`, [club])).rows[0]!.value;
  assert.equal(conf, 70);
  assert.equal(await inTx(db, (tx) => recordBoardCheckpoint(tx, u, club, 2028, 'end', 1, 8, 7)), 'missed');
  const after = (await db.query<{ value: number; budget_cut: string }>(`SELECT value, budget_cut::text FROM executives.board_confidence WHERE club_id = $1`, [club])).rows[0]!;
  assert.deepEqual([after.value, Number(after.budget_cut)], [50, 0.05]);
  assert.equal((await db.query(`SELECT count(*)::int c FROM executives.board_goal WHERE club_id = $1`, [club])).rows[0]!.c, 3, 'um checkpoint por meio e fim, sem repetir, mais o de 2028');
});
