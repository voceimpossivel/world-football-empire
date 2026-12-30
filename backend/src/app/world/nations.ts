import type { Tx } from '../../platform/db.ts';
import { linkAward, regulations } from '../../modules/competitions/contract.ts';
import { openCupSeason } from './divisions.ts';
import { seedOf } from './season-plan.ts';

const { NATIONS_LEAGUE, EURO_QUALIFIERS, EURO_GROUPS, QUARTERS, LATE_ENTRIES } = regulations;

/** As quartas da Liga das Nações e as eliminatórias da Euro 2028, como estão no começo de 2027. Os oito das quartas entram nas eliminatórias pelo resultado delas. */
export async function openNations(tx: Tx, u: { universeId: string; seed: string }): Promise<void> {
  const teams = new Map((await tx.query<{ code: string; id: string }>(
    `SELECT k.code, t.id FROM clubs.team t JOIN world.country k ON k.id = t.country_id WHERE t.universe_id = $1 AND t.category = 'men_first'`, [u.universeId])).rows.map((r) => [r.code, r.id]));
  const of = (codes: readonly string[]): string[] => codes.map((c) => { const id = teams.get(c); if (!id) throw new Error(`sem seleção para ${c}`); return id; });
  const open = (regulation: typeof NATIONS_LEAGUE, pools: Record<string, string[]>) =>
    openCupSeason(tx, { universeId: u.universeId, countryId: null, name: regulation.name, season: '2027', regulation, pools, drawSeed: BigInt(seedOf(u.seed, 'draw', `2027:${regulation.name}`)) });
  const league = await open(NATIONS_LEAGUE, Object.fromEntries(QUARTERS.map((q) => [q.key, of(q.teams)])));
  const euro = await open(EURO_QUALIFIERS, Object.fromEntries(EURO_GROUPS.map((g) => [g.key, of(g.teams.split(' '))])));
  for (const l of LATE_ENTRIES) await linkAward(tx, league.editionId, l.award, euro.editionId, l.pool);
}
