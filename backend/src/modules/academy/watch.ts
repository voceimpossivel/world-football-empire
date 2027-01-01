import type { Tx } from '../../platform/db.ts';
import { derive, textKey } from './random.ts';

/**
 * Observação paga: a faixa em que está o teto verdadeiro do garoto, que estreita a cada período visto até o fim.
 * youngest/oldest: idades que se observa. Os valores em dinheiro e as larguras são escolhas do jogo.
 */
export const WATCH = { oldest: 20, periodDays: 91, periods: 4, width: 30, narrowest: 10, ownCents: 300_000, awayCents: 600_000 } as const;

export interface Band { low: number; high: number }
/**
 * A faixa depois de `done` períodos. target é aonde ele chega com treino e jogo normais (paceReach): o piso fica de 3 a 5 pontos abaixo dele, para o
 * sorteio das semanas não furar a promessa, e o topo é o que um cuidado melhor alcança. Cada faixa cabe na anterior.
 */
export function watchBand(target: number, done: number, spot: (period: number) => number): Band {
  let low = 1, high = 99;
  for (let n = 0; n <= Math.min(done, WATCH.periods); n++) {
    const width = WATCH.width - (WATCH.width - WATCH.narrowest) * n / WATCH.periods;
    low = Math.max(low, Math.round(target - (3 + 2 * spot(n)) - (width - WATCH.narrowest) / 2));
    high = Math.min(high, low + width);
  }
  return { low, high: Math.round(high) };
}
export const spotOf = (seed: string, clubName: string, playerKey: string) => (period: number): number => derive(Number(seed), textKey(`watch|${clubName}|${playerKey}`), period) / 2 ** 53;

export interface Watched { startedOn: string; endsOn: string; target: number }
export async function watchesOf(tx: Tx, clubId: string, playerId: string): Promise<Watched[]> {
  return (await tx.query<Watched>('SELECT started_on::text "startedOn", ends_on::text "endsOn", target::float8 target FROM academy.potential_watch WHERE club_id = $1 AND player_id = $2 ORDER BY started_on', [clubId, playerId])).rows;
}
export async function addWatch(tx: Tx, universeId: string, clubId: string, playerId: string, startedOn: string, endsOn: string, costCents: bigint, target: number): Promise<void> {
  await tx.query('INSERT INTO academy.potential_watch (universe_id, club_id, player_id, started_on, ends_on, cost_cents, target) VALUES ($1,$2,$3,$4,$5,$6,$7)', [universeId, clubId, playerId, startedOn, endsOn, String(costCents), target.toFixed(2)]);
}
