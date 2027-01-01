import type { Tx } from '../../platform/db.ts';
import { AppError } from '../../platform/errors.ts';
import { publish } from '../../platform/events.ts';

export interface UniverseClock { id: string; day: string; seed: string }

/** Trava o relógio do universo até o fim da transação. */
export async function lockUniverse(tx: Tx, id: string): Promise<UniverseClock> {
  const u = (await tx.query<{ day: string; seed: string | null }>('SELECT current_day::text "day", seed FROM world.universe WHERE id = $1 FOR UPDATE', [id])).rows[0];
  if (!u || u.seed === null) throw new AppError('invalid_request', ['universeId']);
  return { id, day: u.day, seed: u.seed };
}

/**
 * Começar um dia (start) e decidir no clube (act) se excluem: quem age espera o começo terminar e então enxerga o dia fechando; o começo espera
 * quem já está agindo. Vale até o fim da transação. Pegar antes de travar o universo.
 */
export async function lockDayStart(tx: Tx, id: string, as: 'start' | 'act'): Promise<void> {
  await tx.query(`SELECT pg_advisory_xact_lock${as === 'act' ? '_shared' : ''}(hashtextextended('wfe.day:' || $1::text, 0))`, [id]);
}

/** A mesma trava, para o que não depende de semente. Devolve o dia corrente. */
export async function lockDay(tx: Tx, id: string): Promise<string> {
  return (await tx.query<{ day: string }>('SELECT current_day::text "day" FROM world.universe WHERE id = $1 FOR UPDATE', [id])).rows[0]!.day;
}

/** Encerra o dia. Só vale se ele ainda for o corrente: quem chegar atrasado não avança o mundo duas vezes. */
export async function nextDay(tx: Tx, id: string, day: string): Promise<string> {
  const r = await tx.query<{ d: string }>('UPDATE world.universe SET current_day = current_day + 1 WHERE id = $1 AND current_day = $2::date RETURNING current_day::text d', [id, day]);
  if (!r.rows[0]) throw new AppError('conflict');
  await publish(tx, { type: 'world.day_advanced', version: 1, source: 'world', universeId: id, data: { closedDay: day, day: r.rows[0].d }, dedupeKey: `day-advanced:${id}:${day}` });
  return r.rows[0].d;
}
