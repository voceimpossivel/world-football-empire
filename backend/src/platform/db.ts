import pg from 'pg';
import { readdir, readFile } from 'node:fs/promises';

export type Db = pg.Pool;
export type Tx = pg.PoolClient;

export function connect(connectionString: string): Db {
  const pool = new pg.Pool({ connectionString, max: 10 });
  // Sem estes ouvintes, a queda do banco derruba o processo Node. Quem fez a consulta recebe o erro dela.
  pool.on('error', () => {});
  pool.on('connect', (c) => { c.on('error', () => {}); });
  return pool;
}

export async function inTx<T>(db: Db, work: (tx: Tx) => Promise<T>): Promise<T> {
  const tx = await db.connect();
  let broken: Error | undefined;
  try {
    await tx.query('BEGIN');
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

export async function migrate(db: Db): Promise<string[]> {
  const dir = new URL('../../migrations/', import.meta.url);
  const files = (await readdir(dir)).filter((f) => f.endsWith('.sql')).sort();
  const applied: string[] = [];
  await inTx(db, async (tx) => {
    await tx.query('SELECT pg_advisory_xact_lock(7203)');
    await tx.query('CREATE TABLE IF NOT EXISTS public.schema_migration (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())');
    const { rows } = await tx.query<{ name: string }>('SELECT name FROM public.schema_migration');
    const done = new Set(rows.map((r) => r.name));
    for (const f of files) {
      if (done.has(f)) continue;
      await tx.query(await readFile(new URL(f, dir), 'utf8'));
      await tx.query('INSERT INTO public.schema_migration (name) VALUES ($1)', [f]);
      applied.push(f);
    }
  });
  return applied;
}
