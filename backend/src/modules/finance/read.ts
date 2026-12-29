import type { Db, Tx } from '../../platform/db.ts';

export interface AccountBalance { code: string; kind: string; balanceCents: string }
export interface Statement {
  id: string; worldDay: string; description: string; postedAt: string;
  entries: { account: string; cents: string }[];
}

/** Débito positivo, crédito negativo: a soma de todas as contas é zero. */
export async function balances(db: Db | Tx, clubId: string): Promise<AccountBalance[]> {
  const { rows } = await db.query<AccountBalance>(
    `SELECT a.code, a.kind, coalesce(sum(e.amount_cents), 0)::text "balanceCents" FROM finance.account a
     LEFT JOIN finance.entry e ON e.account_id = a.id WHERE a.club_id = $1 GROUP BY a.id ORDER BY a.code`, [clubId]);
  return rows;
}

/** Do mais recente para o mais antigo, na ordem de registro. before: id do último lançamento já entregue. */
export async function transactions(db: Db | Tx, clubId: string, before: string | undefined, limit: number): Promise<Statement[]> {
  const { rows } = await db.query<Omit<Statement, 'postedAt'> & { at: Date }>(
    `SELECT t.id, t.world_day::text "worldDay", t.description, t.posted_at "at",
       (SELECT json_agg(json_build_object('account', a.code, 'cents', e.amount_cents::text) ORDER BY e.id)
        FROM finance.entry e JOIN finance.account a ON a.id = e.account_id WHERE e.transaction_id = t.id) entries
     FROM finance.transaction t WHERE t.club_id = $1 AND ($2::bigint IS NULL OR t.id < $2) ORDER BY t.id DESC LIMIT $3`, [clubId, before ?? null, limit]);
  return rows.map(({ at, ...r }) => ({ ...r, postedAt: at.toISOString() }));
}
