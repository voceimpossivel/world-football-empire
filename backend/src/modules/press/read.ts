import type { Db, Tx } from '../../platform/db.ts';
import type { Code } from './catalog.ts';

export interface NewsItem {
  id: string; day: string; code: Code; importance: number; category: string; params: Record<string, string | number>;
  clubId: string; otherClubId: string | null; playerId: string | null; editionId: string | null; matchId: string | null;
}
/** before: a última notícia já entregue. */
export interface NewsPage { minImportance: number; before?: string | undefined; limit: number }

/** Da mais nova para a mais antiga; no mesmo dia, a mais importante primeiro. De um clube, entram as notícias em que ele é qualquer um dos lados. */
export async function newsOf(db: Db | Tx, of: { universeId: string } | { clubId: string }, p: NewsPage): Promise<NewsItem[]> {
  const cut = (col: string, more = '') => `(SELECT * FROM press.news WHERE ${col} = $1 ${more} AND importance >= $2 AND ($3::bigint IS NULL OR id < $3) ORDER BY id DESC LIMIT $4)`;
  // Ausência só interessa ao clube do atleta: o adversário do dia não a recebe na página dele.
  const club = 'clubId' in of;
  const { rows } = await db.query<NewsItem>(
    `SELECT id, world_day::text "day", code, importance, category, params, club_id "clubId", other_club_id "otherClubId", player_id "playerId", edition_id "editionId", match_id "matchId"
     FROM (${club ? `${cut('club_id')} UNION ALL ${cut('other_club_id', `AND code <> 'absence'`)}` : cut('universe_id')}) n ORDER BY id DESC LIMIT $4`,
    [club ? of.clubId : of.universeId, p.minImportance, p.before ?? null, p.limit]);
  return rows;
}
