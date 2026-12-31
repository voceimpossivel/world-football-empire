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

/** Mundo com partida resumida: jogo sem clube de gente sai por um cálculo curto. Vale do próximo jogo em diante. */
export const summaryOn = async (db: Db | Tx, universeId: string): Promise<boolean> =>
  (await db.query<{ on: boolean }>('SELECT summary_matches "on" FROM world.universe WHERE id = $1', [universeId])).rows[0]?.on ?? false;
export async function setSummary(tx: Tx, universeId: string, on: boolean): Promise<void> {
  await tx.query('UPDATE world.universe SET summary_matches = $2 WHERE id = $1', [universeId, on]);
}
