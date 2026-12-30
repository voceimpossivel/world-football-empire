import type { Db } from '../platform/db.ts';
import { AppError } from '../platform/errors.ts';
import { clubHeads } from '../modules/clubs/contract.ts';
import { mustSee, snapshot } from './reads.ts';
import { NATIONAL_CUPS, nextWindow } from './world/nationals.ts';

export interface CountryRef { id: string; code: string; name: string }
const COUNTRY = (k: string): string => `json_build_object('id', ${k}.id::text, 'code', ${k}.code, 'name', ${k}.name)`;

/** As seleções do universo, pelo nome do país. */
export const nationalTeams = (db: Db, userId: string, universeId: string) => snapshot(db, async (tx) => {
  await mustSee(tx, userId, universeId, 'universe_not_found');
  const { rows } = await tx.query<{ teamId: string; country: CountryRef }>(
    `SELECT t.id "teamId", ${COUNTRY('k')} country FROM clubs.team t JOIN world.country k ON k.id = t.country_id WHERE t.universe_id = $1 AND t.category = 'men_first' ORDER BY k.name, t.id`, [universeId]);
  return { teams: rows };
});

/** A convocação mais nova, com o clube de hoje de cada um, e os jogos: os próximos e os últimos, do mais novo ao mais antigo. */
export const nationalTeam = (db: Db, userId: string, teamId: string) => snapshot(db, async (tx) => {
  const t = (await tx.query<{ teamId: string; universeId: string; country: CountryRef; today: string }>(
    `SELECT t.id "teamId", t.universe_id "universeId", ${COUNTRY('k')} country, u.current_day::text today FROM clubs.team t JOIN world.country k ON k.id = t.country_id JOIN world.universe u ON u.id = t.universe_id WHERE t.id = $1`, [teamId])).rows[0];
  if (!t) throw new AppError('team_not_found');
  await mustSee(tx, userId, t.universeId, 'team_not_found');
  const players = (await tx.query<{ from: string; to: string; playerId: string; name: string; position: string; club: { id: string; name: string } | null }>(
    `SELECT lower(c.period)::text "from", (upper(c.period) - 1)::text "to", p.id "playerId", p.full_name name, p.position, CASE WHEN b.id IS NOT NULL THEN json_build_object('id', b.id::text, 'name', b.name) END club
     FROM academy.call_up c JOIN players.player p ON p.id = c.player_id JOIN world.universe u ON u.id = c.universe_id
     LEFT JOIN contracts.contract x ON x.player_id = p.id AND x.period @> u.current_day LEFT JOIN clubs.club b ON b.id = x.club_id
     WHERE c.team_id = $1 AND lower(c.period) = (SELECT max(lower(period)) FROM academy.call_up WHERE team_id = $1)
     ORDER BY array_position(ARRAY['GK','RB','CB','LB','DM','CM','AM','RW','LW','ST'], p.position::text), p.full_name, p.id`, [teamId])).rows;
  const fixtures = (await tx.query<{ id: string; day: string; home: { teamId: string; country: CountryRef }; away: { teamId: string; country: CountryRef }; status: 'live' | 'completed' | 'void' | null; score: { home: number; away: number } | null }>(
    `SELECT f.id, f.world_day::text "day", json_build_object('teamId', h.id::text, 'country', ${COUNTRY('hk')}) home, json_build_object('teamId', a.id::text, 'country', ${COUNTRY('ak')}) away, m.status,
       CASE WHEN m.home_score IS NOT NULL THEN json_build_object('home', m.home_score, 'away', m.away_score) END score
     FROM calendar.fixture f JOIN clubs.team h ON h.id = f.home_team_id JOIN world.country hk ON hk.id = h.country_id JOIN clubs.team a ON a.id = f.away_team_id JOIN world.country ak ON ak.id = a.country_id
     LEFT JOIN matches.match m ON m.fixture_id = f.id WHERE f.id IN (SELECT id FROM calendar.fixture WHERE home_team_id = $1 UNION ALL SELECT id FROM calendar.fixture WHERE away_team_id = $1)
     ORDER BY f.world_day DESC, f.id DESC LIMIT 40`, [teamId])).rows;
  const cups = new Set((await tx.query<{ name: string }>(
    `SELECT c.name FROM competitions.entry n JOIN competitions.edition e ON e.id = n.edition_id JOIN competitions.competition c ON c.id = e.competition_id WHERE n.team_id = $1 AND e.season = left($2, 4)`, [teamId, t.today])).rows.map((r) => r.name));
  return {
    teamId: t.teamId, country: t.country, fixtures, nextWindow: nextWindow(t.today, players[0]?.from ?? null, NATIONAL_CUPS.filter((c) => cups.has(c.name))),
    callUp: players[0] ? { from: players[0].from, to: players[0].to, players: players.map(({ from: _, to: __, ...p }) => p) } : null,
  };
});

/** Quem do clube está na seleção hoje ou já foi chamado para a próxima data. */
export const clubCallUps = (db: Db, userId: string, clubId: string) => snapshot(db, async (tx) => {
  const c = (await clubHeads(tx, [clubId]))[0];
  if (!c) throw new AppError('club_not_found');
  await mustSee(tx, userId, c.universeId, 'club_not_found');
  const { rows } = await tx.query<{ playerId: string; name: string; teamId: string; country: CountryRef; from: string; to: string }>(
    `SELECT p.id "playerId", p.full_name name, c.team_id "teamId", ${COUNTRY('k')} country, lower(c.period)::text "from", (upper(c.period) - 1)::text "to"
     FROM contracts.contract x JOIN world.universe u ON u.id = x.universe_id JOIN academy.call_up c ON c.player_id = x.player_id AND upper(c.period) > u.current_day
     JOIN players.player p ON p.id = c.player_id JOIN clubs.team t ON t.id = c.team_id JOIN world.country k ON k.id = t.country_id
     WHERE x.club_id = $1 AND x.period @> u.current_day ORDER BY 6, p.full_name, p.id`, [clubId]);
  return { callUps: rows };
});
