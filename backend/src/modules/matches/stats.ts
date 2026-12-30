import type { Db, Tx } from '../../platform/db.ts';
import type { EngineResult, PlayerStats } from '../engine/contract.ts';

/** Nota de 0 a 10, só para quem ficou em campo este tempo; menos que isso não diz nada. */
export const RATING = { minutes: 10, base: 6.55 } as const;

export interface Performance {
  position: string | null; minutes: number; ownGoals: number; yellow: boolean; red: boolean;
  /** Gols sofridos pela equipe com ele em campo. */
  conceded: number;
  /** 1 vitória, 0 empate, -1 derrota. */
  result: 1 | 0 | -1;
  stats: PlayerStats;
}
const clamp = (x: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, x));
/**
 * Nota da atuação, pelo que o motor contou. O volume que todo mundo tem na função é o zero: só vale o que passa ou falta, na proporção dos minutos.
 * Gol pesa mais para quem não vive disso; sofrer gol pesa para goleiro e defesa. Os volumes normais saíram de 120 partidas do motor com elencos reais.
 */
export function rate(p: Performance): number | null {
  if (p.minutes < RATING.minutes) return null;
  const s = p.stats, keeper = p.position === 'GK', back = ['CB', 'LB', 'RB'].includes(p.position ?? ''), forward = ['ST', 'LW', 'RW'].includes(p.position ?? ''), part = Math.min(1, p.minutes / 90);
  let n = RATING.base + .15 * p.result;
  n += s.goals * (forward ? 1 : 1.2) + s.assists * .8 + (s.onTarget - s.goals) * .12 - (s.shots - s.onTarget) * .06;
  // Acerto de passe comum do motor; poucos passes contam pouco.
  if (s.passes) n += clamp((s.completed / s.passes - (keeper ? .83 : .68)) * 3, -.6, .6) * Math.min(1, s.passes / 25);
  if (!keeper) n += clamp((s.tacklesWon - 1.5 * part) * .12, -.3, .6) + clamp((s.interceptions - (back ? 6 : forward ? 4.8 : 6.7) * part) * .05, -.25, .5);
  n -= Math.max(0, s.fouls - 1) * .08;
  if (keeper) n += s.saves * .22 - p.conceded * .4 + (p.conceded === 0 && p.minutes >= 60 ? .3 : 0) - .1;
  else if (back) n += .3 * part - p.conceded * .22 + (p.conceded === 0 && p.minutes >= 60 ? .2 : 0);
  n -= p.ownGoals * 1 + (p.red ? 1.5 : p.yellow ? .2 : 0);
  return Math.round(clamp(n, 0, 10) * 10) / 10;
}

interface Line { side: 0 | 1; index: number; player: string; position: string | null }
/** Quando cada um entrou e saiu, em ticks, pela súmula. Quem não entrou não aparece. */
export function presence(line: readonly { side: number; index: number }[], events: readonly { tick: number; type: string; team: number; detail: string }[], ticks: number): Map<string, [on: number, off: number]> {
  const out = new Map<string, [number, number]>(line.filter((l) => l.index < 11).map((l) => [`${l.side}:${l.index}`, [0, ticks]]));
  for (const e of events) {
    if (!['substitution', 'withdrawn', 'red_card'].includes(e.type)) continue;
    const off = /(?:^| )(?:out|player)=(\d+)/.exec(e.detail), on = /(?:^| )in=(\d+)/.exec(e.detail);
    const was = off && out.get(`${e.team}:${Number(off[1])}`);
    if (was) was[1] = e.tick;
    if (on) out.set(`${e.team}:${Number(on[1])}`, [e.tick, ticks]);
  }
  return out;
}

