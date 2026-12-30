import type { Tx } from '../../platform/db.ts';
import { seedOf } from '../../platform/seed.ts';
import { linkAward, regulations } from '../../modules/competitions/contract.ts';
import { openCupSeason } from './divisions.ts';

const { AFC_CHAMPIONS, CAF_CHAMPIONS, CONCACAF_CHAMPIONS, LIBERTADORES, OCEANIA, UEFA, intercontinentalOf } = regulations;
const AWARD = 'intercontinental';
/**
 * A Copa Intercontinental do ano, num mundo que tem os torneios de todos os continentes. Abre com os campeões da Ásia, da África, da Concacaf e da Europa,
 * e a vaga do campeão da Libertadores fica à espera da final dela. Falta algum, ou a Libertadores já acabou: não há. Repetir não cria nada.
 */
export async function openIntercontinental(tx: Tx, n: { universeId: string; season: string; seed: string }): Promise<number> {
  const titles = { afc: AFC_CHAMPIONS.name, caf: CAF_CHAMPIONS.name, concacaf: CONCACAF_CHAMPIONS.name, uefa: UEFA[0]!.name }, regulation = intercontinentalOf(n.season);
  const { rows } = await tx.query<{ id: string; name: string; champion: string | null; state: string; fed: boolean }>(
    `SELECT e.id, c.name, e.champion_team_id::text champion, e.state, coalesce(r.body::jsonb->'awards' ? $4, false) fed FROM competitions.edition e
     JOIN competitions.competition c ON c.id = e.competition_id JOIN competitions.regulation r ON r.id = e.regulation_id
     WHERE c.universe_id = $1 AND c.country_id IS NULL AND e.season = $2 AND c.name = ANY($3)`, [n.universeId, n.season, [...Object.values(titles), LIBERTADORES.name, regulation.name], AWARD]);
  const at = (name: string) => rows.find((r) => r.name === name), champions = Object.entries(titles).map(([key, name]) => [key, at(name)?.champion] as const), south = at(LIBERTADORES.name);
  const ofc = (await tx.query<{ id: string }>(
    `SELECT t.id::text FROM clubs.team t JOIN clubs.club k ON k.id = t.club_id JOIN world.country w ON w.id = k.country_id WHERE k.universe_id = $1 AND k.name = $2 AND w.code = $3 AND t.category = 'men_first'`, [n.universeId, OCEANIA.name, OCEANIA.country])).rows[0]?.id;
  if (at(regulation.name) || !ofc || !south?.fed || south.state === 'finished' || champions.some(([, c]) => !c)) return 0;
  const made = await openCupSeason(tx, {
    universeId: n.universeId, countryId: null, name: regulation.name, season: n.season, regulation, drawSeed: BigInt(seedOf(n.seed, 'competitions', `FIFA:${regulation.name}:${n.season}`)),
    pools: { ofc: [ofc], ...Object.fromEntries(champions.map(([key, c]) => [key, [c!]])) },
  });
  await linkAward(tx, south.id, AWARD, made.editionId, 'conmebol');
  return 1;
}
