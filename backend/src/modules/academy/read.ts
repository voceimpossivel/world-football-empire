import type { Db, Tx } from '../../platform/db.ts';

/** Atletas que compõem a equipe no dia. */
export async function squadOn(db: Db | Tx, teamId: string, day: string): Promise<string[]> {
  const { rows } = await db.query<{ id: string }>(
    'SELECT player_id id FROM academy.squad_member WHERE team_id = $1 AND period @> $2::date ORDER BY player_id', [teamId, day]);
  return rows.map((r) => r.id);
}
