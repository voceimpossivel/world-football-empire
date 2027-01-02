import type { Db, Tx } from '../../platform/db.ts';

/** Quem está à venda em cada clube, e desde que dia: a última linha de cada atleta diz se continua. */
export async function listedOf(db: Db | Tx, clubIds: readonly string[]): Promise<Map<string, Map<string, string>>> {
  const { rows } = await db.query<{ clubId: string; playerId: string; listed: boolean; on: string }>(
    'SELECT DISTINCT ON (club_id, player_id) club_id "clubId", player_id "playerId", listed, made_on::text "on" FROM transfers.listing WHERE club_id = ANY($1::bigint[]) ORDER BY club_id, player_id, id DESC', [clubIds]);
  const out = new Map<string, Map<string, string>>();
  for (const r of rows) if (r.listed) out.set(r.clubId, (out.get(r.clubId) ?? new Map()).set(r.playerId, r.on));
  return out;
}
export type ListingReason = 'ambition' | 'minutes' | 'sale';
/** Motivo de cada um à venda agora (quem está listado, e por quê). */
export async function listedReasonOf(db: Db | Tx, clubIds: readonly string[]): Promise<Map<string, Map<string, ListingReason | null>>> {
  const { rows } = await db.query<{ clubId: string; playerId: string; listed: boolean; reason: ListingReason | null }>(
    'SELECT DISTINCT ON (club_id, player_id) club_id "clubId", player_id "playerId", listed, reason FROM transfers.listing WHERE club_id = ANY($1::bigint[]) ORDER BY club_id, player_id, id DESC', [clubIds]);
  const out = new Map<string, Map<string, ListingReason | null>>();
  for (const r of rows) if (r.listed) out.set(r.clubId, (out.get(r.clubId) ?? new Map()).set(r.playerId, r.reason));
  return out;
}
export const recordListing = (tx: Tx, l: { universeId: string; clubId: string; playerId: string; on: string; listed: boolean; reason?: ListingReason | null }) =>
  tx.query('INSERT INTO transfers.listing (universe_id, club_id, player_id, made_on, listed, reason) VALUES ($1,$2,$3,$4,$5,$6)', [l.universeId, l.clubId, l.playerId, l.on, l.listed, l.reason ?? null]);
