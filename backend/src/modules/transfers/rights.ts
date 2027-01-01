import { held } from './hold.ts';
import type { Db, Tx } from '../../platform/db.ts';

/** Cláusulas que ainda podem ser cobradas: o devedor não vendeu o atleta depois de comprá-lo, ele não passou por outro clube e o contrato segue. */
const LIVE = `NOT EXISTS (SELECT 1 FROM transfers.sell_on_closed x WHERE x.sell_on_id = s.id)
  AND NOT EXISTS (SELECT 1 FROM transfers.transfer t WHERE t.player_id = s.player_id AND t.from_club_id = s.debtor_club_id AND t.completed_on > s.created_on)
  AND NOT EXISTS (SELECT 1 FROM contracts.contract c WHERE c.player_id = s.player_id AND c.club_id <> s.debtor_club_id AND lower(c.period) > s.created_on + 1)
  AND EXISTS (SELECT 1 FROM contracts.contract c JOIN world.universe u ON u.id = c.universe_id WHERE c.player_id = s.player_id AND c.club_id = s.debtor_club_id AND upper(c.period) > u.current_day + 1)`;

export interface SellOn { id: string; playerId: string; debtorClubId: string; creditorClubId: string; pct: number; createdOn: string; /** Só na cláusula sobre o lucro: o que o devedor pagou. */ baseCents: string | null }
const COLUMNS = `s.id, s.player_id "playerId", s.debtor_club_id "debtorClubId", s.creditor_club_id "creditorClubId", s.pct, s.created_on::text "createdOn", s.base_cents::text "baseCents"`;
/** O que o vendedor deve se vender este atleta hoje. */
export const owedOnSale = async (tx: Tx, playerId: string, sellerClubId: string): Promise<SellOn[]> =>
  (await tx.query<SellOn>(`SELECT ${COLUMNS} FROM transfers.sell_on s WHERE s.player_id = $1 AND s.debtor_club_id = $2 AND ${LIVE} ORDER BY s.id`, [playerId, sellerClubId])).rows;
export const sellOnsFor = owedOnSale;
/** As vivas em que o clube é credor ou devedor. */
export const sellOnsOf = async (db: Db | Tx, clubId: string): Promise<SellOn[]> =>
  (await db.query<SellOn>(`SELECT ${COLUMNS} FROM transfers.sell_on s WHERE (s.creditor_club_id = $1 OR s.debtor_club_id = $1) AND ${LIVE} ORDER BY s.id DESC`, [clubId])).rows;

/** Nasce de uma transferência (negotiationId) ou de uma fatia (stakeId). baseCents: a cláusula é só sobre o que passar disso. */
export const recordSellOn = (tx: Tx, s: { universeId: string; playerId: string; debtorClubId: string; creditorClubId: string; pct: number; negotiationId?: string; stakeId?: string; baseCents?: bigint | null; on: string }) =>
  tx.query('INSERT INTO transfers.sell_on (universe_id, player_id, debtor_club_id, creditor_club_id, pct, negotiation_id, stake_id, base_cents, created_on) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)',
    [s.universeId, s.playerId, s.debtorClubId, s.creditorClubId, s.pct, s.negotiationId ?? null, s.stakeId ?? null, s.baseCents ?? null, s.on]);
export const closeSellOn = (tx: Tx, universeId: string, sellOnId: string, stakeId: string) => tx.query('INSERT INTO transfers.sell_on_closed (sell_on_id, universe_id, stake_id) VALUES ($1,$2,$3)', [sellOnId, universeId, stakeId]);
export const recordStake = async (tx: Tx, s: { universeId: string; playerId: string; ownerClubId: string; holderClubId: string; kind: 'sold' | 'returned'; pct: number; priceCents: bigint; season: number; on: string; ownerTransactionId: string; holderTransactionId: string }): Promise<string> =>
  (await tx.query<{ id: string }>('INSERT INTO transfers.stake (universe_id, player_id, owner_club_id, holder_club_id, kind, pct, price_cents, season, made_on, owner_transaction_id, holder_transaction_id) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING id',
    [s.universeId, s.playerId, s.ownerClubId, s.holderClubId, s.kind, s.pct, s.priceCents, s.season, s.on, s.ownerTransactionId, s.holderTransactionId])).rows[0]!.id;
/** Já houve negócio de fatia deste atleta nesta temporada? */
export const stakedSince = async (tx: Tx, playerId: string, season: number): Promise<boolean> => (await tx.query('SELECT 1 FROM transfers.stake WHERE player_id = $1 AND season = $2', [playerId, season])).rowCount === 1;

export interface StakeOffer { id: string; universeId: string; playerId: string; fromClubId: string; toClubId: string; action: 'sell' | 'buy_back' | 'buy' | 'sell_back'; pct: number; priceCents: string }
const OFFER = `o.id, o.universe_id "universeId", o.player_id "playerId", o.from_club_id "fromClubId", o.to_club_id "toClubId", o.action, o.pct, o.price_cents::text "priceCents"`;
/** Ainda dá para responder: aberta e dentro do prazo do mundo, ou das 24 horas de relógio; e sem negócio de fatia do atleta nesta temporada. */
const OPEN = `o.state = 'open' AND (u.current_day <= o.expires_on OR ${held('o.person_at')})
  AND NOT EXISTS (SELECT 1 FROM transfers.stake k WHERE k.player_id = o.player_id AND k.season = extract(year FROM u.current_day))`;
/** As que o clube fez ou recebeu e ainda valem. */
export const stakeOffersOf = async (db: Db | Tx, clubId: string): Promise<StakeOffer[]> => (await db.query<StakeOffer>(
  `SELECT ${OFFER} FROM transfers.stake_offer o JOIN world.universe u ON u.id = o.universe_id WHERE (o.from_club_id = $1 OR o.to_club_id = $1) AND ${OPEN} ORDER BY o.id DESC`, [clubId])).rows;
export const openStakeOffer = async (tx: Tx, id: string): Promise<StakeOffer | null> => (await tx.query<StakeOffer>(
  `SELECT ${OFFER} FROM transfers.stake_offer o JOIN world.universe u ON u.id = o.universe_id WHERE o.id = $1 AND ${OPEN}`, [id])).rows[0] ?? null;
export const closeStakeOffer = (tx: Tx, id: string, state: 'accepted' | 'rejected' | 'withdrawn', on: string) => tx.query(`UPDATE transfers.stake_offer SET state = $2, closed_on = $3 WHERE id = $1`, [id, state, on]);
/** Uma proposta aberta por atleta entre os mesmos dois clubes: a nova toma o lugar da anterior. */
export const recordStakeOffer = async (tx: Tx, o: Omit<StakeOffer, 'id' | 'priceCents'> & { priceCents: bigint; on: string; expiresOn: string }): Promise<void> => {
  await tx.query(`UPDATE transfers.stake_offer SET state = 'withdrawn', closed_on = $4 WHERE player_id = $1 AND from_club_id = $2 AND to_club_id = $3 AND state = 'open'`, [o.playerId, o.fromClubId, o.toClubId, o.on]);
  await tx.query('INSERT INTO transfers.stake_offer (universe_id, player_id, from_club_id, to_club_id, action, pct, price_cents, made_on, expires_on) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)',
    [o.universeId, o.playerId, o.fromClubId, o.toClubId, o.action, o.pct, o.priceCents, o.on, o.expiresOn]);
};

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
