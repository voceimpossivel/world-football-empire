import type { Db, Tx } from '../../platform/db.ts';
import type { Regulation } from '../../modules/competitions/contract.ts';
import { rating, type Candidate } from './lineup.ts';

/**
 * Moral de cada atleta antes do jogo, de -1 a 1; 0 é o normal. Nada é gravado à parte: sai dos jogos e dos minutos que já estão no banco,
 * e o valor usado fica congelado na escalação da partida.
 *
 * A equipe se anima com o que surpreende, não com o que já se esperava. O favorito que só cumpre o papel ganha pouco e, se tropeça, cai muito;
 * o pequeno que arranca pontos do grande sobe. Se a moral seguisse os pontos, os fortes ficariam cada vez mais fortes.
 */
export const MORALE = {
  /** Só os últimos jogos, dentro deste prazo em dias; cada um pesa esta fração do seguinte. */
  games: 6, days: 45, fade: .8,
  /** Vantagem de jogar em casa e escala da diferença, em pontos de reputação. */
  home: 4, scale: 12,
  weight: { friendly: .25, league: 1, knockout: 1.5 },
  team: 1.5,
  /** Parte de cada um: quem merece jogar e não joga se frustra, e quem joga mais do que o esperado se anima. Por lugar no elenco: titular, reserva, resto. */
  own: { games: 3, share: [.75, .35, .1], down: .4, up: .25 },
} as const;

export interface PlayedGame {
  /** 1 vitória, .5 empate, 0 derrota. */
  result: 0 | .5 | 1;
  /** Reputação da equipe menos a do rival. */
  gap: number; home: 1 | 0 | -1; weight: number;
}
const round = (n: number): number => Math.round(Math.max(-1, Math.min(1, n)) * 100) / 100 || 0;

/** O quanto os últimos jogos, do mais recente ao mais antigo, foram melhores ou piores do que o esperado. Poucos jogos mudam pouco. */
export function teamMorale(games: readonly PlayedGame[]): number {
  let sum = 0, full = 0;
  for (let i = 0; i < MORALE.games; i++) {
    const w = MORALE.fade ** i, g = games[i];
    full += w;
    if (g) sum += w * g.weight * (g.result - 1 / (1 + Math.exp(-(g.gap + MORALE.home * g.home) / MORALE.scale)));
  }
  return MORALE.team * sum / full;
}
/** place: lugar do atleta no elenco, a partir de 0. share: parte dos minutos jogada nos jogos em que podia jogar. */
export function ownMorale(place: number, share: number, games: number): number {
  if (games < MORALE.own.games) return 0;
  const gap = share - MORALE.own.share[place < 11 ? 0 : place < 18 ? 1 : 2];
  return gap * (gap < 0 ? MORALE.own.down : MORALE.own.up);
}

/** squads: quem está à disposição de cada equipe no dia. Devolve a moral de um atleta naquela equipe; quem veio de outra equipe do clube fica com a do grupo. */
export async function moraleOn(db: Db | Tx, squads: ReadonlyMap<string, readonly Candidate[]>, day: string): Promise<(teamId: string, playerId: string) => number> {
  const { rows } = await db.query<{ team: string; match: string; diff: number; gap: number; home: boolean; edition: string | null; format: string | null; stage: string | null; regulation: Regulation | null }>(
    `SELECT t.id team, g.match, g.diff, c.reputation - g.reputation gap, g.home, g.edition, g.format, g.stage, g.regulation
     FROM clubs.team t JOIN clubs.club c ON c.id = t.club_id CROSS JOIN LATERAL (
       SELECT m.id "match", CASE f.home_team_id WHEN t.id THEN m.home_score - m.away_score ELSE m.away_score - m.home_score END diff, r.reputation, f.home_team_id = t.id home,
         f.edition_id edition, k.format, f.stage, b.body regulation, d.world_day
       FROM calendar.team_day d JOIN calendar.fixture f ON f.id = d.fixture_id JOIN matches.match m ON m.fixture_id = f.id AND m.status = 'completed' AND m.home_score IS NOT NULL
       JOIN clubs.team o ON o.id = CASE f.home_team_id WHEN t.id THEN f.away_team_id ELSE f.home_team_id END JOIN clubs.club r ON r.id = o.club_id
       LEFT JOIN competitions.edition e ON e.id = f.edition_id LEFT JOIN competitions.competition k ON k.id = e.competition_id LEFT JOIN competitions.regulation b ON b.id = e.regulation_id
       WHERE d.team_id = t.id AND d.world_day < $2::date AND d.world_day >= $2::date - $3::int ORDER BY d.world_day DESC LIMIT $4) g
     WHERE t.id = ANY($1::bigint[]) ORDER BY t.id, g.world_day DESC`, [[...squads.keys()], day, MORALE.days, MORALE.games]);
  // Só contam os jogos em que o atleta já era da equipe e não estava lesionado. Suspensão conta: ficar fora por cartão também abate.
  const minutes = await db.query<{ team: string; player: string; games: number; share: number }>(
    `SELECT s.team_id team, s.player_id player, count(*)::int games, coalesce(sum(least(n.minutes, 90)), 0)::float8 / (90 * count(*)) share
     FROM unnest($1::bigint[], $2::bigint[]) x (team, match) JOIN matches.match m ON m.id = x.match JOIN calendar.fixture f ON f.id = m.fixture_id
     JOIN academy.squad_member s ON s.team_id = x.team AND s.period @> f.world_day AND s.period @> $3::date
     LEFT JOIN academy.match_minutes n ON n.match_id = m.id AND n.player_id = s.player_id
     WHERE NOT EXISTS (SELECT 1 FROM medical.injury i WHERE i.player_id = s.player_id AND i.injured_on < f.world_day AND (i.returned_on IS NULL OR i.returned_on > f.world_day))
     GROUP BY s.team_id, s.player_id`, [rows.map((r) => r.team), rows.map((r) => r.match), day]);
  const played = new Map(minutes.rows.map((r) => [`${r.team}:${r.player}`, r]));
  const group = new Map<string, number>(), own = new Map<string, number>();
  for (const [team, squad] of squads) {
    const games = rows.filter((r) => r.team === team).map((r): PlayedGame => {
      const stage = r.regulation?.stages.find((s) => s.key === r.stage);
      return { result: r.diff > 0 ? 1 : r.diff < 0 ? 0 : .5, gap: r.gap, home: stage?.neutral ? 0 : r.home ? 1 : -1,
        weight: MORALE.weight[r.edition === null ? 'friendly' : r.format === 'cup' || stage?.kind === 'knockout' ? 'knockout' : 'league'] };
    });
    group.set(team, teamMorale(games));
    // O lugar no elenco não conta o cansaço de hoje: poupado não vira reserva.
    const level = (c: Candidate): number => rating({ ...c, condition: 1 }, c.position === 'DM' || c.position === 'AM' ? 'CM' : c.position);
    [...squad].sort((a, b) => level(b) - level(a) || (BigInt(a.playerId) < BigInt(b.playerId) ? -1 : 1)).forEach((c, place) => {
      const p = played.get(`${team}:${c.playerId}`);
      own.set(`${team}:${c.playerId}`, p ? ownMorale(place, p.share, p.games) : 0);
    });
  }
  return (team, player) => round((group.get(team) ?? 0) + (own.get(`${team}:${player}`) ?? 0));
}
