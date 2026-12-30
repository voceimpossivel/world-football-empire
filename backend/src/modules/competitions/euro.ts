import type { GroupStage, KnockoutStage, Source } from './tournament.ts';
import type { Published } from './regulations.ts';

/** Repescagem e fase final da Euro 2028. Quem entra e o sorteio, em src/app/world/euro.ts. */
const winner = (stage: string): Source => ({ stage, take: 'winners' });
const single = (key: string, from: Source[], more: Partial<KnockoutStage> = {}): KnockoutStage =>
  ({ key, kind: 'knockout', from, legs: 1, tie: ['penalties'], extraTime: true, pairing: 'bracket', host: 'first', ...more });

const PLAYOFF_SOURCES = ['https://en.wikipedia.org/wiki/UEFA_Euro_2028_qualifying'];
const PLAYOFF_GUESSES = ['o dia de cada jogo dentro da data FIFA, os cartões e o número de reservas são suposição', 'o sorteio é feito quando as eliminatórias acabam, e o intervalo entre os jogos da Liga das Nações e a repescagem não muda o ranking'];
const PATHS = ['a', 'b', 'c'] as const;
/** Caminhos de quatro seleções, do pote 1 ao 4: 1 x 4 e 2 x 3 na casa da mais bem colocada, e quem vence o primeiro jogo recebe a final. */
const paths = (n: 2 | 3): Published => {
  const keys = PATHS.slice(0, n).map((p) => `caminho_${p}`);
  return {
    name: 'Repescagem da Euro 2028', version: 2028, pools: Object.fromEntries(keys.map((k) => [k, 4])),
    stages: [...keys.map((k) => single(`${k}_semifinal`, [{ pool: k }], { pairing: 'ranked', host: 'merit', beside: true })), ...keys.map((k, i) => single(`${k}_final`, [winner(`${k}_semifinal`)], i < n - 1 ? { beside: true } : {}))],
    conduct: { yellows: 2, bench: 12, varFrom: `${keys[0]!}_semifinal` },
    champion: null, awards: { euro: keys.map((k) => winner(`${k}_final`)) }, sources: PLAYOFF_SOURCES, simplified: PLAYOFF_GUESSES,
  };
};
/** As duas sedes guardadas foram usadas, uma só, ou nenhuma. */
export const EURO_PLAYOFFS_2 = paths(2), EURO_PLAYOFFS_3 = paths(3);
const TIES = [1, 2, 3, 4].map((n) => `confronto_${n}`);
export const EURO_PLAYOFFS_4: Published = {
  name: 'Repescagem da Euro 2028, em ida e volta', version: 2028, pools: Object.fromEntries(TIES.map((k) => [k, 2])),
  // O segundo colocado das eliminatórias vem primeiro e decide em casa.
  stages: TIES.map((k, i): KnockoutStage => ({ key: k, kind: 'knockout', from: [{ pool: k }], legs: 2, tie: ['penalties'], extraTime: true, pairing: 'open', host: 'first', ...(i < 3 ? { beside: true } : {}) })),
  conduct: { yellows: 2, bench: 12, varFrom: TIES[0]! },
  champion: null, awards: { euro: TIES.map(winner) }, sources: PLAYOFF_SOURCES, simplified: PLAYOFF_GUESSES,
};

