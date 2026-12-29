import type { Db, Tx } from '../../platform/db.ts';
import { publish } from '../../platform/events.ts';
import { postTransaction } from './service.ts';

/** Acordo de dívida. As regras são de quem chama; aqui ficam o registro, os lançamentos e os eventos. Valores em centavos, positivos. */
export interface NewRecovery {
  universeId: string; clubId: string; distressSince: string; on: string;
  loans: bigint; arrears: bigint; discount: bigint; total: bigint; graceMonths: number; months: number; interestBp: bigint;
}
export interface Recovery {
  id: string; clubId: string; since: string; dueOn: string;
  loans: bigint; arrears: bigint; discount: bigint; total: bigint; graceMonths: number; months: number; interestBp: bigint;
  endedOn: string | null; outcome: 'completed' | 'broken' | null;
}
const COLUMNS = `r.id, r.club_id "clubId", r.since::text, r.due_on::text "dueOn", r.loans_cents loans, r.arrears_cents arrears, r.discount_cents discount, r.total_cents total,
  r.grace_months "graceMonths", r.months, r.interest_bp "interestBp", r.ended_on::text "endedOn", r.outcome`;
type Raw = { [K in keyof Recovery]: Recovery[K] extends bigint ? string | number : Recovery[K] };
const read = (r: Raw): Recovery => ({ ...r, loans: BigInt(r.loans), arrears: BigInt(r.arrears), discount: BigInt(r.discount), total: BigInt(r.total), interestBp: BigInt(r.interestBp) });

/** Acordos dos clubes, do mais antigo ao mais novo. */
export async function recoveries(db: Db | Tx, clubIds: readonly string[], only: { open: boolean } = { open: false }): Promise<Recovery[]> {
  return (await db.query<Raw>(`SELECT ${COLUMNS} FROM finance.recovery r WHERE r.club_id = ANY($1)${only.open ? ' AND r.ended_on IS NULL' : ''} ORDER BY r.club_id, r.since`, [clubIds])).rows.map(read);
}

/** Juros lançados a cada clube desde o início do aperto em curso. */
export async function interestInDistress(tx: Tx, clubIds: readonly string[]): Promise<Map<string, bigint>> {
  const { rows } = await tx.query<{ club: string; cents: string }>(
    `SELECT d.club_id club, sum(e.amount_cents)::text cents FROM finance.distress d JOIN finance.account a ON a.club_id = d.club_id AND a.code = 'interest'
     JOIN finance.entry e ON e.account_id = a.id JOIN finance.transaction t ON t.id = e.transaction_id AND t.world_day >= d.since WHERE d.club_id = ANY($1) AND d.until IS NULL GROUP BY 1`, [clubIds]);
  return new Map(rows.map((r) => [r.club, BigInt(r.cents)]));
}

/** Fecha o acordo: a dívida muda de conta, o desconto aparece com nome próprio e o aperto termina. */
export async function startRecovery(tx: Tx, n: NewRecovery): Promise<void> {
  const { id } = await postTransaction(tx, {
    clubId: n.clubId, worldDay: n.on, idempotencyKey: `recovery-start:${n.on}`, description: 'Acordo de dívida com os credores',
    entries: ([['payables', n.arrears], ['loans', n.loans], ['settlement', -n.total], ['debt_relief', -n.discount]] as const).filter(([, v]) => v !== 0n).map(([account, cents]) => ({ account, cents })),
  });
  const due = (await tx.query<{ due: string }>(
    `INSERT INTO finance.recovery (club_id, distress_since, since, loans_cents, arrears_cents, discount_cents, total_cents, grace_months, months, interest_bp, due_on, transaction_id)
     VALUES ($1,$2,$3::date,$4,$5,$6,$7,$8::int,$9::int,$10,(date_trunc('month', $3::date) + make_interval(months => $8 + $9 + 1))::date - 1,$11) RETURNING due_on::text due`,
    [n.clubId, n.distressSince, n.on, n.loans, n.arrears, n.discount, n.total, n.graceMonths, n.months, n.interestBp, id])).rows[0]!.due;
  await publish(tx, {
    type: 'finance.recovery_started', version: 1, source: 'finance', universeId: n.universeId, dedupeKey: `recovery-started:${n.clubId}:${n.on}`,
    data: { clubId: n.clubId, startedOn: n.on, distressSince: n.distressSince, dueOn: due, totalCents: String(n.total), discountCents: String(n.discount), months: n.months },
  });
}

/** Cumprido, com nada mais a pagar; ou rompido, e o que falta volta a ser conta em atraso. */
export async function endRecovery(tx: Tx, universeId: string, r: Recovery, on: string, owed: bigint): Promise<void> {
  const outcome = owed > 0n ? 'broken' : 'completed';
  if (owed > 0n) await postTransaction(tx, {
    clubId: r.clubId, worldDay: on, idempotencyKey: `recovery-break:${on}`, description: 'Acordo de dívida rompido: o que falta volta a ser conta em atraso',
    entries: [{ account: 'settlement', cents: owed }, { account: 'payables', cents: -owed }],
  });
  await tx.query('UPDATE finance.recovery SET ended_on = $2, outcome = $3, returned_cents = $4 WHERE id = $1', [r.id, on, outcome, owed]);
  await publish(tx, {
    type: 'finance.recovery_ended', version: 1, source: 'finance', universeId, dedupeKey: `recovery-ended:${r.clubId}:${on}`,
    data: { clubId: r.clubId, startedOn: r.since, endedOn: on, outcome, returnedCents: String(owed) },
  });
}
