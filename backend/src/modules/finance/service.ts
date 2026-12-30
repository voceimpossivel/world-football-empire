import type { Tx } from '../../platform/db.ts';
import { publishMany, type NewEvent } from '../../platform/events.ts';

export interface Posting {
  clubId: string;
  worldDay: string;
  description: string;
  idempotencyKey: string;
  /** Débito positivo, crédito negativo, em centavos. O banco recusa soma diferente de zero. */
  entries: { account: string; cents: bigint }[];
}

export interface Posted { id: string; replayed: boolean }

/** Plano de contas de todo clube. payables: o que o clube deveria ter pago e não pagou. settlement: dívida em acordo; debt_relief: o que os credores descontaram. */
const CHART = [
  ['cash', 'asset'], ['stadium', 'asset'], ['loans', 'liability'], ['payables', 'liability'], ['equity', 'equity'],
  ['settlement', 'liability'],
  ['tickets', 'revenue'], ['broadcasting', 'revenue'], ['sponsorship', 'revenue'], ['prizes', 'revenue'], ['player_sales', 'revenue'], ['debt_relief', 'revenue'], ['events', 'revenue'], ['stadium_rental', 'revenue'],
  ['wages', 'expense'], ['maintenance', 'expense'], ['operations', 'expense'], ['academy', 'expense'], ['interest', 'expense'], ['player_purchases', 'expense'], ['rent', 'expense'],
] as const;

/** Cria as contas que faltarem. Repetir não tem efeito. */
export async function openAccounts(tx: Tx, clubIds: string[]): Promise<void> {
  await tx.query(`INSERT INTO finance.account (club_id, code, kind)
    SELECT c, a.code, a.kind FROM unnest($1::bigint[]) c CROSS JOIN unnest($2::text[], $3::text[]) WITH ORDINALITY a(code, kind, n)
    WHERE NOT EXISTS (SELECT 1 FROM finance.account x WHERE x.club_id = c AND x.code = a.code) ORDER BY c, n ON CONFLICT (club_id, code) DO NOTHING`,
  [clubIds, CHART.map((a) => a[0]), CHART.map((a) => a[1])]);
}

export const postTransaction = async (tx: Tx, p: Posting): Promise<Posted> => (await postMany(tx, [p]))[0]!;

/**
 * Vários lançamentos com um número fixo de consultas. Cada um tem as garantias de postTransaction: chave repetida
 * (antes ou dentro da lista) devolve o original sem lançar de novo, soma zero conferida no commit e um evento por lançamento.
 * As respostas seguem a ordem da lista.
 */
