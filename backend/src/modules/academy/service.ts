import { CEILING_GAIN } from './program.ts';
import type { Tx } from '../../platform/db.ts';
import { AppError } from '../../platform/errors.ts';
import { ATTRIBUTES, recordAttributes, type AttributeChange, type AttributeValues } from '../players/contract.ts';
import { coachDrill, isSetPiece, setPieceRaw, setPieceValue, type Drill } from './drill.ts';
import { advanceWeek, setPieceGain, drawCeiling, drawTraits, MODIFIER, NORMAL_CARE, paceReach, rating, type Athlete, type Focus, type Week } from './growth.ts';
import { conditionOf, FATIGUE, RECOVERY } from './condition.ts';
import { endRests, MINE, OWN_PLANS, OWN_WEEK } from './individual.ts';
import { estimatePotential } from './estimate.ts';
import { derive, textKey } from './random.ts';

/** seed é do atleta, inteiro de 0 a 2^53-1. Quem cria o atleta a deriva da semente do universo. */
export interface NewAthlete { playerId: string; seed: number; goalkeeper: boolean }
export interface TrainingPlan { teamId: string; weekStart: string; focus: Focus; intensity: number }
export interface PlayedMinutes { playerId: string; minutes: number }
/** Multiplicadores de 0,5 a 1,5; ausente é neutro. daysOutByPlayer: dias da semana, de 0 a 7, em que o atleta não pôde treinar. */
export interface WeekModifiers { environmentByTeam?: ReadonlyMap<string, number>; motivationByPlayer?: ReadonlyMap<string, number>; daysOutByPlayer?: ReadonlyMap<string, number>; ceilingByTeam?: ReadonlyMap<string, number> }
/** withoutAttributes: atletas com perfil mas sem nenhuma linha de atributos, que não evoluíram. */
export interface WeekResult { replayed: boolean; athletes: number; changed: number; withoutAttributes: number }

const FOCUSES: readonly Focus[] = ['balanced', 'physical', 'technical', 'tactical', 'goalkeeping'];
/** Equipe sem plano nenhum treina assim; atleta sem equipe não treina. */
export const DEFAULT_PLAN = { focus: 'balanced' as Focus, intensity: 50 };
const BATCH = 5000;
const DAY_MS = 86_400_000;

function dayNumber(day: string): number {
  const ms = /^\d{4}-\d\d-\d\d$/.test(day) ? Date.parse(`${day}T00:00:00Z`) : NaN;
  // O Date aceita 31 de fevereiro e segue em frente; aqui a data precisa existir.
  if (Number.isNaN(ms) || new Date(ms).toISOString().slice(0, 10) !== day) throw new AppError('invalid_request', ['day']);
  return ms / DAY_MS;
}
const addDays = (day: string, n: number): string => new Date((dayNumber(day) + n) * DAY_MS).toISOString().slice(0, 10);
/** 1970-01-05 foi segunda-feira. */
function weekNumber(weekStart: string): number {
  const n = (dayNumber(weekStart) - 4) / 7;
  if (!Number.isInteger(n)) throw new AppError('invalid_request', ['weekStart']);
  return n;
}

/** O relógio da academia de um universo novo. Repetir não tem efeito. */
export async function openClock(tx: Tx, universeId: string): Promise<void> {
  await tx.query('INSERT INTO academy.clock (universe_id) VALUES ($1) ON CONFLICT DO NOTHING', [universeId]);
}

/** Tranca o relógio do universo: dia, semana, minutos e planos entram um de cada vez. */
async function lockClock(tx: Tx, universeId: string): Promise<{ last_day: string | null; last_week: string | null }> {
  await openClock(tx, universeId);
  const { rows } = await tx.query<{ last_day: string | null; last_week: string | null }>(
    'SELECT last_day::text, last_week::text FROM academy.clock WHERE universe_id = $1 FOR UPDATE', [universeId]);
  return rows[0]!;
}

/** Sorteia e grava os fatores de atletas novos, descansados. Quem já tem perfil fica como está. Devolve quantos entraram. */
export async function createGrowthProfiles(tx: Tx, universeId: string, startsOn: string, athletes: readonly NewAthlete[]): Promise<number> {
  dayNumber(startsOn);
  for (const a of athletes) if (!Number.isSafeInteger(a.seed) || a.seed < 0) throw new AppError('invalid_request', ['seed']);
  let created = 0;
  for (let i = 0; i < athletes.length; i += BATCH) {
    const part = athletes.slice(i, i + BATCH), t = part.map((a) => drawTraits(a.seed));
    const { rows } = await tx.query<{ n: number }>(
      `WITH p AS (
         INSERT INTO academy.growth_profile (universe_id, starts_on, player_id, seed, goalkeeper, maturation_days, learning_days, physical, technical, mental, longevity)
         SELECT $1, $2::date, x.* FROM unnest($3::bigint[], $4::bigint[], $5::boolean[], $6::smallint[], $7::smallint[], $8::smallint[], $9::smallint[], $10::smallint[], $11::smallint[]) x
         ON CONFLICT (player_id) DO NOTHING RETURNING player_id, universe_id),
       g AS (INSERT INTO academy.progress (player_id, universe_id) SELECT * FROM p),
       c AS (INSERT INTO academy.condition (player_id, universe_id) SELECT * FROM p)
       SELECT count(*)::int n FROM p`,
      [universeId, startsOn, part.map((a) => a.playerId), part.map((a) => a.seed), part.map((a) => a.goalkeeper), t.map((x) => x.maturationDays),
        t.map((x) => x.learningDays), t.map((x) => x.physical), t.map((x) => x.technical), t.map((x) => x.mental), t.map((x) => x.longevity)]);
    created += rows[0]!.n;
  }
  return created;
}

