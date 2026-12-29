import type { Conduct, Regulation, Source } from './tournament.ts';
import type { TableRule } from './standings.ts';
import { SOUTH_AMERICA } from './south-america.ts';
import { STATES } from './states.ts';

export { SOUTH_AMERICA, STATES };

/** Regulamento de um campeonato real, com a origem de cada regra e o que o jogo ainda simplifica. */
export interface Published extends Regulation {
  /** De onde vieram as regras, conferidas em 29/12/2026. */
  sources: readonly string[];
  /** Diferenças conhecidas entre o jogo e o regulamento. Nada pode ficar de fora em silêncio. */
  simplified: readonly string[];
}
const NO_CARDS = 'cartões não entram no desempate: depois do confronto direto vem o sorteio';
const PENALTIES = 'a disputa de pênaltis é sorteada, sem usar os atletas, até o motor jogar a dele';
const BRAZIL: TableRule = { pointsWin: 3, pointsDraw: 1, tiebreakers: ['wins', 'goal_difference', 'goals_for', 'head_to_head_pair'] };
// Três amarelos em qualquer competição do Brasil (Regulamento Geral da CBF). O banco de 12 está confirmado na Série A.
const CBF: Conduct = { yellows: 3, bench: 12 };
const CBF_GAPS = ['banco de 12 e contagem única de amarelos seguem a Série A e o regulamento geral: não foi achada regra própria', 'o limite de estrangeiros de 2027 só foi confirmado na Série A'];
const RGC = 'https://futeboldealagoas.net/assets/uploads/RGC_CBF_2024.pdf';
const at = (stage: string, from: number, to = from, best?: number): Source => ({ stage, from, to, ...(best === undefined ? {} : { best }) });
const winners = (stage: string): Source => ({ stage, take: 'winners' });
const two = { kind: 'knockout', legs: 2, tie: ['penalties'] } as const, one = { kind: 'knockout', legs: 1, tie: ['penalties'] } as const;

