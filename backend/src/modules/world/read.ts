import type { Db, Tx } from '../../platform/db.ts';

export interface UniverseHead { id: string; name: string; currentDay: string }
/** Só os oficiais são públicos: os demais pertencem a quem os criou. */
export async function officialUniverses(db: Db | Tx): Promise<UniverseHead[]> {
  const { rows } = await db.query<UniverseHead>(`SELECT id, name, current_day::text "currentDay" FROM world.universe WHERE kind = 'official' ORDER BY id`);
  return rows;
}
