import type { Db, Tx } from '../../platform/db.ts';

/** Cláusulas que ainda podem ser cobradas: o devedor não vendeu o atleta depois de comprá-lo, ele não passou por outro clube e o contrato segue. */
const LIVE = `NOT EXISTS (SELECT 1 FROM transfers.transfer t WHERE t.player_id = s.player_id AND t.from_club_id = s.debtor_club_id AND t.completed_on > s.created_on)
  AND NOT EXISTS (SELECT 1 FROM contracts.contract c WHERE c.player_id = s.player_id AND c.club_id <> s.debtor_club_id AND lower(c.period) > s.created_on + 1)
  AND EXISTS (SELECT 1 FROM contracts.contract c JOIN world.universe u ON u.id = c.universe_id WHERE c.player_id = s.player_id AND c.club_id = s.debtor_club_id AND upper(c.period) > u.current_day + 1)`;

export interface SellOn { id: string; playerId: string; debtorClubId: string; creditorClubId: string; pct: number; createdOn: string }
const COLUMNS = `s.id, s.player_id "playerId", s.debtor_club_id "debtorClubId", s.creditor_club_id "creditorClubId", s.pct, s.created_on::text "createdOn"`;
/** O que o vendedor deve se vender este atleta hoje. */
export const owedOnSale = async (tx: Tx, playerId: string, sellerClubId: string): Promise<SellOn[]> =>
  (await tx.query<SellOn>(`SELECT ${COLUMNS} FROM transfers.sell_on s WHERE s.player_id = $1 AND s.debtor_club_id = $2 AND ${LIVE} ORDER BY s.id`, [playerId, sellerClubId])).rows;
/** As vivas em que o clube é credor ou devedor. */
export const sellOnsOf = async (db: Db | Tx, clubId: string): Promise<SellOn[]> =>
  (await db.query<SellOn>(`SELECT ${COLUMNS} FROM transfers.sell_on s WHERE (s.creditor_club_id = $1 OR s.debtor_club_id = $1) AND ${LIVE} ORDER BY s.id DESC`, [clubId])).rows;

export const recordSellOn = (tx: Tx, s: { universeId: string; playerId: string; debtorClubId: string; creditorClubId: string; pct: number; negotiationId: string; on: string }) =>
  tx.query('INSERT INTO transfers.sell_on (universe_id, player_id, debtor_club_id, creditor_club_id, pct, negotiation_id, created_on) VALUES ($1,$2,$3,$4,$5,$6,$7)',
    [s.universeId, s.playerId, s.debtorClubId, s.creditorClubId, s.pct, s.negotiationId, s.on]);

export type LevyKind = 'sell_on' | 'solidarity';
export const recordLevy = (tx: Tx, l: { universeId: string; negotiationId: string; kind: LevyKind; payerClubId: string; receiverClubId: string; amountCents: bigint; on: string; payerTransactionId: string; receiverTransactionId: string }) =>
  tx.query('INSERT INTO transfers.levy (universe_id, negotiation_id, kind, payer_club_id, receiver_club_id, amount_cents, made_on, payer_transaction_id, receiver_transaction_id) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)',
    [l.universeId, l.negotiationId, l.kind, l.payerClubId, l.receiverClubId, l.amountCents, l.on, l.payerTransactionId, l.receiverTransactionId]);

export interface Levy { kind: LevyKind; payerClubId: string; receiverClubId: string; amountCents: string; madeOn: string; playerId: string }
export const leviesOf = async (db: Db | Tx, clubId: string, limit: number): Promise<Levy[]> => (await db.query<Levy>(
  `SELECT l.kind, l.payer_club_id "payerClubId", l.receiver_club_id "receiverClubId", l.amount_cents::text "amountCents", l.made_on::text "madeOn", n.player_id "playerId"
   FROM transfers.levy l JOIN transfers.negotiation n ON n.id = l.negotiation_id WHERE l.receiver_club_id = $1 OR l.payer_club_id = $1 ORDER BY l.id DESC LIMIT $2`, [clubId, limit])).rows;

/**
 * Onde o atleta esteve em cada idade de formação, dos 12 aos 23 anos: o clube em cuja equipe ele estava em 1º de julho daquele ano. Só conta o que o
 * mundo registrou: o que veio antes dele não paga ninguém.
 */
export const formationOf = async (tx: Tx, playerId: string, day: string): Promise<{ age: number; clubId: string }[]> => (await tx.query<{ age: number; clubId: string }>(
  `SELECT DISTINCT ON (a.age) a.age, t.club_id "clubId" FROM players.player p CROSS JOIN LATERAL (SELECT g age, make_date(extract(year FROM p.birth_date)::int + g, 7, 1) d FROM generate_series(12, 23) g) a
   JOIN academy.squad_member s ON s.player_id = p.id AND s.period @> a.d JOIN clubs.team t ON t.id = s.team_id
   WHERE p.id = $1 AND a.d <= $2 AND t.club_id IS NOT NULL ORDER BY a.age, t.id`, [playerId, day])).rows;
