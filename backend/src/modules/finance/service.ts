import type { Tx } from '../../platform/db.ts';
import { publish } from '../../platform/events.ts';

export interface Posting {
  clubId: string;
  worldDay: string;
  description: string;
  idempotencyKey: string;
  /** Débito positivo, crédito negativo, em centavos. O banco recusa soma diferente de zero. */
  entries: { account: string; cents: bigint }[];
}

export async function postTransaction(tx: Tx, p: Posting): Promise<{ id: string; replayed: boolean }> {
  const ins = await tx.query<{ id: string }>(
    `INSERT INTO finance.transaction (club_id, world_day, description, idempotency_key) VALUES ($1,$2,$3,$4)
     ON CONFLICT (club_id, idempotency_key) DO NOTHING RETURNING id`, [p.clubId, p.worldDay, p.description, p.idempotencyKey]);
  const id = ins.rows[0]?.id;
  if (!id) {
    const old = await tx.query<{ id: string }>('SELECT id FROM finance.transaction WHERE club_id = $1 AND idempotency_key = $2', [p.clubId, p.idempotencyKey]);
    return { id: old.rows[0]!.id, replayed: true };
  }
  for (const e of p.entries) {
    const r = await tx.query(
      `INSERT INTO finance.entry (club_id, transaction_id, account_id, amount_cents)
       SELECT $1, $2, id, $4 FROM finance.account WHERE club_id = $1 AND code = $3`, [p.clubId, id, e.account, e.cents.toString()]);
    if (r.rowCount !== 1) throw new Error(`unknown account ${e.account}`);
  }
  await publish(tx, { type: 'finance.transaction_posted', version: 1, source: 'finance', data: { clubId: p.clubId, transactionId: id } });
  return { id, replayed: false };
}

export async function balance(tx: Tx, clubId: string, account: string): Promise<bigint> {
  const { rows } = await tx.query<{ s: string }>(
    `SELECT coalesce(sum(e.amount_cents), 0)::text s FROM finance.account a LEFT JOIN finance.entry e ON e.account_id = a.id
     WHERE a.club_id = $1 AND a.code = $2`, [clubId, account]);
  return BigInt(rows[0]!.s);
}