/** Vale de weekStart (segunda-feira) até o próximo plano da equipe. Semana já começada não muda. Quem pode chamar é decidido fora daqui. */
export async function setTrainingPlan(tx: Tx, p: TrainingPlan): Promise<void> {
  weekNumber(p.weekStart);
  if (!FOCUSES.includes(p.focus)) throw new AppError('invalid_request', ['focus']);
  if (!Number.isInteger(p.intensity) || p.intensity < 0 || p.intensity > 100) throw new AppError('invalid_request', ['intensity']);
  const team = (await tx.query<{ universe_id: string }>('SELECT universe_id FROM clubs.team WHERE id = $1', [p.teamId])).rows[0];
  if (!team) throw new AppError('invalid_request', ['teamId']);
  // Universo antes da academia, a ordem de quem fecha o dia: ao contrário, um esperaria pelo outro para sempre.
  await tx.query('SELECT 1 FROM world.universe WHERE id = $1 FOR KEY SHARE', [team.universe_id]);
  const clock = await lockClock(tx, team.universe_id);
  if (clock.last_day !== null && clock.last_day >= p.weekStart) throw new AppError('invalid_request', ['weekStart']);
  await tx.query(
    `INSERT INTO academy.training_plan (team_id, universe_id, week_start, focus, intensity) VALUES ($1,$2,$3,$4,$5)
     ON CONFLICT (team_id, week_start) DO UPDATE SET focus = excluded.focus, intensity = excluded.intensity`,
    [p.teamId, team.universe_id, p.weekStart, p.focus, p.intensity]);
}

/**
 * Minutos de uma partida. Repetir a chamada não soma de novo; repetir com outro número é erro.
 * worldDay é o dia do jogo: quem chama o conhece, porque academy não lê partidas nem calendário.
 * Se o dia já foi processado, a carga entra no próximo, para não se perder.
 */
export async function recordMinutes(tx: Tx, matchId: string, played: readonly PlayedMinutes[], worldDay: string): Promise<number> {
  dayNumber(worldDay);
  if (!played.length) return 0;
  const ids = played.map((p) => p.playerId), minutes = played.map((p) => p.minutes);
  if (new Set(ids).size !== ids.length) throw new AppError('invalid_request', ['playerId']);
  if (minutes.some((m) => !Number.isInteger(m) || m < 0 || m > 150)) throw new AppError('invalid_request', ['minutes']);
  const found = await tx.query<{ universe_id: string; n: number }>('SELECT universe_id, count(*)::int n FROM players.player WHERE id = ANY($1::bigint[]) GROUP BY 1', [ids]);
  if (found.rows.length !== 1 || found.rows[0]!.n !== ids.length) throw new AppError('invalid_request', ['playerId']);
  const universe = found.rows[0]!.universe_id, { last_day } = await lockClock(tx, universe);
  const countsOn = last_day !== null && last_day >= worldDay ? addDays(last_day, 1) : worldDay;
  const { rowCount } = await tx.query(
    `INSERT INTO academy.match_minutes (match_id, universe_id, world_day, counts_on, player_id, minutes)
     SELECT $1, $2, $3, $4, x.* FROM unnest($5::bigint[], $6::smallint[]) x ON CONFLICT DO NOTHING`, [matchId, universe, worldDay, countsOn, ids, minutes]);
  const same = await tx.query<{ n: number }>(
    `SELECT count(*)::int n FROM academy.match_minutes m JOIN unnest($2::bigint[], $3::smallint[]) x (player_id, minutes) USING (player_id, minutes)
     WHERE m.match_id = $1 AND m.world_day = $4`, [matchId, ids, minutes, worldDay]);
  if (same.rows[0]!.n !== ids.length) throw new Error(`minutes of match ${matchId} were already recorded with other values`);
  return rowCount ?? 0;
}

/** O atleta deixa todas as equipes de hoje e passa a compor só `teamId` a partir de `on`. */
export async function movePlayer(tx: Tx, p: { universeId: string; playerId: string; teamId: string; on: string }): Promise<void> {
  dayNumber(p.on);
  await leaveSquads(tx, p.playerId, p.on);
  await tx.query('INSERT INTO academy.squad_member (universe_id, team_id, player_id, period) VALUES ($1,$2,$3,daterange($4::date, NULL))', [p.universeId, p.teamId, p.playerId, p.on]);
}