export async function postMany(tx: Tx, postings: readonly Posting[]): Promise<Posted[]> {
  if (!postings.length) return [];
  const at = (clubId: string, key: string): string => `${clubId} ${key}`;
  const clubs = postings.map((p) => p.clubId), keys = postings.map((p) => p.idempotencyKey);
  const ins = await tx.query<{ id: string; club: string; key: string }>(
    `INSERT INTO finance.transaction (club_id, world_day, description, idempotency_key)
     SELECT c, d, t, k FROM unnest($1::bigint[], $2::date[], $3::text[], $4::text[]) WITH ORDINALITY x(c, d, t, k, n) ORDER BY n
     ON CONFLICT (club_id, idempotency_key) DO NOTHING RETURNING id, club_id club, idempotency_key "key"`,
    [clubs, postings.map((p) => p.worldDay), postings.map((p) => p.description), keys]);
  const fresh = new Map(ins.rows.map((r) => [at(r.club, r.key), r.id]));
  const known = new Map(fresh);
  if (fresh.size < postings.length) {
    const old = await tx.query<{ id: string; club: string; key: string }>(
      `SELECT t.id, t.club_id club, t.idempotency_key "key" FROM unnest($1::bigint[], $2::text[]) x(c, k)
       JOIN finance.transaction t ON t.club_id = x.c AND t.idempotency_key = x.k`, [clubs, keys]);
    for (const r of old.rows) known.set(at(r.club, r.key), r.id);
  }
  const lines: { club: string; id: string; account: string; cents: string }[] = [], events: NewEvent[] = [];
  const out = postings.map((p): Posted => {
    const k = at(p.clubId, p.idempotencyKey), id = known.get(k)!;
    if (!fresh.delete(k)) return { id, replayed: true };
    for (const e of p.entries) lines.push({ club: p.clubId, id, account: e.account, cents: e.cents.toString() });
    events.push({ type: 'finance.transaction_posted', version: 1, source: 'finance', data: { clubId: p.clubId, transactionId: id } });
    return { id, replayed: false };
  });
  if (lines.length) {
    const r = await tx.query(
      `INSERT INTO finance.entry (club_id, transaction_id, account_id, amount_cents)
       SELECT c, t, a.id, v FROM unnest($1::bigint[], $2::bigint[], $3::text[], $4::bigint[]) WITH ORDINALITY x(c, t, code, v, n)
       JOIN finance.account a ON a.club_id = x.c AND a.code = x.code ORDER BY n`,
      [lines.map((l) => l.club), lines.map((l) => l.id), lines.map((l) => l.account), lines.map((l) => l.cents)]);
    if (r.rowCount !== lines.length) {
      const { rows } = await tx.query<{ club: string; code: string }>('SELECT club_id club, code FROM finance.account WHERE club_id = ANY($1)', [clubs]);
      const exists = new Set(rows.map((a) => at(a.club, a.code)));
      throw new Error(`unknown account ${lines.find((l) => !exists.has(at(l.club, l.account)))?.account}`);
    }
  }
  await publishMany(tx, events);
  return out;
}

/** Débito positivo, crédito negativo. O saldo é mantido pelo banco a cada partida. */
export async function balance(tx: Tx, clubId: string, account: string): Promise<bigint> {
  const { rows } = await tx.query<{ s: string }>('SELECT balance_cents::text s FROM finance.account WHERE club_id = $1 AND code = $2', [clubId, account]);
  return BigInt(rows[0]?.s ?? 0);
}

/** Segura as contas destes clubes até o fim da transação: o saldo lido continua valendo quando o lançamento for gravado. */
export async function lockAccounts(tx: Tx, clubIds: string[]): Promise<void> {
  await tx.query('SELECT 1 FROM finance.account WHERE club_id = ANY($1) ORDER BY id FOR NO KEY UPDATE', [clubIds]);
}

/** Marca o mês (primeiro dia, AAAA-MM-01) como fechado. false: já estava. */
export async function claimMonth(tx: Tx, universeId: string, month: string): Promise<boolean> {
  return (await tx.query('INSERT INTO finance.closing (universe_id, month) VALUES ($1,$2) ON CONFLICT DO NOTHING', [universeId, month])).rowCount === 1;
}

/** Tamanho do mercado por país. measure só é chamada para países ainda sem medida. Com save, o valor medido fica gravado e nunca mais muda. */
export async function markets(tx: Tx, universeId: string, countryIds: string[], measure: (missing: string[]) => Promise<Map<string, number>>, save: boolean): Promise<Map<string, number>> {
  const known = new Map((await tx.query<{ c: string; s: number }>('SELECT country_id c, size_permille s FROM finance.market WHERE universe_id = $1', [universeId])).rows.map((r) => [r.c, r.s / 1000]));
  const missing = countryIds.filter((c) => !known.has(c));
  if (!missing.length) return known;
  const found = await measure(missing), sizes = missing.map((c) => Math.round((found.get(c) ?? 1) * 1000));
  for (const [i, c] of missing.entries()) known.set(c, sizes[i]! / 1000);
  if (save) await tx.query(`INSERT INTO finance.market (universe_id, country_id, size_permille) SELECT $1, c, s FROM unnest($2::bigint[], $3::int[]) x(c, s) ORDER BY c ON CONFLICT DO NOTHING`,
    [universeId, missing, sizes]);
  return known;
}
