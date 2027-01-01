import type { Db } from '../platform/db.ts';
import { AppError } from '../platform/errors.ts';
import { editionFixtures, editionRounds } from '../modules/calendar/contract.ts';
import { teamLabels } from '../modules/clubs/contract.ts';
import { competitionsOf, editionHeads, roundsBefore } from '../modules/competitions/contract.ts';
import { matchesOfFixtures } from '../modules/matches/contract.ts';
import { mustSee, snapshot } from './reads.ts';
import { AUTHOR } from './world/press.ts';

/** Todos os campeonatos do universo, cada um com a edição da vez. */
export const universeCompetitions = (db: Db, userId: string, universeId: string) => snapshot(db, async (tx) => {
  await mustSee(tx, userId, universeId, 'universe_not_found');
  const list = await competitionsOf(tx, universeId), heads = new Map((await editionHeads(tx, list.map((c) => c.editionId))).map((e) => [e.id, e]));
  const champions = await teamLabels(tx, list.flatMap((c) => (c.lastChampionTeamId ? [c.lastChampionTeamId] : [])));
  return { competitions: list.map(({ editionId, lastChampionTeamId, lastSeason, ...c }) => {
    const { id, season, seasonStartsYear, state, championTeamId } = heads.get(editionId)!;
    return { ...c, edition: { id, season, seasonStartsYear, state, championTeamId }, lastChampion: lastChampionTeamId ? { season: lastSeason!, team: champions.get(lastChampionTeamId)! } : null };
  }) };
});

async function visible(tx: Parameters<typeof editionHeads>[0], userId: string, editionId: string) {
  const e = (await editionHeads(tx, [editionId]))[0];
  if (!e) throw new AppError('edition_not_found');
  await mustSee(tx, userId, e.universeId, 'edition_not_found');
  return e;
}

/** Os jogos de uma rodada; sem dizer qual, a do primeiro jogo de hoje em diante ou, passados todos, a última. */
export const editionRound = (db: Db, userId: string, editionId: string, asked?: number) => snapshot(db, async (tx) => {
  await visible(tx, userId, editionId);
  const { rounds, current } = await editionRounds(tx, editionId), round = asked ?? current, before = await roundsBefore(tx, editionId);
  if (round === null) return { round: null, rounds, roundsBefore: before, fixtures: [] };
  const list = await editionFixtures(tx, editionId, round), played = new Map((await matchesOfFixtures(tx, list.map((f) => f.id))).map(({ fixtureId, ...m }) => [fixtureId, m]));
  const names = await teamLabels(tx, list.flatMap((f) => [f.homeTeamId, f.awayTeamId]));
  return { round, rounds, roundsBefore: before, fixtures: list.map(({ homeTeamId, awayTeamId, ...f }) => ({ ...f, home: names.get(homeTeamId)!, away: names.get(awayTeamId)!, match: played.get(f.id) ?? null })) };
});

const TOP = 20;
/**
 * Artilheiros, cartões e jogos sem sofrer gol, contados da súmula. O autor do gol vem de "player=9", índice no elenco relacionado; gol contra não conta para
 * ninguém, e gol sem autor na súmula entra em goalsWithoutAuthor, para a tela dizer que a lista pode estar incompleta.
 */
export const editionLeaders = (db: Db, userId: string, editionId: string) => snapshot(db, async (tx) => {
  await visible(tx, userId, editionId);
  const game = `game AS MATERIALIZED (SELECT f.world_day, m.id, m.home_score h, m.away_score a, f.home_team_id home, f.away_team_id away FROM calendar.fixture f JOIN matches.match m ON m.fixture_id = f.id WHERE f.edition_id = $1 AND m.status = 'completed')`;
  // Quem trocou de clube no meio da edição aparece pelo último em que foi relacionado nela.
  const last = `CROSS JOIN LATERAL (SELECT CASE l.side WHEN 0 THEN g.home ELSE g.away END team FROM game g JOIN matches.lineup l ON l.match_id = g.id AND l.player_id = p.id ORDER BY g.world_day DESC, g.id DESC LIMIT 1) q`;
  type Row = { playerId: string; name: string; teamId: string };
  const scorers = (await tx.query<Row & { goals: number }>(
    `WITH ${game}, tally AS (SELECT l.player_id, count(*)::int goals FROM game g JOIN matches.match_event v ON v.match_id = g.id AND v.type = 'goal' AND v.detail !~ '(^| )own=1( |$)'
       JOIN matches.lineup l ON l.match_id = g.id AND l.side = v.side AND l.roster_index = substring(v.detail FROM '${AUTHOR}')::int GROUP BY 1 ORDER BY 2 DESC, 1 LIMIT ${TOP})
     SELECT p.id::text "playerId", p.full_name name, q.team::text "teamId", t.goals FROM tally t JOIN players.player p ON p.id = t.player_id ${last} ORDER BY t.goals DESC, p.full_name, p.id`, [editionId])).rows;
  const cards = (await tx.query<Row & { yellows: number; reds: number }>(
    `WITH ${game}, tally AS (SELECT player_id, (count(*) FILTER (WHERE yellow))::int yellows, (count(*) FILTER (WHERE red))::int reds FROM discipline.booking WHERE edition_id = $1 GROUP BY 1
       ORDER BY count(*) FILTER (WHERE red) * 3 + count(*) FILTER (WHERE yellow) DESC, 1 LIMIT ${TOP})
     SELECT p.id::text "playerId", p.full_name name, q.team::text "teamId", t.yellows, t.reds FROM tally t JOIN players.player p ON p.id = t.player_id ${last} ORDER BY t.reds * 3 + t.yellows DESC, p.full_name, p.id`, [editionId])).rows;
  const sheets = (await tx.query<{ teamId: string; matches: number; cleanSheets: number }>(
    `WITH ${game} SELECT x.team::text "teamId", count(*)::int matches, count(*) FILTER (WHERE x.against = 0)::int "cleanSheets" FROM game g CROSS JOIN LATERAL (VALUES (g.home, g.a), (g.away, g.h)) x(team, against)
     WHERE x.against IS NOT NULL GROUP BY 1 HAVING count(*) FILTER (WHERE x.against = 0) > 0 ORDER BY 3 DESC, 2, 1 LIMIT ${TOP}`, [editionId])).rows;
  const { rows: [totals] } = await tx.query<{ matches: number; goals: number; signed: number }>(
    `WITH ${game} SELECT (SELECT count(*)::int FROM game) matches, (SELECT coalesce(sum(h + a), 0)::int FROM game) goals, (SELECT count(*)::int FROM game g JOIN matches.match_event v ON v.match_id = g.id AND v.type = 'goal'
       JOIN matches.lineup l ON l.match_id = g.id AND l.side = CASE WHEN v.detail ~ '(^| )own=1( |$)' THEN 1 - v.side ELSE v.side END AND l.roster_index = substring(v.detail FROM '${AUTHOR}')::int) signed`, [editionId]);
  const names = await teamLabels(tx, [...scorers, ...cards, ...sheets].map((r) => r.teamId)), named = <T extends { teamId: string }>({ teamId, ...r }: T) => ({ ...r, team: names.get(teamId)! });
  return { matches: totals!.matches, goals: totals!.goals, goalsWithoutAuthor: Math.max(0, totals!.goals - totals!.signed), scorers: scorers.map(named), cards: cards.map(named), cleanSheets: sheets.map(named) };
});

