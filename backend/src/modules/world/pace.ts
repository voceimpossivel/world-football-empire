import type { Db, Tx } from '../../platform/db.ts';
import { AppError } from '../../platform/errors.ts';
import { lockUniverse, type UniverseClock } from './service.ts';

export const SPEEDS = [1, 2, 4, 8] as const;
export type Speed = (typeof SPEEDS)[number];
/** Segundos contados do começo do dia. */
export interface PaceSettings { daySeconds: number; lineupSeconds: number; kickoffSeconds: number[]; speed: Speed; /** O mundo anda quando as pessoas mandam, e não pela hora. */ byHand?: boolean }

/** O que se mostra a quem joga. Com o mundo pausado, nenhuma hora está marcada. */
export interface PaceView {
  paused: boolean; speed: number; daySeconds: number;
  /** Anda quando as pessoas mandam. goingTo: o dia em que ele para; nulo, está parado. */
  byHand: boolean; goingTo: string | null;
  /** Até quando a escalação salva ainda vale, e para que dia: depois que as do dia corrente fecham, o prazo é o do dia seguinte. */
  lineups: { day: string; closeAt: string | null };
  /** Horários das partidas ao vivo do dia corrente. */
  kickoffsAt: string[];
  /** Quando o dia corrente fecha. Uma partida ao vivo ainda em jogo o segura além desta hora. */
  nextCloseAt: string | null;
}

/** Está andando por ordem das pessoas. */
const GOING = '(p.by_hand AND coalesce(p.go_until > u.current_day, false))';
/** Sem hora marcada: pausado, ou à mão e sem ordem de andar. O dia que já abriu termina sozinho. */
const PAUSED = `(p.halted OR p.paused OR (p.by_hand AND NOT ${GOING} AND p.opened_day IS DISTINCT FROM u.current_day))`;
/** Segundos entre a ordem de jogar e o apito, para dar tempo de abrir a partida. */
const HAND_KICKOFF = 20;
const at = (seconds: string): string => `p.day_starts_at + ${seconds} * interval '1 s'`;

export async function paceOf(db: Db | Tx, universeIds: readonly string[]): Promise<Map<string, PaceView>> {
  const { rows } = await db.query<{ id: string; paused: boolean; speed: number; day_seconds: number; by_hand: boolean; going: string | null; day: string; lineups: Date; kicks: Date[]; closes: Date }>(
    `SELECT u.id, p.paused OR p.by_hand paused, p.speed, p.day_seconds, p.by_hand, CASE WHEN ${GOING} THEN p.go_until::text END going, (u.current_day + o.n)::text "day", ${at('(p.lineup_seconds + o.n * p.day_seconds)')} lineups, ${at('p.day_seconds')} closes,
       ARRAY(SELECT ${at('k')} FROM unnest(p.kickoff_seconds) k ORDER BY k) kicks
     FROM world.pace p JOIN world.universe u ON u.id = p.universe_id CROSS JOIN LATERAL (SELECT (p.opened_day IS NOT DISTINCT FROM u.current_day)::int n) o WHERE u.id = ANY($1)`, [universeIds]);
  return new Map(rows.map((r) => [r.id, {
    paused: r.paused, speed: r.speed, daySeconds: r.day_seconds, byHand: r.by_hand, goingTo: r.going, lineups: { day: r.day, closeAt: r.paused ? null : r.lineups.toISOString() },
    kickoffsAt: r.paused ? [] : r.kicks.map((k) => k.toISOString()), nextCloseAt: r.paused ? null : r.closes.toISOString(),
  }]));
}

/** Cria ou troca o ritmo. Vale já para o dia corrente; partidas com hora marcada ficam como estavam. */
export async function setPace(tx: Tx, universeId: string, s: PaceSettings, startsAt?: Date): Promise<void> {
  await lockUniverse(tx, universeId); // recusa universo sem semente, que não pode andar
  await tx.query(
    `INSERT INTO world.pace AS p (universe_id, day_seconds, lineup_seconds, kickoff_seconds, speed, day_starts_at, by_hand) VALUES ($1,$2,$3,$4,$5, coalesce($6, clock_timestamp()), $7)
     ON CONFLICT (universe_id) DO UPDATE SET day_seconds = excluded.day_seconds, lineup_seconds = excluded.lineup_seconds, kickoff_seconds = excluded.kickoff_seconds, speed = excluded.speed, by_hand = excluded.by_hand, go_until = NULL,
       failures = 0, retry_at = NULL, day_starts_at = coalesce($6, CASE WHEN p.opened_day = (SELECT current_day FROM world.universe WHERE id = $1) THEN p.day_starts_at ELSE excluded.day_starts_at END)`,
    [universeId, s.daySeconds, s.lineupSeconds, s.kickoffSeconds, s.speed, startsAt ?? null, s.byHand ?? false]);
}

/** Até que dia um mundo à mão pode andar; nulo o para. Em mundo com hora marcada, ou sem ritmo, não faz nada. */
export async function goUntil(tx: Tx, universeId: string, day: string | null): Promise<void> {
  await tx.query('UPDATE world.pace SET go_until = $2, failures = 0, retry_at = NULL WHERE universe_id = $1 AND by_hand AND go_until IS DISTINCT FROM $2::date', [universeId, day]);
}
/** Mundo encerrado: não anda mais, nem termina o dia aberto. */
export async function stopPace(tx: Tx, universeId: string): Promise<void> {
  await tx.query('DELETE FROM world.pace WHERE universe_id = $1', [universeId]);
}