/** Empréstimo: compõe só `teamId` de `on` até a véspera de `back`, e só `backTo` dali em diante. */
export async function lendPlayer(tx: Tx, p: { universeId: string; playerId: string; teamId: string; on: string; back: string; backTo: string }): Promise<void> {
  await movePlayer(tx, p);
  await movePlayer(tx, { ...p, teamId: p.backTo, on: p.back });
}

/** Sai de todas as equipes: a partir do dia, não é de nenhuma. */
export async function leaveSquads(tx: Tx, playerId: string, on: string): Promise<void> {
  await tx.query('DELETE FROM academy.squad_member WHERE player_id = $1 AND lower(period) >= $2::date', [playerId, on]);
  await tx.query('UPDATE academy.squad_member SET period = daterange(lower(period), $2::date) WHERE player_id = $1 AND period @> $2::date', [playerId, on]);
}

/** Equipe em que cada atleta de `ids` treina no dia: a mais recente, se houver mais de uma. */
const TEAM_ON = (player: string, day: string): string =>
  `SELECT s.team_id FROM academy.squad_member s WHERE s.player_id = ${player} AND s.period @> ${day} ORDER BY lower(s.period) DESC NULLS LAST, s.team_id LIMIT 1`;
/** Plano em vigor de cada equipe na semana. */
const PLANS = (universe: string, weekStart: string): string =>
  `SELECT DISTINCT ON (team_id) team_id, focus, intensity FROM academy.training_plan WHERE universe_id = ${universe} AND week_start <= ${weekStart} ORDER BY team_id, week_start DESC`;

/** O que o dia pediu do atleta. Quem jogou não treinou: a intensidade só vale com minutos zerados. */
export interface DayLoad {
  playerId: string;
  /** Nome e nascimento: chave estável para sorteios. */
  key: string;
  ageDays: number; minutes: number; matchId: string | null; intensity: number;
  /** Antes da carga do dia, de 0 a 10000. */
  fatigue: number;
}
/**
 * Carga do dia dos atletas em atividade que `wanted` escolher, pela chave e pelos minutos; intensidade zero para quem não tem equipe.
 * O filtro vem antes porque o resto custa uma busca por atleta. Chamar antes de processDay, que troca o cansaço pelo do fim do dia.
 */
export async function loadsOn(tx: Tx, universeId: string, day: string, wanted: (key: string, minutes: number, id: string) => boolean): Promise<DayLoad[]> {
  const played = new Map((await tx.query<{ id: string; minutes: number; matchId: string }>(
    `SELECT player_id id, sum(minutes)::int minutes, max(match_id) "matchId" FROM academy.match_minutes WHERE universe_id = $1 AND counts_on = $2::date AND minutes > 0 GROUP BY 1`, [universeId, day])).rows.map((r) => [r.id, r]));
  const people = (await tx.query<{ id: string; key: string }>(
    `SELECT id, full_name || '|' || birth_date "key" FROM players.player WHERE universe_id = $1 AND (retired_on IS NULL OR retired_on > $2::date) ORDER BY id`, [universeId, day])).rows
    .filter((p) => wanted(p.key, played.get(p.id)?.minutes ?? 0, p.id));
  const { rows } = await tx.query<Omit<DayLoad, 'minutes' | 'matchId'>>(
    `WITH plan AS (${PLANS('$1', `date_trunc('week', $2::date)::date`)}), own AS (${OWN_PLANS('$1', '$2::date')})
     SELECT c.player_id "playerId", pl.full_name || '|' || pl.birth_date "key", $2::date - pl.birth_date "ageDays", c.fatigue,
       CASE WHEN t.team_id IS NULL THEN 0 ELSE least(100, coalesce(p.intensity, $3::int) * mine.training / 100) END intensity
     FROM academy.condition c JOIN academy.growth_profile g USING (player_id) JOIN players.player pl ON pl.id = c.player_id
     LEFT JOIN LATERAL (${TEAM_ON('c.player_id', '$2::date')}) t ON true LEFT JOIN plan p ON p.team_id = t.team_id LEFT JOIN own o ON o.team_id = t.team_id AND o.player_id = c.player_id
     CROSS JOIN LATERAL (${MINE('o.load', 'c.fatigue')}) mine
     WHERE c.player_id = ANY($4::bigint[]) AND g.starts_on <= $2::date ORDER BY c.player_id`, [universeId, day, DEFAULT_PLAN.intensity, people.map((p) => p.id)]);
  return rows.map((r) => ({ ...r, minutes: played.get(r.playerId)?.minutes ?? 0, matchId: played.get(r.playerId)?.matchId ?? null }));
}

/**
 * Recupera e cansa todos os atletas do universo em um dia. Repetir um dia já feito não muda nada; pular um dia é erro.
 * injured: quem passou o dia parado por lesão; não treina e perde ritmo. recoveryByTeam: pontos inteiros a mais que a noite recupera, pelo preparador físico.
 * Depois de processDay(D), a condição é a do fim do dia D: a escalação de D+1 a usa.
 */
