import type { Tx } from '../../platform/db.ts';
import { derive, textKey } from './random.ts';

/**
 * Observação paga: a faixa em que está o teto verdadeiro do garoto, que estreita a cada período visto até o fim.
 * youngest/oldest: idades que se observa. Os valores em dinheiro e as larguras são escolhas do jogo.
 */
/** Um ano de observação em 12 meses: o primeiro relatório sai em 14 dias, com faixa larga; os seguintes a cada mês, até a faixa de 10 pontos. */
export const WATCH = { oldest: 20, firstDays: 14, periodDays: 30, periods: 12, width: 30, narrowest: 10, over: 1.5, ownCents: 300_000, awayCents: 600_000 } as const;
/** Custo de um período (um mês), em centavos: 1/12 do custo anual, arredondado para 100 centavos. */
export const periodCost = (yearCents: bigint): bigint => BigInt(Math.round(Number(yearCents) / 12 / 100) * 100);

export interface Band { low: number; high: number }

/** Quanto mais forte o garoto para a idade, mais caro observar: de uma a quatro vezes o preço base, em degraus de R$ 500. */
export function watchCost(own: boolean, level: number, age: number): bigint {
  const times = Math.min(4, Math.max(1, 1 + (level - (26 + 4 * (age - 14))) / 8));
  return BigInt(Math.round((own ? WATCH.ownCents : WATCH.awayCents) * times / 50_000) * 50_000);
}
/**
 * A faixa depois de `done` períodos: 30, 25, 20, 15 e por fim 10 pontos, sempre uma dentro da outra. No fim o topo fica um pouco acima do teto (o sorteio
 * das semanas passa dele por pouco) e o piso logo abaixo do que o uso normal alcança. level é o nível de hoje: o piso nunca fica abaixo dele, e então a
 * faixa sobe inteira, com a mesma largura. Se a base subir o teto, ela sobe junto.
 */
export function watchBand(ceiling: number, done: number, spot: number, level = 0): Band {
  // Cada período é uma faixa dentro da anterior: o que sai do passo anterior não volta, mesmo com o arredondamento.
  let band: Band | null = null;
  for (let k = 1; k <= Math.min(done, WATCH.periods); k++) {
    const raw = rawBand(ceiling, k, spot, level);
    band = band ? { low: Math.max(band.low, raw.low), high: Math.min(band.high, raw.high) } : raw;
  }
  return band ?? rawBand(ceiling, 0, spot, level);
}
function rawBand(ceiling: number, done: number, spot: number, level: number): Band {
  const periods = Math.min(done, WATCH.periods), extra = widthAfter(periods) - WATCH.narrowest;
  const end = Math.round(ceiling + WATCH.over) - WATCH.narrowest, width = Math.round(widthAfter(periods));
  const low = Math.min(99 - width, Math.max(end - Math.round(extra * (.3 + .4 * spot)), Math.floor(level)));
  return { low, high: low + width };
}
/** Largura depois de n relatórios: 30 antes do primeiro; 20 no primeiro; 10 no décimo segundo, em passos iguais. */
export const widthAfter = (periods: number): number => periods <= 0 ? WATCH.width : 20 - 10 * (Math.min(periods, WATCH.periods) - 1) / (WATCH.periods - 1);
/** Nível atual do atleta em faixa, para quem observa: centrada fora do meio (sem revelar o valor), e estreita a cada período, como o potencial. */
export function levelBand(level: number, done: number, spot: number): Band {
  const w = widthAfter(Math.min(done, WATCH.periods)), low = Math.round(level - w * (.2 + .6 * spot));
  return { low: Math.max(0, low), high: Math.min(100, Math.round(low + w)) };
}
export const spotOf = (seed: string, clubName: string, playerKey: string): number => derive(Number(seed), textKey(`watch|${clubName}|${playerKey}`), 0) / 2 ** 53;

export interface Watched { startedOn: string; endsOn: string; firstLow: number | null; firstHigh: number | null }
export async function watchesOf(tx: Tx, clubId: string, playerId: string): Promise<Watched[]> {
  return (await tx.query<Watched>('SELECT started_on::text "startedOn", ends_on::text "endsOn", first_low "firstLow", first_high "firstHigh" FROM academy.potential_watch WHERE club_id = $1 AND player_id = $2 ORDER BY started_on', [clubId, playerId])).rows;
}
export async function addWatch(tx: Tx, universeId: string, clubId: string, playerId: string, startedOn: string, endsOn: string, costCents: bigint, first: Band): Promise<void> {
  await tx.query('INSERT INTO academy.potential_watch (universe_id, club_id, player_id, started_on, ends_on, cost_cents, first_low, first_high) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)', [universeId, clubId, playerId, startedOn, endsOn, String(costCents), first.low, first.high]);
}
