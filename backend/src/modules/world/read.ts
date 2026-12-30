import type { Db, Tx } from '../../platform/db.ts';

export interface UniverseHead { id: string; name: string; currentDay: string; countries: { id: string; code: string; name: string; continent: string | null }[] }
/** Só os oficiais são públicos: os demais pertencem a quem os criou. */
export const officialUniverses = (db: Db | Tx): Promise<UniverseHead[]> => heads(db, `u.kind = 'official'`, []);
export const universesNamed = (db: Db | Tx, ids: readonly string[]): Promise<UniverseHead[]> => heads(db, 'u.id = ANY($1)', [ids]);
async function heads(db: Db | Tx, where: string, args: unknown[]): Promise<UniverseHead[]> {
  const { rows } = await db.query<UniverseHead>(
    `SELECT u.id, u.name, u.current_day::text "currentDay",
       (SELECT coalesce(json_agg(json_build_object('id', k.id::text, 'code', k.code, 'name', k.name, 'continent', f.name) ORDER BY k.name, k.id), '[]')
        FROM world.country k LEFT JOIN world.confederation f ON f.id = k.confederation_id WHERE k.universe_id = u.id) countries
     FROM world.universe u WHERE ${where} ORDER BY u.id`, args);
  return rows;
}
