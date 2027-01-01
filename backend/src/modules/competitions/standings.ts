import { lot } from './draw.ts';

export type Tiebreaker = 'goal_difference' | 'goals_for' | 'wins' | 'head_to_head'
  /** Confronto direto que só vale quando são exatamente dois empatados, como no Brasileirão. */
  | 'head_to_head_pair'
  /** Gols e vitórias fora de casa. */
  | 'away_goals' | 'away_wins'
  /** Saldo dos jogos fora de casa. */
  | 'away_difference'
  /** Pontos trazidos da fase anterior, por inteiro. */
  | 'before';
export interface TableRule { pointsWin: number; pointsDraw: number; tiebreakers: readonly Tiebreaker[] }
export interface Score { homeTeamId: string; awayTeamId: string; homeScore: number; awayScore: number }
export interface Standing {
  position: number; teamId: string; played: number; won: number; drawn: number; lost: number;
  goalsFor: number; goalsAgainst: number; points: number;
  /** Só o sorteio separou esta equipe de outra. */
  byLot: boolean;
  /** Numa fase que começa com parte dos pontos: os jogos das fases anteriores, que os números acima também somam. */
  before?: { played: number; won: number; drawn: number; lost: number; goalsFor: number; goalsAgainst: number };
}

/** mini: só contam jogos entre estas equipes. Sem ela, jogo contra quem é de outro grupo conta para quem está neste. */
function tally(teams: readonly string[], scores: readonly Score[], rule: TableRule, mini = false): Map<string, Standing> {
  const t = new Map(teams.map((teamId) => [teamId, { position: 0, teamId, played: 0, won: 0, drawn: 0, lost: 0, goalsFor: 0, goalsAgainst: 0, points: 0, byLot: false }]));
  for (const s of scores) {
    const [h, a] = [t.get(s.homeTeamId), t.get(s.awayTeamId)];
    if (mini && !(h && a)) continue;
    for (const [x, gf, ga] of [[h, s.homeScore, s.awayScore], [a, s.awayScore, s.homeScore]] as const) {
      if (!x) continue;
      x.played++; x.goalsFor += gf; x.goalsAgainst += ga;
      if (gf > ga) { x.won++; x.points += rule.pointsWin; } else if (gf === ga) { x.drawn++; x.points += rule.pointsDraw; } else x.lost++;
    }
  }
  return t;
}

/**
 * Classifica por pontos, depois pelos critérios na ordem do regulamento e, por fim, por sorteio.
 * Cada critério só separa quem ainda está empatado. O confronto direto é uma mini-tabela entre os
 * empatados naquele momento (pontos, saldo, gols pró) e é aplicado uma vez, sem ser refeito para subgrupos.
 */
export function rank(entries: readonly { teamId: string; seed: number }[], scores: readonly Score[], rule: TableRule, drawSeed: bigint, /** Pontos perdidos por punição. */ less: ReadonlyMap<string, number> = new Map(), /** Pontos da fase anterior, para o critério `before`. */ prior: ReadonlyMap<string, number> = new Map()): Standing[] {
  const table = tally(entries.map((e) => e.teamId), scores, rule);
  for (const [id, points] of less) table.get(id)!.points -= points;
  const seeds = new Map(entries.map((e) => [e.teamId, e.seed]));
  const split = (group: string[], key: (id: string) => number[]): string[][] => {
    const keys = new Map(group.map((id) => [id, key(id)]));
    const cmp = (a: string, b: string): number => { const [x, y] = [keys.get(a)!, keys.get(b)!]; for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return y[i]! - x[i]!; return 0; };
    const out: string[][] = [];
    for (const id of [...group].sort(cmp)) { const last = out.at(-1); if (last && cmp(last[0]!, id) === 0) last.push(id); else out.push([id]); }
    return out;
  };
  const totals = (t: Standing): number[] => [t.points, t.goalsFor - t.goalsAgainst, t.goalsFor];
  const criterion: Record<Tiebreaker, (group: string[]) => string[][]> = {
    goal_difference: (g) => split(g, (id) => [totals(table.get(id)!)[1]!]),
    goals_for: (g) => split(g, (id) => [table.get(id)!.goalsFor]),
    wins: (g) => split(g, (id) => [table.get(id)!.won]),
    head_to_head: (g) => { const mini = tally(g, scores, rule, true); return split(g, (id) => totals(mini.get(id)!)); },
    head_to_head_pair: (g) => (g.length === 2 ? criterion.head_to_head(g) : [g]),
    away_goals: (g) => split(g, (id) => [away(id, (s) => s.awayScore)]),
    away_difference: (g) => split(g, (id) => [away(id, (s) => s.awayScore - s.homeScore)]),
    before: (g) => split(g, (id) => [prior.get(id) ?? 0]),
    away_wins: (g) => split(g, (id) => [away(id, (s) => Number(s.awayScore > s.homeScore))]),
  };
  const away = (id: string, of: (s: Score) => number): number => scores.reduce((n, s) => n + (s.awayTeamId === id ? of(s) : 0), 0);
  let groups = split([...table.keys()], (id) => [table.get(id)!.points]);
  for (const c of rule.tiebreakers) groups = groups.flatMap((g) => (g.length > 1 ? criterion[c](g) : [g]));
  const draw = (id: string): bigint => lot(drawSeed, seeds.get(id)!);
  return groups
    .flatMap((g) => g.sort((a, b) => (draw(a) < draw(b) ? -1 : 1)).map((id) => ({ ...table.get(id)!, byLot: g.length > 1 })))
    .map((s, i) => ({ ...s, position: i + 1 }));
}
