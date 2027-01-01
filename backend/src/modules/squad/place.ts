import type { Tx } from '../../platform/db.ts';

/**
 * A promessa de vaga: em 90 dias, ser titular (45 minutos ou mais) em pelo menos metade dos jogos em que ele podia jogar.
 * Ao fim do prazo, quem não cumpriu sente a quebra na medida do que faltou. Suposições nossas, sem medição com gente de verdade.
 */
export const PLACE = { days: 90, starter: 45, share: .5 } as const;
export type PlaceState = 'waiting' | 'kept' | 'broken';
export interface PlaceProgress { madeOn: string; until: string; games: number; starts: number; rate: number; state: PlaceState; /** 0 a 1: o quanto a quebra pesa; zero enquanto espera ou cumpriu. */ breach: number }

/** Quantas vagas o clube pode prometer ao mesmo tempo, e até que lugar no elenco do mesmo posto. Quem não disputa o posto de verdade não ganha promessa. */
export const PLACE_LIMITS = { perClub: 3, rank: 3 } as const;
/** Pode prometer vaga a quem é um dos melhores do seu posto, e o clube ainda tem vaga prometida sobrando. */
export const mayPromisePlace = (rankAtPosition: number, open: number): boolean => rankAtPosition <= PLACE_LIMITS.rank && open < PLACE_LIMITS.perClub;

/** Andamento de cada promessa de vaga vigente. Quem não tem promessa não aparece. */
export async function placeProgressOf(tx: Tx, promises: readonly { teamId: string; playerId: string; madeOn: string }[], day: string): Promise<Map<string, PlaceProgress>> {
  const out = new Map<string, PlaceProgress>();
  if (!promises.length) return out;
  const rows = (await tx.query<{ team: string; player: string; games: number; starts: number }>(
    `SELECT p.team, p.player, count(*)::int games, count(*) FILTER (WHERE coalesce(n.minutes, 0) >= $4)::int starts
     FROM unnest($1::bigint[], $2::bigint[], $3::date[]) p (team, player, made)
     JOIN calendar.team_day d ON d.team_id = p.team AND d.world_day >= p.made AND d.world_day < LEAST($5::date + 1, p.made + $6::int)
     JOIN calendar.fixture f ON f.id = d.fixture_id JOIN matches.match m ON m.fixture_id = f.id AND m.status = 'completed'
     JOIN academy.squad_member s ON s.team_id = p.team AND s.player_id = p.player AND (s.period @> f.world_day) IS TRUE
     LEFT JOIN academy.match_minutes n ON n.match_id = m.id AND n.player_id = p.player
     WHERE NOT EXISTS (SELECT 1 FROM medical.injury i WHERE i.player_id = p.player AND i.injured_on < f.world_day AND (i.returned_on IS NULL OR i.returned_on > f.world_day))
     GROUP BY p.team, p.player`,
    [promises.map((x) => x.teamId), promises.map((x) => x.playerId), promises.map((x) => x.madeOn), PLACE.starter, day, PLACE.days])).rows;
  const got = new Map(rows.map((r) => [`${r.team}:${r.player}`, r]));
  // Jogos que ainda faltam no prazo: com eles, a quebra se sabe antes do fim quando já não dá para chegar à metade.
  const left = (await tx.query<{ team: string; player: string; left: number }>(
    `SELECT p.team, p.player, count(d.fixture_id)::int "left"
     FROM unnest($1::bigint[], $2::bigint[], $3::date[]) p (team, player, made)
     LEFT JOIN calendar.team_day d ON d.team_id = p.team AND d.world_day > $4::date AND d.world_day < p.made + $5::int
     GROUP BY p.team, p.player`,
    [promises.map((x) => x.teamId), promises.map((x) => x.playerId), promises.map((x) => x.madeOn), day, PLACE.days])).rows;
  const remainingOf = new Map(left.map((r) => [`${r.team}:${r.player}`, r.left]));
  for (const p of promises) {
    const r = got.get(`${p.teamId}:${p.playerId}`), games = r?.games ?? 0, starts = r?.starts ?? 0, rate = games ? starts / games : 0;
    const until = new Date(Date.parse(p.madeOn) + PLACE.days * 86_400_000).toISOString().slice(0, 10);
    const remaining = remainingOf.get(`${p.teamId}:${p.playerId}`) ?? 0;
    const ended = day >= until, state: PlaceState = placeVerdict({ games, starts, remaining, ended });
    // Quem não jogou nenhum jogo no prazo não tem como cumprir: a quebra pesa o máximo.
    const breach = state === 'broken' ? Math.min(1, Math.max(0, (PLACE.share - rate) / PLACE.share)) : 0;
    out.set(`${p.teamId}:${p.playerId}`, { madeOn: p.madeOn, until, games, starts, rate, state, breach });
  }
  return out;
}

/** O estado da promessa de vaga. Cumprida ou quebrada no fim do prazo; quebrada antes, se já não dá para chegar à metade com os jogos que restam. */
export function placeVerdict(v: { games: number; starts: number; remaining: number; ended: boolean }): PlaceState {
  const needed = PLACE.share * (v.games + v.remaining) - v.starts;
  if (!v.ended) return needed > v.remaining ? 'broken' : 'waiting';
  return v.games && v.starts / v.games >= PLACE.share ? 'kept' : 'broken';
}
