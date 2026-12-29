import type { Tx } from '../../platform/db.ts';

export interface Crowd { matchId: string; capacity: number; spectators: number }

/** Público de partidas concluídas. O primeiro registro vale para sempre; repetir não tem efeito. */
export async function recordAttendance(tx: Tx, rows: Crowd[]): Promise<void> {
  if (!rows.length) return;
  await tx.query('INSERT INTO matches.attendance (match_id, capacity, spectators) SELECT * FROM unnest($1::bigint[], $2::int[], $3::int[]) ON CONFLICT (match_id) DO NOTHING',
    [rows.map((r) => r.matchId), rows.map((r) => r.capacity), rows.map((r) => r.spectators)]);
}
