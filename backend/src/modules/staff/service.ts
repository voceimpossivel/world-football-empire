import type { Db, Tx } from '../../platform/db.ts';
import { FORMATIONS } from '../matches/contract.ts';
import type { MatchPlan, Reason, Style } from './plan.ts';

export interface NewCoach { clubId: string; name: string; style: Style; reputation: number; /** Pessoa de verdade: só o nome dela é informação. */ real?: boolean }
export interface Coach extends NewCoach { id: string }

export async function clubsWithoutCoach(tx: Tx, universeId: string): Promise<{ id: string; name: string; countryId: string; reputation: number }[]> {
  return (await tx.query<{ id: string; name: string; countryId: string; reputation: number }>(
    `SELECT c.id, c.name, c.country_id "countryId", c.reputation FROM clubs.club c WHERE c.universe_id = $1 AND NOT EXISTS (SELECT 1 FROM staff.coach s WHERE s.club_id = c.id) ORDER BY c.id`, [universeId])).rows;
}
export async function hireCoaches(tx: Tx, universeId: string, coaches: readonly NewCoach[]): Promise<void> {
  if (coaches.length) await tx.query(
    `INSERT INTO staff.coach (universe_id, club_id, name, style, reputation, content_origin) SELECT $1, c, n, s, r, o FROM unnest($2::bigint[], $3::text[], $4::text[], $5::int[], $6::text[]) WITH ORDINALITY x (c, n, s, r, o, i) ORDER BY i`,
    [universeId, coaches.map((c) => c.clubId), coaches.map((c) => c.name), coaches.map((c) => c.style), coaches.map((c) => c.reputation), coaches.map((c) => (c.real ? 'public' : 'procedural'))]);
}
/** Por clube. Universo antigo que ainda não abriu um dia não tem nenhum. */
export async function coachesOf(db: Db | Tx, clubIds: readonly string[]): Promise<Map<string, Coach>> {
  const { rows } = await db.query<Coach>('SELECT id, club_id "clubId", name, style, reputation FROM staff.coach WHERE club_id = ANY($1::bigint[]) ORDER BY club_id', [clubIds]);
  return new Map(rows.map((c) => [c.clubId, c]));
}

export interface SavedPlan extends MatchPlan { matchId: string; side: 0 | 1; coachId: string }
export async function recordPlans(tx: Tx, plans: readonly SavedPlan[]): Promise<void> {
  if (plans.length) await tx.query(
    `INSERT INTO staff.match_plan (match_id, side, coach_id, formation, line, width, intensity, reasons)
     SELECT match_id, side, coach_id, formation, line, width, intensity, reasons FROM json_populate_recordset(NULL::staff.match_plan, $1::json)`,
    [JSON.stringify(plans.map((p) => ({ match_id: p.matchId, side: p.side, coach_id: p.coachId, formation: FORMATIONS.indexOf(p.formation), line: p.line, width: p.width, intensity: p.intensity, reasons: p.reasons })))]);
}
/** Ferramenta interna: mostra a prancheta dos dois lados e não pode virar rota pública sem conferir o cargo. */
export async function plansOfMatch(db: Db | Tx, matchId: string): Promise<SavedPlan[]> {
  const { rows } = await db.query<Omit<SavedPlan, 'formation' | 'reasons'> & { formation: number; reasons: Reason[] }>(
    'SELECT match_id "matchId", side, coach_id "coachId", formation, line, width, intensity, reasons FROM staff.match_plan WHERE match_id = $1 ORDER BY side', [matchId]);
  return rows.map((r) => ({ ...r, formation: FORMATIONS[r.formation]! }));
}