export async function processDay(tx: Tx, universeId: string, day: string, injured: readonly string[] = [], recoveryByTeam: ReadonlyMap<string, number> = new Map()): Promise<{ replayed: boolean }> {
  dayNumber(day);
  const { last_day } = await lockClock(tx, universeId);
  if (last_day !== null && day <= last_day) return { replayed: true };
  if (last_day !== null && day !== addDays(last_day, 1)) throw new Error(`universe ${universeId}: day ${day} cannot follow ${last_day}`);
  await tx.query(
    `WITH plan AS (${PLANS('$1', `date_trunc('week', $2::date)::date`)}), own AS (${OWN_PLANS('$1', '$2::date')}),
     played AS (SELECT player_id, sum(minutes)::int minutes FROM academy.match_minutes WHERE universe_id = $1 AND counts_on = $2::date GROUP BY 1),
     n AS (SELECT c.player_id, least($3::int, c.fatigue - (c.fatigue * (rest.pct + coalesce(($16::jsonb ->> t.team_id::text)::int, 0) + CASE WHEN c.player_id = ANY($9::bigint[]) OR coalesce(m.minutes, 0) > 0 THEN 0 ELSE mine.rest END) + 99) / 100
         + CASE WHEN c.player_id = ANY($9::bigint[]) THEN $8::int WHEN coalesce(m.minutes, 0) > 0 THEN m.minutes * $5::int / 90
                WHEN t.team_id IS NULL THEN 0 ELSE least(100, coalesce(p.intensity, $7::int) * mine.training / 100) * $6::int / 100
                  + greatest(0, least(100, coalesce(p.intensity, $7::int) * mine.training / 100) - 50) * $17::int / 100 END) fatigue
       FROM academy.condition c JOIN academy.growth_profile g USING (player_id) JOIN players.player pl ON pl.id = c.player_id
       LEFT JOIN LATERAL (${TEAM_ON('c.player_id', '$2::date')}) t ON true
       LEFT JOIN plan p ON p.team_id = t.team_id LEFT JOIN played m ON m.player_id = c.player_id LEFT JOIN own o ON o.team_id = t.team_id AND o.player_id = c.player_id
       -- Os pontos da comissão vêm num objeto por equipe: como junção, o banco relia a lista inteira para cada atleta.
       CROSS JOIN LATERAL (${MINE('o.load', 'c.fatigue')}) mine
       -- A mesma conta de recoveryOf; a divisão inteira do banco também corta para zero.
       CROSS JOIN LATERAL (SELECT least($15::int, greatest($14::int, $4::int + (coalesce((SELECT a.stamina FROM players.attribute_history a
           WHERE a.player_id = c.player_id AND a.effective_on <= $2::date ORDER BY a.effective_on DESC LIMIT 1), $10::int) - $10::int) / $11::int
         - greatest(0, ($2::date - pl.birth_date) / 365 - $12::int) / $13::int)) pct) rest
       WHERE c.universe_id = $1 AND g.starts_on <= $2::date AND (pl.retired_on IS NULL OR pl.retired_on > $2::date))
     UPDATE academy.condition c SET fatigue = n.fatigue FROM n WHERE n.player_id = c.player_id AND n.fatigue <> c.fatigue`,
    [universeId, day, FATIGUE.max, RECOVERY.base, FATIGUE.match, FATIGUE.training, DEFAULT_PLAN.intensity, FATIGUE.injured, injured,
      RECOVERY.stamina, RECOVERY.perPoint, RECOVERY.prime, RECOVERY.perYear, RECOVERY.min, RECOVERY.max, JSON.stringify(Object.fromEntries(recoveryByTeam)), FATIGUE.hard]);
  await endRests(tx, universeId, day);
  await tx.query('UPDATE academy.clock SET last_day = $2 WHERE universe_id = $1', [universeId, day]);
  return { replayed: false };
}

/** Até que idade (em dias) quem está sem clube treina por conta própria, e com quanta carga (a de um clube vai de 0 a 100). */
const SOLO = { until: 24 * 365, intensity: 15 };
type WeekRow = { position: string; ai: boolean; drill: Drill | null; chosen: boolean; free_kick: number; penalty: number; player_id: string; age_days: number; gained: number; team_id: string | null; focus: Focus | null; intensity: number | null; share: number; minutes: number } & Record<string, unknown>;

function modifier(map: ReadonlyMap<string, number> | undefined, key: string | null): number {
  const x = (key === null ? undefined : map?.get(key)) ?? 1;
  if (!(x >= MODIFIER.min && x <= MODIFIER.max)) throw new AppError('invalid_request', ['modifiers']);
  return x;
}
const pick = (r: Record<string, unknown>, prefix: string): AttributeValues => Object.fromEntries(ATTRIBUTES.map((a) => [a, r[prefix + a]])) as AttributeValues;

