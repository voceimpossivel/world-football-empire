import type { GroupStage, KnockoutStage, Source } from './tournament.ts';
import type { Published } from './regulations.ts';

/**
 * Copa Africana de 2027 e as eliminatórias dela. Quatro das seis rodadas acabaram em novembro de 2026: os 96 placares são os reais, conferidos com a tabela
 * publicada de cada grupo. As duas últimas, em março, são jogadas no mundo.
 */
const SOURCES = [
  'https://www.cafonline.com/afcon/news/six-nations-book-totalenergies-caf-afcon-pamoja-2027-places-as-matchday-4-concludes/', 'https://en.wikipedia.org/wiki/2027_Africa_Cup_of_Nations_qualification',
  'https://en.africatopsports.com/afcon-2027-qualifiers-all-group-standings-after-matchday-4/', 'https://notjustok.com/?p=523778',
];
interface Group { key: string; teams: string; /** O último do grupo é país-sede: já está na Copa, e não tira a vaga de ninguém. */ host?: true; /** Mandante e visitante pelo número no grupo, e os gols. */ played: string; games: string }
export const AFRICA_GROUPS: readonly Group[] = [
  { key: 'grupo_a', teams: 'MAR GAB NIG LES', played: '34 2-1 / 12 2-0 / 41 0-2 / 23 2-0 / 24 2-0 / 13 5-1 / 42 2-1 / 31 0-1', games: '21 43 / 14 32' },
  { key: 'grupo_b', teams: 'ANG EGY MWI SSD', played: '34 2-1 / 21 0-0 / 42 0-5 / 13 3-1 / 23 5-0 / 14 2-0 / 32 0-0 / 41 0-1', games: '12 43 / 24 31' },
  { key: 'grupo_c', teams: 'CIV GAM GHA SOM', played: '13 2-0 / 24 2-1 / 32 2-4 / 41 0-2 / 34 2-0 / 12 2-1 / 43 0-1 / 21 2-2', games: '31 42 / 23 14' },
  { key: 'grupo_d', teams: 'RSA GUI ERI KEN', host: true, played: '43 1-1 / 12 2-1 / 31 0-5 / 24 1-0 / 23 2-1 / 14 2-2 / 32 1-3 / 41 1-2', games: '34 21 / 42 13' },
  { key: 'grupo_e', teams: 'COD ZIM EQG SLE', played: '13 2-0 / 42 2-3 / 34 1-0 / 21 1-2 / 14 3-1 / 32 0-0 / 23 3-0 / 41 1-1', games: '31 24 / 12 43' },
  { key: 'grupo_f', teams: 'BEN BFA MTN CTA', played: '34 3-1 / 21 1-1 / 42 0-1 / 13 2-1 / 14 4-1 / 23 1-0 / 41 0-1 / 32 1-3', games: '12 43 / 24 31' },
  { key: 'grupo_g', teams: 'CMR COM NAM CGO', played: '34 1-0 / 12 3-1 / 23 1-0 / 41 1-1 / 13 2-0 / 24 0-0 / 31 0-3 / 42 0-1', games: '21 43 / 14 32' },
  { key: 'grupo_h', teams: 'LBY BOT TUN UGA', host: true, played: '12 2-2 / 34 1-1 / 23 2-2 / 41 1-0 / 31 0-2 / 42 1-1 / 13 1-1 / 24 1-1', games: '21 43 / 14 32' },
  { key: 'grupo_i', teams: 'ALG TOG ZAM BDI', played: '24 1-0 / 13 3-1 / 41 2-2 / 32 2-0 / 34 1-1 / 12 1-0 / 43 1-1 / 21 3-0', games: '42 31 / 14 23' },
  { key: 'grupo_j', teams: 'SEN MOZ SDN ETH', played: '34 1-0 / 12 1-1 / 41 0-1 / 23 4-1 / 13 4-1 / 24 0-1 / 31 2-4 / 42 0-1', games: '43 21 / 14 32' },
  { key: 'grupo_k', teams: 'MLI RWA LBR CPV', played: '23 3-1 / 14 3-1 / 42 1-2 / 31 0-1 / 43 4-2 / 12 3-2 / 34 2-0 / 21 0-2', games: '41 32 / 13 24' },
  { key: 'grupo_l', teams: 'GNB NGA MAD TAN', host: true, played: '41 0-2 / 23 2-1 / 34 1-1 / 12 3-0 / 31 1-1 / 24 3-1 / 42 0-0 / 13 2-0', games: '14 32 / 21 43' },
];
const pair = (x: string): readonly [number, number] => [Number(x[0]), Number(x[1])];
const resultsIn = (g: Group): (readonly [number, number, number, number])[] => g.played.split(' / ').map((x) => { const [who, score] = x.split(' ') as [string, string], [a, b] = score.split('-').map(Number) as [number, number]; return [...pair(who), a, b] as const; });
const invited = (g: Group): string[] => (g.host ? g.teams.split(' ').slice(0, -1) : g.teams.split(' '));
const TABLE = { pointsWin: 3, pointsDraw: 1, tiebreakers: ['head_to_head', 'goal_difference', 'goals_for', 'away_goals'] } as const;

