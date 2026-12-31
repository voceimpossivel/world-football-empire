import type { Db, Tx } from '../../platform/db.ts';
import { held } from './hold.ts';

export const closeDoor = (tx: Tx, d: { universeId: string; sellerClubId: string; buyerClubId: string; negotiationId: string; on: string; reopensOn: string }) =>
  tx.query('INSERT INTO transfers.closed_door (universe_id, seller_club_id, buyer_club_id, negotiation_id, closed_on, reopens_on) VALUES ($1,$2,$3,$4,$5,$6)',
    [d.universeId, d.sellerClubId, d.buyerClubId, d.negotiationId, d.on, d.reopensOn]);

// Porta entre pessoas também não reabre antes do prazo de relógio: enquanto ele corre, o dia mostrado é pelo menos amanhã.
const open = () => `SELECT buyer_club_id "buyer", seller_club_id "seller", max(CASE WHEN ${held()} THEN greatest(reopens_on, $2::date + 1) ELSE reopens_on END)::text "reopensOn"
  FROM transfers.closed_door WHERE (reopens_on > $2::date OR ${held()})`;
interface Door { buyer: string; seller: string; reopensOn: string }
const keyed = (rows: readonly Door[]) => new Map(rows.map((r) => [`${r.buyer}/${r.seller}`, r.reopensOn]));

/** Portas fechadas hoje no universo, por "comprador/vendedor", com o dia em que reabrem. */
export const closedDoors = async (db: Db | Tx, universeId: string, day: string): Promise<Map<string, string>> =>
  keyed((await db.query<Door>(`${open()} AND universe_id = $1 GROUP BY 1, 2`, [universeId, day])).rows);
/** O mesmo, só as que envolvem este clube, de um lado ou do outro. */
export const doorsOf = async (db: Db | Tx, clubId: string, day: string): Promise<Map<string, string>> =>
  keyed((await db.query<Door>(`${open()} AND (buyer_club_id = $1 OR seller_club_id = $1) GROUP BY 1, 2`, [clubId, day])).rows);
