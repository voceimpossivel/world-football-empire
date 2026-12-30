import { AFRICA_CUP, AFRICA_DATES, AFRICA_QUALIFIERS } from './nations-africa.ts';
import { CONCACAF_DATES, CONCACAF_FINALS, GOLD_CUP, GOLD_PRELIMS } from './nations-concacaf.ts';
import { ASIA_CUP, ASIA_DATES } from './nations-asia.ts';
import { AFRICA_NEXT, ASIA_WORLD, CONCACAF_WORLD, WORLD_DATES } from './nations-world.ts';
import { EURO_DATES } from './euro.ts';
import type { GroupStage, KnockoutStage, Source } from './tournament.ts';
import type { Published } from './regulations.ts';

/**
 * Seleções da Europa em 2027: as quartas e a fase final da Liga das Nações 2026–27, e as eliminatórias da Euro 2028.
 * Grupos, mandos e datas são os da tabela que a Uefa publicou; a fase de grupos da Liga das Nações acabou em novembro de 2026, antes de o mundo começar.
 */
const SOURCES = [
  'https://www.uefa.com/euro2028/news/02ab-222391e639b1-eada623fd7a9-1000%E2%80%93uefa-euro-2028-qualifying-group-stage-draw-all-you-need-to/',
  'https://en.wikipedia.org/wiki/UEFA_Euro_2028_qualifying', 'https://www.fussball-wm.eu/en/euro-2028/qualifying/schedule',
];
const winner = (stage: string): Source => ({ stage, take: 'winners' }), loser = (stage: string): Source => ({ stage, take: 'losers' });

/** Quem decide em casa vem primeiro. O caminho é também o nome da fase. */
export const QUARTERS = [
  { key: 'quartas_1', teams: ['FRA', 'ESP'], days: ['2027-03-25', '2027-03-28'] }, { key: 'quartas_2', teams: ['ENG', 'NOR'], days: ['2027-03-27', '2027-03-30'] },
  { key: 'quartas_3', teams: ['POR', 'NED'], days: ['2027-03-27', '2027-03-30'] }, { key: 'quartas_4', teams: ['GER', 'BEL'], days: ['2027-03-25', '2027-03-28'] },
] as const;
const single = (key: string, from: Source[], extraTime: boolean, beside: boolean): KnockoutStage =>
  ({ key, kind: 'knockout', from, legs: 1, tie: ['penalties'], ...(extraTime ? { extraTime: true as const } : {}), pairing: 'bracket', host: 'first', neutral: true, ...(beside ? { beside: true as const } : {}) });

export const NATIONS_LEAGUE: Published = {
  name: 'Liga das Nações da UEFA', version: 2027, pools: Object.fromEntries(QUARTERS.map((q) => [q.key, 2])),
  stages: [
    ...QUARTERS.map((q): KnockoutStage => ({ key: q.key, kind: 'knockout', from: [{ pool: q.key }], legs: 2, tie: ['penalties'], extraTime: true, pairing: 'open', host: 'first', beside: true })),
    single('semifinal_1', [winner('quartas_3'), winner('quartas_1')], true, true), single('semifinal_2', [winner('quartas_4'), winner('quartas_2')], true, true),
    single('terceiro', [loser('semifinal_1'), loser('semifinal_2')], false, true), single('final', [winner('semifinal_1'), winner('semifinal_2')], true, false),
  ],
  conduct: { yellows: 2, bench: 12, varFrom: 'quartas_1' },
  champion: winner('final'),
  awards: Object.fromEntries(QUARTERS.flatMap((q) => [[`vencedor_${q.key}`, [winner(q.key)]], [`perdedor_${q.key}`, [loser(q.key)]]])),
  sources: ['https://www.uefa.com/uefanationsleague/news/02ab-221d9e23448d-d862e943f6f2-1000--uefa-nations-league-quarter-final-and-play-off-ties-spain-vs/', 'https://en.wikipedia.org/wiki/2026%E2%80%9327_UEFA_Nations_League_A'],
  simplified: [
    'a sede da fase final ainda não foi escolhida: os quatro jogos são em campo neutro',
    'as repescagens entre as Ligas A, B e C, em março de 2027, não são disputadas no jogo',
    'a contagem de amarelos e o número de reservas são suposição: o regulamento de 2026–27 não foi lido',
  ],
};

