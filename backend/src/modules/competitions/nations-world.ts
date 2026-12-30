import type { GroupStage, KnockoutStage, Source } from './tournament.ts';
import type { Published } from './regulations.ts';
import { AFRICA_RANKING } from './nations-africa.ts';
import { ASIA_RANKING } from './nations-asia.ts';
import { CONCACAF_RANKING } from './nations-concacaf.ts';

/**
 * Eliminatórias da Copa do Mundo de 2030 que começam em 2027: Ásia e Concacaf. Só as fases com datas anunciadas; quem passa da última delas fica
 * guardado para a fase seguinte. América do Sul, África, Europa e Oceania ainda não têm formato ou datas oficiais (30/12/2026).
 * As da Copa Africana de 2028 têm a mesma forma, e estão aqui também.
 */
const tie = (seeds: KnockoutStage['pairing']): KnockoutStage =>
  ({ key: 'primeira', kind: 'knockout', from: [{ pool: 'primeira' }], legs: 2, tie: ['penalties'], extraTime: true, pairing: seeds, host: 'merit' });
const second = (groups: number, avoid: Partial<GroupStage> = {}): GroupStage => ({
  key: 'segunda', kind: 'groups', from: [{ pool: 'segunda' }, { stage: 'primeira', take: 'winners' }], groups, legs: 2,
  table: { pointsWin: 3, pointsDraw: 1, tiebreakers: ['goal_difference', 'goals_for', 'head_to_head'] }, ...avoid,
});
const through: Source = { stage: 'segunda', from: 1, to: 2 };
const GUESSED = 'desempates, cartões, reservas, prorrogação e quem decide em casa são suposição: o regulamento não foi lido';

export const ASIA_WORLD: Published = {
  name: 'Eliminatórias da Copa do Mundo na Ásia', version: 2030, pools: { primeira: 20, segunda: 26 },
  stages: [tie('seeded'), second(9)],
  conduct: { yellows: 2, bench: 12 },
  champion: null, awards: { terceira_fase: [through] },
  sources: ['https://en.wikipedia.org/wiki/2030_FIFA_World_Cup_qualification', 'https://www.fussball-wm.eu/en/wc-qualification', 'https://www.thedailystar.net/sports/football/news/afc-likely-set-hold-world-cup-qualifying-draws-february-11-may-11-4367726'],
  simplified: [
    'o jogo faz os dois sorteios quando a fase começa: na vida real são em 11 de fevereiro e 11 de maio', 'quem cai na primeira fase não vai para a repescagem da Copa da Ásia de 2032',
    'as duas últimas rodadas da segunda fase, em março de 2028, são suposição', 'a terceira fase, com 18 seleções, ainda não tem datas: o jogo guarda quem passou', GUESSED,
  ],
};
export const CONCACAF_WORLD: Published = {
  name: 'Eliminatórias da Copa do Mundo na Concacaf', version: 2030, pools: { primeira: 22, segunda: 13 },
  stages: [tie('ranked'), second(6)],
  conduct: { yellows: 2, bench: 12 },
  champion: null, awards: { fase_final: [through] },
  sources: ['https://en.wikipedia.org/wiki/2030_FIFA_World_Cup_qualification', 'https://www.fussball-wm.eu/en/wc-qualification'],
  simplified: [
    'os confrontos usam o ranking da FIFA de dezembro de 2026: na vida real vale o da Concacaf, mais perto da data', 'o dia de cada rodada dentro das datas FIFA é suposição',
    'a fase final, a partir de junho de 2028, ainda não existe: o jogo guarda quem passou', GUESSED,
  ],
};
export const AFRICA_NEXT: Published = {
  name: 'Eliminatórias da Copa Africana de 2028', version: 2028, pools: { primeira: 12, segunda: 42 },
  stages: [tie('ranked'), second(12)],
  conduct: { yellows: 2, bench: 12 },
  champion: null, awards: { copa_africana: [through] },
  sources: ['https://bsnsports.com.ng/post/AFCON-2028--CAF-Announces-Qualifying-Dates--', 'https://ghanasoccernet.com/africa-cup-of-nations-2028-plan-maps-out-june-july-finals'],
  simplified: [
    'a sede ainda não foi escolhida (a CAF decide até fevereiro de 2027): por enquanto as 54 seleções disputam vaga, e passam as duas primeiras de cada grupo',
    'a imprensa fala em 28 seleções na fase final; sem confirmação, o jogo usa 24', 'o dia de cada rodada dentro das datas anunciadas é suposição',
    'os confrontos e os potes usam o ranking da FIFA de novembro de 2026: na vida real vale o da época de cada sorteio', 'a Copa Africana de 2028 ainda não existe: o jogo guarda quem passou', GUESSED,
  ],
};
/** Quem entra em cada fase, do mais forte ao mais fraco. */
export const WORLD_ENTRIES: Readonly<Record<string, { primeira: readonly string[]; segunda: readonly string[] }>> = {
  [ASIA_WORLD.name]: { segunda: ASIA_RANKING.slice(0, 26), primeira: ASIA_RANKING.slice(26) },
  [CONCACAF_WORLD.name]: { segunda: CONCACAF_RANKING.slice(0, 13), primeira: CONCACAF_RANKING.slice(13) },
  [AFRICA_NEXT.name]: { segunda: AFRICA_RANKING.slice(0, 42), primeira: AFRICA_RANKING.slice(42) },
};
export const WORLD_DATES: Readonly<Record<string, Readonly<Record<string, readonly string[]>>>> = {
  [ASIA_WORLD.name]: { primeira: ['2027-03-25', '2027-03-30'], segunda: ['2027-09-30', '2027-10-05', '2027-11-11', '2027-11-16', '2028-03-23', '2028-03-28'] },
  [CONCACAF_WORLD.name]: { primeira: ['2027-09-24', '2027-09-28'], segunda: ['2027-10-01', '2027-10-05', '2027-11-12', '2027-11-16', '2028-03-24', '2028-03-28'] },
  [AFRICA_NEXT.name]: { primeira: ['2027-06-11', '2027-06-15'], segunda: ['2027-09-24', '2027-09-28', '2027-10-01', '2027-10-05', '2027-11-12', '2027-11-16'] },
};
