import type { Tx } from '../../platform/db.ts';
import { publish } from '../../platform/events.ts';
import { createGrowthProfiles } from '../../modules/academy/contract.ts';
import type { UniverseClock } from '../../modules/world/contract.ts';
import { academyBonus, clubLevel, draftPlayer, WAGE_FLOOR, type Position, type Profile } from '../universe/generate.ts';
import { plain } from '../universe/names.ts';
import { insert, reserve } from '../universe/save.ts';
import { candidates, rating, SLOTS, type Candidate } from './lineup.ts';
import { tally } from './season.ts';
import { rngOf, rookieLevel, seedOf } from './season-plan.ts';

/** Com menos do que isto, o clube chama gente das outras categorias. Onze é o mínimo para existir partida. */
const MINIMUM: number = SLOTS.length;
/** Livres que bastam para não chamar garoto: os onze e cinco reservas. Só se chama o que falta para chegar aqui, e o jogo nunca fica sem onze. */
const ENOUGH = MINIMUM + 5;
/** Para completar o banco, só cede gente a equipe que hoje não joga ou que fica com o seu time e sete reservas. */
const LENDER = MINIMUM + 7;
const best = (c: Candidate): number => Math.max(...(c.position === 'GK' ? ['GK'] : SLOTS.slice(1)).map((s) => rating(c, s)));

/**
 * Completa uma equipe com lesionados demais, para o dia nunca travar. Primeiro sobem os melhores disponíveis das outras categorias do clube que a
 * regra de idade aceita, sem deixar uma equipe que ainda joga hoje com menos de onze ou sem goleiro. Se nem assim há onze, o clube inscreve
 * garotos novos na base, com contrato. Ninguém lesionado, de outro clube ou acima da idade entra. A chamada vale só para o jogo de hoje.
 * bench: quantos reservas o campeonato aceita; com vagas no banco, sobem garotos da base, sem desfalcar o jogo deles.
 * playing(t): quem a equipe t ainda tem para o jogo dela, ou nulo se ela não joga mais hoje.
 */
export async function reinforce(tx: Tx, u: UniverseClock, teamId: string, own: Candidate[], bench: number, busy: ReadonlySet<string>, playing: (teamId: string) => Candidate[] | null): Promise<Candidate[]> {
  const keeper = (c: Candidate): boolean => c.position === 'GK';
  const keepers = (n: number) => (): boolean => squad.filter(keeper).length >= n;
  if (own.length >= ENOUGH && own.filter(keeper).length > 1) return own;
  const squad = [...own], has = (id: string): boolean => squad.some((c) => c.playerId === id);
  const pool = (await candidates(tx, [teamId], u.day, 'club')).get(teamId)!.filter((c) => !busy.has(c.playerId)).sort((a, b) => best(b) - best(a) || (BigInt(a.playerId) < BigInt(b.playerId) ? -1 : 1));
  // Quem está em mais de uma equipe só pode ser cedido se nenhuma delas ficar desfalcada.
  const spared = (c: Candidate, left: number): boolean => pool.filter((x) => x.playerId === c.playerId).every(({ homeTeamId }) => {
    const rest = playing(homeTeamId)?.filter((x) => x.playerId !== c.playerId && !has(x.playerId));
    return !rest || (rest.length >= left && (!keeper(c) || rest.some(keeper)));
  });
  const call = (wanted: (c: Candidate) => boolean, enough: () => boolean, left = MINIMUM): void => {
    for (const c of pool) { if (enough()) return; if (wanted(c) && !has(c.playerId) && spared(c, left)) squad.push(c); }
  };
  call(keeper, keepers(1));
  call((c) => !keeper(c), () => squad.length >= ENOUGH);
  if (bench > 0) call(keeper, keepers(2), LENDER); // o goleiro reserva
  call((c) => !keeper(c), () => squad.length >= ENOUGH, LENDER);
  if (squad.length < MINIMUM) squad.push(...await recruit(tx, u, teamId, squad));
  return squad;
}