interface Group { key: string; /** De onde vem quem sai das quartas da Liga das Nações; entra como número 1 do grupo. */ late?: string; teams: string; days: string; games: string }
/** Os 192 jogos: cada rodada tem o dia e os jogos, mandante e visitante pelo número no grupo. Nos grupos com vaga da Liga das Nações, 1 é ela. */
export const EURO_GROUPS: readonly Group[] = [
  { key: 'grupo_a', late: 'vencedor_quartas_1', teams: 'CZE POL FRO', days: '09-24 09-27 10-01 10-04 11-13 11-16', games: '21 43 / 32 41 / 13 24 / 12 34 / 31 42 / 14 23' },
  { key: 'grupo_b', late: 'perdedor_quartas_1', teams: 'IRL MKD ARM', days: '09-23 09-26 09-30 10-03 11-12 11-15', games: '13 42 / 14 23 / 21 34 / 32 41 / 12 43 / 24 31' },
  { key: 'grupo_c', late: 'vencedor_quartas_3', teams: 'SVN ISL BUL', days: '09-24 09-27 10-01 10-04 11-13 11-16', games: '31 42 / 14 32 / 21 43 / 13 24 / 12 34 / 23 41' },
  { key: 'grupo_d', late: 'perdedor_quartas_2', teams: 'SRB ISR EST', days: '09-25 09-28 10-02 10-05 11-11 11-14', games: '14 23 / 21 34 / 13 42 / 32 41 / 24 31 / 12 43' },
  { key: 'grupo_e', late: 'vencedor_quartas_2', teams: 'SWE ROU BLR', days: '09-25 09-28 10-02 10-05 11-11 11-14', games: '21 43 / 13 24 / 14 32 / 31 42 / 23 41 / 12 34' },
  { key: 'grupo_f', late: 'vencedor_quartas_4', teams: 'WAL GEO CYP', days: '09-25 09-28 10-02 10-05 11-12 11-15', games: '31 42 / 14 32 / 21 43 / 13 24 / 12 34 / 23 41' },
  { key: 'grupo_g', late: 'perdedor_quartas_3', teams: 'NIR MNE LUX LTU', days: '03-26 03-29 06-12 06-15 09-24 09-27 10-01 10-04 11-13 11-16', games: '23 45 / 34 52 / 13 42 / 21 35 / 14 32 / 43 51 / 12 54 / 25 31 / 41 53 / 15 24' },
  { key: 'grupo_h', teams: 'GRE HUN UKR KAZ LIE', days: '03-26 03-29 06-11 06-14 09-23 09-26 09-30 10-03 11-12 11-15', games: '14 53 / 31 45 / 15 42 / 21 34 / 32 51 / 25 43 / 12 54 / 23 41 / 24 35 / 13 52' },
  { key: 'grupo_i', late: 'perdedor_quartas_4', teams: 'TUR SVK SMR AZE', days: '03-26 03-29 06-12 06-15 09-25 09-28 10-02 10-05 11-11 11-14', games: '23 54 / 35 42 / 34 51 / 13 25 / 21 43 / 14 52 / 31 45 / 12 53 / 15 24 / 32 41' },
  { key: 'grupo_j', teams: 'DEN SUI SCO LVA MLT', days: '03-26 03-29 06-11 06-14 09-23 09-26 09-30 10-03 11-12 11-15', games: '24 53 / 25 34 / 32 51 / 13 45 / 21 43 / 14 52 / 31 42 / 15 23 / 35 41 / 12 54' },
  { key: 'grupo_k', teams: 'ITA BIH ALB FIN AND', days: '03-26 03-29 06-11 06-14 09-23 09-26 09-30 10-03 11-13 11-16', games: '34 51 / 14 35 / 21 45 / 13 52 / 32 41 / 24 53 / 12 43 / 25 31 / 15 42 / 23 54' },
  { key: 'grupo_l', teams: 'CRO AUT KVX MDA GIB', days: '03-26 03-29 06-12 06-15 09-24 09-27 10-01 10-04 11-11 11-14', games: '32 45 / 24 53 / 31 52 / 15 43 / 25 41 / 12 34 / 13 54 / 21 35 / 42 51 / 14 23' },
];
const roundsIn = (g: Group): [number, number][][] => g.games.split(' / ').map((r) => r.split(' ').map((x) => [Number(x[0]), Number(x[1])]));
/** Em março, grupo de cinco com vaga em aberto joga só com os quatro conhecidos: vira uma fase à parte, e a seguinte continua a tabela dela. */
const MARCH = '_marco', EARLY = 2, splits = (g: Group): boolean => g.late !== undefined && g.days.startsWith('03');
const EURO_TABLE = { pointsWin: 3, pointsDraw: 1, tiebreakers: ['head_to_head', 'goal_difference', 'goals_for', 'away_goals', 'wins', 'away_wins'] } as const;
const base = { kind: 'groups', groups: 1, legs: 2, table: EURO_TABLE, beside: true } as const;

