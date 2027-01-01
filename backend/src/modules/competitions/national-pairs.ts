import type { Published } from './regulations.ts';
import type { TableRule } from './standings.ts';
import type { Conduct } from './tournament.ts';

/**
 * Países ligados um a um cujas divisões precisam de regulamento: segunda em grupos, ou primeira de três ou quatro turnos. Os nomes levam o país: o regulamento é achado por nome e número de clubes.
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

/** Primeiras divisões de três ou quatro turnos: nome e clubes na primeira, turnos, nome e clubes na segunda, quantos caem e fonte.
 * Os nomes e as quedas são os mesmos de app/universe/first-divisions.json e second-divisions.json, e um teste confere.
 * A segunda conta só quem não está na primeira: onde a lista dela é da temporada anterior, quem subiu sai de lá. */
const MANY_LEGS: Readonly<Record<string, readonly [first: string, clubs: number, legs: 3 | 4, second: string, below: number, relegated: number, source: string]>> = {
  AND: ['Primeira Divisão', 10, 3, 'Segona Divisió', 8, 1, 'https://en.wikipedia.org/w/index.php?oldid=1393566760'],
  ARM: ['Premier Liga', 12, 3, 'First League', 12, 1, 'https://en.wikipedia.org/w/index.php?oldid=1393758582'],
  AZE: ['Premier Liga', 12, 3, 'Primeira Divisão', 9, 1, 'https://en.wikipedia.org/w/index.php?oldid=1393165062'],
  BIH: ['Premijer Liga', 10, 4, 'Primeira Liga da Federação', 16, 2, 'https://en.wikipedia.org/w/index.php?oldid=1393752311'],
  JAM: ['Premier League', 14, 3, 'Tier II', 16, 2, 'https://en.wikipedia.org/w/index.php?oldid=1393811220'],
  KOS: ['Superliga', 10, 4, 'Liga e Parë', 7, 2, 'https://en.wikipedia.org/w/index.php?oldid=1393289362'],
  MDA: ['Super Liga', 8, 3, 'Liga 1', 11, 2, 'https://en.wikipedia.org/w/index.php?oldid=1391309519'],
  MKD: ['Primeira Liga', 10, 3, 'Segunda Liga', 14, 2, 'https://en.wikipedia.org/w/index.php?oldid=1393239079'],
  MNE: ['Primeira Liga', 10, 4, 'Segunda Liga', 9, 1, 'https://en.wikipedia.org/w/index.php?oldid=1393785503'],
  MNG: ['Premier League', 8, 3, 'National First League', 9, 1, 'https://en.wikipedia.org/w/index.php?oldid=1391307883'],
  NIR: ['NIFL Premiership', 12, 3, 'NIFL Championship', 16, 1, 'https://en.wikipedia.org/w/index.php?oldid=1393659614'],
};
/** Depois dos turnos, a tabela se divide: cada grupo joga entre si e leva os pontos. Quem cai pode vir da fase regular ou do grupo de baixo. */
const SPLITS: Readonly<Record<string, { groups: readonly (readonly [key: string, from: number, to: number])[]; legs: 1 | 2; half?: 'down'; among?: true; order: readonly (readonly [stage: string, from: number, to: number])[]; relegated: { stage: string; from: number; to: number }; source: string; simplified: string[] }>> = {
  // 8 clubes: os 6 primeiros seguem com metade dos pontos; 7º e 8º vão para a segunda divisão.
  MDA: { groups: [['titulo', 1, 6]], legs: 2, half: 'down', among: true, order: [['titulo', 1, 6], ['liga', 7, 8]], relegated: { stage: 'liga', from: 7, to: 8 }, source: 'https://en.wikipedia.org/wiki/2026%E2%80%9327_Moldovan_Liga',
    simplified: ['o jogo extra de desempate pelo título não é disputado'] },
  // 12 clubes: depois de 33 rodadas, os 6 de cima e os 6 de baixo jogam mais um turno; o 12º cai.
  NIR: { groups: [['titulo', 1, 6], ['permanencia', 7, 12]], legs: 1, order: [['titulo', 1, 6], ['permanencia', 1, 6]], relegated: { stage: 'permanencia', from: 6, to: 6 }, source: 'https://en.wikipedia.org/wiki/NIFL_Premiership',
    simplified: ['a repescagem do 11º e a das vagas europeias não são jogadas'] },
};
const byLegs = Object.fromEntries(Object.entries(MANY_LEGS).map(([code, [top, n, legs, under, below, down, source]]) => {
  const base = { version: 2027, conduct, sources: [source] };
  const league = (rounds: 2 | 3 | 4) => [{ key: 'liga', kind: 'groups' as const, from: [{ pool: 'clubes' }], groups: 1, legs: rounds, table: TABLE }];
  const split = SPLITS[code];
  const first: Published = { ...base, name: `${top} (${code})`, pools: { clubes: n },
    stages: [...league(legs), ...(split?.groups ?? []).map(([key, from, to], i) => ({ key, kind: 'groups' as const, from: [{ stage: 'liga', from, to }], groups: 1, legs: split!.legs, table: TABLE,
      carry: { stages: ['liga'], ...(split!.half ? { half: split!.half } : {}), ...(split!.among ? { among: true as const } : {}) }, ...(i < split!.groups.length - 1 ? { beside: true as const } : {}) }))],
    champion: { stage: split?.groups[0]![0] ?? 'liga', from: 1, to: 1 }, ...(split ? { order: split.order.map(([stage, from, to]) => ({ stage, from, to })) } : {}), sources: [source, ...(split ? [split.source] : [])],
    awards: { relegated: [split?.relegated ?? { stage: 'liga', from: n - down + 1, to: n }] },
    simplified: [...GAPS, ...(split?.simplified ?? ['divisão final em grupos, repescagem e mata-mata não são jogados'])] };
  const lower: Published = { ...base, name: `${under} (${code})`, pools: { clubes: below }, stages: league(2), champion: { stage: 'liga', from: 1, to: 1 },
    awards: { promoted: [{ stage: 'liga', from: 1, to: down }] }, simplified: [...GAPS, 'os turnos da segunda divisão não foram conferidos; ninguém cai dela'] };
  return [code, [first, lower] as const];
}));

export const NATIONAL_PAIRS: Readonly<Record<string, readonly [Published, Published]>> = { CIV: [IVORY_1, IVORY_2], ...byLegs };

/** Segunda divisão de país cuja primeira já tem regulamento próprio: sem acesso nem queda, porque a regra de 2026–27 não foi achada em fonte. */
export const LOWER_ONLY: Readonly<Record<string, Published>> = {
  QAT: { name: 'Segunda Divisão do Catar', version: 2027, pools: { clubes: 12 }, conduct, stages: [{ key: 'liga', kind: 'groups', from: [{ pool: 'clubes' }], groups: 1, legs: 2, table: TABLE }],
    champion: { stage: 'liga', from: 1, to: 1 }, sources: ['https://en.wikipedia.org/wiki/Qatar_Stars_League_2'], simplified: [...GAPS, 'ninguém sobe nem cai: a regra atual não foi achada em fonte', 'os turnos não foram conferidos'] },
};
