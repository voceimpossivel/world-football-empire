import type { Db } from '../platform/db.ts';
import { DEFAULT_PLAN, planDays } from '../modules/academy/contract.ts';
import { FORMATIONS } from '../modules/matches/contract.ts';
import { readable } from './management.ts';
import { snapshot } from './reads.ts';

/**
 * O balanço da temporada da própria equipe, para ligar resultado a decisão: com que desenho jogou, como o elenco entrou em campo, o que se
 * machucou, que treino usou e quanto se trocou. Conta só jogos terminados. Descreve o que aconteceu: não separa o efeito de cada escolha.
 */
/** Condição média dos titulares a partir da qual o time entrou descansado. */
export const FRESH = .9;
const band = (width: number | null): 'narrow' | 'normal' | 'wide' => (width === null || (width >= 35 && width <= 65) ? 'normal' : width < 35 ? 'narrow' : 'wide');
const round = (n: number): number => Math.round(100 * n) / 100;
interface Game { matchId: string; day: string; side: 0 | 1; goalsFor: number; goalsAgainst: number; formation: number | null; width: number | null; condition: number | null; subs: number; theirs: number }

export const seasonReview = (db: Db, userId: string, teamId: string, season: string | null) => snapshot(db, async (tx) => {
  const { team } = await readable(tx, userId, teamId, 'lineup.edit');
  const seasons = (await tx.query<{ season: string }>(
    `SELECT DISTINCT e.season FROM competitions.entry n JOIN competitions.edition e ON e.id = n.edition_id WHERE n.team_id = $1 ORDER BY 1 DESC`, [team.id])).rows.map((r) => r.season);
  const chosen = season ?? seasons[0] ?? null;
  // As ordens de antes do apito; no clube com treinador do computador, o plano dele.
  const order = (type: number) => `(SELECT c.a FROM matches.command c WHERE c.match_id = m.id AND c.side = x.side AND c.type = ${type} AND c.received_tick = 0 AND c.only_when = 0
      AND NOT EXISTS (SELECT 1 FROM matches.command_void v WHERE (v.match_id, v.side, v.seq) = (c.match_id, c.side, c.seq)) ORDER BY c.seq DESC LIMIT 1)`;
  const games = chosen === null ? [] : (await tx.query<Game>(
    `SELECT m.id "matchId", f.world_day::text "day", x.side,
       CASE x.side WHEN 0 THEN m.home_score ELSE m.away_score END "goalsFor", CASE x.side WHEN 0 THEN m.away_score ELSE m.home_score END "goalsAgainst",
       coalesce(${order(0)}, p.formation) formation, coalesce(${order(2)}, p.width) width,
       (SELECT avg(l.condition)::float8 FROM matches.lineup l WHERE l.match_id = m.id AND l.side = x.side AND l.roster_index < 11) condition,
       (SELECT count(*)::int FROM matches.match_event e WHERE e.match_id = m.id AND e.type = 'substitution' AND e.side = x.side) subs,
       (SELECT count(*)::int FROM matches.match_event e WHERE e.match_id = m.id AND e.type = 'substitution' AND e.side = 1 - x.side) theirs
     FROM calendar.fixture f JOIN competitions.edition d ON d.id = f.edition_id AND d.season = $2
     CROSS JOIN LATERAL (SELECT (f.away_team_id = $1)::int::smallint side) x
     JOIN matches.match m ON m.fixture_id = f.id AND m.status = 'completed' AND m.home_score IS NOT NULL
     LEFT JOIN staff.match_plan p ON p.match_id = m.id AND p.side = x.side
     WHERE $1 IN (f.home_team_id, f.away_team_id) ORDER BY f.world_day, m.id`, [team.id, chosen])).rows;
  const points = (g: Game): number => (g.goalsFor > g.goalsAgainst ? 3 : g.goalsFor === g.goalsAgainst ? 1 : 0);
  const mean = (l: number[]): number | null => (l.length ? round(l.reduce((a, b) => a + b, 0) / l.length) : null);

  const setups = new Map<string, { formation: (typeof FORMATIONS)[number]; width: 'narrow' | 'normal' | 'wide'; played: number; won: number; drawn: number; lost: number; goalsFor: number; goalsAgainst: number }>();
  for (const g of games) {
    const formation = FORMATIONS[g.formation ?? 0]!, width = band(g.width), key = `${formation}|${width}`;
    const s = setups.get(key) ?? setups.set(key, { formation, width, played: 0, won: 0, drawn: 0, lost: 0, goalsFor: 0, goalsAgainst: 0 }).get(key)!;
    s.played++; s.goalsFor += g.goalsFor; s.goalsAgainst += g.goalsAgainst;
    s[points(g) === 3 ? 'won' : points(g) === 1 ? 'drawn' : 'lost']++;
  }
  const dressed = games.filter((g) => g.condition !== null);
  const side = (list: Game[]) => ({ matches: list.length, pointsPerMatch: mean(list.map(points)) });

  // Do primeiro ao último jogo da temporada.
  const from = games[0]?.day ?? null, to = games.at(-1)?.day ?? null;
  const hurt = from === null ? [] : (await tx.query<{ origin: 'match' | 'training'; n: number; days: number }>(
    `SELECT i.origin, count(*)::int n, sum(coalesce(i.returned_on, $4::date) - i.injured_on)::int days FROM medical.injury i
     WHERE i.injured_on BETWEEN $2::date AND $3::date AND EXISTS (SELECT 1 FROM academy.squad_member s WHERE s.team_id = $1 AND s.player_id = i.player_id AND s.period @> i.injured_on)
     GROUP BY i.origin`, [team.id, from, to, team.currentDay])).rows;
  const of = (origin: 'match' | 'training') => { const r = hurt.find((x) => x.origin === origin); return { count: r?.n ?? 0, daysOut: r?.days ?? 0 }; };
  const days = from === null ? [] : (await planDays(tx, [team.id], from, to!)).get(team.id) ?? [];

  return {
    teamId: team.id, season: chosen, seasons, from, to, matches: games.length,
    setups: [...setups.values()].sort((a, b) => b.played - a.played),
    condition: { average: mean(dressed.map((g) => g.condition!)), freshFrom: FRESH, fresh: side(dressed.filter((g) => g.condition! >= FRESH)), tired: side(dressed.filter((g) => g.condition! < FRESH)) },
    injuries: { match: of('match'), training: of('training') },
    // Dia sem plano marcado treina no padrão.
    trainingIntensity: from === null ? null : Math.round(days.reduce((n, d) => n + d.intensity - DEFAULT_PLAN.intensity, 0) / Math.max(1, (Date.parse(to!) - Date.parse(from)) / 86_400_000) + DEFAULT_PLAN.intensity),
    substitutions: { ours: mean(games.map((g) => g.subs)), opponents: mean(games.map((g) => g.theirs)) },
  };
});
export type SeasonReview = Awaited<ReturnType<typeof seasonReview>>;
