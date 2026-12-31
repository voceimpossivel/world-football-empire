// Chuva e drenagem: como está o campo em cada estádio, a cada dia. Só sorteio pela semente e contas exatas.
import type { Rain, Weather } from '../../modules/infrastructure/contract.ts';
import { draw } from './economy.ts';

/**
 * Quanto chove a mais ou a menos que a média, por país e mês. Estimativa do jogo pelo regime conhecido de cada lugar, não medição.
 * Meses de 1 a 12; o que não está escrito vale 1.
 */
export const CLIMATE = {
  /** Chuva de verão: centro e sudeste do Brasil e vizinhos. */
  summer: { months: { 11: 1.5, 12: 1.6, 1: 1.6, 2: 1.6, 3: 1.4, 6: .45, 7: .4, 8: .4 }, countries: ['BRA', 'PAR', 'BOL', 'PER'] },
  /** Litoral do Nordeste: chove do fim do verão ao meio do inverno. */
  northeast: { months: { 3: 1.4, 4: 1.6, 5: 1.6, 6: 1.6, 7: 1.4, 9: .5, 10: .4, 11: .4, 12: .6 }, states: ['BA', 'SE', 'AL', 'PE', 'PB', 'RN', 'CE', 'PI', 'MA'] },
  /** Mediterrâneo: inverno chuvoso, verão seco. */
  mediterranean: { months: { 10: 1.3, 11: 1.4, 12: 1.4, 1: 1.3, 2: 1.3, 6: .4, 7: .25, 8: .3 }, countries: ['ALB', 'CRO', 'CYP', 'ESP', 'GIB', 'GRE', 'ISR', 'ITA', 'POR', 'TUR'] },
} as const;

/** Sem país ou sem data legível, a média. O sul do Brasil chove o ano todo. */
export function wetness(country: string | null, region: string | null, day: string): number {
  if (country === 'BRA' && ['RS', 'SC', 'PR'].includes(region ?? '')) return 1;
  const zone = country === 'BRA' && (CLIMATE.northeast.states as readonly string[]).includes(region ?? '') ? CLIMATE.northeast
    : [CLIMATE.summer, CLIMATE.mediterranean].find((z) => (z.countries as readonly string[]).includes(country ?? ''));
  return (zone?.months as Record<number, number> | undefined)?.[Number(day.slice(5, 7))] ?? 1;
}

/** Estimativas do jogo para um mês de chuva média. */
export const WEATHER = {
  /** Chance de cada chuva na hora do jogo; o resto é tempo seco. */
  rain: { storm: .02, heavy: .08, light: .2 },
  /** Chance de alagar, conforme a drenagem de 1 (simples) a 3 (excelente). */
  flood: { storm: [.8, .35, .03], heavy: [.1, 0, 0] },
  /** Metade dos campos alagados atrasa o começo; na outra metade o jogo para. Em minutos. */
  late: .5, wait: [15, 60], pauseAt: [10, 85],
} as const;

const between = ([a, b]: readonly [number, number], luck: number): number => a + Math.floor(luck * (b - a + 1));
export const rainOf = (luck: number, wet = 1): Rain => {
  const storm = WEATHER.rain.storm * wet, heavy = WEATHER.rain.heavy * wet, light = WEATHER.rain.light * wet;
  return luck < storm ? 'storm' : luck < storm + heavy ? 'heavy' : luck < storm + heavy + light ? 'light' : 'none';
};
/** Chance de um jogo qualquer do ano encontrar o campo alagado naquele lugar. */
export const floodRisk = (drainage: number, country: string | null = null, region: string | null = null): number => {
  let wet = 0;
  for (let m = 1; m <= 12; m++) wet += wetness(country, region, `0000-${String(m).padStart(2, '0')}`) / 12;
  return wet * (WEATHER.rain.storm * WEATHER.flood.storm[drainage - 1]! + WEATHER.rain.heavy * WEATHER.flood.heavy[drainage - 1]!);
};

/** place: a mesma cidade tem a mesma chuva. key: identificador estável do estádio. */
export function weatherOf(seed: string, day: string, s: { key: string; city: string | null; region: string | null; drainage: number; country?: string }): Weather {
  const rain = rainOf(draw(`${seed}:chuva:${day}:${s.city === null ? s.key : `${s.region ?? ''}/${s.city}`}`), wetness(s.country ?? null, s.region, day)), luck = (what: string): number => draw(`${seed}:campo:${day}:${s.key}:${what}`);
  if ((rain === 'storm' || rain === 'heavy') && luck('alaga') < WEATHER.flood[rain][s.drainage - 1]!)
    return { rain, pitch: 'flooded', stop: { at: luck('quando') < WEATHER.late ? 0 : between(WEATHER.pauseAt, luck('minuto')), minutes: between(WEATHER.wait, luck('espera')) } };
  return { rain, pitch: rain === 'none' || (rain === 'light' && s.drainage > 1) ? 'dry' : 'wet', stop: null };
}
/** Drenagem de um campo na abertura do mundo, pelo tamanho da casa: nenhuma fonte a diz. A migração 0084 usa a mesma conta. */
export const openingDrainage = (capacity: number): number => (capacity >= 30_000 ? 3 : capacity >= 8000 ? 2 : 1);
