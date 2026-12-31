import type { Db, Tx } from '../../platform/db.ts';
import { LOADS, REST, TIRED_FROM, type Load } from './condition.ts';
import type { Focus } from './growth.ts';

// O plano individual em SQL. A tabela só tem quem a pessoa tirou do padrão: por isso o banco a lê inteira uma vez, e não uma busca por atleta.
/** O plano de cada atleta em cada equipe no dia. */
export const OWN_PLANS = (universe: string, day: string): string =>
  `SELECT DISTINCT ON (team_id, player_id) team_id, player_id, load, focus FROM academy.athlete_plan WHERE universe_id = ${universe} AND starts_on <= ${day} ORDER BY team_id, player_id, starts_on DESC`;
/** A mesma conta de loadOn e LOADS. */
export const MINE = (load: string, fatigue: string): string => {
  const of = `CASE WHEN coalesce(${load}, 'auto') = 'auto' THEN CASE WHEN ${fatigue} >= ${TIRED_FROM} THEN 'light' ELSE 'normal' END ELSE ${load} END`;
  const pick = (k: 'training' | 'rest'): string => `CASE x.load ${(['rest', 'light', 'extra'] as const).map((l) => `WHEN '${l}' THEN ${LOADS[l][k]}`).join(' ')} ELSE ${LOADS.normal[k]} END`;
  return `SELECT ${pick('training')} training, ${pick('rest')} rest FROM (SELECT ${of} load) x`;
};
/** Média da carga na semana de segunda a domingo, em relação à da equipe, e o foco com que ela terminou. O alívio automático não conta: a comissão compensa. */
export const OWN_WEEK = (universe: string, monday: string): string =>
  `SELECT team_id, player_id, (sum(CASE load WHEN 'rest' THEN ${LOADS.rest.training} WHEN 'light' THEN ${LOADS.light.training} WHEN 'extra' THEN ${LOADS.extra.training} ELSE 100 END) + 100 * (7 - count(*))) / 700.0 share,
     (array_agg(focus ORDER BY d DESC))[1] focus
   FROM generate_series(0, 6) d CROSS JOIN LATERAL (${OWN_PLANS(universe, `${monday} + d`)}) w GROUP BY team_id, player_id`;

export interface AthletePlan { load: Load; /** Nulo: o da equipe. */ focus: Focus | null }
export async function athletePlansOn(db: Db | Tx, teamId: string, day: string): Promise<Map<string, AthletePlan>> {
  const { rows } = await db.query<AthletePlan & { id: string }>(
    'SELECT DISTINCT ON (player_id) player_id id, load, focus FROM academy.athlete_plan WHERE team_id = $1 AND starts_on <= $2::date ORDER BY player_id, starts_on DESC', [teamId, day]);
  return new Map(rows.map(({ id, ...p }) => [id, p]));
}
/** Vale de `on` em diante; outra escolha para o mesmo dia troca a primeira. Quem chama trava o universo e garante que o dia ainda não passou. */
export const setAthletePlan = (tx: Tx, p: AthletePlan & { universeId: string; teamId: string; playerId: string; on: string }) => tx.query(
  `INSERT INTO academy.athlete_plan (universe_id, team_id, player_id, starts_on, load, focus) VALUES ($1,$2,$3,$4,$5,$6)
   ON CONFLICT (team_id, player_id, starts_on) DO UPDATE SET load = excluded.load, focus = excluded.focus, ended = false, by_assistant = false`, [p.universeId, p.teamId, p.playerId, p.on, p.load, p.focus]);

export interface RecentLoad { minutes7: number; minutes28: number; matches14: number }
/** Jogos por qualquer equipe, até a véspera. */
export async function recentLoad(db: Db | Tx, playerIds: readonly string[], day: string): Promise<Map<string, RecentLoad>> {
  const { rows } = await db.query<RecentLoad & { id: string }>(
    `SELECT player_id id, coalesce(sum(minutes) FILTER (WHERE world_day >= $2::date - 7), 0)::int "minutes7", sum(minutes)::int "minutes28", (count(*) FILTER (WHERE world_day >= $2::date - 14))::int "matches14"
     FROM academy.match_minutes WHERE player_id = ANY($1::bigint[]) AND minutes > 0 AND world_day >= $2::date - 28 AND world_day < $2::date GROUP BY 1`, [playerIds, day]);
  return new Map(rows.map(({ id, ...l }) => [id, l]));
}

/** Fecha o dia do descanso: quem está em descanso há REST.days dias, ou já se recuperou, volta ao normal no dia seguinte. O foco escolhido fica. */
export const endRests = (tx: Tx, universeId: string, day: string) => tx.query(
  `INSERT INTO academy.athlete_plan (team_id, universe_id, player_id, starts_on, load, focus, ended)
   SELECT w.team_id, $1, w.player_id, $2::date + 1, 'auto', w.focus, true
   FROM (SELECT DISTINCT ON (team_id, player_id) team_id, player_id, load, focus, starts_on FROM academy.athlete_plan
         WHERE universe_id = $1 AND starts_on <= $2::date + 1 ORDER BY team_id, player_id, starts_on DESC) w
   JOIN academy.condition c ON c.player_id = w.player_id
   WHERE w.load = 'rest' AND w.starts_on <= $2::date AND (c.fatigue <= $3 OR $2::date + 1 - w.starts_on >= $4)`, [universeId, day, REST.fatigue, REST.days]);
/** De quem o descanso da equipe acabou sozinho e vale a partir do dia. */
export async function restsEnded(db: Db | Tx, teamId: string, day: string): Promise<string[]> {
  const { rows } = await db.query<{ id: string }>('SELECT player_id id FROM academy.athlete_plan WHERE team_id = $1 AND starts_on = $2 AND ended ORDER BY player_id', [teamId, day]);
  return rows.map((r) => r.id);
}

/** O plano que o auxiliar grava: vale de `on` em diante, como o da pessoa, e fica marcado como dele. */
export const setAssistantPlan = (tx: Tx, p: AthletePlan & { universeId: string; teamId: string; playerId: string; on: string }) => tx.query(
  `INSERT INTO academy.athlete_plan (universe_id, team_id, player_id, starts_on, load, focus, by_assistant) VALUES ($1,$2,$3,$4,$5,$6,true)
   ON CONFLICT (team_id, player_id, starts_on) DO UPDATE SET load = excluded.load, focus = excluded.focus, ended = false, by_assistant = true`, [p.universeId, p.teamId, p.playerId, p.on, p.load, p.focus]);
/** O plano de cada atleta no dia e se é o auxiliar (ou o fim de um descanso) que manda nele, e não uma escolha da pessoa. */
export async function plansWithOwner(db: Db | Tx, teamId: string, day: string): Promise<Map<string, AthletePlan & { free: boolean }>> {
  const { rows } = await db.query<AthletePlan & { id: string; free: boolean }>(
    `SELECT DISTINCT ON (player_id) player_id id, load, focus, (by_assistant OR load = 'auto') free FROM academy.athlete_plan
     WHERE team_id = $1 AND starts_on <= $2::date ORDER BY player_id, starts_on DESC`, [teamId, day]);
  return new Map(rows.map(({ id, ...p }) => [id, p]));
}
/** O que o auxiliar decidiu e passa a valer no dia. */
export async function assistantPlansFrom(db: Db | Tx, teamId: string, day: string): Promise<{ playerId: string; load: Load }[]> {
  return (await db.query<{ playerId: string; load: Load }>('SELECT player_id "playerId", load FROM academy.athlete_plan WHERE team_id = $1 AND starts_on = $2 AND by_assistant ORDER BY player_id', [teamId, day])).rows;
}
