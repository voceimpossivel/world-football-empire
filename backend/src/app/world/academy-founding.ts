import type { Tx } from '../../platform/db.ts';
import { publish } from '../../platform/events.ts';
import { createGrowthProfiles, leaveSquads, USUAL_LEVEL } from '../../modules/academy/contract.ts';
import { endContracts } from '../../modules/contracts/contract.ts';
import { academyBonus, clubLevel, draftPlayer, WAGE_FLOOR, type Position, type Profile } from '../universe/generate.ts';
import { insert, reserve } from '../universe/save.ts';
import { academyCosts, LEAN_ACADEMY } from './finance.ts';
import { rngOf, rookieLevel, seedOf } from './season-plan.ts';
import { localNames } from './tryout.ts';

/** Posições do sub-20 enxuto: dois goleiros e o bastante para um time e alguns reservas. */
export const LEAN_SQUAD: readonly Position[] = ['GK', 'GK', 'RB', 'RB', 'CB', 'CB', 'CB', 'LB', 'LB', 'DM', 'CM', 'CM', 'AM', 'RW', 'LW', 'ST', 'ST', 'ST'];
const AGES = [[16, 3], [17, 5], [18, 6], [19, 4]] as const;

/** Na primeira temporada o sub-20 novo não tem campeonato: até o fim de novembro faz alguns amistosos, sem bilheteria. */
const FRIENDLIES = { count: 6, lead: 10, every: 35, lastDay: '11-30', rest: 2, opponents: 12 } as const;

const onDay = (day: string, n: number): string => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

/** Adversários: sub-20 de clubes do computador do mesmo país, os de reputação mais próxima. Só em dias livres para os dois. */
async function scheduleFriendlies(tx: Tx, u: { id: string; day: string }, team: string, club: { country: string; reputation: number }): Promise<void> {
  const rivals = (await tx.query<{ id: string }>(
    `SELECT t.id FROM clubs.team t JOIN clubs.club c ON c.id = t.club_id
     WHERE t.universe_id = $1 AND t.category = 'men_u20' AND t.closed_on IS NULL AND c.country_id = $2 AND c.control = 'ai' AND t.id <> $3
     ORDER BY abs(c.reputation - $4), c.name LIMIT $5`, [u.id, club.country, team, club.reputation, FRIENDLIES.opponents])).rows.map((r) => r.id);
  if (!rivals.length) return;
  const last = `${u.day.slice(0, 4)}-${FRIENDLIES.lastDay}`;
  const taken = new Map<string, number[]>();
  for (const r of (await tx.query<{ team: string; day: string }>(`SELECT team_id::text team, world_day::text "day" FROM calendar.team_day WHERE team_id = ANY($1::bigint[]) AND world_day >= $2::date - $3::int`, [[team, ...rivals], u.day, FRIENDLIES.rest])).rows)
    taken.set(r.team, [...(taken.get(r.team) ?? []), Date.parse(`${r.day}T00:00:00Z`)]);
  const free = (t: string, day: string): boolean => (taken.get(t) ?? []).every((b) => Math.abs(Date.parse(`${day}T00:00:00Z`) - b) > FRIENDLIES.rest * 86_400_000);
  const games: { home: string; away: string; day: string }[] = [];
  for (let i = 0; i < FRIENDLIES.count; i++) {
    // Rodízio de adversários: começa cada data no seguinte da lista.
    const from = onDay(u.day, FRIENDLIES.lead + i * FRIENDLIES.every);
    for (let k = 0; k < FRIENDLIES.every - FRIENDLIES.rest; k++) {
      const day = onDay(from, k);
      if (day > last) break;
      const rival = free(team, day) ? [...rivals.slice(i % rivals.length), ...rivals.slice(0, i % rivals.length)].find((t) => free(t, day)) : undefined;
      if (!rival) continue;
      for (const t of [team, rival]) taken.set(t, [...(taken.get(t) ?? []), Date.parse(`${day}T00:00:00Z`)]);
      games.push(i % 2 === 0 ? { home: team, away: rival, day } : { home: rival, away: team, day });
      break;
    }
  }
  await tx.query(`INSERT INTO calendar.fixture (universe_id, home_team_id, away_team_id, world_day) SELECT $1, x.home, x.away, x.day FROM unnest($2::bigint[], $3::bigint[], $4::date[]) x (home, away, day)`,
    [u.id, games.map((g) => g.home), games.map((g) => g.away), games.map((g) => g.day)]);
}

