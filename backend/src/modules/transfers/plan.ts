import type { Db, Tx } from '../../platform/db.ts';

/** Como o preço é pago: em quantas vezes, e o que ainda se paga se o atleta completar os jogos. */
export interface Plan { installments: number; bonusCents: string; bonusGames: number }
export const CASH_PLAN: Plan = { installments: 1, bonusCents: '0', bonusGames: 0 };
export async function savePlan(tx: Tx, universeId: string, negotiationId: string, p: Plan): Promise<void> {
  if (p.installments === 1 && p.bonusGames === 0) return;
  await tx.query('INSERT INTO transfers.payment_plan (negotiation_id, universe_id, installments, bonus_cents, bonus_games) VALUES ($1,$2,$3,$4,$5)', [negotiationId, universeId, p.installments, p.bonusCents, p.bonusGames]);
}
export async function plansOf(db: Db | Tx, negotiationIds: readonly string[]): Promise<Map<string, Plan>> {
  if (!negotiationIds.length) return new Map();
  return new Map((await db.query<Plan & { id: string }>('SELECT negotiation_id id, installments, bonus_cents::text "bonusCents", bonus_games "bonusGames" FROM transfers.payment_plan WHERE negotiation_id = ANY($1::bigint[])', [negotiationIds]))
    .rows.map(({ id, ...p }) => [id, p]));
}

export interface Owed { universeId: string; negotiationId: string; playerId: string; payerClubId: string; receiverClubId: string; amountCents: bigint; agreedOn: string; dueOn: string | null; games: number | null }
export async function recordOwed(tx: Tx, list: readonly Owed[]): Promise<void> {
  for (const o of list) await tx.query('INSERT INTO transfers.installment (universe_id, negotiation_id, player_id, payer_club_id, receiver_club_id, amount_cents, agreed_on, due_on, games) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)',
    [o.universeId, o.negotiationId, o.playerId, o.payerClubId, o.receiverClubId, o.amountCents, o.agreedOn, o.dueOn, o.games]);
}
export interface Pending { id: string; negotiationId: string; playerId: string; payerClubId: string; receiverClubId: string; amountCents: string; dueOn: string | null; games: number | null; played: number }
/** O que ainda não foi pago: as parcelas com o dia, os bônus com os jogos feitos até aqui pelo clube que deve. */
const PENDING = `SELECT i.id, i.negotiation_id "negotiationId", i.player_id "playerId", i.payer_club_id "payerClubId", i.receiver_club_id "receiverClubId", i.amount_cents::text "amountCents", i.due_on::text "dueOn", i.games,
  CASE WHEN i.games IS NULL THEN 0 ELSE (SELECT count(*)::int FROM matches.player_stats s JOIN matches.match m ON m.id = s.match_id JOIN calendar.fixture f ON f.id = m.fixture_id
    JOIN clubs.team t ON t.id = CASE s.side WHEN 0 THEN f.home_team_id ELSE f.away_team_id END
    WHERE s.player_id = i.player_id AND s.minutes > 0 AND f.world_day > i.agreed_on AND t.club_id = i.payer_club_id) END played
  FROM transfers.installment i WHERE i.paid_on IS NULL`;
export const pendingOfClub = async (db: Db | Tx, clubId: string): Promise<Pending[]> => (await db.query<Pending>(`${PENDING} AND $1 IN (i.payer_club_id, i.receiver_club_id) ORDER BY i.due_on NULLS LAST, i.id`, [clubId])).rows;
/** O que vence até o dia dado, no universo inteiro. */
export const dueOwed = async (tx: Tx, universeId: string, day: string): Promise<Pending[]> =>
  (await tx.query<Pending>(`SELECT * FROM (${PENDING} AND i.universe_id = $1) p WHERE p."dueOn" <= $2 OR p.played >= p.games ORDER BY p.id::bigint`, [universeId, day])).rows;
/** Parcela ou bônus vencido e não pago: enquanto existir, o clube não compra. */
export const overdue = async (tx: Tx, clubId: string, day: string): Promise<boolean> =>
  !!(await tx.query(`SELECT 1 FROM (${PENDING} AND i.payer_club_id = $1) p WHERE p."dueOn" < $2 LIMIT 1`, [clubId, day])).rowCount;
export async function markPaid(tx: Tx, id: string, day: string, payerTransactionId: string, receiverTransactionId: string): Promise<void> {
  await tx.query('UPDATE transfers.installment SET paid_on = $2, payer_transaction_id = $3, receiver_transaction_id = $4 WHERE id = $1', [id, day, payerTransactionId, receiverTransactionId]);
}
/** Parcelas com dia marcado: tudo o que o clube ainda paga e recebe, e o que vence até cada dia. Bônus só conta se for cumprido. */
export async function installmentTotals(db: Db | Tx, clubId: string, december: string, yearAhead: string): Promise<{ payableCents: string; receivableCents: string; dueYearCents: string; dueByDecemberCents: string }> {
  return (await db.query<{ payableCents: string; receivableCents: string; dueYearCents: string; dueByDecemberCents: string }>(`SELECT
    coalesce(sum(amount_cents) FILTER (WHERE payer_club_id = $1), 0)::text "payableCents", coalesce(sum(amount_cents) FILTER (WHERE receiver_club_id = $1), 0)::text "receivableCents",
    coalesce(sum(amount_cents) FILTER (WHERE payer_club_id = $1 AND due_on <= $3), 0)::text "dueYearCents", coalesce(sum(amount_cents) FILTER (WHERE payer_club_id = $1 AND due_on <= $2), 0)::text "dueByDecemberCents"
    FROM transfers.installment WHERE paid_on IS NULL AND due_on IS NOT NULL AND (payer_club_id = $1 OR receiver_club_id = $1)`, [clubId, december, yearAhead])).rows[0]!;
}
