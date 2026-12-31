import type { Db, Tx } from '../../platform/db.ts';

/** Amistoso marcado por clube que ainda não abriu. Ele nunca segura um jogo oficial: quem marca o calendário o ignora e o desmarca. */
export const PENDING_FRIENDLY = `EXISTS (SELECT 1 FROM calendar.friendly b WHERE b.fixture_id = f.id) AND NOT EXISTS (SELECT 1 FROM matches.match m WHERE m.fixture_id = f.id)`;

/** Regras, em dias: antecedência e horizonte; distância de jogo oficial (do clube e do convidado) e entre dois amistosos do clube. */
export const FRIENDLY_RULES = { lead: 3, ahead: 60, official: 10, opponentRest: 3, spacing: 7, reach: 15, options: 12 } as const;

export interface BookedFriendly { fixtureId: string; day: string; home: boolean; opponentTeamId: string; open: boolean }

/** Amistosos marcados pelo clube de hoje em diante, do mais próximo ao mais distante. open: a partida já existe e não se desmarca. */
export const bookedFriendlies = async (db: Db | Tx, clubId: string, teamId: string, from: string): Promise<BookedFriendly[]> => (await db.query<BookedFriendly>(
  `SELECT f.id "fixtureId", f.world_day::text "day", f.home_team_id = $2 home, CASE WHEN f.home_team_id = $2 THEN f.away_team_id ELSE f.home_team_id END "opponentTeamId",
     EXISTS (SELECT 1 FROM matches.match m WHERE m.fixture_id = f.id) open
   FROM calendar.friendly b JOIN calendar.fixture f ON f.id = b.fixture_id WHERE b.club_id = $1 AND f.world_day >= $3::date ORDER BY f.world_day, f.id`, [clubId, teamId, from])).rows;

/** Por que o dia não serve para o clube; nulo se serve. */
export async function friendlyDayRefusal(db: Db | Tx, clubId: string, teamId: string, today: string, day: string): Promise<'too_soon' | 'too_far' | 'official_game_near' | 'friendly_near' | null> {
  const R = FRIENDLY_RULES, { rows: [x] } = await db.query<{ ahead: number; official: boolean; friendly: boolean }>(
    `SELECT ($4::date - $3::date)::int ahead,
       EXISTS (SELECT 1 FROM calendar.team_day d JOIN calendar.fixture f ON f.id = d.fixture_id WHERE d.team_id = $1 AND f.edition_id IS NOT NULL AND abs(f.world_day - $4::date) < $5) official,
       EXISTS (SELECT 1 FROM calendar.team_day d JOIN calendar.fixture f ON f.id = d.fixture_id WHERE d.team_id = $1 AND f.edition_id IS NULL AND abs(f.world_day - $4::date) < $6) friendly
     WHERE $2::bigint IS NOT NULL`, [teamId, clubId, today, day, R.official, R.spacing]);
  return x!.ahead < R.lead ? 'too_soon' : x!.ahead > R.ahead ? 'too_far' : x!.official ? 'official_game_near' : x!.friendly ? 'friendly_near' : null;
}

/** Clubes da IA do mesmo país livres no dia, de reputação até um pouco acima da do clube, do mais parecido ao mais distante. */
export const friendlyOpponents = async (db: Db | Tx, clubId: string, day: string): Promise<{ clubId: string; teamId: string; reputation: number }[]> => (await db.query<{ clubId: string; teamId: string; reputation: number }>(
  `SELECT c.id "clubId", t.id "teamId", c.reputation FROM clubs.club me JOIN clubs.club c ON c.universe_id = me.universe_id AND c.country_id = me.country_id AND c.id <> me.id
     JOIN clubs.team t ON t.club_id = c.id AND t.category = 'men_first'
   WHERE me.id = $1 AND c.control = 'ai' AND c.reputation <= me.reputation + $3
     AND NOT EXISTS (SELECT 1 FROM calendar.team_day d WHERE d.team_id = t.id AND abs(d.world_day - $2::date) < $4)
   ORDER BY abs(c.reputation - me.reputation), c.name`, [clubId, day, FRIENDLY_RULES.reach, FRIENDLY_RULES.opponentRest])).rows;

export async function insertFriendly(tx: Tx, p: { universeId: string; clubId: string; homeTeamId: string; awayTeamId: string; day: string }): Promise<string> {
  const { id } = (await tx.query<{ id: string }>('INSERT INTO calendar.fixture (universe_id, home_team_id, away_team_id, world_day) VALUES ($1,$2,$3,$4) RETURNING id', [p.universeId, p.homeTeamId, p.awayTeamId, p.day])).rows[0]!;
  await tx.query('INSERT INTO calendar.friendly VALUES ($1,$2)', [id, p.clubId]);
  return id;
}

/** Desmarca; false se o amistoso não é deste clube ou já abriu. */
export const deleteFriendly = async (tx: Tx, clubId: string, fixtureId: string): Promise<boolean> => !!(await tx.query(
  `DELETE FROM calendar.fixture f WHERE f.id = $2 AND ${PENDING_FRIENDLY} AND EXISTS (SELECT 1 FROM calendar.friendly b WHERE b.fixture_id = f.id AND b.club_id = $1)`, [clubId, fixtureId])).rowCount;

/** O jogo oficial passa na frente: desmarca os amistosos das equipes a menos de `rest` dias dele. */
export async function yieldFriendlies(tx: Tx, games: readonly { teams: readonly string[]; day: string }[], rest: number): Promise<void> {
  const teams = games.flatMap((g) => g.teams), days = games.flatMap((g) => g.teams.map(() => g.day));
  await tx.query(
    `DELETE FROM calendar.fixture f USING unnest($1::bigint[], $2::date[]) x (team, day)
     WHERE x.team IN (f.home_team_id, f.away_team_id) AND abs(f.world_day - x.day) < $3 AND ${PENDING_FRIENDLY}`, [teams, days, rest]);
}
