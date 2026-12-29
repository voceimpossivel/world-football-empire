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
export const publish = (tx: Tx, e: NewEvent): Promise<void> => publishMany(tx, [e]);

/** Vários de uma vez, na ordem da lista. */
export async function publishMany(tx: Tx, events: readonly NewEvent[]): Promise<void> {
  if (!events.length) return;
  await tx.query(
    `INSERT INTO platform.event (type, version, source, universe_id, data, dedupe_key)
     SELECT e->>'type', (e->>'version')::int, e->>'source', (e->>'universeId')::bigint, e->'data', e->>'dedupeKey'
     FROM jsonb_array_elements($1::jsonb) WITH ORDINALITY x(e, n) ORDER BY n ON CONFLICT (dedupe_key) DO NOTHING`, [JSON.stringify(events)]);
}

/**
 * Entrega os eventos pendentes a um consumidor, um por transação. Se o handler falhar,
 * efeito e registro de consumo são desfeitos juntos e o evento continua pendente.
 */
export async function consume(db: Db, consumer: string, types: string[], handler: (tx: Tx, e: StoredEvent) => Promise<void>): Promise<number> {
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
