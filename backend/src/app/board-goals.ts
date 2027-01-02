import type { Tx } from '../platform/db.ts';
import { checkpoint, consequenceOf, goalPosition, type Checkpoint, type Status } from '../modules/executives/board-goals.ts';

/**
 * Grava a cobrança de uma temporada: a meta pelo porte (rank e size na divisão), o status do checkpoint e, no fim, a consequência
 * na confiança. Repetir o mesmo checkpoint não muda nada: a primeira gravação vale.
 */
export async function recordBoardCheckpoint(tx: Tx, universeId: string, clubId: string, season: number, kind: Checkpoint, rank: number, size: number, position: number): Promise<Status> {
  const goal = goalPosition(rank, size), status = checkpoint(kind, position, goal);
  const inserted = await tx.query<{ status: string }>(
    `INSERT INTO executives.board_goal (universe_id, club_id, season, checkpoint, goal, position, status) VALUES ($1, $2, $3, $4, $5, $6, $7)
     ON CONFLICT (club_id, season, checkpoint) DO NOTHING RETURNING status`,
    [universeId, clubId, season, kind, goal, position, status]);
  if (!inserted.rowCount) return (await tx.query<{ status: Status }>(`SELECT status FROM executives.board_goal WHERE club_id = $1 AND season = $2 AND checkpoint = $3`, [clubId, season, kind])).rows[0]!.status;
  if (kind === 'end' && (status === 'met' || status === 'missed')) {
    const cur = await tx.query<{ value: number }>(`INSERT INTO executives.board_confidence (club_id, universe_id) VALUES ($1, $2) ON CONFLICT (club_id) DO UPDATE SET club_id = EXCLUDED.club_id RETURNING value`, [clubId, universeId]);
    const c = consequenceOf(status, cur.rows[0]!.value);
    await tx.query(`UPDATE executives.board_confidence SET value = $2, budget_cut = GREATEST(budget_cut, $3), ultimatum_season = CASE WHEN $4 THEN $5 ELSE ultimatum_season END WHERE club_id = $1`,
      [clubId, c.confidence, c.budgetCut, c.ultimatum, season]);
  }
  return status;
}
