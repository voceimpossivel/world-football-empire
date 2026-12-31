import type { Tx } from '../../platform/db.ts';
import { exactReputations, teamLabels, type TeamLabel } from '../../modules/clubs/contract.ts';
import { conmebolPlacesOf } from './continental.ts';
import { cupExitOf } from './cup-exit.ts';
import { seasonMoves } from './season-moves.ts';
import { finishedSeasons } from './season-over.ts';
import { compareText } from './season-plan.ts';

/**
 * A temporada da equipe principal como quem joga a vê: campanha por competição, destaques, premiação, se chegou onde a reputação
 * prometia e o que vem depois. Sem season, vale a mais nova em que o clube já jogou.
 */
export async function seasonSummaryOf(tx: Tx, universeId: string, clubId: string, today: string, wanted: string | null, seesMoney: boolean) {
  const team = (await tx.query<{ id: string }>(`SELECT id FROM clubs.team WHERE club_id = $1 AND category = 'men_first'`, [clubId])).rows[0];
  const nothing = { left: [], arrived: [], over: false, competitions: [], movement: null, qualified: null, topScorer: null, topAssist: null, prizes: null, expectation: null, next: null };
  if (!team) return { season: null, ...nothing };
  const season = wanted ?? (await tx.query<{ season: string }>(
    `SELECT e.season FROM calendar.fixture f JOIN matches.match m ON m.fixture_id = f.id AND m.status = 'completed' JOIN competitions.edition e ON e.id = f.edition_id
     WHERE f.universe_id = $1 AND $2 IN (f.home_team_id, f.away_team_id) ORDER BY e.season DESC LIMIT 1`, [universeId, team.id])).rows[0]?.season ?? null;
  if (season === null) return { season, ...nothing };

  const competitions = (await tx.query<{
    editionId: string; name: string; format: 'league' | 'cup' | 'staged'; tier: number | null; state: 'scheduled' | 'running' | 'finished'; champion: boolean; teams: number; position: number | null; points: number | null;
    outcome: 'promoted' | 'relegated' | null; lastRound: number | null; played: number; won: number; drawn: number; lost: number; goalsFor: number; goalsAgainst: number;
  }>(
    `SELECT e.id "editionId", c.name, c.format, c.tier, e.state, coalesce(NOT c.decider AND e.champion_team_id = $2, false) champion,
       (SELECT count(*)::int FROM competitions.entry x WHERE x.edition_id = e.id) teams, s.position, s.points, s.outcome,
       CASE WHEN c.format <> 'league' THEN (SELECT max(x.round) FROM competitions.tie x WHERE x.edition_id = e.id AND $2 IN (x.home_team_id, x.away_team_id)) END "lastRound", g.*
     FROM competitions.entry n JOIN competitions.edition e ON e.id = n.edition_id AND e.season = $3 JOIN competitions.competition c ON c.id = e.competition_id
     LEFT JOIN competitions.final_standing s ON s.edition_id = e.id AND s.team_id = n.team_id
     CROSS JOIN LATERAL (
       SELECT count(*)::int played, count(*) FILTER (WHERE x.us > x.them)::int won, count(*) FILTER (WHERE x.us = x.them)::int drawn, count(*) FILTER (WHERE x.us < x.them)::int lost,
         coalesce(sum(x.us), 0)::int "goalsFor", coalesce(sum(x.them), 0)::int "goalsAgainst"
       FROM (SELECT CASE WHEN f.home_team_id = n.team_id THEN m.home_score ELSE m.away_score END us, CASE WHEN f.home_team_id = n.team_id THEN m.away_score ELSE m.home_score END them
             FROM calendar.fixture f JOIN matches.match m ON m.fixture_id = f.id AND m.status = 'completed' AND m.home_score IS NOT NULL
             WHERE f.edition_id = e.id AND n.team_id IN (f.home_team_id, f.away_team_id)) x) g
     WHERE n.team_id = $2 AND c.universe_id = $1 ORDER BY (c.tier IS NOT NULL) DESC, (c.format = 'league') DESC, e.id`, [universeId, team.id, season])).rows;

  const exits = new Map<string, { stage: string | null; round: number | null; position: number | null; by: TeamLabel | null }>();
  for (const c of competitions) {
    const exit = await cupExitOf(tx, { id: c.editionId, format: c.format, championTeamId: c.champion ? team.id : null, finished: c.state === 'finished' }, team.id);
    if (exit) exits.set(c.editionId, { stage: exit.stage, round: exit.round, position: exit.position, by: exit.byTeamId === null ? null : (await teamLabels(tx, [exit.byTeamId])).get(exit.byTeamId)! });
  }

  const best = async (column: 'goals' | 'assists') => (await tx.query<{ playerId: string; name: string; total: number }>(
    `SELECT p.id "playerId", p.full_name name, sum(s.${column})::int total FROM calendar.fixture f
     JOIN competitions.edition e ON e.id = f.edition_id AND e.season = $3 JOIN matches.match m ON m.fixture_id = f.id AND m.status = 'completed'
     JOIN matches.player_stats s ON s.match_id = m.id AND s.side = CASE WHEN f.home_team_id = $2 THEN 0 ELSE 1 END JOIN players.player p ON p.id = s.player_id
     WHERE f.universe_id = $1 AND $2 IN (f.home_team_id, f.away_team_id) GROUP BY p.id HAVING sum(s.${column}) > 0 ORDER BY total DESC, p.full_name LIMIT 1`, [universeId, team.id, season])).rows[0] ?? null;

  let prizes: { totalCents: string; items: { day: string; description: string; cents: string }[] } | null = null;
  if (seesMoney) {
    // A chave do prêmio leva a temporada: o dinheiro de 2027 pago em janeiro continua sendo de 2027.
    const items = (await tx.query<{ day: string; description: string; cents: string }>(
      `SELECT t.world_day::text "day", t.description, sum(e.amount_cents) FILTER (WHERE e.amount_cents > 0)::text cents FROM finance.transaction t JOIN finance.entry e ON e.transaction_id = t.id
       WHERE t.club_id = $1 AND regexp_replace(t.idempotency_key, '^imported:[^:]*:', '') LIKE $2 GROUP BY t.id ORDER BY t.world_day, t.id`, [clubId, `prize:${season}:%`])).rows;
    prizes = { totalCents: String(items.reduce((sum, x) => sum + BigInt(x.cents), 0n)), items };
  }

  // Meta: o lugar que a reputação sugeria na liga. Depois da virada vale o gravado; antes dela, a mesma conta com a reputação de hoje.
  const league = competitions.find((c) => c.tier !== null && c.format === 'league') ?? competitions.find((c) => c.tier !== null);
  let expectation: { expected: number; position: number | null; met: boolean | null } | null = null;
  if (league) {
    const stored = (await tx.query<{ expected: number | null; position: number | null }>('SELECT expected, position FROM clubs.reputation_change WHERE club_id = $1 AND season = $2', [clubId, Number(season)])).rows[0];
    let expected = stored?.expected;
    if (!expected) {
      // O mesmo desempate da virada: reputação exata e, empatados, o nome.
      const entered = new Set((await tx.query<{ club: string }>('SELECT t.club_id club FROM competitions.entry x JOIN clubs.team t ON t.id = x.team_id WHERE x.edition_id = $1', [league.editionId])).rows.map((r) => r.club));
      const ranked = (await exactReputations(tx, universeId)).filter((c) => entered.has(c.clubId)).sort((a, b) => b.exact - a.exact || compareText(a.name, b.name));
      expected = 1 + ranked.findIndex((c) => c.clubId === clubId);
    }
    const position = league.position ?? stored?.position ?? null;
    expectation = { expected, position, met: position === null ? null : position <= expected };
  }

  const later = (await tx.query<{ season: string; name: string; tier: number | null; continental: boolean; firstGameOn: string | null }>(
    `SELECT e.season, c.name, c.tier, c.country_id IS NULL "continental", (SELECT min(f.world_day)::text FROM calendar.fixture f WHERE f.edition_id = e.id AND $1 IN (f.home_team_id, f.away_team_id)) "firstGameOn"
     FROM competitions.entry n JOIN competitions.edition e ON e.id = n.edition_id JOIN competitions.competition c ON c.id = e.competition_id
     WHERE n.team_id = $1 AND e.season > $2 ORDER BY e.season, (c.tier IS NOT NULL) DESC, e.id`, [team.id, season])).rows;
  const [done] = await finishedSeasons(tx, universeId, today, clubId);
  const over = later.length > 0 || done?.season === Number(season);
  const nextSeason = later[0]?.season ?? String(Number(season) + 1);
  const following = later.filter((l) => l.season === nextSeason);
  // Vaga continental: o que já está inscrito; antes disso, só onde dá para calcular (Conmebol).
  let qualified: string[] | null = null;
  if (following.length) qualified = following.filter((l) => l.continental).map((l) => l.name);
  else if (over) {
    const code = (await tx.query<{ code: string }>('SELECT y.code FROM clubs.club k JOIN world.country y ON y.id = k.country_id WHERE k.id = $1', [clubId])).rows[0]!.code;
    qualified = await conmebolPlacesOf(tx, universeId, season, team.id, code);
  }
  return {
    season, over, ...await seasonMoves(tx, universeId, clubId, season, today),
    competitions: competitions.map((c) => ({ ...c, eliminated: exits.get(c.editionId) ?? null })), qualified,
    // Acesso e queda saem da liga nacional.
    movement: competitions.find((c) => c.outcome !== null)?.outcome ?? null,
    topScorer: await best('goals'), topAssist: await best('assists'), prizes, expectation,
    // Antes de a temporada seguinte ser montada não há lista de competições: só o dia em que ela começa.
    next: over ? { season: nextSeason, startsOn: done?.resumesOn ?? later.flatMap((l) => l.firstGameOn ?? []).sort()[0] ?? null, competitions: following.map(({ season: _, continental: __, ...l }) => l) } : null,
  };
}
