import type { Published } from './regulations.ts';
import type { TableRule } from './standings.ts';
import type { Conduct } from './tournament.ts';

/**
 * Países ligados um a um cuja segunda divisão é em grupos: as duas divisões precisam de regulamento, porque a liga simples
 * não tem grupos. Os nomes levam o país: o regulamento é achado por nome e número de clubes.
 */
const TABLE: TableRule = { pointsWin: 3, pointsDraw: 1, tiebreakers: ['goal_difference', 'goals_for', 'head_to_head'] };
const conduct: Conduct = { yellows: 3, bench: 9 };
const GAPS = ['os critérios de desempate, o número de amarelos e o banco não foram conferidos em fonte', 'o calendário é estimado'];

const IVORY_1: Published = {
  name: 'Ligue 1 da Costa do Marfim', version: 2027, pools: { clubes: 16 }, conduct,
  stages: [{ key: 'liga', kind: 'groups', from: [{ pool: 'clubes' }], groups: 1, legs: 2, table: TABLE }],
  champion: { stage: 'liga', from: 1, to: 1 }, awards: { relegated: [{ stage: 'liga', from: 15, to: 16 }] },
  sources: ['https://fr.wikipedia.org/w/index.php?oldid=242567881'],
  simplified: [...GAPS, 'caem dois porque sobe o vencedor de cada um dos dois grupos da segunda divisão'],
};
const IVORY_2: Published = {
  name: 'Ligue 2 da Costa do Marfim', version: 2027, pools: { clubes: 28 }, conduct,
  stages: [{ key: 'liga', kind: 'groups', from: [{ pool: 'clubes' }], groups: 2, legs: 2, table: TABLE }],
  champion: { stage: 'liga', from: 1, to: 1, best: 1 }, awards: { promoted: [{ stage: 'liga', from: 1, to: 1 }] },
  sources: ['https://africasport.org/ligue-2-ivoirienne-les-28-clubs-fixes-sur-les-poules-de-la-saison-2026-2027/'],
  simplified: [...GAPS, 'os grupos são sorteados, e não os publicados', 'o campeão registrado é o primeiro colocado de melhor campanha, sem final', 'ninguém cai: a terceira divisão não é jogada'],
};
export const NATIONAL_PAIRS: Readonly<Record<string, readonly [Published, Published]>> = { CIV: [IVORY_1, IVORY_2] };