/** Grava o que cada um fez, junto com o resultado. Motor que não conta por atleta deixa nulo o que a súmula não diz. */
export async function saveStats(tx: Tx, matchId: string, r: EngineResult): Promise<void> {
  const line = (await tx.query<Line>(
    `SELECT l.side, l.roster_index "index", l.player_id player, p.position FROM matches.lineup l JOIN players.player p ON p.id = l.player_id WHERE l.match_id = $1 ORDER BY l.side, l.roster_index`, [matchId])).rows;
  const on = presence(line, r.events, r.ticks), who = (detail: string, key = 'player'): number => Number(new RegExp(`(?:^| )${key}=(\\d+)`).exec(detail)?.[1] ?? -1);
  const goals = r.events.filter((e) => e.type === 'goal'), own = (d: string): boolean => /(?:^| )own=1(?: |$)/.test(d);
  const rows = line.flatMap((l) => {
    const time = on.get(`${l.side}:${l.index}`);
    if (!time) return [];
    const minutes = Math.max(1, Math.round((time[1] - time[0]) / 3000)), s = r.players?.[l.side][l.index] ?? null, card = (type: string): boolean => r.events.some((e) => e.type === type && e.team === l.side && who(e.detail) === l.index);
    const ownGoals = goals.filter((g) => own(g.detail) && g.team !== l.side && who(g.detail) === l.index).length, yellow = card('yellow_card'), red = card('red_card');
    const conceded = goals.filter((g) => g.team !== l.side && g.tick >= time[0] && g.tick <= time[1]).length, diff = r.score ? r.score[l.side] - r.score[1 - l.side]! : 0;
    return [{
      match_id: matchId, player_id: l.player, side: l.side, starter: l.index < 11, minutes, own_goals: ownGoals, conceded, yellow, red,
      goals: goals.filter((g) => !own(g.detail) && g.team === l.side && who(g.detail) === l.index).length, assists: goals.filter((g) => g.team === l.side && who(g.detail, 'assist') === l.index).length,
      shots: s?.shots ?? null, on_target: s?.onTarget ?? null, passes: s?.passes ?? null, completed: s?.completed ?? null, tackles: s?.tackles ?? null, tackles_won: s?.tacklesWon ?? null,
      interceptions: s?.interceptions ?? null, fouls: s?.fouls ?? null, saves: s?.saves ?? null, distance_m: s ? Math.round(s.distance) : null,
      rating: s && r.score ? rate({ position: l.position, minutes, ownGoals, yellow, red, conceded, result: Math.sign(diff) as 1 | 0 | -1, stats: s }) : null,
    }];
  });
  if (!rows.length) return;
  const cols = Object.keys(rows[0]!).join(', '); // nomes vêm deste arquivo
  await tx.query(`INSERT INTO matches.player_stats (${cols}) SELECT ${cols} FROM json_populate_recordset(NULL::matches.player_stats, $1::json)`, [JSON.stringify(rows)]);
}

export interface Totals {
  matches: number; starts: number; minutes: number; goals: number; ownGoals: number; assists: number; yellows: number; reds: number;
  /** Nulos: nenhum dos jogos foi medido. measured: quantos foram, para tirar médias. */
  measured: number; shots: number | null; shotsOnTarget: number | null; passes: number | null; passesCompleted: number | null; tackles: number | null; tacklesWon: number | null;
  interceptions: number | null; fouls: number | null; saves: number | null; conceded: number | null; cleanSheets: number | null; distanceM: number | null;
  /** Média ponderada pelos minutos. */
  rating: number | null;
}
const TOTALS = `count(*)::int matches, count(*) FILTER (WHERE s.starter)::int starts, coalesce(sum(s.minutes), 0)::int minutes, coalesce(sum(s.goals), 0)::int goals, coalesce(sum(s.own_goals), 0)::int "ownGoals",
  coalesce(sum(s.assists), 0)::int assists, count(*) FILTER (WHERE s.yellow)::int yellows, count(*) FILTER (WHERE s.red)::int reds, count(s.passes)::int measured, sum(s.shots)::int shots, sum(s.on_target)::int "shotsOnTarget",
  sum(s.passes)::int passes, sum(s.completed)::int "passesCompleted", sum(s.tackles)::int tackles, sum(s.tackles_won)::int "tacklesWon", sum(s.interceptions)::int interceptions, sum(s.fouls)::int fouls, sum(s.saves)::int saves,
  sum(s.conceded)::int conceded, CASE WHEN count(s.conceded) > 0 THEN count(*) FILTER (WHERE s.conceded = 0 AND s.minutes >= 60)::int END "cleanSheets", sum(s.distance_m)::int "distanceM",
  round((sum(s.rating * s.minutes) / nullif(sum(s.minutes) FILTER (WHERE s.rating IS NOT NULL), 0))::numeric, 2)::float8 rating`;
const FROM = `FROM matches.player_stats s JOIN matches.match m ON m.id = s.match_id JOIN calendar.fixture f ON f.id = m.fixture_id JOIN clubs.team t ON t.id = CASE s.side WHEN 0 THEN f.home_team_id ELSE f.away_team_id END`;
const YEAR = 'extract(year FROM f.world_day)::int';

