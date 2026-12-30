import type { Tx } from '../../platform/db.ts';
import { seedOf } from '../../platform/seed.ts';
import { markUnderway, regulations } from '../../modules/competitions/contract.ts';
import { openCupSeason } from './divisions.ts';
import { nextEntrants } from './places.ts';

const { CAF_2027, CAF_CHAMPIONS } = regulations;
interface Season { universeId: string; season: string; seed: string }
const open = async (tx: Tx, s: Season & { clubs: readonly string[]; regulation: regulations.Published }): Promise<{ editionId: string; created: boolean }> => openCupSeason(tx, {
  universeId: s.universeId, countryId: null, name: s.regulation.name, season: s.season, regulation: s.regulation, pools: { grupos: s.clubs },
  drawSeed: BigInt(seedOf(s.seed, 'competitions', `CAF:${s.regulation.name}:${s.season}`)),
});
/** A de 2026–27, com três rodadas já jogadas. Os clubes grupo a grupo, na ordem da tabela. */
export async function openCaf(tx: Tx, s: Season & { clubs: readonly string[] }): Promise<void> {
  await markUnderway(tx, (await open(tx, { ...s, regulation: CAF_2027 })).editionId);
}
/** A temporada seguinte, num mundo que já tem o torneio. Repetir não cria nada. */
export async function openNextCaf(tx: Tx, n: Season & { nextSeason: string; autumn: ReadonlySet<string> }): Promise<number> {
  const teams = await nextEntrants(tx, { ...n, name: CAF_CHAMPIONS.name });
  return teams ? Number((await open(tx, { universeId: n.universeId, season: n.nextSeason, seed: n.seed, regulation: CAF_CHAMPIONS, clubs: teams.map((t) => t.id) })).created) : 0;
}
