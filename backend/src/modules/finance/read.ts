import type { Db, Tx } from '../../platform/db.ts';

export interface AccountBalance { code: string; kind: string; balanceCents: string }
export interface Statement {
  id: string; code: string; worldDay: string; description: string; postedAt: string;
  entries: { account: string; cents: string }[];
}

/** Débito positivo, crédito negativo: a soma de todas as contas é zero. */
export async function balances(db: Db | Tx, clubId: string): Promise<AccountBalance[]> {
  const { rows } = await db.query<AccountBalance>(
    `SELECT code, kind, balance_cents::text "balanceCents" FROM finance.account WHERE club_id = $1 ORDER BY code`, [clubId]);
  return rows;
}

/**
 * O tipo do lançamento, pela chave natural: gate:<partida> é gate, month:<mês>:wages é wages. O resto da chave não sai daqui, porque pode ter
 * id interno, desta instalação ou da de origem de um universo importado. Chave fora do padrão é other.
 */
export function codeOf(idempotencyKey: string): string {
  const [head, , detail] = idempotencyKey.replace(/^imported:[^:]*:/, '').split(':');
  const code = head === 'month' ? detail : head;
  return code && /^[a-z]+([_-][a-z]+)*$/.test(code) ? code.replaceAll('-', '_') : 'other';
}

/** Do mais recente para o mais antigo, na ordem de registro. before: id do último lançamento já entregue. */
export async function transactions(db: Db | Tx, clubId: string, before: string | undefined, limit: number): Promise<Statement[]> {
  const { rows } = await db.query<Omit<Statement, 'postedAt' | 'code'> & { at: Date; key: string }>(
    `SELECT t.id, t.world_day::text "worldDay", t.description, t.posted_at "at", t.idempotency_key "key",
       (SELECT json_agg(json_build_object('account', a.code, 'cents', e.amount_cents::text) ORDER BY e.id)
        FROM finance.entry e JOIN finance.account a ON a.id = e.account_id WHERE e.transaction_id = t.id) entries
     FROM finance.transaction t WHERE t.club_id = $1 AND ($2::bigint IS NULL OR t.id < $2) ORDER BY t.id DESC LIMIT $3`, [clubId, before ?? null, limit]);
  return rows.map(({ at, key, ...r }) => ({ ...r, code: codeOf(key), postedAt: at.toISOString() }));
}

export interface Position {
  cashCents: bigint;
  /** Dívidas em valor positivo: empréstimos e contas em atraso. */
  loansCents: bigint; payablesCents: bigint;
  /** Dívida em acordo que falta pagar. */
  settlementCents: bigint;
  /** Receita nos doze meses até o dia, inclusive. Venda de atleta e desconto de dívida ficam fora: não se repetem todo ano e não amparam crédito nem folha. */
  revenueCents: bigint;
  /** Primeiro dia do razão do clube; nulo sem lançamentos. */
  firstDay: string | null;
  /** Início do aperto em curso, se houver. */
  distressSince: string | null;
}

/** Situação de vários clubes de uma vez. Clube sem contas aparece zerado. */
export async function positions(tx: Tx, clubIds: string[], day: string): Promise<Map<string, Position>> {
  const { rows } = await tx.query<{ club: string; cash: string; loans: string; payables: string; settlement: string; revenue: string; first: string | null; since: string | null }>(
    `SELECT c club, b.cash::text, b.loans::text, b.payables::text, b.settlement::text, r.revenue::text,
       (SELECT min(world_day)::text FROM finance.transaction WHERE club_id = c) "first",
       (SELECT since::text FROM finance.distress WHERE club_id = c AND until IS NULL) since
     FROM unnest($1::bigint[]) c
     CROSS JOIN LATERAL (SELECT coalesce(sum(balance_cents) FILTER (WHERE code = 'cash'), 0) cash, -coalesce(sum(balance_cents) FILTER (WHERE code = 'loans'), 0) loans,
       -coalesce(sum(balance_cents) FILTER (WHERE code = 'payables'), 0) payables, -coalesce(sum(balance_cents) FILTER (WHERE code = 'settlement'), 0) settlement FROM finance.account WHERE club_id = c) b
     CROSS JOIN LATERAL (SELECT -coalesce(sum(e.amount_cents), 0) revenue FROM finance.transaction t JOIN finance.entry e ON e.transaction_id = t.id
       JOIN finance.account a ON a.id = e.account_id AND a.kind = 'revenue' AND a.code NOT IN ('player_sales', 'debt_relief')
       WHERE t.club_id = c AND t.world_day > ($2::date - interval '1 year')::date AND t.world_day <= $2::date) r`, [clubIds, day]);
  return new Map(rows.map((r) => [r.club, {
    cashCents: BigInt(r.cash), loansCents: BigInt(r.loans), payablesCents: BigInt(r.payables), settlementCents: BigInt(r.settlement), revenueCents: BigInt(r.revenue), firstDay: r.first, distressSince: r.since,
  }]));
}

/** Quais destas chaves já foram lançadas em algum destes clubes, inclusive antes de uma importação do universo. */
export async function postedKeys(tx: Tx, clubIds: string[], keys: string[]): Promise<Set<string>> {
  const { rows } = await tx.query<{ k: string }>(
    `SELECT DISTINCT k FROM finance.transaction t, regexp_replace(t.idempotency_key, '^imported:[^:]*:', '') k
     WHERE club_id = ANY($1) AND k = ANY($2)`, [clubIds, keys]);
  return new Set(rows.map((r) => r.k));
}

/** Conferência: contas cujo saldo guardado difere da soma das partidas. O esperado é uma lista vazia. */
export async function balanceDrift(db: Db | Tx): Promise<{ accountId: string; stored: string; entries: string }[]> {
  return (await db.query<{ accountId: string; stored: string; entries: string }>(
    `SELECT a.id "accountId", a.balance_cents::text stored, coalesce(sum(e.amount_cents), 0)::text entries FROM finance.account a
     LEFT JOIN finance.entry e ON e.account_id = a.id GROUP BY a.id HAVING a.balance_cents <> coalesce(sum(e.amount_cents), 0) ORDER BY a.id`)).rows;
}

/** Soma de cada conta desde um dia, com o sinal do livro: receita é negativa. */
export async function earned(db: Db | Tx, clubId: string, from: string, codes: readonly string[]): Promise<Map<string, bigint>> {
  const { rows } = await db.query<{ code: string; cents: string }>(`SELECT a.code, sum(e.amount_cents)::text cents FROM finance.account a JOIN finance.entry e ON e.account_id = a.id JOIN finance.transaction t ON t.id = e.transaction_id
    WHERE a.club_id = $1 AND a.code = ANY($3) AND t.world_day >= $2 GROUP BY a.code`, [clubId, from, codes]);
  return new Map(rows.map((r) => [r.code, BigInt(r.cents)]));
}
