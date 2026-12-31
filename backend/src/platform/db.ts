import pg from 'pg';
import { AsyncLocalStorage } from 'node:async_hooks';
import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { AppError } from './errors.ts';

export type Db = pg.Pool;
export type Tx = pg.PoolClient;

/**
 * Limites do servidor em produção: consulta presa ou rede morta viram erro em vez de segurar partidas e pedidos.
 * Migração, cópia e exportação usam connect sem eles, porque podem demorar de verdade.
 */
export const SERVER_LIMITS = { statement_timeout: 30_000, query_timeout: 35_000, connectionTimeoutMillis: 10_000, idle_in_transaction_session_timeout: 120_000, keepAlive: true } as const;

/** Partida ao vivo: a consulta desiste antes de vencer o prazo da partida (5 s), para retomar em vez de congelar. */
export const LIVE_LIMITS = { ...SERVER_LIMITS, statement_timeout: 3500, query_timeout: 4000, connectionTimeoutMillis: 4000 } as const;

export function connect(connectionString: string, limits: pg.PoolConfig = {}): Db {
  // JIT desligado: as consultas do dia do mundo levam dezenas a centenas de milissegundos, e compilá-las custava mais do que rodá-las.
  const pool = new pg.Pool({ connectionString, max: 10, options: '-c jit=off', ...limits });
  // Sem estes ouvintes, a queda do banco derruba o processo Node. Quem fez a consulta recebe o erro dela.
  pool.on('error', () => {});
  pool.on('connect', (c) => { c.on('error', () => {}); });
  return pool;
}

const guards = new AsyncLocalStorage<(tx: Tx) => Promise<void>>();
/** Toda transação de escrita aberta dentro de `work` passa antes por `check`, já dentro dela: o que ele travar vale até o COMMIT. */
export const guarded = <T>(check: (tx: Tx) => Promise<void>, work: () => Promise<T>): Promise<T> => guards.run(check, work);

/** readOnly: só leitura, sem o guarda (e sem consulta antes de `work`, que ainda pode escolher o isolamento). */
export async function inTx<T>(db: Db, work: (tx: Tx) => Promise<T>, readOnly = false): Promise<T> {
  const tx = await db.connect();
  let broken: Error | undefined;
  try {
    await tx.query('BEGIN');
    if (!readOnly) await guards.getStore()?.(tx);
    const out = await work(tx);
    await tx.query('COMMIT');
    return out;
  } catch (e) {
    // Se nem o ROLLBACK responde, a conexão morreu e não volta ao pool.
    await tx.query('ROLLBACK').catch((r: Error) => { broken = r; });
    throw e;
  } finally {
    tx.release(broken);
  }
}

const codeOf = (e: unknown): unknown => (e as { code?: unknown } | null)?.code;

/** Pedido de pessoa: enquanto espera uma trava, ele ocupa uma conexão que faz falta a todos. Passando de um instante, vira conflict, que se repete. */
/**
 * Para as consultas que leem o mundo inteiro. Pelos períodos, o banco espera poucas linhas e cruza as tabelas uma linha por vez,
 * quatro vezes mais devagar. Vale só para o que `work` consultar, e só dentro de transação.
 */
export async function overEverything<T>(tx: Db | Tx, work: () => Promise<T>): Promise<T> {
  await tx.query('SET LOCAL enable_nestloop = off');
  const out = await work();
  await tx.query('SET LOCAL enable_nestloop = on');
  return out;
}
export const inShortTx = <T>(db: Db, work: (tx: Tx) => Promise<T>, waitMs = 1500): Promise<T> => inTx(db, async (tx) => {
  await tx.query(`SELECT set_config('lock_timeout', $1, true)`, [String(waitMs)]);
  return work(tx);
}).catch((e: unknown) => { throw codeOf(e) === '55P03' ? new AppError('conflict') : e; });

/** Para o relógio do mundo: perder uma disputa de travas desfaz tudo e não é defeito. Só com trabalho que pode ser refeito do início. */
export async function inTxAgain<T>(db: Db, work: (tx: Tx) => Promise<T>, attempts = 4): Promise<T> {
  for (let n = 1; ; n++) try { return await inTx(db, work); } catch (e) {
    if (n >= attempts || (codeOf(e) !== '40P01' && codeOf(e) !== '40001')) throw e;
    await new Promise((ok) => setTimeout(ok, 50 * n));
  }
}

/**
 * Aplica as migrações novas e confere as antigas. Recusa, sem alterar nada, se um arquivo já aplicado mudou
 * ou sumiu, ou se o banco foi migrado por uma versão mais nova do código.
 */
export async function migrate(db: Db, dir = new URL('../../migrations/', import.meta.url)): Promise<string[]> {
  const files = new Map<string, { sql: string; checksum: string }>();
  for (const name of (await readdir(dir)).filter((f) => f.endsWith('.sql')).sort()) {
    const sql = (await readFile(new URL(name, dir), 'utf8')).replaceAll('\r\n', '\n'); // o Git no Windows troca as quebras de linha
    files.set(name, { sql, checksum: createHash('sha256').update(sql).digest('hex') });
  }
  const applied: string[] = [];
  await inTx(db, async (tx) => {
    await tx.query('SELECT pg_advisory_xact_lock(7203)');
    await tx.query('CREATE TABLE IF NOT EXISTS public.schema_migration (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now(), checksum text)');
    // Só altera a tabela se faltar a coluna: ALTER sem necessidade esperaria uma cópia de segurança em curso.
    if (!(await tx.query(`SELECT 1 FROM pg_attribute WHERE attrelid = 'public.schema_migration'::regclass AND attname = 'checksum' AND NOT attisdropped`)).rowCount)
      await tx.query('ALTER TABLE public.schema_migration ADD COLUMN checksum text');
    const done = new Map((await tx.query<{ name: string; checksum: string | null }>('SELECT name, checksum FROM public.schema_migration ORDER BY name')).rows.map((r) => [r.name, r.checksum]));
    const last = [...files.keys()].at(-1) ?? '';
    for (const [name, checksum] of done) {
      const file = files.get(name);
      if (!file) throw new Error(name > last ? `o banco tem a migração ${name}, que este código não conhece: use uma versão mais nova` : `a migração ${name} já foi aplicada, mas o arquivo sumiu`);
      if (checksum && checksum !== file.checksum) throw new Error(`a migração ${name} mudou depois de aplicada; restaure o arquivo original e crie outra migração`);
      // Aplicada antes de existir a soma, ou por um processo da versão anterior durante a troca.
      if (!checksum) await tx.query('UPDATE public.schema_migration SET checksum = $2 WHERE name = $1', [name, file.checksum]);
    }
    for (const [name, file] of files) {
      if (done.has(name)) continue;
      await tx.query(file.sql);
      await tx.query('INSERT INTO public.schema_migration (name, checksum) VALUES ($1,$2)', [name, file.checksum]);
      applied.push(name);
    }
  });
  return applied;
}
