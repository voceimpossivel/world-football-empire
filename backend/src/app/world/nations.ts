import type { Tx } from '../../platform/db.ts';
import { linkAward, regulations } from '../../modules/competitions/contract.ts';
import { openCupSeason } from './divisions.ts';
import { seedOf } from './season-plan.ts';

const { AFRICA_NEXT, ASIA_WORLD, CONCACAF_WORLD, WORLD_ENTRIES, ASIA_CUP, ASIA_GROUPS, AFRICA_CUP, AFRICA_GROUPS, AFRICA_QUALIFIERS, CONCACAF_ENTRIES, CONCACAF_FINALS, GOLD_CUP, GOLD_PRELIMS, NATIONS_LEAGUE, EURO_QUALIFIERS, EURO_GROUPS, QUARTERS, LATE_ENTRIES } = regulations;

/** Os torneios de seleções de 2027, como estão no começo do ano: Europa, África e América do Norte e Central. Os oito das quartas entram nas eliminatórias pelo resultado delas. */
export async function openNations(tx: Tx, u: { universeId: string; seed: string }): Promise<void> {
  const teams = new Map((await tx.query<{ code: string; id: string }>(
    `SELECT k.code, t.id FROM clubs.team t JOIN world.country k ON k.id = t.country_id WHERE t.universe_id = $1 AND t.category = 'men_first'`, [u.universeId])).rows.map((r) => [r.code, r.id]));
  const of = (codes: readonly string[]): string[] => codes.map((c) => { const id = teams.get(c); if (!id) throw new Error(`sem seleção para ${c}`); return id; });
  const open = (regulation: typeof NATIONS_LEAGUE, pools: Record<string, string[]>) =>
    openCupSeason(tx, { universeId: u.universeId, countryId: null, name: regulation.name, season: '2027', regulation, pools, drawSeed: BigInt(seedOf(u.seed, 'draw', `2027:${regulation.name}`)) });
  const league = await open(NATIONS_LEAGUE, Object.fromEntries(QUARTERS.map((q) => [q.key, of(q.teams)])));
  const euro = await open(EURO_QUALIFIERS, Object.fromEntries(EURO_GROUPS.map((g) => [g.key, of(g.teams.split(' '))])));
  const africa = await open(AFRICA_QUALIFIERS, Object.fromEntries(AFRICA_GROUPS.flatMap((g) => { const all = of(g.teams.split(' ')); return g.host ? [[g.key, all.slice(0, -1)], [`${g.key}_sede`, all.slice(-1)]] : [[g.key, all]]; })));
  const cup = await open(AFRICA_CUP, { sedes: of(AFRICA_GROUPS.filter((g) => g.host).map((g) => g.teams.split(' ').at(-1)!)) });
  await linkAward(tx, africa.editionId, 'copa_africana', cup.editionId, 'eliminatorias');
  await open(CONCACAF_FINALS, { semifinal: of(CONCACAF_ENTRIES.semifinal) });
  const prelims = await open(GOLD_PRELIMS, { repescagem: of(CONCACAF_ENTRIES.repescagem) }), gold = await open(GOLD_CUP, { semifinalistas: of(CONCACAF_ENTRIES.semifinalistas), convidada: of(CONCACAF_ENTRIES.convidada), liga_b: of(CONCACAF_ENTRIES.liga_b) });
  await linkAward(tx, prelims.editionId, 'copa_ouro', gold.editionId, 'repescagem');
  await open(ASIA_CUP, Object.fromEntries(ASIA_GROUPS.map((g) => [g.key, of(g.teams.split(' '))])));
  for (const r of [ASIA_WORLD, CONCACAF_WORLD, AFRICA_NEXT]) { const { primeira, segunda } = WORLD_ENTRIES[r.name]!; await open(r, { primeira: of(primeira), segunda: of(segunda) }); }
  for (const l of LATE_ENTRIES) await linkAward(tx, league.editionId, l.award, euro.editionId, l.pool);
}
