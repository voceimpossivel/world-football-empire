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

/** Tipos que cada consumidor deste processo pediu. */
export const subscriptions = new Map<string, readonly string[]>();

/** Quantos eventos ainda não chegaram a cada consumidor, e a idade do mais antigo. */
export async function pendingEvents(db: Db | Tx, consumers: Iterable<readonly [string, readonly string[]]> = subscriptions): Promise<{ consumer: string; pending: number; oldestSeconds: number }[]> {
  const { rows } = await db.query<{ consumer: string; pending: number; oldestSeconds: number }>(
    `SELECT s.consumer, count(e.id)::int pending, coalesce(extract(epoch FROM now() - min(e.occurred_at)), 0)::float8 "oldestSeconds"
     FROM jsonb_to_recordset($1) s(consumer text, types jsonb) CROSS JOIN LATERAL jsonb_array_elements_text(s.types) t(type)
     LEFT JOIN platform.event_cursor k ON k.consumer = s.consumer AND k.types @> ARRAY(SELECT jsonb_array_elements_text(s.types))
     LEFT JOIN platform.event e ON e.type = t.type AND e.position > coalesce(k.position, 0) AND NOT EXISTS (SELECT 1 FROM platform.event_consumption c WHERE c.consumer = s.consumer AND c.event_id = e.id)
     GROUP BY s.consumer ORDER BY s.consumer`, [JSON.stringify([...consumers].map(([consumer, types]) => ({ consumer, types })))]);
  return rows;
}

/** Entregas deste processo desde a última vez que o atalho andou. Sem registro, o processo acabou de subir e tenta logo. */
const sinceAdvance = new Map<string, number>();
const ADVANCE_EVERY = 100;

/**
 * Anda o atalho até o último evento antes do primeiro pendente. A posição sai da sequência antes de a transação terminar, então uma posição menor
 * pode aparecer depois de uma maior. A trava resolve: quando ela é concedida, não há publicação em curso, e toda posição futura será maior.
 * Não espera por ela, para não segurar quem publica: se alguém estiver publicando, fica para a próxima.
 */
async function advanceCursor(db: Db, consumer: string, types: readonly string[]): Promise<void> {
  try {
    await inTx(db, async (tx) => {
      await tx.query('LOCK TABLE platform.event IN SHARE MODE NOWAIT');
      await tx.query(
        `INSERT INTO platform.event_cursor AS k (consumer, types, position)
         SELECT $1, $2::text[], coalesce(
           (SELECT min(e.position) - 1 FROM platform.event e WHERE e.type = ANY($2::text[]) AND e.position > ${CURSOR}
              AND NOT EXISTS (SELECT 1 FROM platform.event_consumption c WHERE c.consumer = $1 AND c.event_id = e.id)),
           (SELECT max(position) FROM platform.event), 0)
         ON CONFLICT (consumer) DO UPDATE SET types = excluded.types, position = excluded.position, updated_at = now()
         WHERE (k.types, k.position) IS DISTINCT FROM (excluded.types, excluded.position)`, [consumer, types]);
    });
    sinceAdvance.set(consumer, 0);
  } catch (e) {
    if ((e as { code?: unknown }).code !== '55P03') throw e;
  }
}
/** Tudo até aqui já foi entregue a $1, se ele pede os tipos $2. */
const CURSOR = `coalesce((SELECT k.position FROM platform.event_cursor k WHERE k.consumer = $1 AND k.types @> $2::text[]), 0)`;

/**
 * Entrega os eventos pendentes a um consumidor, um por transação. Se o handler falhar,
 * efeito e registro de consumo são desfeitos juntos e o evento continua pendente. A ordem vale dentro de um universo:
 * o defeito para só os eventos daquele universo, os dos outros seguem, e os erros voltam a quem chamou no fim.
 */
export async function consume(db: Db, consumer: string, types: string[], handler: (tx: Tx, e: StoredEvent) => Promise<void>): Promise<number> {
  subscriptions.set(consumer, types);
  const stopped = new Set<string>(), errors: unknown[] = []; // sem universo, a fila é a '0'
  for (let n = 0; ;) {
    // A busca dos pendentes percorre o que veio depois do atalho: uma vez por lote, não por evento.
    const { rows } = await db.query<{ id: string; u: string }>(
      `SELECT id, coalesce(universe_id, 0) u FROM platform.event e WHERE type = ANY($2::text[]) AND position > ${CURSOR} AND coalesce(universe_id, 0) <> ALL($3::bigint[]) AND NOT EXISTS (SELECT 1 FROM platform.event_consumption c WHERE c.consumer = $1 AND c.event_id = e.id)
       ORDER BY position LIMIT 500`, [consumer, types, [...stopped]]);
    if (!rows.length) {
      if ((sinceAdvance.get(consumer) ?? ADVANCE_EVERY) >= ADVANCE_EVERY) await advanceCursor(db, consumer, types).catch((e: unknown) => { errors.push(e); });
      if (errors.length > 1) throw new AggregateError(errors, errors.map(String).join('; '));
      if (errors.length) throw errors[0];
      return n;
    }
    for (const { id, u } of rows) if (!stopped.has(u)) n += await inTx(db, async (tx) => {
      await tx.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [consumer]);
      const e = (await tx.query<StoredEvent>(
        `SELECT position, id, type, version, data FROM platform.event e
         WHERE id = $2 AND NOT EXISTS (SELECT 1 FROM platform.event_consumption c WHERE c.consumer = $1 AND c.event_id = e.id)`, [consumer, id])).rows[0];
      if (!e) return 0; // outro processo chegou antes
      await handler(tx, e);
      await tx.query('INSERT INTO platform.event_consumption (consumer, event_id) VALUES ($1,$2)', [consumer, e.id]);
      sinceAdvance.set(consumer, (sinceAdvance.get(consumer) ?? ADVANCE_EVERY) + 1);
      return 1;
    }).catch((e: unknown) => { stopped.add(u); errors.push(e); return 0; });
  }
}
