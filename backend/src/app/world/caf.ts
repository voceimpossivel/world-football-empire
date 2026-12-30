import type { Tx } from '../../platform/db.ts';
import { seedOf } from '../../platform/seed.ts';
import { markUnderway, regulations } from '../../modules/competitions/contract.ts';
import { openCupSeason } from './divisions.ts';
import { nextEntrants } from './places.ts';

const { CAF_2027, CAF_CHAMPIONS, CAF_CUP, CAF_CUP_2027 } = regulations;
interface Season { universeId: string; season: string; seed: string }
const open = async (tx: Tx, s: Season & { clubs: readonly string[]; regulation: regulations.Published }): Promise<{ editionId: string; created: boolean }> => openCupSeason(tx, {
  universeId: s.universeId, countryId: null, name: s.regulation.name, season: s.season, regulation: s.regulation, pools: { grupos: s.clubs },
  drawSeed: BigInt(seedOf(s.seed, 'competitions', `CAF:${s.regulation.name}:${s.season}`)),
});
/** As duas de 2026–27, com três rodadas já jogadas. Os clubes grupo a grupo, na ordem da tabela. */
export async function openCaf(tx: Tx, s: Season & { champions: readonly string[]; cup: readonly string[] }): Promise<void> {
  for (const [clubs, regulation] of [[s.champions, CAF_2027], [s.cup, CAF_CUP_2027]] as const) await markUnderway(tx, (await open(tx, { ...s, clubs, regulation })).editionId);
}
/**
 * As duas da temporada seguinte, cada uma num mundo que já a tem. A Copa da Confederação espera a Liga dos Campeões e fica com os seguintes de cada país.
 * Repetir não cria nada.
 */
export async function openNextCaf(tx: Tx, n: Season & { nextSeason: string; autumn: ReadonlySet<string> }): Promise<number> {
  let made = 0;
  const next = async (regulation: regulations.Published, taken: readonly string[]): Promise<void> => {
    const teams = await nextEntrants(tx, { ...n, name: regulation.name, taken });
    if (teams && (await open(tx, { universeId: n.universeId, season: n.nextSeason, seed: n.seed, regulation, clubs: teams.map((t) => t.id) })).created) made++;
  };
  await next(CAF_CHAMPIONS, []);
  const taken = (await tx.query<{ t: string }>(
    `SELECT x.team_id::text t FROM competitions.entry x JOIN competitions.edition e ON e.id = x.edition_id JOIN competitions.competition c ON c.id = e.competition_id
     WHERE c.universe_id = $1 AND c.country_id IS NULL AND c.name = $2 AND e.season = $3`, [n.universeId, CAF_CHAMPIONS.name, n.nextSeason])).rows.map((r) => r.t);
  if (taken.length) await next(CAF_CUP, taken);
  return made;
}