/** O que a pessoa lê antes de decidir, por ano: salário mínimo do sub-20 e um quarto da despesa de uma base inteira. */
export async function academyState(tx: Tx, universeId: string, clubId: string, day: string) {
  const teams = (await tx.query<{ category: string; closed: string | null }>(
    `SELECT category, closed_on::text closed FROM clubs.team WHERE club_id = $1 AND category <> 'men_first' ORDER BY closed_on DESC NULLS LAST, id`, [clubId])).rows;
  const open = teams.filter((t) => !t.closed);
  // Só se fecha a base enxuta: um sub-20 sozinho.
  if (open.length) return { offer: null, closable: open.length === 1 && open[0]!.category === 'men_u20' };
  const running = (await academyCosts(tx, universeId, clubId, day, LEAN_ACADEMY))[USUAL_LEVEL - 1]! * 12n;
  const wages = BigInt(LEAN_SQUAD.length * WAGE_FLOOR.men_u20 * 100 * 12);
  // Fechou neste ano: só reabre no seguinte, senão era sortear garotos de novo à vontade.
  const closed = teams[0]?.closed, next = closed ? `${Number(closed.slice(0, 4)) + 1}-01-01` : day;
  return { offer: { players: LEAN_SQUAD.length, wagesCentsYear: String(wages), runningCentsYear: String(running), costCentsYear: String(wages + running), availableOn: next > day ? next : day }, closable: false };
}

/**
 * Encerra a base enxuta. Devolve o dia a partir do qual dá para fechar quando ainda há jogo marcado ou emprestado dela; null quando fechou
 * ou não havia o que fechar.
 */
export async function closeAcademy(tx: Tx, u: { id: string; day: string }, clubId: string): Promise<string | null> {
  const teams = (await tx.query<{ id: string; category: string }>(`SELECT id, category FROM clubs.team WHERE club_id = $1 AND category <> 'men_first' AND closed_on IS NULL`, [clubId])).rows;
  if (teams.length !== 1 || teams[0]!.category !== 'men_u20') return null;
  const team = teams[0]!.id;
  const { wait } = (await tx.query<{ wait: string | null }>(
    `SELECT greatest(
       (SELECT max(f.world_day) + 1 FROM calendar.fixture f WHERE f.universe_id = $1 AND $3 IN (f.home_team_id, f.away_team_id) AND f.world_day >= $2::date
          -- Amistoso ainda não aberto não segura: é desmarcado.
          AND (f.edition_id IS NOT NULL OR EXISTS (SELECT 1 FROM matches.match x WHERE x.fixture_id = f.id))
          AND NOT EXISTS (SELECT 1 FROM matches.match m WHERE m.fixture_id = f.id AND m.status <> 'live')),
       (SELECT max(coalesce(l.recalled_on, l.ends_on)) FROM transfers.loan l WHERE l.universe_id = $1 AND coalesce(l.recalled_on, l.ends_on) > $2::date
          AND ((l.owner_club_id = $4 AND l.owner_category = 'men_u20') OR (l.host_club_id = $4 AND l.host_category = 'men_u20'))))::text wait`, [u.id, u.day, team, clubId])).rows[0]!;
  if (wait) return wait;
  await tx.query(`DELETE FROM calendar.fixture f WHERE f.universe_id = $1 AND f.edition_id IS NULL AND $3 IN (f.home_team_id, f.away_team_id) AND f.world_day >= $2::date
    AND NOT EXISTS (SELECT 1 FROM matches.match m WHERE m.fixture_id = f.id)`, [u.id, u.day, team]);
  const players = (await tx.query<{ id: string }>('SELECT player_id id FROM academy.squad_member WHERE team_id = $1 AND period @> $2::date ORDER BY player_id', [team, u.day])).rows.map((p) => p.id);
  await endContracts(tx, clubId, players, u.day);
  for (const playerId of players) await leaveSquads(tx, playerId, u.day);
  await tx.query('UPDATE clubs.team SET closed_on = $2 WHERE id = $1', [team, u.day]);
  return null;
}

/**
 * Um clube só com o profissional passa a ter um sub-20: garotos inventados, do país, no nível do clube. Só quando a pessoa pede.
 * Não faz nada se o clube já tem base aberta. Quem chama já travou o universo.
 */
export async function foundAcademy(tx: Tx, u: { id: string; seed: string; day: string }, clubId: string): Promise<boolean> {
  const club = (await tx.query<{ name: string; country: string; reputation: number; profile: Profile; gender: string }>(
    `SELECT c.name, c.country_id country, c.reputation, c.profile, k.gender FROM clubs.club c JOIN clubs.team t ON t.club_id = c.id AND t.category = 'men_first' JOIN clubs.team_category k ON k.code = t.category
     WHERE c.id = $1 AND c.universe_id = $2 AND NOT EXISTS (SELECT 1 FROM clubs.team y WHERE y.club_id = c.id AND y.category <> 'men_first' AND y.closed_on IS NULL)`, [clubId, u.id])).rows[0];
  if (!club) return false;
  const team = (await tx.query<{ id: string }>(`INSERT INTO clubs.team (universe_id, club_id, category) VALUES ($1,$2,'men_u20') ON CONFLICT (club_id, category) DO UPDATE SET closed_on = NULL RETURNING id`, [u.id, clubId])).rows[0]!.id;

  const year = Number(u.day.slice(0, 4)), r = rngOf(u.seed, 'academy-founding', `${club.name}|${u.day}`), academy = academyBonus(club.profile), aim = clubLevel(club.reputation, club.profile);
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
  await scheduleFriendlies(tx, u, team, club);
  return true;
}
