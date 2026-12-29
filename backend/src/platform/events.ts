import { inTx, type Db, type Tx } from './db.ts';

export interface NewEvent {
  type: string;
  version: number;
  source: string;
  universeId?: string;
  data: Record<string, unknown>;
  /** Mesma chave, mesmo fato: a segunda publicação é ignorada. */
  dedupeKey?: string;
}
export interface StoredEvent { position: string; id: string; type: string; version: number; data: Record<string, unknown> }

/** Publica na transação do chamador: o evento existe se, e somente se, a mudança existir. */
export async function publish(tx: Tx, e: NewEvent): Promise<void> {
  await tx.query(
    `INSERT INTO platform.event (type, version, source, universe_id, data, dedupe_key)
     VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT (dedupe_key) DO NOTHING`,
    [e.type, e.version, e.source, e.universeId ?? null, e.data, e.dedupeKey ?? null],
  );
}

/** Tipos que cada consumidor deste processo pediu. */
export const subscriptions = new Map<string, readonly string[]>();

/** Quantos eventos ainda não chegaram a cada consumidor, e a idade do mais antigo. */
export async function pendingEvents(db: Db | Tx, consumers: Iterable<readonly [string, readonly string[]]> = subscriptions): Promise<{ consumer: string; pending: number; oldestSeconds: number }[]> {
  const { rows } = await db.query<{ consumer: string; pending: number; oldestSeconds: number }>(
    `SELECT s.consumer, count(e.id)::int pending, coalesce(extract(epoch FROM now() - min(e.occurred_at)), 0)::float8 "oldestSeconds"
     FROM jsonb_to_recordset($1) s(consumer text, types jsonb) CROSS JOIN LATERAL jsonb_array_elements_text(s.types) t(type)
     LEFT JOIN platform.event e ON e.type = t.type AND NOT EXISTS (SELECT 1 FROM platform.event_consumption c WHERE c.consumer = s.consumer AND c.event_id = e.id)
     GROUP BY s.consumer ORDER BY s.consumer`, [JSON.stringify([...consumers].map(([consumer, types]) => ({ consumer, types })))]);
  return rows;
}

/**
 * Entrega os eventos pendentes a um consumidor, um por transação. Se o handler falhar,
 * efeito e registro de consumo são desfeitos juntos e o evento continua pendente.
 */
export async function consume(db: Db, consumer: string, types: string[], handler: (tx: Tx, e: StoredEvent) => Promise<void>): Promise<number> {
  subscriptions.set(consumer, types);
  for (let n = 0; ; n++) {
    const found = await inTx(db, async (tx) => {
      await tx.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [consumer]);
      const { rows } = await tx.query<StoredEvent>(
        `SELECT position, id, type, version, data FROM platform.event e
         WHERE type = ANY($2) AND NOT EXISTS (SELECT 1 FROM platform.event_consumption c WHERE c.consumer = $1 AND c.event_id = e.id)
         ORDER BY position LIMIT 1`, [consumer, types]);
      const e = rows[0];
      if (!e) return false;
      await handler(tx, e);
      await tx.query('INSERT INTO platform.event_consumption (consumer, event_id) VALUES ($1,$2)', [consumer, e.id]);
      return true;
    });
    if (!found) return n;
  }
}
