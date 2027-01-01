import type { Tx } from '../platform/db.ts';
import { referenceRevenue } from './world/economy.ts';

/** Receita de referência do próprio clube (reputação e divisão), em milhares: mesma curva do motor econômico. */
export async function clubReferenceThousands(tx: Tx, clubId: string): Promise<number> {
  const { rows } = await tx.query<{ reputation: number; tier: number | null }>(
    `SELECT c.reputation, (SELECT min(k.tier) FROM clubs.team t JOIN competitions.entry en ON en.team_id = t.id AND en.league_season IS NOT NULL
       JOIN competitions.edition d ON d.id = en.edition_id JOIN competitions.competition k ON k.id = d.competition_id
       WHERE t.club_id = c.id AND t.category = 'men_first') tier
     FROM clubs.club c WHERE c.id = $1`, [clubId]);
  const r = rows[0];
  if (!r) return 0;
  return referenceRevenue({ reputation: r.reputation, tier: r.tier, profile: 'conservative', capacity: null, market: 1 }) / 1000;
}