/** Garotos de até 16 anos, do país do clube, fracos como os da safra anual. Entram na equipe de base que aceita a idade, a mais nova que houver. */
async function recruit(tx: Tx, u: UniverseClock, teamId: string, squad: readonly Candidate[]): Promise<Candidate[]> {
  const club = (await tx.query<{ id: string; name: string; country: string; reputation: number; profile: Profile; gender: string; category: string; limit: number | null }>(
    `SELECT c.id, c.name, c.country_id country, c.reputation, c.profile, k.gender, t.category, k.max_age "limit"
     FROM clubs.team t JOIN clubs.club c ON c.id = t.club_id JOIN clubs.team_category k ON k.code = t.category WHERE t.id = $1`, [teamId])).rows[0]!;
  const age = Math.min(16, club.limit ?? 16), year = Number(u.day.slice(0, 4));
  const home = (await tx.query<{ id: string }>(
    `SELECT t.id FROM clubs.team t JOIN clubs.team_category k ON k.code = t.category WHERE t.club_id = $1 AND k.gender = $2 AND coalesce(k.max_age, 99) >= $3 ORDER BY k.max_age NULLS LAST, t.id LIMIT 1`, [club.id, club.gender, age])).rows[0]!.id;
  const people = (await tx.query<{ name: string; country: string }>('SELECT full_name name, country_id country FROM players.player WHERE universe_id = $1', [u.id])).rows;
  const used = new Set(people.map((p) => plain(p.name))), local = tally(people.filter((p) => p.country === club.country).map((p) => p.name));
  const names = local.given.length >= 20 && local.family.length >= 20 ? local : tally(people.map((p) => p.name));

  const r = rngOf(u.seed, 'emergency', `${u.day}:${club.name}:${club.category}`), open = [...SLOTS] as Position[];
  for (const c of squad) { const i = open.indexOf(c.position as Position); if (i >= 0) open.splice(i, 1); }
  const academy = academyBonus(club.profile);
  const drafts = Array.from({ length: MINIMUM - squad.length }, (_, i) => draftPlayer(r, {
    country: 0, club: 0, category: 'men_u17', position: open[i % open.length]!, age, academy,
    level: rookieLevel(clubLevel(club.reputation, club.profile), age) + academy + 5.5 * r.gauss(),
  }, year, names, used));

  const ids = await reserve(tx, 'players.player', drafts.length), contracts = await reserve(tx, 'contracts.contract', drafts.length);
  await insert(tx, 'players.player', drafts.map((d, i) => ({
    id: ids[i], universe_id: u.id, country_id: club.country, full_name: d.fullName, birth_date: d.birthDate, gender: club.gender, preferred_foot: d.foot,
    height_cm: d.heightCm, content_origin: 'procedural', position: d.position, secondary_positions: d.secondary,
  })));
  await insert(tx, 'players.attribute_history', drafts.map((d, i) => ({ player_id: ids[i], effective_on: u.day, ...d.attributes })));
  await createGrowthProfiles(tx, u.id, u.day, drafts.map((d, i) => ({ playerId: ids[i]!, seed: seedOf(u.seed, 'growth', `${d.fullName}|${d.birthDate}`), goalkeeper: d.position === 'GK' })));
  await insert(tx, 'academy.squad_member', ids.map((player_id) => ({ universe_id: u.id, player_id, team_id: home, period: `[${u.day},)` })));
  await insert(tx, 'contracts.contract', ids.map((player_id, i) => ({ id: contracts[i], universe_id: u.id, club_id: club.id, player_id, period: `[${u.day},${year + 2}-01-01)`, wage_cents_month: WAGE_FLOOR.men_u17 * 100 })));
  for (const playerId of ids) await publish(tx, { type: 'players.player_created', version: 1, source: 'players', universeId: u.id, data: { playerId, clubId: club.id, reason: 'squad_shortage' }, dedupeKey: `player-created:${playerId}` });
  return (await candidates(tx, [home], u.day)).get(home)!.filter((c) => ids.includes(c.playerId));
}