export type SeasonLine = Totals & { year: number; teamId: string; clubId: string; category: string; editionId: string | null };
/** Ano a ano, com uma linha por equipe e competição, e o total de cada ano. Só jogos por clube: equipe de país não tem clube, e os jogos dela não entram. */
export async function seasonsOfPlayer(db: Db | Tx, playerId: string): Promise<{ year: number; total: Totals; lines: SeasonLine[] }[]> {
  const { rows } = await db.query<Omit<SeasonLine, 'year'> & { year: number; whole: boolean }>(
    `SELECT ${YEAR} "year", t.id "teamId", t.club_id "clubId", t.category, f.edition_id "editionId", grouping(t.id) = 1 whole, ${TOTALS} ${FROM}
     WHERE s.player_id = $1 AND t.club_id IS NOT NULL GROUP BY GROUPING SETS ((${YEAR}), (${YEAR}, t.id, t.club_id, t.category, f.edition_id)) ORDER BY 1 DESC, whole DESC, minutes DESC, t.id, f.edition_id`, [playerId]);
  const out: { year: number; total: Totals; lines: SeasonLine[] }[] = [];
  for (const { whole, ...r } of rows) {
    if (whole) { const { year, teamId: _t, clubId: _c, category: _k, editionId: _e, ...total } = r; out.push({ year, total, lines: [] }); }
    else out.at(-1)!.lines.push(r);
  }
  return out;
}

export interface PlayedMatch {
  matchId: string; day: string; teamId: string; opponentTeamId: string; home: boolean; editionId: string | null; score: { own: number; opponent: number } | null;
  starter: boolean; minutes: number; goals: number; ownGoals: number; assists: number; yellow: boolean; red: boolean; rating: number | null;
}
/** Do mais novo ao mais antigo, só por clube. */
export async function lastMatchesOf(db: Db | Tx, playerId: string, limit: number): Promise<PlayedMatch[]> {
  return (await db.query<PlayedMatch>(
    `SELECT m.id "matchId", f.world_day::text "day", t.id "teamId", CASE s.side WHEN 0 THEN f.away_team_id ELSE f.home_team_id END "opponentTeamId", s.side = 0 home, f.edition_id "editionId",
       CASE WHEN m.home_score IS NOT NULL THEN CASE s.side WHEN 0 THEN json_build_object('own', m.home_score, 'opponent', m.away_score) ELSE json_build_object('own', m.away_score, 'opponent', m.home_score) END END score,
       s.starter, s.minutes, s.goals, s.own_goals "ownGoals", s.assists, s.yellow, s.red, s.rating::float8 rating ${FROM} WHERE s.player_id = $1 AND t.club_id IS NOT NULL ORDER BY f.world_day DESC, m.id DESC LIMIT $2`, [playerId, limit])).rows;
}

/** O que cada um fez por esta equipe no período. Quem não jogou não aparece. */
export async function teamTotals(db: Db | Tx, teamId: string, playerIds: readonly string[], from: string, to: string): Promise<Map<string, Totals>> {
  const { rows } = await db.query<Totals & { player: string }>(
    `SELECT s.player_id player, ${TOTALS} ${FROM} WHERE s.player_id = ANY($2::bigint[]) AND t.id = $1 AND f.world_day BETWEEN $3::date AND $4::date GROUP BY 1`, [teamId, playerIds, from, to]);
  return new Map(rows.map(({ player, ...r }) => [player, r]));
}
/** Jogos, gols e assistências de cada um por clube no período, somando todas as equipes e competições. Quem não jogou não aparece. */
export async function clubTotals(db: Db | Tx, playerIds: readonly string[], from: string, to: string): Promise<Map<string, { matches: number; goals: number; assists: number }>> {
  const { rows } = await db.query<{ player: string; matches: number; goals: number; assists: number }>(
    `SELECT s.player_id player, count(*)::int matches, sum(s.goals)::int goals, sum(s.assists)::int assists ${FROM}
     WHERE s.player_id = ANY($1::bigint[]) AND t.club_id IS NOT NULL AND f.world_day BETWEEN $2::date AND $3::date GROUP BY 1`, [playerIds, from, to]);
  return new Map(rows.map(({ player, ...r }) => [player, r]));
}
export const NO_GAMES: Totals = { matches: 0, starts: 0, minutes: 0, goals: 0, ownGoals: 0, assists: 0, yellows: 0, reds: 0, measured: 0, shots: null, shotsOnTarget: null, passes: null, passesCompleted: null, tackles: null, tacklesWon: null,
  interceptions: null, fouls: null, saves: null, conceded: null, cleanSheets: null, distanceM: null, rating: null };
