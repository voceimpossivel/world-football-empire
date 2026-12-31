import type { Tx } from '../../platform/db.ts';
import { publish } from '../../platform/events.ts';
import { createGrowthProfiles } from '../../modules/academy/contract.ts';
import { academyBonus, clubLevel, draftPlayer, WAGE_FLOOR, type Position, type Profile } from '../universe/generate.ts';
import { insert, reserve } from '../universe/save.ts';
import { rngOf, rookieLevel, seedOf } from './season-plan.ts';
import { localNames } from './tryout.ts';

/** Posições do sub-20 enxuto: dois goleiros e o bastante para um time e alguns reservas. */
export const LEAN_SQUAD: readonly Position[] = ['GK', 'GK', 'RB', 'RB', 'CB', 'CB', 'CB', 'LB', 'LB', 'DM', 'CM', 'CM', 'AM', 'RW', 'LW', 'ST', 'ST', 'ST'];
const AGES = [[16, 3], [17, 5], [18, 6], [19, 4]] as const;

/**
 * Um clube que só tinha o profissional ganha um sub-20 quando passa a ser de uma pessoa: garotos inventados, do país, no nível do clube.
 * Não faz nada se o clube já tem alguma equipe de base. Quem chama já travou o universo.
 */
export async function foundAcademy(tx: Tx, u: { id: string; seed: string; day: string }, clubId: string): Promise<boolean> {
  const club = (await tx.query<{ name: string; country: string; reputation: number; profile: Profile; gender: string }>(
    `SELECT c.name, c.country_id country, c.reputation, c.profile, k.gender FROM clubs.club c JOIN clubs.team t ON t.club_id = c.id AND t.category = 'men_first' JOIN clubs.team_category k ON k.code = t.category
     WHERE c.id = $1 AND c.universe_id = $2 AND NOT EXISTS (SELECT 1 FROM clubs.team y WHERE y.club_id = c.id AND y.category <> 'men_first')`, [clubId, u.id])).rows[0];
  if (!club) return false;
  const team = (await tx.query<{ id: string }>(`INSERT INTO clubs.team (universe_id, club_id, category) VALUES ($1,$2,'men_u20') RETURNING id`, [u.id, clubId])).rows[0]!.id;

  const year = Number(u.day.slice(0, 4)), r = rngOf(u.seed, 'academy-founding', club.name), academy = academyBonus(club.profile), aim = clubLevel(club.reputation, club.profile);
  const { names, used } = await localNames(tx, u.id, club.country);
  const drafts = LEAN_SQUAD.map((position) => {
    const age = r.weighted(AGES);
    return draftPlayer(r, { country: 0, club: 0, category: 'men_u20', position, age, academy, level: rookieLevel(aim, age) + academy + 5.5 * r.gauss() }, year, names, used);
  });
  const ids = await reserve(tx, 'players.player', drafts.length), contracts = await reserve(tx, 'contracts.contract', drafts.length);
  await insert(tx, 'players.player', drafts.map((d, i) => ({
    id: ids[i], universe_id: u.id, country_id: club.country, full_name: d.fullName, birth_date: d.birthDate, gender: club.gender, preferred_foot: d.foot,
    height_cm: d.heightCm, content_origin: 'procedural', position: d.position, secondary_positions: d.secondary,
  })));
  await insert(tx, 'players.attribute_history', drafts.map((d, i) => ({ player_id: ids[i], effective_on: u.day, ...d.attributes })));
  await createGrowthProfiles(tx, u.id, u.day, drafts.map((d, i) => ({ playerId: ids[i]!, seed: seedOf(u.seed, 'growth', `${d.fullName}|${d.birthDate}`), goalkeeper: d.position === 'GK' })));
  await insert(tx, 'academy.squad_member', ids.map((player_id) => ({ universe_id: u.id, player_id, team_id: team, period: `[${u.day},)` })));
  await insert(tx, 'contracts.contract', ids.map((player_id, i) => ({ id: contracts[i], universe_id: u.id, club_id: clubId, player_id, period: `[${u.day},${year + 2}-01-01)`, wage_cents_month: WAGE_FLOOR.men_u20 * 100 })));
  for (const playerId of ids) await publish(tx, { type: 'players.player_created', version: 1, source: 'players', universeId: u.id, data: { playerId, clubId, reason: 'academy_founded' }, dedupeKey: `player-created:${playerId}` });
  return true;
}

/** Clubes de pessoa ainda sem base: os assumidos antes desta regra ganham a sua no primeiro dia que passar. */
export async function foundAcademies(tx: Tx, u: { id: string; seed: string; day: string }): Promise<void> {
  const { rows } = await tx.query<{ id: string }>(
    `SELECT c.id FROM clubs.club c WHERE c.universe_id = $1 AND c.control = 'human'
       AND NOT EXISTS (SELECT 1 FROM clubs.team y WHERE y.club_id = c.id AND y.category <> 'men_first') ORDER BY c.id`, [u.id]);
  for (const c of rows) await foundAcademy(tx, u, c.id);
}
