import type { Tx } from './db.ts';

export type Fingerprint = Record<string, { rows: string; hash: string }>;

// O texto da linha depende destas opções; fixá-las torna o valor comparável entre servidores.
export const CANONICAL_TEXT = `SET LOCAL TimeZone = 'UTC'; SET LOCAL DateStyle = 'ISO, YMD'; SET LOCAL IntervalStyle = 'postgres'; SET LOCAL extra_float_digits = 1; SET LOCAL bytea_output = 'hex'`;

/** Contagem e soma de hash de cada tabela, sem depender da ordem das linhas. Chame em transação REPEATABLE READ. */
export async function fingerprint(tx: Tx): Promise<Fingerprint> {
  await tx.query(CANONICAL_TEXT);
  const { rows } = await tx.query<{ t: string }>(
    `SELECT format('%I.%I', n.nspname, c.relname) t FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
     WHERE c.relkind = 'r' AND c.relpersistence = 'p' AND n.nspname !~ '^pg_' AND n.nspname <> 'information_schema' ORDER BY 1`);
  const out: Fingerprint = {};
  for (const { t } of rows) {
    const r = await tx.query<{ rows: string; hash: string }>(`SELECT count(*)::text rows, coalesce(sum(hashtextextended(x::text, 0)::numeric), 0)::text hash FROM ${t} x`);
    out[t] = r.rows[0]!;
  }
  return out;
}

/** Tabelas que diferem, ou lista vazia. */
export const compare = (a: Fingerprint, b: Fingerprint): string[] =>
  [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((t) => a[t]?.rows !== b[t]?.rows || a[t]?.hash !== b[t]?.hash).sort();
