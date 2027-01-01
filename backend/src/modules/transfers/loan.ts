import { held, holdEnd } from './hold.ts';
import type { Db, Tx } from '../../platform/db.ts';
import { publish } from '../../platform/events.ts';

/** Empréstimos: o acordo entre os dois clubes. Contratos e elencos mudam em outros módulos, na mesma transação. */
export type LoanRole = 'starter' | 'rotation' | 'bench';
export interface Loan {
  id: string; universeId: string; playerId: string; ownerClubId: string; hostClubId: string; ownerCategory: string; hostCategory: string; role: LoanRole;
  agreedOn: string; startsOn: string; /** Fim, exclusivo, já contando a volta antecipada. */ until: string; recalled: boolean; wageCentsMonth: string; subsidyCents: string;
}
const LOAN = `id, universe_id "universeId", player_id "playerId", owner_club_id "ownerClubId", host_club_id "hostClubId", owner_category "ownerCategory", host_category "hostCategory", role,
  agreed_on::text "agreedOn", starts_on::text "startsOn", coalesce(recalled_on, ends_on)::text "until", recalled_on IS NOT NULL recalled, wage_cents_month::text "wageCentsMonth", subsidy_cents::text "subsidyCents"`;

/** Empréstimos que este clube recebeu e que foram fechados de `since` em diante. */
export async function arrivedAt(db: Db | Tx, hostClubId: string, since: string): Promise<Loan[]> {
  return (await db.query<Loan>(`SELECT ${LOAN} FROM transfers.loan WHERE host_club_id = $1 AND agreed_on >= $2::date AND recalled_on IS NULL ORDER BY agreed_on DESC, id DESC`, [hostClubId, since])).rows;
}

/** De quem para quem, nos empréstimos que valem amanhã. */
export async function loansOn(tx: Tx, universeId: string, day: string): Promise<Pick<Loan, 'ownerClubId' | 'hostClubId'>[]> {
  return (await tx.query<Pick<Loan, 'ownerClubId' | 'hostClubId'>>('SELECT owner_club_id "ownerClubId", host_club_id "hostClubId" FROM transfers.loan WHERE universe_id = $1 AND coalesce(recalled_on, ends_on) > $2::date + 1', [universeId, day])).rows;
}

/** Empréstimos do dono que ainda valiam em `since` ou depois, do mais novo ao mais antigo. */
export async function loansOf(db: Db | Tx, ownerClubId: string, since: string): Promise<Loan[]> {
  return (await db.query<Loan>(`SELECT ${LOAN} FROM transfers.loan WHERE owner_club_id = $1 AND coalesce(recalled_on, ends_on) > $2::date ORDER BY starts_on DESC, id DESC`, [ownerClubId, since])).rows;
}

/** Quem estará no clube amanhã emprestado por outro: atleta e dono. */
export async function hostedBy(db: Db | Tx, hostClubId: string, day: string): Promise<Map<string, string>> {
  return new Map((await db.query<{ p: string; o: string }>('SELECT player_id p, owner_club_id o FROM transfers.loan WHERE host_club_id = $1 AND starts_on <= $2::date + 1 AND coalesce(recalled_on, ends_on) > $2::date + 1', [hostClubId, day])).rows.map((r) => [r.p, r.o]));
}

/** Dono do atleta que joga hoje por outro clube, ou nulo. */
export async function lentBy(db: Db | Tx, playerId: string, day: string): Promise<string | null> {
  return (await db.query<{ c: string }>('SELECT owner_club_id c FROM transfers.loan WHERE player_id = $1 AND starts_on <= $2::date AND coalesce(recalled_on, ends_on) > $2::date', [playerId, day])).rows[0]?.c ?? null;
}

