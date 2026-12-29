import type { Db, Tx } from '../../platform/db.ts';
import { AppError } from '../../platform/errors.ts';
import { lockUniverse, type UniverseClock } from './service.ts';

export const SPEEDS = [1, 2, 4, 8] as const;
export type Speed = (typeof SPEEDS)[number];
/** Segundos contados do começo do dia. */
export interface PaceSettings { daySeconds: number; lineupSeconds: number; kickoffSeconds: number[]; speed: Speed }

/** O que se mostra a quem joga. Com o mundo pausado, nenhuma hora está marcada. */
export interface PaceView {
  paused: boolean; speed: number; daySeconds: number;
  /** Até quando a escalação salva ainda vale, e para que dia: depois que as do dia corrente fecham, o prazo é o do dia seguinte. */
  lineups: { day: string; closeAt: string | null };
  /** Horários das partidas ao vivo do dia corrente. */
  kickoffsAt: string[];
  /** Quando o dia corrente fecha. Uma partida ao vivo ainda em jogo o segura além desta hora. */
  nextCloseAt: string | null;
}

const at = (seconds: string): string => `p.day_starts_at + ${seconds} * interval '1 s'`;

export async function paceOf(db: Db | Tx, universeIds: readonly string[]): Promise<Map<string, PaceView>> {
  const { rows } = await db.query<{ id: string; paused: boolean; speed: number; day_seconds: number; day: string; lineups: Date; kicks: Date[]; closes: Date }>(
    `SELECT u.id, p.paused, p.speed, p.day_seconds, (u.current_day + o.n)::text "day", ${at('(p.lineup_seconds + o.n * p.day_seconds)')} lineups, ${at('p.day_seconds')} closes,
       ARRAY(SELECT ${at('k')} FROM unnest(p.kickoff_seconds) k ORDER BY k) kicks
     FROM world.pace p JOIN world.universe u ON u.id = p.universe_id CROSS JOIN LATERAL (SELECT (p.opened_day IS NOT DISTINCT FROM u.current_day)::int n) o WHERE u.id = ANY($1)`, [universeIds]);
  return new Map(rows.map((r) => [r.id, {
    paused: r.paused, speed: r.speed, daySeconds: r.day_seconds, lineups: { day: r.day, closeAt: r.paused ? null : r.lineups.toISOString() },
    kickoffsAt: r.paused ? [] : r.kicks.map((k) => k.toISOString()), nextCloseAt: r.paused ? null : r.closes.toISOString(),
  }]));
}

/** Cria ou troca o ritmo. Vale já para o dia corrente; partidas com hora marcada ficam como estavam. */
export async function setPace(tx: Tx, universeId: string, s: PaceSettings, startsAt?: Date): Promise<void> {
  await lockUniverse(tx, universeId); // recusa universo sem semente, que não pode andar
  await tx.query(
    `INSERT INTO world.pace AS p (universe_id, day_seconds, lineup_seconds, kickoff_seconds, speed, day_starts_at) VALUES ($1,$2,$3,$4,$5, coalesce($6, clock_timestamp()))
     ON CONFLICT (universe_id) DO UPDATE SET day_seconds = excluded.day_seconds, lineup_seconds = excluded.lineup_seconds, kickoff_seconds = excluded.kickoff_seconds, speed = excluded.speed,
       failures = 0, retry_at = NULL, day_starts_at = coalesce($6, CASE WHEN p.opened_day = (SELECT current_day FROM world.universe WHERE id = $1) THEN p.day_starts_at ELSE excluded.day_starts_at END)`,
    [universeId, s.daySeconds, s.lineupSeconds, s.kickoffSeconds, s.speed, startsAt ?? null]);
}

/** Pausar segura a abertura e o fechamento; partida já marcada segue até o fim. */
export async function pausePace(tx: Tx, universeId: string, paused: boolean): Promise<void> {
  await lockUniverse(tx, universeId);
  if (!(await tx.query('UPDATE world.pace SET paused = $2, failures = 0, retry_at = NULL WHERE universe_id = $1', [universeId, paused])).rowCount) throw new AppError('invalid_request', ['universeId']);
}