export const AFRICA_QUALIFIERS: Published = {
  name: 'Eliminatórias da Copa Africana de Nações', version: 2027,
  pools: Object.fromEntries(AFRICA_GROUPS.flatMap((g) => [[g.key, invited(g).length], ...(g.host ? [[`${g.key}_sede`, 1]] : [])])),
  stages: AFRICA_GROUPS.map((g): GroupStage => ({
    key: g.key, kind: 'groups', from: [{ pool: g.key }, ...(g.host ? [{ pool: `${g.key}_sede` }] : [])], groups: 1, legs: 2, table: TABLE, beside: true,
    played: resultsIn(g), fixtures: g.games.split(' / ').map((r) => r.split(' ').map(pair)),
  })),
  conduct: { yellows: 2, bench: 12 },
  champion: null,
  // A sede não conta na colocação: no grupo dela passa só o melhor dos outros.
  awards: { copa_africana: AFRICA_GROUPS.map((g): Source => (g.host ? { stage: g.key, from: 1, to: 1, except: `${g.key}_sede` } : { stage: g.key, from: 1, to: 2 })) },
  sources: SOURCES,
  simplified: [
    'os dias das duas últimas rodadas, 24 e 28 de março, vêm de uma fonte só: a CAF anunciou a janela de 22 a 30',
    'o mando de Senegal x Moçambique, de setembro, é o contrário do que a fonte traz, que repete o do jogo de março',
    'a contagem de amarelos, o número de reservas e a falta de árbitro de vídeo são suposição: o regulamento não foi lido',
  ],
};
const single = (key: string, from: Source[], more: Partial<KnockoutStage> = {}): KnockoutStage =>
  ({ key, kind: 'knockout', from, legs: 1, tie: ['penalties'], ...(key === 'terceiro' ? {} : { extraTime: true as const }), pairing: 'open', host: 'draw', neutral: true, ...more });
const winner = (stage: string): Source => ({ stage, take: 'winners' }), loser = (stage: string): Source => ({ stage, take: 'losers' });

export const AFRICA_CUP: Published = {
  name: 'Copa Africana de Nações', version: 2027, pools: { sedes: 3, eliminatorias: 21 },
  stages: [
    { key: 'grupos', kind: 'groups', from: [{ pool: 'sedes' }, { pool: 'eliminatorias' }], groups: 6, legs: 1, table: { ...TABLE, tiebreakers: ['head_to_head', 'goal_difference', 'goals_for'] }, neutral: true },
    single('oitavas', [{ stage: 'grupos', from: 1, to: 2 }, { stage: 'grupos', from: 3, to: 3, best: 4 }], { pairing: 'ranked', avoid: 'group' }),
    single('quartas', [winner('oitavas')]), single('semifinal', [winner('quartas')]),
    single('terceiro', [loser('semifinal')], { beside: true }), single('final', [winner('semifinal')]),
  ],
  conduct: { yellows: 2, clearBefore: ['quartas'], bench: 15, varFrom: 'grupos' },
  champion: winner('final'),
  sources: ['https://www.riotimesonline.com/afcon-2027-guide-kenya-uganda-tanzania/', ...SOURCES.slice(0, 1)],
  simplified: [
    'os estádios, a data do sorteio e as datas de cada fase não foram anunciados: só a abertura, em 19 de junho, e a final, em 17 de julho',
    'todos os jogos são em campo neutro, também os de Quênia, Uganda e Tanzânia',
    'cada rodada da fase de grupos é num dia só, e o sorteio não separa os potes pelo ranking da FIFA',
    'nas oitavas o melhor enfrenta o pior, sem repetir o grupo: na vida real a chave é fixa',
    'cartões, reservas e desempates são suposição: o regulamento não foi lido',
  ],
};
/** O dia de cada rodada de cada fase. */
export const AFRICA_DATES: Readonly<Record<string, Readonly<Record<string, readonly string[]>>>> = {
  [AFRICA_QUALIFIERS.name]: Object.fromEntries(AFRICA_GROUPS.map((g) => [g.key, ['2027-03-24', '2027-03-28']])),
  [AFRICA_CUP.name]: { grupos: ['2027-06-19', '2027-06-24', '2027-06-29'], oitavas: ['2027-07-04'], quartas: ['2027-07-09'], semifinal: ['2027-07-13'], terceiro: ['2027-07-16'], final: ['2027-07-17'] },
};
/** As 48 dos grupos, da mais forte à mais fraca pela tabela depois de quatro rodadas: a colocação, os pontos e o saldo. As sedes entram onde a campanha as põe. */
export const AFRICA_RANKING = 'MAR MLI SEN CMR RSA GNB CIV COD ANG BEN BFA EGY GUI MOZ ZIM GAM COM NGA ALG UGA TOG GAB RWA GHA LBY ZAM BOT TUN MWI EQG BDI ETH KEN CPV LBR NAM MTN TAN MAD NIG LES SDN CGO SLE ERI SOM CTA SSD'.split(' ');
