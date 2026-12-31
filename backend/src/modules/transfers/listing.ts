import type { Db, Tx } from '../../platform/db.ts';

/** Quem está à venda em cada clube: a última linha de cada atleta diz se continua. */
export async function listedOf(db: Db | Tx, clubIds: readonly string[]): Promise<Map<string, Set<string>>> {
  const { rows } = await db.query<{ clubId: string; playerId: string; listed: boolean }>(
    'SELECT DISTINCT ON (club_id, player_id) club_id "clubId", player_id "playerId", listed FROM transfers.listing WHERE club_id = ANY($1::bigint[]) ORDER BY club_id, player_id, id DESC', [clubIds]);
  const out = new Map<string, Set<string>>();
  for (const r of rows) if (r.listed) out.set(r.clubId, (out.get(r.clubId) ?? new Set()).add(r.playerId));
  return out;
}
export const recordListing = (tx: Tx, l: { universeId: string; clubId: string; playerId: string; on: string; listed: boolean }) =>
  tx.query('INSERT INTO transfers.listing (universe_id, club_id, player_id, made_on, listed) VALUES ($1,$2,$3,$4,$5)', [l.universeId, l.clubId, l.playerId, l.on, l.listed]);
