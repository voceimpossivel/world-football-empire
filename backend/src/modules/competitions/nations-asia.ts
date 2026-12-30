import type { GroupStage, KnockoutStage, Source } from './tournament.ts';
import type { Published } from './regulations.ts';

/** Copa da Ásia de 2027, na Arábia Saudita: adiada para 23 de dezembro de 2027 a 21 de janeiro de 2028. */
interface Group { key: string; teams: string; /** Data e jogos de cada rodada, pelo número no grupo. */ days: string }
export const ASIA_GROUPS: readonly Group[] = [
  { key: 'grupo_a', teams: 'KSA KUW OMA PLE', days: '12-23 14 / 12-24 23 / 12-28 31 42 / 01-02 34 12' },
  { key: 'grupo_b', teams: 'UZB BHR PRK JOR', days: '12-24 23 14 / 12-28 31 / 12-29 42 / 01-02 34 12' },
  { key: 'grupo_c', teams: 'IRN SYR KGZ CHN', days: '12-25 23 14 / 12-29 31 / 12-30 42 / 01-03 12 34' },
  { key: 'grupo_d', teams: 'AUS TJK IRQ SGP', days: '12-25 14 / 12-26 23 / 12-30 31 42 / 01-04 12 34' },
  { key: 'grupo_e', teams: 'KOR UAE VIE YEM', days: '12-26 14 / 12-27 23 / 12-31 42 31 / 01-05 12 34' },
  { key: 'grupo_f', teams: 'JPN QAT THA IDN', days: '12-27 23 14 / 01-01 31 42 / 01-05 12 34' },
];
const parse = (g: Group): { day: string; games: (readonly [number, number])[] }[] => g.days.split(' / ').map((x) => {
  const [day, ...games] = x.split(' ') as [string, ...string[]];
  return { day: `${day.startsWith('12') ? 2027 : 2028}-${day}`, games: games.map((p) => [Number(p[0]), Number(p[1])] as const) };
});
const keys = ASIA_GROUPS.map((g) => g.key);
const single = (key: string, from: Source[], more: Partial<KnockoutStage> = {}): KnockoutStage =>
  ({ key, kind: 'knockout', from, legs: 1, tie: ['penalties'], extraTime: true, pairing: 'bracket', host: 'first', neutral: true, ...more });
const winner = (stage: string): Source => ({ stage, take: 'winners' });

export const ASIA_CUP: Published = {
  name: 'Copa da Ásia', version: 2027, pools: Object.fromEntries(keys.map((k) => [k, 4])),
  stages: [
    ...ASIA_GROUPS.map((g): GroupStage => ({
      key: g.key, kind: 'groups', from: [{ pool: g.key }], groups: 1, legs: 1, beside: true, neutral: true,
      table: { pointsWin: 3, pointsDraw: 1, tiebreakers: ['head_to_head', 'goal_difference', 'goals_for'] }, fixtures: parse(g).map((r) => r.games),
    })),
    single('oitavas', [...keys.map((k): Source => ({ stage: k, from: 1, to: 2 })), { stages: keys, place: 3, best: 4 }], {
      pairing: 'published',
      // Na ordem da chave: cada dois vizinhos se encontram nas quartas.
      slots: {
        pairs: [['2A', '2C'], ['1D', '3'], ['1B', '3'], ['1F', '2E'], ['1C', '3'], ['1E', '2D'], ['1A', '3'], ['2B', '2F']],
        // Os quatro grupos de onde saíram os terceiros, e quem enfrenta 1D, 1B, 1C e 1A, nesta ordem.
        thirds: {
          ABCD: 'BDAC', ABCE: 'EABC', ABCF: 'FABC', ABDE: 'EABD', ABDF: 'FABD', ABEF: 'FABE', ACDE: 'EDAC', ACDF: 'FDAC',
          ACEF: 'EAFC', ADEF: 'EAFD', BCDE: 'EDBC', BCDF: 'FDBC', BCEF: 'FCBE', BDEF: 'FDBE', CDEF: 'EDFC',
        },
      },
    }),
    single('quartas', [winner('oitavas')]), single('semifinal', [winner('quartas')]), single('final', [winner('semifinal')]),
  ],
  conduct: { yellows: 2, clearBefore: ['semifinal'], bench: 15, varFrom: 'grupo_a' },
  champion: winner('final'),
  sources: ['https://en.wikipedia.org/wiki/2027_AFC_Asian_Cup', 'https://cupbracket.com/en/asiancup/schedule', 'https://saudigazette.com.sa/article/665950/saudi-arabia/afc-asian-cup-saudi-arabia-2027-rescheduled-to-december-2027january-2028'],
  simplified: [
    'a tabela com as datas novas ainda não saiu: os jogos seguem a de antes do adiamento, com todos os dias mudados igualmente',
    'cada fase do mata-mata é num dia só', 'os jogos da Arábia Saudita também são em campo neutro',
    'sem disputa de terceiro lugar; prorrogação e pênaltis em todo o mata-mata', 'desempates, cartões, reservas e a fase em que o árbitro de vídeo começa são suposição: o regulamento não foi lido',
  ],
};
export const ASIA_DATES: Readonly<Record<string, Readonly<Record<string, readonly string[]>>>> = {
  [ASIA_CUP.name]: { ...Object.fromEntries(ASIA_GROUPS.map((g) => [g.key, parse(g).map((r) => r.day)])), oitavas: ['2028-01-08'], quartas: ['2028-01-13'], semifinal: ['2028-01-17'], final: ['2028-01-21'] },
};
/** As 46 da Ásia, da mais forte à mais fraca, pelo ranking da FIFA de dezembro de 2026: https://www.fussball-wm.eu/en/world-ranking/asia */
export const ASIA_RANKING = 'JPN IRN AUS KOR KSA UZB QAT IRQ UAE JOR OMA SYR THA PLE CHN BHR VIE TJK KGZ LBN IDN PRK MAS KUW PHI IND TKM YEM SGP HKG MYA AFG MDV CAM TPE NEP BAN SRI LAO MNG BHU MAC BRU PAK TLS GUM'.split(' ');