export type NewLoan = Omit<Loan, 'id' | 'until' | 'recalled'> & { endsOn: string; paidTransactionId: string | null; receivedTransactionId: string | null };
export async function recordLoan(tx: Tx, l: NewLoan): Promise<string> {
  const id = (await tx.query<{ id: string }>(
    `INSERT INTO transfers.loan (universe_id, player_id, owner_club_id, host_club_id, owner_category, host_category, role, agreed_on, starts_on, ends_on, wage_cents_month, subsidy_cents, paid_transaction_id, received_transaction_id)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) RETURNING id`,
    [l.universeId, l.playerId, l.ownerClubId, l.hostClubId, l.ownerCategory, l.hostCategory, l.role, l.agreedOn, l.startsOn, l.endsOn, l.wageCentsMonth, l.subsidyCents, l.paidTransactionId, l.receivedTransactionId])).rows[0]!.id;
  await publish(tx, { type: 'transfers.player_loaned', version: 1, source: 'transfers', universeId: l.universeId, dedupeKey: `player-loaned:${id}`, data: { loanId: id, playerId: l.playerId, ownerClubId: l.ownerClubId, hostClubId: l.hostClubId, startsOn: l.startsOn, endsOn: l.endsOn } });
  return id;
}

export async function recallLoan(tx: Tx, l: Loan, on: string): Promise<void> {
  await tx.query('UPDATE transfers.loan SET recalled_on = $2 WHERE id = $1', [l.id, on]);
  await publish(tx, { type: 'transfers.loan_recalled', version: 1, source: 'transfers', universeId: l.universeId, dedupeKey: `loan-recalled:${l.id}`, data: { loanId: l.id, playerId: l.playerId, ownerClubId: l.ownerClubId, hostClubId: l.hostClubId, on } });
}

/** Pedido de um clube por um atleta do clube de uma pessoa. validUntil: último dia para responder. byPerson: quem pede é uma pessoa, e aceita quem chega. */
export interface LoanRequest { id: string; playerId: string; ownerClubId: string; hostClubId: string; askedOn: string; validUntil: string; declined: boolean; byPerson: boolean; /** Entre pessoas: até que hora real ainda vale, se o prazo mínimo corre. */ holdUntil: string | null }
// Enquanto o prazo de relógio corre, o pedido vale pelo menos até o dia de hoje do mundo.
const REQUEST = () => `id, player_id "playerId", owner_club_id "ownerClubId", host_club_id "hostClubId", asked_on::text "askedOn", (CASE WHEN ${held()} THEN greatest(valid_until, (SELECT u.current_day FROM world.universe u WHERE u.id = universe_id)) ELSE valid_until END)::text "validUntil", ${holdEnd()} "holdUntil", declined_on IS NOT NULL declined, by_person "byPerson"`;
/** Pedidos feitos em `since` ou depois, do mais novo ao mais antigo. */
export async function loanRequestsOf(db: Db | Tx, ownerClubId: string, since: string): Promise<LoanRequest[]> {
  return (await db.query<LoanRequest>(`SELECT ${REQUEST()} FROM transfers.loan_request WHERE owner_club_id = $1 AND (asked_on >= $2::date OR ${held()}) ORDER BY asked_on DESC, id DESC`, [ownerClubId, since])).rows;
}
/** Pedidos que este clube fez em `since` ou depois, do mais novo ao mais antigo. */
export async function loanRequestsBy(db: Db | Tx, hostClubId: string, since: string): Promise<LoanRequest[]> {
  return (await db.query<LoanRequest>(`SELECT ${REQUEST()} FROM transfers.loan_request WHERE host_club_id = $1 AND (asked_on >= $2::date OR ${held()}) ORDER BY asked_on DESC, id DESC`, [hostClubId, since])).rows;
}
export async function askLoan(tx: Tx, r: { universeId: string; playerId: string; ownerClubId: string; hostClubId: string; askedOn: string; validUntil: string; byPerson?: boolean }): Promise<string> {
  return (await tx.query<{ id: string }>('INSERT INTO transfers.loan_request (universe_id, player_id, owner_club_id, host_club_id, asked_on, valid_until, by_person) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id',
    [r.universeId, r.playerId, r.ownerClubId, r.hostClubId, r.askedOn, r.validUntil, r.byPerson ?? false])).rows[0]!.id;
}
export async function declineLoanRequest(tx: Tx, id: string, day: string): Promise<void> {
  await tx.query('UPDATE transfers.loan_request SET declined_on = least($2::date, valid_until) WHERE id = $1', [id, day]);
}
