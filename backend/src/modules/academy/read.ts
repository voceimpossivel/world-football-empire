import type { Db, Tx } from '../../platform/db.ts';
import type { Focus } from './growth.ts';
import { DEFAULT_PLAN } from './service.ts';

/** Atletas que compõem a equipe no dia. */
export async function squadOn(db: Db | Tx, teamId: string, day: string): Promise<string[]> {
  const { rows } = await db.query<{ id: string }>(
    'SELECT player_id id FROM academy.squad_member WHERE team_id = $1 AND period @> $2::date ORDER BY player_id', [teamId, day]);
  return rows.map((r) => r.id);
}

export async function squadsOn(db: Db | Tx, teamIds: readonly string[], day: string): Promise<Map<string, Set<string>>> {
  const { rows } = await db.query<{ t: string; p: string }>(
    'SELECT team_id t, player_id p FROM academy.squad_member WHERE team_id = ANY($1) AND period @> $2::date ORDER BY team_id, player_id', [teamIds, day]);
  const out = new Map(teamIds.map((id) => [id, new Set<string>()]));
  for (const r of rows) out.get(r.t)!.add(r.p);
  return out;
}

/** Equipe do atleta no dia, a mais recente se houver mais de uma: a mesma escolha do treino. */
export async function teamOn(db: Db | Tx, playerId: string, day: string): Promise<{ teamId: string; clubId: string; category: string } | null> {
  const { rows } = await db.query<{ teamId: string; clubId: string; category: string }>(
    `SELECT t.id "teamId", t.club_id "clubId", t.category FROM academy.squad_member s JOIN clubs.team t ON t.id = s.team_id
     WHERE s.player_id = $1 AND s.period @> $2::date ORDER BY lower(s.period) DESC NULLS LAST, s.team_id LIMIT 1`, [playerId, day]);
  return rows[0] ?? null;
}

/** source: plano feito para a semana, herdado de uma anterior, ou o padrão de quem nunca planejou. */
export interface PlanOn { weekStart: string; focus: Focus; intensity: number; source: 'plan' | 'inherited' | 'default' }
/** Plano em vigor nas semanas da segunda-feira anterior ou igual ao dia, e da seguinte. */
export async function plansOn(db: Db | Tx, teamId: string, day: string): Promise<{ current: PlanOn; next: PlanOn }> {
  const { rows } = await db.query<{ weekStart: string; made: boolean | null; focus: Focus | null; intensity: number | null }>(
    `SELECT w::date::text "weekStart", p.week_start = w::date made, p.focus, p.intensity
     FROM generate_series(date_trunc('week', $2::date::timestamp), date_trunc('week', $2::date::timestamp) + interval '7 days', '7 days') w
     LEFT JOIN LATERAL (SELECT * FROM academy.training_plan WHERE team_id = $1 AND week_start <= w::date ORDER BY week_start DESC LIMIT 1) p ON true ORDER BY w`, [teamId, day]);
  const [current, next] = rows.map(({ weekStart, made, focus, intensity }): PlanOn =>
    focus === null || intensity === null ? { weekStart, ...DEFAULT_PLAN, source: 'default' } : { weekStart, focus, intensity, source: made ? 'plan' : 'inherited' });
  return { current: current!, next: next! };
}

export async function playedBetween(db: Db | Tx, playerId: string, from: string, to: string): Promise<{ matches: number; minutes: number }> {
  const { rows } = await db.query<{ matches: number; minutes: number }>(
    `SELECT count(*)::int matches, coalesce(sum(minutes), 0)::int minutes FROM academy.match_minutes
     WHERE player_id = $1 AND minutes > 0 AND world_day BETWEEN $2::date AND $3::date`, [playerId, from, to]);
  return rows[0]!;
}

export interface OwnEstimate { clubId: string; estimatedOn: string; low: number; high: number; confidence: number }
/** Só o que os clubes pedidos avaliaram; a opinião dos outros é segredo deles. Da mais nova para a mais antiga. */
export async function estimatesBy(db: Db | Tx, playerId: string, clubIds: readonly string[], day: string, limit: number): Promise<OwnEstimate[]> {
  const { rows } = await db.query<OwnEstimate>(
    `SELECT club_id "clubId", estimated_on::text "estimatedOn", low, high, confidence::float8 confidence FROM academy.potential_estimate
     WHERE player_id = $1 AND club_id = ANY($2) AND estimated_on <= $3::date ORDER BY estimated_on DESC, club_id LIMIT $4`, [playerId, clubIds, day, limit]);
  return rows;
}