/** A classificação geral das 54, colocação por colocação: decide as sedes, a repescagem e os potes do sorteio. */
const OVERALL = Object.fromEntries([1, 2, 3, 4, 5].map((place): [string, Source[]] => { const all = EURO_GROUPS.filter((g) => g.teams.split(' ').length + (g.late ? 1 : 0) >= place).map((g) => g.key); return [`colocacao_${place}`, [{ stages: all, place, best: all.length, against: 4 }]]; }));
export const EURO_QUALIFIERS: Published = {
  name: 'Eliminatórias da Euro 2028', version: 2027,
  // A vaga em aberto antes dos conhecidos: ela é o número 1 do grupo.
  pools: Object.fromEntries(EURO_GROUPS.flatMap((g) => [...(g.late ? [[`${g.key}_liga`, 1]] : []), [g.key, g.teams.split(' ').length]])),
  stages: [
    ...EURO_GROUPS.filter(splits).map((g): GroupStage => ({ ...base, key: g.key + MARCH, from: [{ pool: g.key }], fixtures: roundsIn(g).slice(0, EARLY).map((r) => r.map(([h, a]) => [h - 1, a - 1] as const)) })),
    ...EURO_GROUPS.map((g): GroupStage => (splits(g)
      ? { ...base, key: g.key, from: [{ pool: `${g.key}_liga` }, { stage: g.key + MARCH, from: 1, to: g.teams.split(' ').length }], carry: { stages: [g.key + MARCH] }, fixtures: roundsIn(g).slice(EARLY) }
      : { ...base, key: g.key, from: [...(g.late ? [{ pool: `${g.key}_liga` }] : []), { pool: g.key }], fixtures: roundsIn(g) })),
  ],
  conduct: { yellows: 3, bench: 12, varFrom: EURO_GROUPS.find(splits)!.key + MARCH },
  champion: null,
  awards: { euro: [...EURO_GROUPS.map((g): Source => ({ stage: g.key, from: 1, to: 1 })), { stages: EURO_GROUPS.map((g) => g.key), place: 2, best: 8, against: 4 }], ...OVERALL },
  sources: SOURCES,
  simplified: [
    'depois dos critérios de campo vem o sorteio: cartões e a classificação da Liga das Nações não desempatam',
    'a contagem de amarelos e o número de reservas são suposição: o regulamento não foi lido',
  ],
};
/** Da vaga nas quartas ao caminho de entrada nas eliminatórias. */
export const LATE_ENTRIES = EURO_GROUPS.flatMap((g) => (g.late ? [{ award: g.late, pool: `${g.key}_liga` }] : []));

/** O dia de cada rodada de cada fase. */
export const NATION_DATES: Readonly<Record<string, Readonly<Record<string, readonly string[]>>>> = {
  [NATIONS_LEAGUE.name]: { ...Object.fromEntries(QUARTERS.map((q) => [q.key, q.days])), semifinal_1: ['2027-06-09'], semifinal_2: ['2027-06-10'], terceiro: ['2027-06-13'], final: ['2027-06-13'] },
  [EURO_QUALIFIERS.name]: Object.fromEntries(EURO_GROUPS.flatMap((g) => {
    const days = g.days.split(' ').map((d) => `2027-${d}`);
    return splits(g) ? [[g.key + MARCH, days.slice(0, EARLY)], [g.key, days.slice(EARLY)]] : [[g.key, days]];
  })),
  ...AFRICA_DATES, ...CONCACAF_DATES, ...ASIA_DATES, ...WORLD_DATES, ...EURO_DATES,
};
/** As 54 seleções das eliminatórias, da mais forte à mais fraca: a ordem dos potes do sorteio de dezembro de 2026. */
export const EURO_RANKING = 'ENG POR FRA GER ESP BEL NED NOR GRE ITA DEN CRO WAL SRB TUR CZE SUI SWE AUT NIR SVN BIH HUN IRL UKR SCO KVX POL ISR ROU GEO MKD MNE ALB ISL SVK EST BLR FRO CYP FIN MDA ARM BUL KAZ LUX LVA SMR MLT AZE LTU AND GIB LIE'.split(' ');
/** Quem venceu o grupo na Liga das Nações de 2026–27, na ordem dela: Ligas A, B e C, e o melhor da D. */
export const LEAGUE_WINNERS = 'ENG POR FRA GER SUI SWE AUT NIR MNE ALB ISL SVK MLT'.split(' ');
/** Os que abrem junto com o mundo. */
export const NATIONS: readonly Published[] = [NATIONS_LEAGUE, EURO_QUALIFIERS, AFRICA_QUALIFIERS, AFRICA_CUP, CONCACAF_FINALS, GOLD_PRELIMS, GOLD_CUP, ASIA_CUP, ASIA_WORLD, CONCACAF_WORLD, AFRICA_NEXT];
