import type { Db, Tx } from '../../platform/db.ts';

export interface Seen { listed: boolean; lastYear: boolean; offered: boolean; guideCents: string | null; longInjury: boolean }
export interface Watched extends Seen { universeId: string; clubId: string; playerId: string; addedOn: string }
export interface WatchChange { playerId: string; day: string; kind: 'listed' | 'last_year' | 'offer' | 'price' | 'long_injury'; fromCents: string | null; toCents: string | null }
const COLUMNS = `universe_id "universeId", club_id "clubId", player_id "playerId", added_on::text "addedOn", listed, last_year "lastYear", offered, guide_cents::text "guideCents", long_injury "longInjury"`;
export const watchedBy = async (db: Db | Tx, clubId: string): Promise<Watched[]> => (await db.query<Watched>(`SELECT ${COLUMNS} FROM transfers.watch WHERE club_id = $1 ORDER BY added_on DESC, player_id`, [clubId])).rows;
export const watchedIn = async (tx: Tx, universeId: string): Promise<Watched[]> => (await tx.query<Watched>(`SELECT ${COLUMNS} FROM transfers.watch WHERE universe_id = $1 ORDER BY club_id, player_id`, [universeId])).rows;
export const addWatch = (tx: Tx, w: Watched) => tx.query('INSERT INTO transfers.watch (universe_id, club_id, player_id, added_on, listed, last_year, offered, guide_cents, long_injury) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) ON CONFLICT DO NOTHING',
  [w.universeId, w.clubId, w.playerId, w.addedOn, w.listed, w.lastYear, w.offered, w.guideCents, w.longInjury]);
export const removeWatch = (tx: Tx, clubId: string, playerId: string) => tx.query('DELETE FROM transfers.watch WHERE club_id = $1 AND player_id = $2', [clubId, playerId]);
export const saveSeen = (tx: Tx, clubId: string, playerId: string, s: Seen) => tx.query('UPDATE transfers.watch SET listed = $3, last_year = $4, offered = $5, guide_cents = $6, long_injury = $7 WHERE club_id = $1 AND player_id = $2',
  [clubId, playerId, s.listed, s.lastYear, s.offered, s.guideCents, s.longInjury]);
export const recordChange = (tx: Tx, universeId: string, clubId: string, c: WatchChange) => tx.query('INSERT INTO transfers.watch_change (universe_id, club_id, player_id, day, kind, from_cents, to_cents) VALUES ($1,$2,$3,$4,$5,$6,$7)',
  [universeId, clubId, c.playerId, c.day, c.kind, c.fromCents, c.toCents]);
/** As mudanças do clube, da mais nova à mais antiga. */
export const changesOf = async (db: Db | Tx, clubId: string): Promise<WatchChange[]> => (await db.query<WatchChange>(
  `SELECT player_id "playerId", day::text, kind, from_cents::text "fromCents", to_cents::text "toCents" FROM transfers.watch_change WHERE club_id = $1 ORDER BY id DESC LIMIT 500`, [clubId])).rows;
export const offeredByOthers = async (db: Db | Tx, playerIds: readonly string[]): Promise<{ playerId: string; buyerClubId: string }[]> =>
  (await db.query<{ playerId: string; buyerClubId: string }>(`SELECT DISTINCT player_id "playerId", buyer_club_id "buyerClubId" FROM transfers.negotiation WHERE state = 'open' AND player_id = ANY($1::bigint[])`, [playerIds])).rows;