/** Mundo fechado que ainda pode voltar: o ritmo fica guardado. Na volta, o dia recomeça a contar de agora. */
export async function haltPace(tx: Tx, universeId: string, halted: boolean): Promise<void> {
  await tx.query('UPDATE world.pace SET halted = $2, go_until = NULL, failures = 0, retry_at = NULL, day_starts_at = CASE WHEN $2 THEN day_starts_at ELSE clock_timestamp() END WHERE universe_id = $1', [universeId, halted]);
}

/** Passa um mundo com hora marcada para o comando das pessoas; o dia já aberto termina. */
export async function handOver(tx: Tx, universeId: string): Promise<void> {
  await tx.query('UPDATE world.pace SET by_hand = true, paused = false, go_until = NULL, failures = 0, retry_at = NULL WHERE universe_id = $1 AND NOT by_hand', [universeId]);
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
    `SELECT p.opened_day IS NOT DISTINCT FROM u.current_day opened, ${PAUSED} paused, p.failures, (p.by_hand OR clock_timestamp() >= ${at('p.lineup_seconds')}) "openDue",
       (NOT p.by_hand AND clock_timestamp() > ${at('p.kickoff_seconds[1]')}) missed, (p.by_hand OR clock_timestamp() >= ${at('p.day_seconds')}) "closeDue"
     FROM world.pace p JOIN world.universe u ON u.id = p.universe_id WHERE p.universe_id = $1`, [universeId]);
  return rows[0] ?? null;
}

/** Universos em que pode haver o que fazer agora. Quem falhou espera a hora de tentar de novo. */
export async function pacedUniverses(db: Db): Promise<string[]> {
  return (await db.query<{ id: string }>(
    `SELECT p.universe_id id FROM world.pace p JOIN world.universe u ON u.id = p.universe_id WHERE NOT p.halted AND (p.retry_at IS NULL OR p.retry_at <= clock_timestamp())
       AND (p.opened_day = u.current_day OR (NOT p.paused AND (${GOING} OR (NOT p.by_hand AND clock_timestamp() >= ${at('p.lineup_seconds')})))) ORDER BY p.universe_id`)).rows.map((r) => r.id);
}

/** Na transação que cria as partidas do dia: fecha as escalações e devolve os horários. Quem perdeu a vez recebe conflict. */
export async function markOpened(tx: Tx, u: UniverseClock, /** Segundos até o primeiro apito num mundo por comando. */ lead = HAND_KICKOFF): Promise<{ kickoffs: Date[]; speed: number }> {
  const s = (await tx.query('SELECT 1 FROM world.pace WHERE universe_id = $1 FOR UPDATE', [u.id])).rowCount ? await paceState(tx, u.id) : null;
  if (!s || s.opened || s.paused || !s.openDue || s.missed) throw new AppError('conflict');
  return (await tx.query<{ kickoffs: Date[]; speed: number }>(
    `UPDATE world.pace p SET opened_day = $2 WHERE universe_id = $1 RETURNING speed, ARRAY(SELECT CASE WHEN p.by_hand THEN clock_timestamp() + ($3::int + k - p.kickoff_seconds[1]) * interval '1 s' ELSE ${at('k')} END FROM unnest(p.kickoff_seconds) k ORDER BY k) kickoffs`, [u.id, u.day, lead])).rows[0]!;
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

export async function paceFailed(db: Db, universeId: string, message: string, part: string | null = null): Promise<void> {
  await db.query(`UPDATE world.pace SET failures = failures + 1, failed_part = $3, last_error = $2, retry_at = clock_timestamp() + least(600, 5 * 2 ^ least(failures, 10)) * interval '1 s' WHERE universe_id = $1`, [universeId, message.slice(0, 500), part]);
}
/** O dia fechou deixando algo de lado. */
export async function markAside(tx: Tx, universeId: string, day: string): Promise<void> {
  await tx.query('UPDATE world.pace SET aside_day = $2 WHERE universe_id = $1', [universeId, day]);
}

type DayPart = 'games' | 'money' | 'unrest' | 'loans' | 'news' | 'other';
/** stalled: o dia falhou várias vezes e ainda não fechou. skipped: fechou há menos de uma semana do mundo deixando algo de lado. */
export async function dayTrouble(db: Db | Tx, universeId: string, today: string, after: number): Promise<{ trouble: 'stalled' | 'skipped' | null; stalledOn: DayPart | null }> {
  const r = (await db.query<{ stalled: boolean; skipped: boolean; part: DayPart | null }>('SELECT failures >= $3 stalled, coalesce(aside_day > $2::date - 7, false) skipped, failed_part part FROM world.pace WHERE universe_id = $1', [universeId, today, after])).rows[0];
  return { trouble: r?.stalled ? 'stalled' : r?.skipped ? 'skipped' : null, stalledOn: r?.stalled ? r.part ?? 'other' : null };
}

export async function paceHealthy(db: Db, universeId: string): Promise<void> {
  await db.query('UPDATE world.pace SET failures = 0, last_error = NULL, retry_at = NULL WHERE universe_id = $1 AND failures > 0', [universeId]);
}