/** Idade máxima da revelação, no último jogo da edição. */
const YOUNG = 21;

/**
 * Premiação individual de uma edição encerrada, tirada das súmulas. Notas só contam para quem entrou em pelo menos metade dos jogos que uma equipe
 * fez na edição. Categoria sem ninguém que cumpra fica de fora.
 */
export const editionAwards = (db: Db, userId: string, editionId: string) => snapshot(db, async (tx) => {
  const e = await visible(tx, userId, editionId);
  if (e.state !== 'finished') return { finished: false, awards: [] };
  const { rows } = await tx.query<{ kind: 'best' | 'scorer' | 'assists' | 'keeper' | 'young'; playerId: string; name: string; teamId: string; value: number; matches: number }>(
    `WITH game AS MATERIALIZED (SELECT f.world_day, m.id, f.home_team_id home, f.away_team_id away FROM calendar.fixture f JOIN matches.match m ON m.fixture_id = f.id AND m.status = 'completed' WHERE f.edition_id = $1),
     line AS MATERIALIZED (SELECT s.player_id, s.minutes, s.goals, s.assists, s.rating, g.world_day, g.id match, CASE s.side WHEN 0 THEN g.home ELSE g.away END team FROM game g JOIN matches.player_stats s ON s.match_id = g.id),
     least AS (SELECT greatest(1, ceil(count(*) / 2.0))::int n FROM (SELECT home team, id FROM game UNION ALL SELECT away, id FROM game) x GROUP BY team ORDER BY count(*) DESC LIMIT 1),
     total AS (SELECT l.player_id, count(*)::int matches, sum(l.goals)::int goals, sum(l.assists)::int assists, sum(l.minutes)::int minutes,
        count(l.rating)::int rated, round((sum(l.rating * l.minutes) / nullif(sum(l.minutes) FILTER (WHERE l.rating IS NOT NULL), 0))::numeric, 2)::float8 rating,
        (array_agg(l.team ORDER BY l.world_day DESC, l.match DESC))[1] team, max(l.world_day) last FROM line l GROUP BY 1),
     who AS (SELECT t.*, p.full_name name, p.position, extract(year FROM age((SELECT max(world_day) FROM game), p.birth_date))::int age FROM total t JOIN players.player p ON p.id = t.player_id)
     SELECT k.kind, w.player_id::text "playerId", w.name, w.team::text "teamId", w.value::float8 value, w.matches FROM (VALUES ('best'), ('scorer'), ('assists'), ('keeper'), ('young')) k(kind)
     CROSS JOIN LATERAL (
       SELECT who.player_id, who.name, who.team, who.matches, CASE k.kind WHEN 'scorer' THEN who.goals WHEN 'assists' THEN who.assists ELSE who.rating END value FROM who, least
       WHERE CASE k.kind WHEN 'scorer' THEN who.goals > 0 WHEN 'assists' THEN who.assists > 0 WHEN 'keeper' THEN who.position = 'GK' AND who.rated >= least.n
         WHEN 'young' THEN who.age <= $2 AND who.rated >= least.n ELSE who.rated >= least.n END
       ORDER BY value DESC, who.minutes DESC, who.name, who.player_id LIMIT 1) w`, [editionId, YOUNG]);
  const names = await teamLabels(tx, rows.map((r) => r.teamId));
  return { finished: true, awards: rows.map(({ teamId, ...r }) => ({ ...r, team: names.get(teamId)! })) };
});
