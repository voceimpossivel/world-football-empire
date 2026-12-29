import { connect, type Db, type Tx } from '../platform/db.ts';
import { SERVER_NAME } from '../platform/metrics.ts';
import { checkIntegrity, type Check } from './integrity.ts';

/** PROVISÓRIOS, como os limiares dos alertas. Uma tentativa que não pôde conferir se repete antes. */
export const WATCH = { everyHours: 24, retryHours: 1, sample: 20 } as const;
const LOCK = 7206;

/**
 * Confere o banco se a última conferência já venceu, e grava o resultado. Vale para todos os servidores juntos: um só confere por vez.
 * Usa uma conexão própria, sem limite de tempo: em um banco grande as somas do livro-caixa demoram mais do que um pedido da API pode.
 * Devolve nulo se não era hora ou se outro servidor já está conferindo.
 */
export async function watchIntegrity(url: string, now = (): Date => new Date(), sample: number = WATCH.sample): Promise<{ checks: Check[] } | { error: string } | null> {
  const db = connect(url);
  try {
    const lock = await db.connect();
    try {
      if (!(await lock.query<{ ok: boolean }>('SELECT pg_try_advisory_lock($1) ok', [LOCK])).rows[0]!.ok) return null;
      const started = now(), last = (await lock.query<{ at: Date; failed: boolean }>('SELECT finished_at at, error IS NOT NULL failed FROM platform.integrity_run ORDER BY finished_at DESC, id DESC LIMIT 1')).rows[0];
      if (last && started.getTime() - last.at.getTime() < (last.failed ? WATCH.retryHours : WATCH.everyHours) * 3_600_000) return null;
      let result: { checks: Check[] } | { error: string };
      try { result = { checks: await checkIntegrity(db, sample) }; } catch (e) { result = { error: ((e as Error).message || 'erro sem mensagem').slice(0, 500) }; }
      const finished = now();
      await lock.query('INSERT INTO platform.integrity_run (server, started_at, finished_at, checks, error) VALUES ($1,$2,$3,$4,$5)',
        [SERVER_NAME, started, finished < started ? started : finished, 'checks' in result ? JSON.stringify(result.checks) : null, 'error' in result ? result.error : null]);
      return result;
    } finally {
      // Só fechar a conexão solta a trava um instante depois, e quem perguntasse nesse meio-tempo acharia que alguém ainda confere.
      await lock.query('SELECT pg_advisory_unlock_all()').catch(() => {});
      lock.release(true);
    }
  } finally { await db.end(); }
}

/** A última conferência, como o resumo operacional a mostra. checkedAt: a última que terminou, mesmo que a mais nova tenha falhado. */
export interface IntegrityState { checkedAt: Date | null; ageHours: number | null; error: string | null; problems: { check: string; count: number; first: string }[] }
export async function integrityState(db: Db | Tx): Promise<IntegrityState | null> {
  const { rows } = await db.query<{ at: Date; age: number; checks: Check[] | null; error: string | null }>(
    `(SELECT finished_at at, extract(epoch FROM now() - finished_at)::float8 / 3600 age, checks, error, id FROM platform.integrity_run ORDER BY finished_at DESC, id DESC LIMIT 1)
     UNION (SELECT finished_at, extract(epoch FROM now() - finished_at)::float8 / 3600, checks, error, id FROM platform.integrity_run WHERE error IS NULL ORDER BY finished_at DESC, id DESC LIMIT 1) ORDER BY at DESC, id DESC`);
  if (!rows.length) return null;
  const good = rows.find((r) => r.checks);
  return {
    checkedAt: good?.at ?? null, ageHours: good ? Math.max(0, good.age) : null, error: rows[0]!.error,
    problems: (good?.checks ?? []).filter((c) => c.problems.length).map((c) => ({ check: c.name, count: c.problems.length, first: `${c.problems[0]!.id}: ${c.problems[0]!.detail}`.slice(0, 500) })),
  };
}