export const COPA_DO_BRASIL: Published = {
  name: 'Copa do Brasil', version: 2027, pools: { serie_a: 20, fase3: 8, fase2: 60, fase1: 40 },
  stages: [
    { key: 'fase1', from: [{ pool: 'fase1' }], ...one, pairing: 'open', avoid: 'region', host: 'draw' },
    { key: 'fase2', from: [{ pool: 'fase2' }, winners('fase1')], ...one, pairing: 'open', avoid: 'region', host: 'draw' },
    { key: 'fase3', from: [{ pool: 'fase3' }, winners('fase2')], ...one, pairing: 'open', avoid: 'region', apart: 'fase3', host: { pool: 'fase3' } },
    { key: 'fase4', from: [winners('fase3')], ...one, pairing: 'open', avoid: 'region', host: 'draw' },
    { key: 'fase5', from: [{ pool: 'serie_a' }, winners('fase4')], ...two, pairing: 'seeded', host: 'draw' },
    { key: 'oitavas', from: [winners('fase5')], ...two, pairing: 'open', host: 'draw' },
    { key: 'quartas', from: [winners('oitavas')], ...two, pairing: 'open', host: 'draw' },
    { key: 'semifinal', from: [winners('quartas')], ...two, pairing: 'open', host: 'draw' },
    { key: 'final', from: [winners('semifinal')], ...one, pairing: 'open', host: 'draw' },
  ],
  conduct: { ...CBF, clearBefore: ['fase5', 'semifinal'] },
  champion: winners('final'),
  sources: [RGC, 'https://stcbfsiteprdimgbrs.blob.core.windows.net/img-site/cdn/REC_Copa_do_Brasil_2027_2b7fe1f8f7.pdf', 'https://cartolanews.com.br/copa-do-brasil-2027-classificados/', 'https://bahia.ba/esporte/cbf-muda-regulamento-da-copa-do-brasil-veja-o-que-muda/'],
  simplified: ['o limite de estrangeiros de 2027 só foi confirmado na Série A', 'a regionalização de até 800 km não é aplicada; só a proibição de confronto entre clubes do mesmo estado', 'na 2ª fase, clubes da Série B ainda podem se enfrentar', 'a proibição de clubes do mesmo estado também é aplicada na 4ª fase', 'a final tem mandante sorteado; no regulamento a CBF escolhe o local', PENALTIES],
};
export const SUPERCOPA: Published = {
  name: 'Supercopa Rei', version: 2027, pools: { campeoes: 2 }, stages: [{ key: 'final', from: [{ pool: 'campeoes' }], ...one, pairing: 'open', host: 'draw' }], conduct: CBF, champion: winners('final'),
  sources: [RGC, 'https://www.gazetaesportiva.com/campeonatos/brasileiro-serie-a/calendario-futebol-brasileiro-2027-cbf-datas-mudancas/'], simplified: [...CBF_GAPS, 'mandante sorteado, e não campo neutro', PENALTIES],
};
export const SERIE_A: Published = {
  name: 'Série A', version: 2027, pools: { clubes: 20 }, stages: [{ key: 'liga', kind: 'groups', from: [{ pool: 'clubes' }], groups: 1, legs: 2, table: BRAZIL }],
  conduct: { ...CBF, foreigners: 8 },
  champion: at('liga', 1), awards: { libertadores_grupos: [at('liga', 1, 4)], libertadores_previa: [at('liga', 5)], relegated: [at('liga', 17, 20)] },
  sources: [RGC, 'https://stcbfsiteprdimgbrs.blob.core.windows.net/img-site/cdn/REC_Brasileiro_Serie_A_2027_bf53ea2cb5.pdf'],
  simplified: [NO_CARDS, 'as vagas da Copa do Brasil e da Sul-Americana, que dependem de quem já se classificou, são decididas fora do torneio'],
};
export const SERIE_B: Published = {
  name: 'Série B', version: 2027, pools: { clubes: 20 },
  stages: [
    { key: 'liga', kind: 'groups', from: [{ pool: 'clubes' }], groups: 1, legs: 2, table: BRAZIL },
    // 3º contra 6º e 4º contra 5º; a melhor campanha joga a volta em casa e passa no empate. Não há pênaltis.
    { key: 'playoff', kind: 'knockout', from: [at('liga', 3, 6)], legs: 2, tie: ['merit'], pairing: 'ranked', host: 'merit' },
  ],
  conduct: CBF,
  champion: at('liga', 1), awards: { promoted: [at('liga', 1, 2), winners('playoff')], relegated: [at('liga', 17, 20)] },
  sources: [RGC, 'https://www.itatiaia.com.br/esportes/futebol/futebol-nacional/brasileirao-serie-b/ida-e-volta-penaltis-o-regulamento-dos-playoffs-de-acesso-da-serie-b/'], simplified: [...CBF_GAPS, NO_CARDS],
};
export const SERIE_C: Published = {
  name: 'Série C', version: 2027, pools: { clubes: 24 },
  stages: [
    { key: 'liga', kind: 'groups', from: [{ pool: 'clubes' }], groups: 1, legs: 1, table: BRAZIL },
    { key: 'quadrangular', kind: 'groups', from: [at('liga', 1, 8)], groups: 2, legs: 2, table: BRAZIL },
    { key: 'final', from: [at('quadrangular', 1)], ...two, pairing: 'ranked', host: 'merit' },
  ],
  conduct: CBF,
  champion: winners('final'), awards: { promoted: [at('quadrangular', 1, 2)], relegated: [at('liga', 23, 24)] },
  sources: [RGC, 'https://dol.com.br/esporte/esporte-brasil/965274/serie-c-de-2027-tera-mais-clubes-e-jogos-veja-todos-os-detalhes'],
  simplified: [...CBF_GAPS, 'a divisão dos dois quadrangulares é sorteada por potes', NO_CARDS, PENALTIES],
};

/** Com seis vindos da Série D e só dois rebaixados em 2027, a Série C passa a 28 clubes. */
export const SERIE_C_28: Published = {
  ...SERIE_C, version: 2028, pools: { clubes: 28 }, awards: { promoted: [at('quadrangular', 1, 2)], relegated: [at('liga', 23, 28)] },
  simplified: [...SERIE_C.simplified, 'o regulamento de 2028 ainda não foi publicado: o formato de 2027 é mantido com 28 clubes, e caem seis, tantos quantos sobem da Série D'],
};

