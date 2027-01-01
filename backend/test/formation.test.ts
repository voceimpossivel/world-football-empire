import test from 'node:test';
import assert from 'node:assert/strict';
import { foundUniverse } from '../src/app/world/found.ts';
import { dues, formation } from '../src/app/world/rights.ts';
import { inTx } from '../src/platform/db.ts';
import { freshDb } from './support.ts';

test('atleta de verdade: o clube em que se formou antes do jogo vem do registro público e recebe a solidariedade', async (t) => {
  const db = await freshDb(t), { universeId: u } = await foundUniverse(db, 'real', 7);
  const players = (await db.query<{ id: string; club: string }>(
    `SELECT p.id, k.club_id club FROM players.player p JOIN contracts.contract k ON k.player_id = p.id AND k.period @> '2027-01-01'::date WHERE p.universe_id = $1 AND p.content_origin = 'public' AND p.birth_date < '2008-01-01' ORDER BY p.id LIMIT 300`, [u])).rows;
  let found = 0, paid = 0;
  await inTx(db, async (tx) => {
    for (const p of players) {
      const past = (await formation(tx, p.id, '2027-01-10')).filter((f) => f.fromSource);
      if (!past.length) continue;
      found++;
      assert.ok(past.every((f) => f.age >= 12 && f.age <= 23));
      // Vendido a um clube de outro país, o formador de antes leva a parte dele.
      const abroad = (await tx.query<{ id: string }>(`SELECT b.id FROM clubs.club a JOIN clubs.club b ON b.universe_id = a.universe_id AND b.country_id <> a.country_id AND NOT b.id = ANY($2::bigint[]) WHERE a.id = $1 ORDER BY b.id LIMIT 1`, [p.club, past.map((f) => f.clubId)])).rows[0]!;
      const owed = (await dues(tx, { playerId: p.id, day: '2027-01-10', feeCents: 1_000_000_00n, sellerClubId: p.club, buyerClubId: abroad.id })).filter((d) => d.kind === 'solidarity');
      if (past.some((f) => f.clubId !== p.club)) { assert.ok(owed.length > 0); paid++; }
    }
  });
  t.diagnostic(`${found} de ${players.length} com formação de antes; ${paid} pagariam outro clube`);
  assert.ok(found > 60 && paid > 30, `${found}/${paid}`);
});
