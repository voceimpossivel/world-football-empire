import type { KnockoutStage, Source } from './tournament.ts';
import type { Published } from './regulations.ts';

/** Seleções da América do Norte e Central em 2027: a fase final da Liga das Nações, a repescagem de março e a Copa Ouro. */
const GOLD = 'https://www.concacaf.com/news/concacaf-sets-stage-for-2027-gold-cup-with-exciting-new-format-and-dates', GUESSED = 'cartões, reservas e desempates são suposição: o regulamento não foi lido';
const winner = (stage: string): Source => ({ stage, take: 'winners' }), loser = (stage: string): Source => ({ stage, take: 'losers' });
const single = (key: string, from: Source[], more: Partial<KnockoutStage> = {}): KnockoutStage =>
  ({ key, kind: 'knockout', from, legs: 1, tie: ['penalties'], ...(key === 'terceiro' ? {} : { extraTime: true as const }), pairing: 'open', host: 'draw', neutral: true, ...more });

export const CONCACAF_FINALS: Published = {
  name: 'Liga das Nações da Concacaf', version: 2027, pools: { semifinal: 4 },
  stages: [
    single('semifinal', [{ pool: 'semifinal' }], { pairing: 'bracket', host: 'first' }), single('terceiro', [loser('semifinal')], { beside: true }), single('final', [winner('semifinal')]),
  ],
  conduct: { yellows: 2, bench: 12, varFrom: 'semifinal' },
  champion: winner('final'),
  sources: ['https://www.sofistadium.com/news/detail/2027-concacaf-nations-league-semifinal-matchups-and-schedule-confirmed-at-sofi-stadium', 'https://en.wikipedia.org/wiki/2026%E2%80%9327_CONCACAF_Nations_League'],
  simplified: ['os quatro jogos são em campo neutro: na vida real são em Los Angeles', 'a prorrogação só fora da disputa do terceiro lugar é suposição', GUESSED],
};
export const GOLD_PRELIMS: Published = {
  name: 'Repescagem da Copa Ouro', version: 2027, pools: { repescagem: 14 },
  stages: [{ key: 'repescagem', kind: 'knockout', from: [{ pool: 'repescagem' }], legs: 2, tie: ['penalties'], extraTime: true, pairing: 'bracket', host: 'first' }],
  conduct: { yellows: 2, bench: 12 },
  champion: null, awards: { copa_ouro: [winner('repescagem')] },
  sources: ['https://www.concacaf.com/news/2027-concacaf-gold-cup-prelims-matchups-confirmed', 'https://www.concacaf.com/news/2027-concacaf-gold-cup-qualification-pathway-confirmed'],
  simplified: ['os dias dos jogos não foram anunciados: só o mês de março', 'prorrogação e pênaltis depois do placar somado são suposição', GUESSED],
};
export const GOLD_CUP: Published = {
  name: 'Copa Ouro da Concacaf', version: 2027, pools: { semifinalistas: 4, repescagem: 7, convidada: 1, liga_b: 4 },
  stages: [
    // Oito por grupo e só quatro jogos cada um, contra adversários diferentes.
    { key: 'grupos', kind: 'groups', from: [{ pool: 'semifinalistas' }, { pool: 'repescagem' }, { pool: 'convidada' }, { pool: 'liga_b' }], groups: 2, legs: 1, rounds: [1, 4], neutral: true, table: { pointsWin: 3, pointsDraw: 1, tiebreakers: ['goal_difference', 'goals_for'] } },
    single('quartas', [{ stage: 'grupos', from: 1, to: 4 }], { pairing: 'ranked', avoid: 'group' }), single('semifinal', [winner('quartas')]), single('final', [winner('semifinal')]),
  ],
  conduct: { yellows: 2, clearBefore: ['semifinal'], bench: 15, varFrom: 'grupos' },
  champion: winner('final'),
  sources: [GOLD, 'https://www.concacaf.com/news/2027-concacaf-gold-cup-first-qualified-nations'],
  simplified: [
    'quem enfrenta quem na fase de grupos sai de um rodízio: a matriz oficial de jogos não foi lida', 'cada rodada da fase de grupos é num dia só', 'todos os jogos são em campo neutro',
    'nas quartas o melhor enfrenta o pior, de preferência de outro grupo: a chave oficial não foi lida', 'a ordem dos potes é a do caminho de entrada, e não a do ranking', GUESSED,
  ],
};
/** Quem começa em cada caminho. Na repescagem, de dois em dois, com quem decide em casa primeiro; na semifinal, também de dois em dois. */
export const CONCACAF_ENTRIES = {
  semifinal: ['USA', 'MEX', 'CAN', 'PAN'], repescagem: ['JAM', 'ARU', 'CRC', 'PUR', 'HAI', 'NCA', 'HON', 'GUF', 'GUA', 'DOM', 'CUW', 'SLV', 'SUR', 'TRI'],
  semifinalistas: ['MEX', 'USA', 'PAN', 'CAN'], convidada: ['KSA'], liga_b: ['CUB', 'GUY', 'LCA', 'VIN'],
} as const;
export const CONCACAF_DATES: Readonly<Record<string, Readonly<Record<string, readonly string[]>>>> = {
  [CONCACAF_FINALS.name]: { semifinal: ['2027-03-25'], terceiro: ['2027-03-28'], final: ['2027-03-28'] },
  [GOLD_PRELIMS.name]: { repescagem: ['2027-03-26', '2027-03-30'] },
  [GOLD_CUP.name]: { grupos: ['2027-06-17', '2027-06-21', '2027-06-25', '2027-06-30'], quartas: ['2027-07-04'], semifinal: ['2027-07-07'], final: ['2027-07-11'] },
};
/** As 35 da Concacaf na FIFA, da mais forte à mais fraca, pelo ranking de dezembro de 2026: https://www.fussball-wm.eu/en/world-ranking */
export const CONCACAF_RANKING = 'MEX USA CAN PAN CRC JAM HON CUW HAI GUA SLV TRI SUR NCA DOM GUY SKN PUR CUB LCA ATG VIN GRN BER BRB MSR BLZ ARU DMA CAY TCA VIR BAH VGB AIA'.split(' ');
