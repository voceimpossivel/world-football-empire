// Chuva e drenagem: como está o campo em cada estádio, a cada dia. Só sorteio pela semente e contas exatas.
import type { Rain, Weather } from '../../modules/infrastructure/contract.ts';
import { draw } from './economy.ts';

/** Estimativas do jogo, iguais em todo o mundo e no ano inteiro: ainda não há clima por país nem por mês. */
export const WEATHER = {
  /** Chance de cada chuva na hora do jogo; o resto é tempo seco. */
  rain: { storm: .02, heavy: .08, light: .2 },
  /** Chance de alagar, conforme a drenagem de 1 (simples) a 3 (excelente). */
  flood: { storm: [.8, .35, .03], heavy: [.1, 0, 0] },
  /** Metade dos campos alagados atrasa o começo; na outra metade o jogo para. Em minutos. */
  late: .5, wait: [15, 60], pauseAt: [10, 85],
} as const;

const between = ([a, b]: readonly [number, number], luck: number): number => a + Math.floor(luck * (b - a + 1));
export const rainOf = (luck: number): Rain => {
  const { storm, heavy, light } = WEATHER.rain;
  return luck < storm ? 'storm' : luck < storm + heavy ? 'heavy' : luck < storm + heavy + light ? 'light' : 'none';
};
/** Chance de um jogo qualquer encontrar o campo alagado. */
export const floodRisk = (drainage: number): number => WEATHER.rain.storm * WEATHER.flood.storm[drainage - 1]! + WEATHER.rain.heavy * WEATHER.flood.heavy[drainage - 1]!;

/** place: a mesma cidade tem a mesma chuva. key: identificador estável do estádio. */
export function weatherOf(seed: string, day: string, s: { key: string; city: string | null; region: string | null; drainage: number }): Weather {
  const rain = rainOf(draw(`${seed}:chuva:${day}:${s.city === null ? s.key : `${s.region ?? ''}/${s.city}`}`)), luck = (what: string): number => draw(`${seed}:campo:${day}:${s.key}:${what}`);
  if ((rain === 'storm' || rain === 'heavy') && luck('alaga') < WEATHER.flood[rain][s.drainage - 1]!)
    return { rain, pitch: 'flooded', stop: { at: luck('quando') < WEATHER.late ? 0 : between(WEATHER.pauseAt, luck('minuto')), minutes: between(WEATHER.wait, luck('espera')) } };
  return { rain, pitch: rain === 'none' || (rain === 'light' && s.drainage > 1) ? 'dry' : 'wet', stop: null };
}
/** Drenagem de um campo na abertura do mundo, pelo tamanho da casa: nenhuma fonte a diz. A migração 0084 usa a mesma conta. */
export const openingDrainage = (capacity: number): number => (capacity >= 30_000 ? 3 : capacity >= 8000 ? 2 : 1);