/** O que cada atleta leva para a semana: o mesmo que a virada usa, para a previsão não contar outra história. */
async function weekRows(tx: Tx, universeId: string, p: { weekStart: string; sunday: string; playedUntil: string; effectiveOn: string; after: string; batch: number; players?: readonly string[] }): Promise<WeekRow[]> {
return (await tx.query<WeekRow>(
    `WITH b AS MATERIALIZED (
       SELECT g.*, pl.position, $3::date - pl.birth_date age_days FROM academy.growth_profile g JOIN players.player pl ON pl.id = g.player_id
       WHERE g.universe_id = $1 AND g.player_id > $5 AND ($8::bigint[] IS NULL OR g.player_id = ANY($8)) AND g.starts_on <= $2::date AND (pl.retired_on IS NULL OR pl.retired_on > $2::date)
       ORDER BY g.player_id LIMIT $6),
     plan AS (${PLANS('$1', '$2::date')}), own AS (${OWN_WEEK('$1', '$2::date')}),
     drills AS (SELECT DISTINCT ON (team_id, player_id) team_id, player_id, drill FROM academy.drill WHERE universe_id = $1 AND starts_on <= $3::date ORDER BY team_id, player_id, starts_on DESC),
     played AS (SELECT player_id, sum(minutes)::int minutes FROM academy.match_minutes WHERE universe_id = $1 AND counts_on BETWEEN $7::date - 6 AND $7::date GROUP BY 1)
     SELECT b.player_id, b.age_days, b.seed::float8 seed, b.goalkeeper, b.maturation_days "maturationDays", b.learning_days "learningDays",
       b.physical, b.technical, b.mental, b.longevity, top.ceiling::float8 ceiling, coalesce(up.points, 0)::float8 gained, t.team_id, coalesce(own.focus, plan.focus) focus, plan.intensity, coalesce(own.share, 1)::float8 share, coalesce(played.minutes, 0) minutes, b.position, drills.drill, drills.player_id IS NOT NULL chosen,
       coalesce(sp.free_kick, 0) free_kick, coalesce(sp.penalty, 0) penalty,
       coalesce((SELECT c.control = 'ai' FROM clubs.team ct JOIN clubs.club c ON c.id = ct.club_id WHERE ct.id = t.team_id), false) ai, (SELECT category FROM clubs.team WHERE id = t.team_id) = 'men_first' senior,
       ${ATTRIBUTES.map((a) => `h.${a} v_${a}, r.${a} r_${a}`).join(', ')}
     FROM b JOIN academy.progress r ON r.player_id = b.player_id LEFT JOIN academy.growth_ceiling top ON top.player_id = b.player_id LEFT JOIN academy.ceiling_gain up ON up.player_id = b.player_id
     LEFT JOIN LATERAL (SELECT * FROM players.attribute_history h WHERE h.player_id = b.player_id AND h.effective_on < $4::date ORDER BY h.effective_on DESC LIMIT 1) h ON true
     LEFT JOIN LATERAL (${TEAM_ON('b.player_id', '$3::date')}) t ON true
     LEFT JOIN plan ON plan.team_id = t.team_id LEFT JOIN own ON own.team_id = t.team_id AND own.player_id = b.player_id LEFT JOIN played ON played.player_id = b.player_id
     LEFT JOIN drills ON drills.team_id = t.team_id AND drills.player_id = b.player_id LEFT JOIN academy.set_piece sp ON sp.player_id = b.player_id
     ORDER BY b.player_id`, [universeId, p.weekStart, p.sunday, p.effectiveOn, p.after, p.batch, p.playedUntil, p.players ?? null])).rows;
}

function weekOf(r: WeekRow, p: { drill: Drill | null; week: number; missed: number; modifiers: WeekModifiers }): Week {
  return {
    drill: p.drill,
    ageDays: r.age_days, week: p.week, minutes: r.minutes, senior: r['senior'] === true,
    focus: r.focus ?? DEFAULT_PLAN.focus, // Semana toda parado e sem jogo: o modelo já tira um pouco do físico, e é por aí que a lesão longa cobra.
    // Garoto sem clube treina por conta própria, mais leve; do adulto sem clube o modelo continua tirando.
    intensity: r.team_id === null ? (r.age_days < SOLO.until ? SOLO.intensity : 0) : (Math.min(100, (r.intensity ?? DEFAULT_PLAN.intensity) * r.share) * (7 - p.missed)) / 7,
    environment: modifier(p.modifiers.environmentByTeam, r.team_id), motivation: modifier(p.modifiers.motivationByPlayer, r.player_id),
  };
}

/** Semanas que a previsão olha à frente. */
export const FORECAST_WEEKS = 26;
/** Quanto do próximo ponto o treino individual já juntou (0 a 1) e em quantas semanas ele vem no ritmo de hoje (null: não vem em meio ano). */
export interface DrillForecast { toNext: number; weeks: number | null }