const CONMEBOL: TableRule = { pointsWin: 3, pointsDraw: 1, tiebreakers: ['head_to_head', 'goal_difference', 'goals_for'] };
// Desde 2027 a contagem zera antes da semifinal; o terceiro amarelo nas quartas ainda tira da semifinal.
const CONMEBOL_CARDS: Conduct = { yellows: 3, clearBefore: ['semifinal'], bench: 12 };
const CONMEBOL_GAP = 'a contagem de amarelos passa das fases prévias para os grupos, e o banco é de 12: não foi achada regra confirmada para nenhum dos dois';
const FINAL90 = 'a final vai direto aos pênaltis: o motor ainda não joga prorrogação';
export const LIBERTADORES: Published = {
  name: 'Copa Libertadores', version: 2027, pools: { grupos: 28, fase2: 13, fase1: 6 },
  stages: [
    { key: 'fase1', from: [{ pool: 'fase1' }], ...two, pairing: 'seeded', host: 'merit' },
    { key: 'fase2', from: [{ pool: 'fase2' }, winners('fase1')], ...two, pairing: 'seeded', avoid: 'country', host: 'merit' },
    { key: 'fase3', from: [winners('fase2')], ...two, pairing: 'bracket', host: 'merit' },
    { key: 'grupos', kind: 'groups', from: [{ pool: 'grupos' }, winners('fase3')], groups: 8, legs: 2, table: CONMEBOL, avoid: 'country' },
    { key: 'oitavas', from: [at('grupos', 1, 2)], ...two, pairing: 'seeded', avoid: 'group', host: 'merit' },
    { key: 'quartas', from: [winners('oitavas')], ...two, pairing: 'bracket', host: 'merit' },
    { key: 'semifinal', from: [winners('quartas')], ...two, pairing: 'bracket', host: 'merit' },
    { key: 'final', from: [winners('semifinal')], ...one, pairing: 'bracket', host: 'merit' },
  ],
  conduct: CONMEBOL_CARDS,
  champion: winners('final'), awards: { sudamericana_grupos: [{ stage: 'fase3', take: 'losers' }], sudamericana_playoff: [at('grupos', 3)] },
  sources: ['https://en.wikipedia.org/wiki/2027_Copa_Libertadores', 'https://en.wikipedia.org/wiki/2026_Copa_Libertadores', 'http://www.eldestapeweb.com/centroatras/futbol/16-cambios-conmebol-reglamento-copa-libertadores-2027-20261217144718'],
  simplified: [CONMEBOL_GAP, FINAL90, 'quem vem da fase 3 também evita rival do mesmo país nos grupos, quando dá; no regulamento pode cair com ele', PENALTIES],
};
export const SUDAMERICANA: Published = {
  name: 'Copa Sul-Americana', version: 2027, pools: { grupos: 12, libertadores_fase3: 4, fase1: 32, libertadores_terceiros: 8 },
  stages: [
    { key: 'fase1', from: [{ pool: 'fase1' }], ...two, pairing: 'national', host: 'merit' },
    { key: 'grupos', kind: 'groups', from: [{ pool: 'grupos' }, { pool: 'libertadores_fase3' }, winners('fase1')], groups: 8, legs: 2, table: CONMEBOL, avoid: 'country' },
    { key: 'playoff', from: [at('grupos', 2), { pool: 'libertadores_terceiros' }], ...two, pairing: 'seeded', host: 'merit' },
    { key: 'oitavas', from: [at('grupos', 1), winners('playoff')], ...two, pairing: 'seeded', host: 'merit' },
    { key: 'quartas', from: [winners('oitavas')], ...two, pairing: 'bracket', host: 'merit' },
    { key: 'semifinal', from: [winners('quartas')], ...two, pairing: 'bracket', host: 'merit' },
    { key: 'final', from: [winners('semifinal')], ...one, pairing: 'bracket', host: 'merit' },
  ],
  conduct: CONMEBOL_CARDS,
  champion: winners('final'),
  sources: ['https://canalshowsport.com.ar/como-se-jugara-la-copa-sudamericana-2027-el-nuevo-formato-y-las-claves-del-torneo/'], simplified: [CONMEBOL_GAP, FINAL90, 'os potes seguem o caminho de entrada, e não o ranking da Conmebol', PENALTIES],
};