export interface PaceState { opened: boolean; paused: boolean; failures: number; openDue: boolean; missed: boolean; closeDue: boolean }
/** Pelo relógio do banco, o mesmo para todos os servidores. missed: o primeiro horário do dia passou sem as escalações terem fechado. */
export async function paceState(db: Db | Tx, universeId: string): Promise<PaceState | null> {
  const { rows } = await db.query<PaceState>(
    `SELECT p.opened_day IS NOT DISTINCT FROM u.current_day opened, p.paused, p.failures, clock_timestamp() >= ${at('p.lineup_seconds')} "openDue",
       clock_timestamp() > ${at('p.kickoff_seconds[1]')} missed, clock_timestamp() >= ${at('p.day_seconds')} "closeDue"
     FROM world.pace p JOIN world.universe u ON u.id = p.universe_id WHERE p.universe_id = $1`, [universeId]);
  return rows[0] ?? null;
}

/** Universos em que pode haver o que fazer agora. Quem falhou espera a hora de tentar de novo. */
export async function pacedUniverses(db: Db): Promise<string[]> {
  return (await db.query<{ id: string }>(
    `SELECT p.universe_id id FROM world.pace p JOIN world.universe u ON u.id = p.universe_id WHERE (p.retry_at IS NULL OR p.retry_at <= clock_timestamp())
       AND (p.opened_day = u.current_day OR (NOT p.paused AND clock_timestamp() >= ${at('p.lineup_seconds')})) ORDER BY p.universe_id`)).rows.map((r) => r.id);
}

/** Na transação que cria as partidas do dia: fecha as escalações e devolve os horários. Quem perdeu a vez recebe conflict. */
export async function markOpened(tx: Tx, u: UniverseClock): Promise<{ kickoffs: Date[]; speed: number }> {
  const s = (await tx.query('SELECT 1 FROM world.pace WHERE universe_id = $1 FOR UPDATE', [u.id])).rowCount ? await paceState(tx, u.id) : null;
  if (!s || s.opened || s.paused || !s.openDue || s.missed) throw new AppError('conflict');
  return (await tx.query<{ kickoffs: Date[]; speed: number }>(
    `UPDATE world.pace p SET opened_day = $2 WHERE universe_id = $1 RETURNING speed, ARRAY(SELECT ${at('k')} FROM unnest(p.kickoff_seconds) k ORDER BY k) kickoffs`, [u.id, u.day])).rows[0]!;
}

/**
 * Regra de atraso: o tempo perdido não é recuperado. O dia a abrir começa na hora em que começaria, e se o fechamento das escalações já ficou
 * para trás, um número inteiro de dias depois. Assim os horários não derivam, e ninguém volta de uma queda com vários dias jogados em seguida.
 * after: segundos entre o começo guardado e o do dia a abrir.
 */
async function reschedule(tx: Tx | Db, universeId: string, after: string): Promise<void> {
  await tx.query(
    `UPDATE world.pace p SET day_starts_at = p.day_starts_at + (${after} + p.day_seconds * greatest(0, ceil(
       extract(epoch FROM clock_timestamp() - (p.day_starts_at + (${after} + p.lineup_seconds) * interval '1 s')) / p.day_seconds))) * interval '1 s' WHERE universe_id = $1`, [universeId]);
}
/** Na transação que fecha o dia. Não faz nada em universo sem ritmo. */
export const startNextDay = (tx: Tx, universeId: string): Promise<void> => reschedule(tx, universeId, 'p.day_seconds');
/** Para o dia que não abriu a tempo: marca o próximo horário possível. */
export async function skipMissed(tx: Tx, universeId: string): Promise<void> {
  const u = await lockUniverse(tx, universeId), s = await paceState(tx, u.id);
  if (s && !s.opened && s.missed) await reschedule(tx, universeId, '0');
}

export async function paceFailed(db: Db, universeId: string, message: string): Promise<void> {
  await db.query(`UPDATE world.pace SET failures = failures + 1, last_error = $2, retry_at = clock_timestamp() + least(600, 5 * 2 ^ least(failures, 10)) * interval '1 s' WHERE universe_id = $1`, [universeId, message.slice(0, 500)]);
}
export async function paceHealthy(db: Db, universeId: string): Promise<void> {
  await db.query('UPDATE world.pace SET failures = 0, last_error = NULL, retry_at = NULL WHERE universe_id = $1 AND failures > 0', [universeId]);
}