export async function drillForecasts(tx: Tx, universeId: string, day: string, drills: ReadonlyMap<string, Drill>): Promise<Map<string, DrillForecast>> {
  const out = new Map<string, DrillForecast>();
  if (!drills.size) return out;
  const monday = addDays(day, -((new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7)), ids = [...drills.keys()];
  const rows = await weekRows(tx, universeId, { weekStart: monday, sunday: addDays(monday, 6), playedUntil: day, effectiveOn: addDays(day, 1), after: '0', batch: ids.length, players: ids });
  const week = weekNumber(monday);
  for (const r of rows) {
    if (r['v_pace'] === null) continue;
    const drill = drills.get(r.player_id)!;
    let values = pick(r, 'v_'), carry = pick(r, 'r_');
    if (isSetPiece(drill)) {
      let bonus = drill === 'freeKick' ? r.free_kick : r.penalty;
      const at = (b: number): number => setPieceValue(drill, values, b), now = at(bonus);
      const intensity = Math.min(100, (r.intensity ?? DEFAULT_PLAN.intensity) * r.share);
      let weeks: number | null = null;
      for (let k = 1; k <= FORECAST_WEEKS && weeks === null; k++) {
        bonus += setPieceGain(r.age_days + 7 * k, intensity, bonus);
        if (at(bonus) > now) weeks = k;
      }
      out.set(r.player_id, { toNext: (setPieceRaw(drill, values, drill === 'freeKick' ? r.free_kick : r.penalty) + .5) % 1, weeks });
      continue;
    }
    const athlete = r as unknown as Athlete, now = values[drill], toNext = Math.max(0, carry[drill]) / 1_000_000;
    athlete.ceiling = Math.min(100, (r['ceiling'] === null ? drawCeiling(athlete, rating(values, athlete.goalkeeper), r.age_days) : athlete.ceiling) + r.gained);
    let weeks: number | null = null;
    for (let k = 0; k < FORECAST_WEEKS && weeks === null; k++) {
      // Sem a sorte da semana: é o ritmo, não uma promessa.
      ({ values, carry } = advanceWeek(athlete, { ...weekOf(r, { drill, week: week + k, missed: 0, modifiers: {} }), ageDays: r.age_days + 7 * k }, values, carry, 0));
      if (values[drill] > now) weeks = k + 1;
    }
    out.set(r.player_id, { toNext, weeks });
  }
  return out;
}

/**
 * Aplica a semana de weekStart (segunda-feira) a domingo; os sete dias já precisam ter passado por processDay.
 * Os novos atributos valem a partir da segunda seguinte. Repetir uma semana já feita não muda nada; pular uma é erro.
 */
export async function processWeek(tx: Tx, universeId: string, weekStart: string, modifiers: WeekModifiers = {}, batch = BATCH): Promise<WeekResult> {
  const week = weekNumber(weekStart), result: WeekResult = { replayed: false, athletes: 0, changed: 0, withoutAttributes: 0 };
  const { last_day, last_week } = await lockClock(tx, universeId);
  if (last_week !== null && weekStart <= last_week) return { ...result, replayed: true };
  if (last_week !== null && weekStart !== addDays(last_week, 7)) throw new Error(`universe ${universeId}: week ${weekStart} cannot follow ${last_week}`);
  const sunday = addDays(weekStart, 6), effectiveOn = addDays(weekStart, 7);
  if (last_day === null || last_day < sunday) throw new Error(`universe ${universeId}: week ${weekStart} is not over (last day ${last_day})`);
  for (let after = '0'; ;) {
    const rows = await weekRows(tx, universeId, { weekStart, sunday, playedUntil: sunday, effectiveOn, after, batch });
    if (!rows.length) break;
    after = rows.at(-1)!.player_id;
    const changes: AttributeChange[] = [], ids: string[] = [], carries: AttributeValues[] = [], ceilings: [string, number][] = [], pieces: [string, number, number][] = [], gains: [string, number][] = [];
    for (const r of rows) {
      if (r['v_pace'] === null) { result.withoutAttributes++; continue; }
      const missed = modifiers.daysOutByPlayer?.get(r.player_id) ?? 0;
      if (!Number.isInteger(missed) || missed < 0 || missed > 7) throw new AppError('invalid_request', ['modifiers']);
      const values = pick(r, 'v_'), athlete = r as unknown as Athlete;
      if (r['ceiling'] === null) {
        athlete.ceiling = drawCeiling(athlete, rating(values, athlete.goalkeeper), r.age_days);
        ceilings.push([r.player_id, athlete.ceiling]);
      }
      const perYear = r['senior'] === true ? 0 : (modifiers.ceilingByTeam?.get(r.team_id!) ?? 0);
      const gained = Math.min(CEILING_GAIN.most, r.gained + perYear / 52);
      if (gained > r.gained) gains.push([r.player_id, gained]);
      athlete.ceiling = Math.min(100, athlete.ceiling + gained);
      // Quem a pessoa não escolheu fica sem treino individual; no clube do computador, o treinador escolhe.
      const drill = r.chosen ? r.drill : r.ai ? coachDrill(r.position, values) : null;
      const out = advanceWeek(athlete, weekOf(r, { drill, week, missed, modifiers }), values, pick(r, 'r_'));
      ids.push(r.player_id); carries.push(out.carry);
      if (drill && isSetPiece(drill) && r.team_id !== null && missed < 7) {
        const gain = Math.round((setPieceGain(r.age_days, Math.min(100, (r.intensity ?? DEFAULT_PLAN.intensity) * r.share), drill === 'freeKick' ? r.free_kick : r.penalty) * (7 - missed)) / 7);
        pieces.push([r.player_id, drill === 'freeKick' ? gain : 0, drill === 'penalty' ? gain : 0]);
      }
      if (out.changed) changes.push({ playerId: r.player_id, values: out.values });
    }
    if (ceilings.length) await tx.query('INSERT INTO academy.growth_ceiling (universe_id, player_id, ceiling, rule) SELECT $1, *, 1 FROM unnest($2::bigint[], $3::numeric[])', [universeId, ceilings.map((c) => c[0]), ceilings.map((c) => c[1])]);
    if (gains.length) await tx.query(`INSERT INTO academy.ceiling_gain (universe_id, player_id, points) SELECT $1, * FROM unnest($2::bigint[], $3::numeric[])
      ON CONFLICT (player_id) DO UPDATE SET points = excluded.points`, [universeId, gains.map((g) => g[0]), gains.map((g) => g[1])]);
    if (pieces.length) await tx.query(
      `INSERT INTO academy.set_piece (universe_id, player_id, free_kick, penalty) SELECT $1, * FROM unnest($2::bigint[], $3::int[], $4::int[])
       ON CONFLICT (player_id) DO UPDATE SET free_kick = set_piece.free_kick + excluded.free_kick, penalty = set_piece.penalty + excluded.penalty`,
      [universeId, pieces.map((p) => p[0]), pieces.map((p) => p[1]), pieces.map((p) => p[2])]);
    await tx.query(
      `UPDATE academy.progress p SET ${ATTRIBUTES.map((a) => `${a} = n.${a}`).join(', ')}
       FROM unnest($1::bigint[], ${ATTRIBUTES.map((_, i) => `$${i + 2}::int[]`).join(', ')}) n (player_id, ${ATTRIBUTES.join(', ')}) WHERE p.player_id = n.player_id`,
      [ids, ...ATTRIBUTES.map((a) => carries.map((c) => c[a]))]);
    result.changed += await recordAttributes(tx, effectiveOn, changes);
    result.athletes += ids.length;
  }
  await tx.query('UPDATE academy.clock SET last_week = $2 WHERE universe_id = $1', [universeId, weekStart]);
  return result;
}

/**
 * Cada clube reavalia os próprios atletas de até 23 anos. Só usa o que o clube vê: nada do perfil de crescimento.
 * seed é a do universo e fixa o erro de cada observador. Uma estimativa por atleta, clube e dia; repetir não muda nada.
 */
export async function updateEstimates(tx: Tx, universeId: string, day: string, seed: number, batch = BATCH): Promise<number> {
  dayNumber(day);
  if (!Number.isSafeInteger(seed) || seed < 0) throw new AppError('invalid_request', ['seed']);
  let written = 0;
  for (let after = '0'; ;) {
    const { rows } = await tx.query<{ player_id: string; club_id: string | null; age_days: number; goalkeeper: boolean; person: string; club: string; weeks: number; matches: number } & AttributeValues>(
      `WITH b AS MATERIALIZED (
         SELECT g.player_id, g.goalkeeper, $2::date - pl.birth_date age_days, pl.full_name || '|' || pl.birth_date person FROM academy.growth_profile g JOIN players.player pl ON pl.id = g.player_id
         WHERE g.universe_id = $1 AND g.player_id > $3 AND pl.birth_date > $2::date - interval '24 years' AND pl.birth_date < $2::date
           AND (pl.retired_on IS NULL OR pl.retired_on > $2::date)
         ORDER BY g.player_id LIMIT $4)
       SELECT b.*, s.club_id, (SELECT name FROM clubs.club WHERE id = s.club_id) club, coalesce(($2::date - s.since) / 7, 0) weeks, s.matches, h.*
       FROM b LEFT JOIN LATERAL (
         SELECT t.club_id, min(lower(s.period)) since,
           (SELECT count(*)::int FROM academy.match_minutes m WHERE m.player_id = b.player_id AND m.minutes > 0
              AND m.world_day <= $2::date AND m.world_day >= coalesce(min(lower(s.period)), '-infinity')) matches
         FROM academy.squad_member s JOIN clubs.team t ON t.id = s.team_id WHERE s.player_id = b.player_id
         GROUP BY t.club_id HAVING bool_or(s.period @> $2::date)) s ON true
       LEFT JOIN LATERAL (SELECT ${ATTRIBUTES.join(', ')} FROM players.attribute_history h
         WHERE h.player_id = b.player_id AND h.effective_on <= $2::date ORDER BY h.effective_on DESC LIMIT 1) h ON true
       ORDER BY b.player_id, s.club_id`, [universeId, day, after, batch]);
    if (!rows.length) return written;
    after = rows.at(-1)!.player_id;
    const known = rows.filter((r) => r.club_id !== null && r.pace !== null);
    const est = known.map((r) => estimatePotential(
      { level: rating(r, r.goalkeeper), ageDays: r.age_days, goalkeeper: r.goalkeeper, weeks: r.weeks, matches: r.matches },
      derive(seed, textKey(r.club), textKey(r.person))));
    const { rowCount } = await tx.query(
      `INSERT INTO academy.potential_estimate (estimated_on, player_id, club_id, low, high, confidence)
       SELECT $1::date, x.* FROM unnest($2::bigint[], $3::bigint[], $4::smallint[], $5::smallint[], $6::real[]) x ON CONFLICT DO NOTHING`,
      [day, known.map((r) => r.player_id), known.map((r) => r.club_id), est.map((e) => e.low), est.map((e) => e.high), est.map((e) => e.confidence)]);
    written += rowCount ?? 0;
  }
}

/**
 * O valor de cada atributo com a fração já ganha (ou perdida) rumo ao próximo ponto, na ordem de ATTRIBUTES. A semana processada no domingo
 * já grava o atributo com a data da segunda: por isso vale o registro de até o dia seguinte.
 */
export async function exactOn(tx: Tx, playerIds: readonly string[], day: string): Promise<Map<string, number[]>> {
  const { rows } = await tx.query<{ player: string; exact: number[] }>(
    `SELECT r.player_id player, ARRAY[${ATTRIBUTES.map((a) => `h.${a} + r.${a} / 1000000.0`).join(', ')}]::float8[] exact FROM academy.progress r
     JOIN LATERAL (SELECT * FROM players.attribute_history h WHERE h.player_id = r.player_id AND h.effective_on <= $2::date + 1 ORDER BY h.effective_on DESC LIMIT 1) h ON true
     WHERE r.player_id = ANY($1::bigint[])`, [playerIds, day]);
  return new Map(rows.map((r) => [r.player, r.exact]));
}

/** Condição de 0 (exausto) a 1 (descansado), para a escalação. Quem não tem perfil fica fora do resultado. */
export async function conditionsOf(tx: Tx, playerIds: readonly string[]): Promise<Map<string, number>> {
  const { rows } = await tx.query<{ player_id: string; fatigue: number }>('SELECT player_id, fatigue FROM academy.condition WHERE player_id = ANY($1::bigint[]) ORDER BY player_id', [playerIds]);
  return new Map(rows.map((r) => [r.player_id, conditionOf(r.fatigue)]));
}

/**
 * O teto de um garoto e aonde ele chega no ritmo das últimas oito semanas. Quem ainda não teve semana processada ganha o teto agora, e é o que vale dali
 * em diante. Null para quem não tem ficha de evolução.
 */
export async function outlookOf(tx: Tx, universeId: string, playerId: string, day: string, keep = false): Promise<{ level: number; ceiling: number; legacy: boolean; target: () => number; reach: () => number; values: Record<string, number> } | null> {
  const r = (await tx.query<Record<string, number>>(
    `SELECT g.seed::float8 seed, g.goalkeeper, g.maturation_days "maturationDays", g.learning_days "learningDays", g.physical, g.technical, g.mental, g.longevity,
       $3::date - pl.birth_date "ageDays", top.ceiling::float8 ceiling, top.rule::int rule, coalesce(up.points, 0)::float8 gained,
       (SELECT coalesce(sum(minutes), 0)::float8 / 8 FROM academy.match_minutes m WHERE m.player_id = g.player_id AND m.counts_on > $3::date - 56 AND m.counts_on <= $3::date) minutes,
       ${ATTRIBUTES.map((a) => `h.${a} ${'v_' + a}`).join(', ')}
     FROM academy.growth_profile g JOIN players.player pl ON pl.id = g.player_id
     LEFT JOIN academy.growth_ceiling top ON top.player_id = g.player_id LEFT JOIN academy.ceiling_gain up ON up.player_id = g.player_id
     CROSS JOIN LATERAL (SELECT * FROM players.attribute_history h WHERE h.player_id = g.player_id AND h.effective_on <= $3::date + 1 ORDER BY h.effective_on DESC LIMIT 1) h
     WHERE g.universe_id = $1 AND g.player_id = $2`, [universeId, playerId, day])).rows[0];
  if (!r) return null;
  const values = pick(r, 'v_'), athlete = r as unknown as Athlete, level = rating(values, athlete.goalkeeper);
  let ceiling = r['ceiling'] as number | null;
  if (ceiling === null) {
    ceiling = drawCeiling(athlete, level, r['ageDays']!);
    if (keep) await tx.query('INSERT INTO academy.growth_ceiling (universe_id, player_id, ceiling, rule) VALUES ($1,$2,$3,1) ON CONFLICT DO NOTHING', [universeId, playerId, ceiling]);
  }
  const top = Math.min(100, ceiling + r['gained']!), care = { focus: 'balanced' as const, intensity: DEFAULT_PLAN.intensity, minutes: Math.min(90, Math.round(r['minutes']!)) };
  const path = (c: Parameters<typeof paceReach>[2]): number => paceReach({ ...athlete, ceiling: top }, values, c, r['ageDays']!);
  return { level, ceiling: top, legacy: r['rule'] === 0, target: () => path(NORMAL_CARE), reach: () => path(care), values };
}
