import type { KnockoutStage, Source } from './tournament.ts';
import type { Published } from './regulations.ts';

/**
 * Copa Intercontinental da FIFA: os seis campeões continentais do ano, sempre em jogo único. Ásia, África e Oceania começam em agosto;
 * o campeão da Libertadores, que só sai em novembro, entra em dezembro, contra o da Concacaf; o da Europa espera na final.
 */
const pool = (key: string): Source => ({ pool: key }), winners = (stage: string): Source => ({ stage, take: 'winners' });
const game = (key: string, from: Source[], neutral?: true): KnockoutStage => ({ key, kind: 'knockout', from, legs: 1, tie: ['penalties'], extraTime: true, pairing: 'open', host: 'first', ...(neutral ? { neutral } : {}) });
/** start: a confederação que recebe a Oceania na primeira fase. A outra entra na segunda, em casa. */
const make = (version: number, start: 'afc' | 'caf', wait: 'afc' | 'caf'): Published => ({
  name: 'Copa Intercontinental da FIFA', version, pools: { afc: 1, caf: 1, ofc: 1, conmebol: 1, concacaf: 1, uefa: 1 },
  stages: [
    game('pacifico_previa', [pool(start), pool('ofc')]), game('pacifico', [pool(wait), winners('pacifico_previa')]),
    game('derbi', [pool('conmebol'), pool('concacaf')], true), game('challenger', [winners('derbi'), winners('pacifico')], true), game('final', [pool('uefa'), winners('challenger')], true),
  ],
  champion: winners('final'), conduct: { yellows: 2, bench: 12, varFrom: 'pacifico_previa' },
  sources: ['https://inside.fifa.com/news/qatar-host-final-matches-intercontinental-cup-2026', 'https://inside.fifa.com/news/match-schedule-announced-ntercontinental-cup-qatar-2026', 'https://en.wikipedia.org/wiki/2026_FIFA_Intercontinental_Cup'],
  simplified: [
    'a FIFA ainda não publicou a edição de 2027: formato e semanas são os de 2026',
    'quem recebe a Oceania e quem espera em casa se reveza a cada ano entre Ásia e África, como de 2024 a 2026; em 2027 é a vez de a África começar',
    'a liga da Oceania não é jogada: o campeão dela de 2026, o Auckland FC, a representa todo ano',
    'não foram achadas em fonte as regras de cartões e de banco: dois amarelos tiram de um jogo, com 12 reservas',
  ],
});
export const INTERCONTINENTAL_2027 = make(2027, 'caf', 'afc');
export const INTERCONTINENTAL_2028 = make(2028, 'afc', 'caf');
/** O regulamento do ano: o revezamento segue o ano ser par ou ímpar. */
export const intercontinentalOf = (season: string): Published => (Number(season) % 2 ? INTERCONTINENTAL_2027 : INTERCONTINENTAL_2028);
/** O representante da Oceania: clube e país em que ele joga no jogo. */
export const OCEANIA = { name: 'Auckland FC', country: 'AUS' } as const;
