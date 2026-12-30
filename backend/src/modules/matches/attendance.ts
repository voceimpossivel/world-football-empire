import type { Db, Tx } from '../../platform/db.ts';

export interface Crowd { matchId: string; capacity: number; spectators: number }

/** Público de partidas concluídas. O primeiro registro vale para sempre; repetir não tem efeito. */
export async function recordAttendance(tx: Tx, rows: Crowd[]): Promise<void> {
  if (!rows.length) return;
  await tx.query('INSERT INTO matches.attendance (match_id, capacity, spectators) SELECT * FROM unnest($1::bigint[], $2::int[], $3::int[]) ON CONFLICT (match_id) DO NOTHING',
    [rows.map((r) => r.matchId), rows.map((r) => r.capacity), rows.map((r) => r.spectators)]);
}

/** Pagantes. Nulo: a partida ainda não fechou o dia, é da base ou foi num estádio desconhecido. */
export const attendanceOf = async (db: Db | Tx, matchId: string): Promise<number | null> => (await db.query<{ n: number }>('SELECT spectators n FROM matches.attendance WHERE match_id = $1', [matchId])).rows[0]?.n ?? null;
