import type { KnockoutStage, Source } from './tournament.ts';
import type { Published } from './regulations.ts';

/**
 * Copa dos Campeões da Concacaf: 22 clubes na primeira fase e cinco que entram nas oitavas, em mata-mata até a final.
 * A ordem dos inscritos é a do sorteio: dois a dois, quem decide em casa e o adversário; depois, os cinco das oitavas no lugar deles na chave.
 */
const winners = (stage: string): Source => ({ stage, take: 'winners' });
const tie = (key: string, from: Source[], more: Pick<KnockoutStage, 'pairing' | 'host' | 'seats'>): KnockoutStage => ({ key, kind: 'knockout', from, legs: 2, tie: ['away_goals', 'penalties'], ...more });
export const CONCACAF_CHAMPIONS: Published = {
  name: 'Copa dos Campeões da Concacaf', version: 2027, pools: { fase1: 22, oitavas: 5 },
  stages: [
    tie('fase1', [{ pool: 'fase1' }], { pairing: 'bracket', host: 'first' }),
    // A chave sorteada para 2027. Do 1 ao 11, o vencedor de cada confronto da primeira fase; do 12 ao 16, quem entra aqui. O primeiro de cada par decide em casa.
    tie('oitavas', [winners('fase1'), { pool: 'oitavas' }], { pairing: 'numbered', host: 'first', seats: [[12, 1], [13, 2], [3, 4], [14, 5], [15, 6], [7, 8], [9, 10], [16, 11]] }),
    tie('quartas', [winners('oitavas')], { pairing: 'bracket', host: { record: ['oitavas'] } }), tie('semifinal', [winners('quartas')], { pairing: 'bracket', host: { record: ['oitavas', 'quartas'] } }),
    { key: 'final', kind: 'knockout', from: [winners('semifinal')], legs: 1, tie: ['penalties'], extraTime: true, pairing: 'bracket', host: { record: ['oitavas', 'quartas', 'semifinal'] } },
  ],
  champion: winners('final'), conduct: { yellows: 2, clearBefore: ['oitavas', 'semifinal'], bench: 12, varFrom: 'oitavas' }, registration: { maxClubs: 1 },
  sources: ['https://www.concacaf.com/media/mouphckx/26-ccc-regs-spa.pdf', 'https://extratimetalk.com/2027-concacaf-champions-cup-draw/'],
  simplified: [
    'as regras são as do regulamento de 2026: o de 2027 não foi achado', 'a fase em que o árbitro de vídeo começa não foi conferida em fonte',
    'nos confrontos de ida e volta empatados também em gols fora, vai direto a uma disputa de pênaltis sorteada, sem a prorrogação: o motor só conhece a soma dos gols',
    'no desempate da campanha, depois das vitórias fora, a Concacaf ainda compara os cartões e o ranking de clubes: aqui vale a ordem do sorteio',
    'todos os jogos de uma fase são no mesmo dia, e não em duas ou três semanas', 'a lista de 35 atletas e o prazo dela não são aplicados',
    'o confronto entre os vencedores das duas últimas chaves das quartas foi deduzido: as fontes citam os outros três',
  ],
};
/** Lugares da primeira fase em que ficam os três mais fortes: se passam, decidem em casa também nas oitavas. */
export const CONCACAF_HEADS: readonly number[] = [3, 7, 9];
