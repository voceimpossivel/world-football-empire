import type { GroupStage, KnockoutStage, Source } from './tournament.ts';
import type { Published } from './regulations.ts';

/**
 * Liga dos Campeões e Copa da Confederação da CAF, as duas da África: quatro grupos de quatro, em ida e volta, e mata-mata em dois jogos até a final.
 * O mundo pega as de 2026–27 na metade da fase de grupos: os placares e os jogos que faltam são os reais.
 */
const pairs = (text: string): [number, number][] => text.split(', ').map((x) => x.split(' ').map(Number) as [number, number]);
const games = (text: string): [number, number, number, number][] => text.split(', ').map((x) => x.split(' ').map(Number) as [number, number, number, number]);
const winners = (stage: string): Source => ({ stage, take: 'winners' });
const tie = (key: string, from: Source[], more: Pick<KnockoutStage, 'pairing' | 'avoid' | 'host'>): KnockoutStage => ({ key, kind: 'knockout', from, legs: 2, tie: ['away_goals', 'penalties'], ...more });
const make = (name: string, version: number, more: Partial<GroupStage>, sources: string[], gaps: string[]): Published => ({
  name, version, pools: { grupos: 16 },
  stages: [
    { key: 'grupos', kind: 'groups', from: [{ pool: 'grupos' }], groups: 4, legs: 2, table: { pointsWin: 3, pointsDraw: 1, tiebreakers: ['head_to_head', 'goal_difference', 'goals_for', 'away_goals'] }, ...more },
    // O primeiro de um grupo contra o segundo de outro, com a volta na casa do primeiro.
    tie('quartas', [{ stage: 'grupos', from: 1, to: 2 }], { pairing: 'seeded', avoid: 'group', host: 'merit' }),
    tie('semifinal', [winners('quartas')], { pairing: 'open', host: 'draw' }), tie('final', [winners('semifinal')], { pairing: 'open', host: 'draw' }),
  ],
  champion: winners('final'), conduct: { yellows: 3, clearBefore: ['quartas'], bench: 9, varFrom: 'quartas' }, registration: { until: { stage: 'quartas' }, maxClubs: 2 },
  sources: [...sources, 'https://flashscore.com/news/caf-scraps-cup-tied-rule-for-champions-league-and-confederation-cup/dvhAfivA/'],
  simplified: [
    'nos confrontos empatados também em gols fora, a disputa de pênaltis é sorteada: o motor só conhece a soma dos gols',
    'o desempate do confronto direto é feito uma vez, sem refazer a conta para quem sobra empatado, e os cartões não desempatam',
    'três amarelos tiram de um jogo sempre: na vida real, da segunda vez em diante são dois jogos', 'a fase em que o árbitro de vídeo começa não foi conferida em fonte',
    'quem recebe a volta da final é sorteado: a regra da CAF para isso não foi achada', 'todos os jogos de uma rodada são no mesmo dia', 'não há fases preliminares: entram direto os 16 dos grupos', ...gaps,
  ],
});
const CHAMPIONS = 'Liga dos Campeões da CAF', CHAMPIONS_SOURCES = ['https://www.cafonline.com/media/5lcnnvja/caf-cl-regulations.pdf', 'https://en.wikipedia.org/wiki/2026%E2%80%9327_CAF_Champions_League'];
const UNDATED = 'o regulamento publicado pela CAF não diz de que temporada é; a única regra de 2026/27 achada à parte é a que libera quem já jogou por outro clube', POTS = 'os potes seguem a reputação do clube no jogo, e não o ranking da CAF';
/** Os inscritos grupo a grupo, na ordem da tabela depois da terceira rodada. */
export const CAF_2027 = make(CHAMPIONS, 2027, {
  legs: 1, played: games('1 2 4 3, 1 3 3 0, 4 1 1 3, 2 4 0 0, 3 2 1 2, 3 4 1 0, 5 7 1 0, 5 8 3 1, 6 5 0 1, 7 6 0 1, 7 8 1 0, 8 6 0 1, 9 11 1 0, 9 12 4 1, 10 9 0 0, 11 10 2 2, 12 10 0 1, 12 11 0 0, 13 14 2 0, 13 15 1 1, 14 15 2 2, 14 16 4 0, 16 13 0 3, 15 16 0 0'),
  fixtures: [pairs('2 1, 4 3, 6 7, 8 5, 11 9, 10 12, 15 13, 16 14'), pairs('3 1, 4 2, 7 5, 6 8, 12 9, 10 11, 14 13, 16 15'), pairs('1 4, 2 3, 5 6, 8 7, 9 10, 11 12, 13 16, 15 14')],
}, CHAMPIONS_SOURCES, [UNDATED]);
export const CAF_CHAMPIONS = make(CHAMPIONS, 2028, { avoid: 'country' }, CHAMPIONS_SOURCES, [UNDATED, POTS]);

const CONFEDERATION = 'Copa da Confederação da CAF', CONFEDERATION_SOURCES = ['https://en.wikipedia.org/wiki/2026%E2%80%9327_CAF_Confederation_Cup'];
const BORROWED = 'o regulamento próprio desta copa não foi lido: cartões, banco, inscrição, árbitro de vídeo e final em dois jogos são os da Liga dos Campeões da CAF';
/** A segunda da África. Os inscritos também grupo a grupo, na ordem da tabela depois da terceira rodada. */
export const CAF_CUP_2027 = make(CONFEDERATION, 2027, {
  legs: 1, played: games('1 2 4 0, 1 3 3 1, 2 3 2 1, 2 4 1 0, 3 4 0 0, 4 1 0 2, 5 6 2 0, 6 7 1 0, 6 8 3 1, 7 5 1 2, 8 5 0 5, 8 7 0 1, 9 11 4 0, 9 12 2 0, 10 9 4 0, 11 10 1 1, 11 12 1 0, 12 10 2 0, 13 15 1 0, 14 13 2 2, 14 16 1 0, 15 14 2 3, 16 13 1 4, 16 15 1 3'),
  fixtures: [pairs('3 1, 4 2, 5 8, 7 6, 10 11, 12 9, 13 14, 15 16'), pairs('2 1, 4 3, 5 7, 8 6, 10 12, 11 9, 15 13, 16 14'), pairs('1 4, 3 2, 6 5, 7 8, 9 10, 12 11, 13 16, 14 15')],
}, CONFEDERATION_SOURCES, [BORROWED]);
export const CAF_CUP = make(CONFEDERATION, 2028, { avoid: 'country' }, CONFEDERATION_SOURCES, [BORROWED, POTS]);