/** Os jogos de cada grupo, pelo número da equipe nele: a tabela publicada em novembro de 2025, antes do sorteio. */
const GROUPS = {
  grupo_a: '06-09 12 / 06-10 34 / 06-14 13 24 / 06-18 41 23', grupo_b: '06-10 12 34 / 06-14 13 / 06-15 24 / 06-19 41 23', grupo_c: '06-11 12 34 / 06-15 13 24 / 06-20 41 23',
  grupo_d: '06-11 34 / 06-12 12 / 06-16 13 24 / 06-20 41 23', grupo_e: '06-12 12 34 / 06-16 13 / 06-17 24 / 06-21 41 23', grupo_f: '06-13 12 34 / 06-17 13 24 / 06-21 41 23',
} as const;
const keys = Object.keys(GROUPS), rows = Object.entries(GROUPS).map(([key, days]) => ({ key, rounds: days.split(' / ').map((x) => { const [day, ...games] = x.split(' ') as [string, ...string[]]; return { day: `2028-${day}`, games: games.map((g) => [Number(g[0]), Number(g[1])] as const) }; }) }));
/** Se a sede ou a Irlanda do Norte se classifica, é a cabeça deste grupo. */
export const EURO_HEADS: Readonly<Record<string, string>> = { WAL: 'grupo_a', ENG: 'grupo_b', NIR: 'grupo_d', IRL: 'grupo_e', SCO: 'grupo_f' };
export const EURO_HOSTS = ['ENG', 'IRL', 'SCO', 'WAL'] as const;
export const EURO: Published = {
  name: 'Euro 2028', version: 2028, pools: Object.fromEntries(keys.map((k) => [k, 4])),
  stages: [
    ...rows.map((g): GroupStage => ({
      key: g.key, kind: 'groups', from: [{ pool: g.key }], groups: 1, legs: 1, beside: true, neutral: true,
      table: { pointsWin: 3, pointsDraw: 1, tiebreakers: ['head_to_head', 'goal_difference', 'goals_for', 'wins'] }, fixtures: g.rounds.map((r) => r.games),
    })),
    single('oitavas', [...keys.map((k): Source => ({ stage: k, from: 1, to: 2 })), { stages: keys, place: 3, best: 4 }], {
      neutral: true, pairing: 'published',
      // Na ordem da chave: cada dois vizinhos se encontram nas quartas.
      slots: {
        pairs: [['1B', '3'], ['1A', '2C'], ['1F', '3'], ['2D', '2E'], ['1E', '3'], ['1D', '2F'], ['1C', '3'], ['2A', '2B']],
        // Os quatro grupos de onde saíram os terceiros, e quem enfrenta 1B, 1F, 1E e 1C, nesta ordem.
        thirds: {
          ABCD: 'ACBD', ABCE: 'ACBE', ABCF: 'ACBF', ABDE: 'DBAE', ABDF: 'DBAF', ABEF: 'EABF', ACDE: 'EACD', ACDF: 'FACD',
          ACEF: 'EACF', ADEF: 'EADF', BCDE: 'ECBD', BCDF: 'FBCD', BCEF: 'FBCE', BDEF: 'FBDE', CDEF: 'FCDE',
        },
      },
    }),
    ...(['quartas', 'semifinal', 'final'] as const).map((k, i) => single(k, [winner(['oitavas', 'quartas', 'semifinal'][i]!)], { neutral: true })),
  ],
  conduct: { yellows: 2, clearBefore: ['semifinal'], bench: 15, varFrom: 'grupo_a' },
  champion: winner('final'),
  sources: ['https://en.wikipedia.org/wiki/UEFA_Euro_2028', 'https://www.fussball-wm.eu/en/euro-schedule'],
  simplified: [
    'cada fase do mata-mata é num dia só: na vida real as oitavas vão de 24 a 27 de junho', 'os jogos das seleções da casa também são em campo neutro',
    'os potes do sorteio seguem a classificação geral das eliminatórias, com quem veio da repescagem por último: a regra oficial não foi lida', 'desempates, cartões e número de reservas são suposição: o regulamento não foi lido',
  ],
};
export const EURO_FINALS: readonly Published[] = [EURO_PLAYOFFS_2, EURO_PLAYOFFS_3, EURO_PLAYOFFS_4, EURO];
export const EURO_DATES: Readonly<Record<string, Readonly<Record<string, readonly string[]>>>> = {
  [EURO_PLAYOFFS_3.name]: Object.fromEntries(PATHS.flatMap((p, i) => [[`caminho_${p}_semifinal`, [`2028-03-${23 + i}`]], [`caminho_${p}_final`, [`2028-03-${26 + i}`]]])),
  [EURO_PLAYOFFS_4.name]: Object.fromEntries(TIES.map((k, i) => [k, [`2028-03-${23 + i % 3}`, `2028-03-${26 + i % 3}`]])),
  [EURO.name]: { ...Object.fromEntries(rows.map((g) => [g.key, g.rounds.map((r) => r.day)])), oitavas: ['2028-06-25'], quartas: ['2028-06-30'], semifinal: ['2028-07-04'], final: ['2028-07-09'] },
};
