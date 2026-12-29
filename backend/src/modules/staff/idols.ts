import type { Db, Tx } from '../../platform/db.ts';

export const IDOL_LINES = ['GK', 'DF', 'MF', 'FW'] as const;
export interface NewIdol { clubId: string; name: string; line: (typeof IDOL_LINES)[number]; fromYear: number | null; toYear: number | null; deceased: boolean }
export interface Idol extends Omit<NewIdol, 'clubId'> { id: string }

/** Ex-atletas reais do clube. Só a criação do universo os grava. */
export async function saveIdols(tx: Tx, universeId: string, idols: readonly NewIdol[]): Promise<void> {
  if (idols.length) await tx.query(
    `INSERT INTO staff.idol (universe_id, club_id, name, line, from_year, to_year, deceased, content_origin)
     SELECT $1, "clubId", name, line, "fromYear", "toYear", deceased, 'public' FROM json_to_recordset($2::json) x ("clubId" bigint, name text, line text, "fromYear" int, "toYear" int, deceased boolean)`,
    [universeId, JSON.stringify(idols)]);
}
/** Na ordem em que foram gravados: do mais antigo para o mais recente. */
export async function idolsOf(db: Db | Tx, clubId: string): Promise<Idol[]> {
  return (await db.query<Idol>('SELECT id, name, line, from_year "fromYear", to_year "toYear", deceased FROM staff.idol WHERE club_id = $1 ORDER BY id', [clubId])).rows;
}