/** Estados do Norte ao Sul, para formar grupos regionais. É uma vizinhança aproximada, não distância. */
const NORTH_TO_SOUTH = ['RR', 'AP', 'AM', 'AC', 'RO', 'PA', 'TO', 'MA', 'PI', 'CE', 'RN', 'PB', 'PE', 'AL', 'SE', 'BA', 'MT', 'MS', 'GO', 'DF', 'MG', 'ES', 'RJ', 'SP', 'PR', 'SC', 'RS'];
export const SERIE_D: Published = {
  name: 'Série D', version: 2027, pools: { clubes: 96 },
  stages: [
    { key: 'grupos', kind: 'groups', from: [{ pool: 'clubes' }], groups: 16, legs: 2, table: BRAZIL, near: NORTH_TO_SOUTH },
    { key: 'fase2', from: [at('grupos', 1, 4)], ...two, pairing: 'seeded', avoid: 'group', host: 'merit' },
    { key: 'fase3', from: [winners('fase2')], ...two, pairing: 'bracket', host: 'merit' },
    { key: 'oitavas', from: [winners('fase3')], ...two, pairing: 'bracket', host: 'merit' },
    { key: 'quartas', from: [winners('oitavas')], ...two, pairing: 'ranked', host: 'merit' },
    // Quem perde nas quartas ainda disputa duas vagas. Sem pênaltis: no empate sobe a melhor campanha.
    { key: 'acesso', kind: 'knockout', from: [{ stage: 'quartas', take: 'losers' }], legs: 2, tie: ['merit'], pairing: 'ranked', host: 'merit' },
    { key: 'semifinal', from: [winners('quartas')], ...two, pairing: 'ranked', host: 'merit' },
    { key: 'final', from: [winners('semifinal')], ...two, pairing: 'ranked', host: 'merit' },
  ],
  conduct: CBF,
  champion: winners('final'), awards: { promoted: [winners('quartas'), winners('acesso')] },
  sources: [RGC, 'https://www.tnh1.com.br/noticia/nid/serie-d-tudo-o-que-voce-precisa-saber-sobre-as-quartas-de-final-e-os-playoffs/'],
  simplified: [...CBF_GAPS, 'quartas, acesso e desempates seguem o regulamento de 2026: o de 2027 não foi encontrado', 'a campanha é a da fase de grupos, e não a soma de todas as fases', 'os confrontos da 2ª fase são sorteados, e não fixos entre grupos vizinhos',
    'os grupos seguem uma ordem de estados do Norte ao Sul, e não a distância', NO_CARDS, PENALTIES],
};

const FIFA_ORDER = 'fair play não entra no desempate, e no lugar do ranking da FIFA há sorteio';
const WORLD48 = (entry: string) => [
  { key: 'grupos', kind: 'groups', from: [{ pool: entry }], groups: 12, legs: 1, table: CONMEBOL, avoid: 'region', most: { UEFA: 2 } },
  { key: 'fase32', from: [at('grupos', 1, 2), at('grupos', 3, 3, 8)], ...one, pairing: 'seeded', avoid: 'group', host: 'merit' },
  { key: 'oitavas', from: [winners('fase32')], ...one, pairing: 'bracket', host: 'merit' },
  { key: 'quartas', from: [winners('oitavas')], ...one, pairing: 'bracket', host: 'merit' },
  { key: 'semifinal', from: [winners('quartas')], ...one, pairing: 'bracket', host: 'merit' },
] as const;
const WORLD48_GAPS = ['o banco de 15 não foi confirmado em fonte', 'os confrontos da fase de 32 são sorteados entre melhores e piores campanhas, e não pela tabela fixa da FIFA', 'o mata-mata vai direto aos pênaltis: o motor ainda não joga prorrogação', 'mandante só no papel: o campo deveria ser neutro', FIFA_ORDER, PENALTIES];
/** A edição de 2030 ainda pode mudar; este é o formato disputado em 2026. */
export const WORLD_CUP: Published = {
  name: 'Copa do Mundo', version: 2026, pools: { selecoes: 48 },
  stages: [...WORLD48('selecoes'), { key: 'terceiro', from: [{ stage: 'semifinal', take: 'losers' }], ...one, pairing: 'open', host: 'merit' }, { key: 'final', from: [winners('semifinal')], ...one, pairing: 'bracket', host: 'merit' }],
  conduct: { yellows: 2, clearBefore: ['fase32', 'semifinal'], bench: 15 },
  champion: winners('final'), sources: ['https://www.mlssoccer.com/news/2026-fifa-world-cup-tiebreakers-how-can-teams-advance', 'https://www.mlssoccer.com/news/2026-fifa-world-cup-yellow-card-and-suspension-rules'], simplified: WORLD48_GAPS,
};
export const REGULATIONS: readonly Published[] = [SERIE_A, SERIE_B, SERIE_C, SERIE_C_28, SERIE_D, COPA_DO_BRASIL, SUPERCOPA, LIBERTADORES, SUDAMERICANA, WORLD_CUP, ...STATES, ...SOUTH_AMERICA.flatMap((x) => [x.league, ...x.cups])];
