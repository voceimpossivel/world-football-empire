import type { Conduct, Source, Stage } from './tournament.ts';
import type { TableRule } from './standings.ts';
import type { Published } from './regulations.ts';

/** Regulamentos dos campeonatos estaduais de 2027. O nome é o do catálogo de clubes. */
const TABLE: TableRule = { pointsWin: 3, pointsDraw: 1, tiebreakers: ['wins', 'goal_difference', 'goals_for'] };
const PAIR: TableRule = { ...TABLE, tiebreakers: [...TABLE.tiebreakers, 'head_to_head_pair'] };
const CONDUCT: Conduct = { yellows: 3, bench: 12 };
const GAPS = ['três amarelos e banco de 12 seguem o regulamento geral da CBF: a regra própria do estado não foi conferida', 'cartões não entram no desempate da classificação', 'a disputa de pênaltis é sorteada, sem usar os atletas, até o motor jogar a dele'];
const BRACKET = 'os cruzamentos do mata-mata não foram achados: valem a melhor campanha contra a pior', TIE = 'o desempate da classificação segue a ordem mais comum: vitórias, saldo e gols';
const at = (stage: string, from: number, to = from): Source => ({ stage, from, to }), winners = (stage: string): Source => ({ stage, take: 'winners' }), losers = (stage: string): Source => ({ stage, take: 'losers' });
type Knockout = Extract<Stage, { kind: 'knockout' }>;
const ko = (key: string, from: Source[], legs: 1 | 2, pairing: Knockout['pairing'] = 'ranked', beside = false): Stage => ({ key, kind: 'knockout', from, legs, tie: ['penalties'], pairing, host: 'merit', ...(beside ? { beside: true as const } : {}) });
/** Dois grupos, e cada clube só enfrenta os do outro. */
const crossed = (table = TABLE): Stage => ({ key: 'grupos', kind: 'groups', from: [{ pool: 'clubes' }], groups: 2, legs: 1, table, meet: 'outside' });
const league = (table = TABLE): Stage => ({ key: 'liga', kind: 'groups', from: [{ pool: 'clubes' }], groups: 1, legs: 1, table });
const quadrangular = (legs: 1 | 2): Stage => ({ key: 'permanencia', kind: 'groups', from: [at('grupos', 5, 6)], groups: 1, legs, table: TABLE, beside: true });
const state = (name: string, clubes: number, stages: Stage[], relegated: Source[], sources: string[], simplified: string[] = []): Published => ({
  name, version: 2027, pools: { clubes }, stages, conduct: CONDUCT, champion: winners('final'), awards: { relegated }, sources, simplified: [...simplified, ...GAPS],
});

export const PAULISTA = state('Campeonato Paulista', 16, [
  { key: 'liga', kind: 'groups', from: [{ pool: 'clubes' }], groups: 4, legs: 1, table: TABLE, meet: { extra: 5 }, overall: true },
  ko('quartas', [at('liga', 1, 8)], 1), ko('semifinal', [winners('quartas')], 1), ko('final', [winners('semifinal')], 1),
], [at('liga', 15, 16)], ['https://revistaoeste.com/esporte/paulistao-2027-tabela-completa-jogos-datas-regulamento-onde-assistir/'],
['a final é em jogo único: a federação ainda não decidiu entre um e dois jogos', 'os potes seguem a força no jogo, e não os sorteados', 'na semifinal vale a campanha da primeira fase, sem somar as quartas']);

export const CARIOCA = state('Campeonato Carioca', 12, [
  crossed(), quadrangular(2),
  ko('quartas', [at('grupos', 1, 4)], 1, 'inside'), ko('semifinal', [winners('quartas')], 2, 'bracket'), ko('final', [winners('semifinal')], 1, 'bracket'),
], [at('permanencia', 4)], ['https://revistaoeste.com/esporte/campeonato-carioca-2027-tabela-completa-jogos-datas-regulamento-onde-assistir/'],
['os grupos são sorteados por potes de força, e não os oficiais', 'a final tem mandante, e não o Maracanã como campo neutro', 'a Taça Guanabara não é entregue como título']);

export const MINEIRO = state('Campeonato Mineiro, Módulo I', 12, [
  crossed(), ko('quartas', [at('grupos', 1, 4)], 2), ko('semifinal', [winners('quartas')], 2), ko('final', [winners('semifinal')], 2),
], [{ stage: 'grupos', from: 5, to: 6, worst: 2 }], ['https://www.flashscore.com.br/noticias/mineiro-2027-tera-novo-formato-com-quartas-de-final-e-decisao-em-dois-jogos/YqXkt5Es/'], [BRACKET, TIE]);

export const GAUCHO = state('Campeonato Gaúcho, Série A', 12, [
  crossed(), quadrangular(2), ko('quartas', [at('grupos', 1, 4)], 1), ko('semifinal', [winners('quartas')], 2), ko('final', [winners('semifinal')], 2),
], [at('permanencia', 3, 4)], ['https://revistaoeste.com/esporte/quando-comeca-campeonato-gaucho-2027/', 'https://en.wikipedia.org/wiki/2026_Campeonato_Ga%C3%BAcho'],
[BRACKET, TIE, 'o quadrangular é jogado em turno e returno: a fonte não diz quantos turnos', 'o Troféu Farroupilha não é disputado']);

export const PARANAENSE = state('Campeonato Paranaense', 12, [
  crossed(PAIR), ko('permanencia', [at('grupos', 5, 6)], 2, 'ranked', true),
  ko('quartas', [at('grupos', 1, 4)], 2), ko('semifinal', [winners('quartas')], 2), ko('final', [winners('semifinal')], 2),
], [losers('permanencia')], ['https://www.band.com.br/esportes/futebol/paranaense-2027-veja-os-jogos-da-primeira-rodada-e-o-regulamento', 'https://en.wikipedia.org/wiki/2026_Campeonato_Paranaense'], [BRACKET]);

export const CATARINENSE = state('Campeonato Catarinense, Série A', 10, [
  crossed(), ko('quartas', [at('grupos', 1, 4)], 2, 'inside'), ko('semifinal', [winners('quartas')], 2), ko('final', [winners('semifinal')], 2),
], [at('grupos', 5)], ['https://en.wikipedia.org/wiki/2026_Campeonato_Catarinense'],
['o regulamento de 2027 não foi encontrado: vale o formato de 2026 com 10 clubes no lugar de 12, e cai o último de cada grupo', 'a taça do terceiro lugar não é disputada']);

export const BAIANO = state('Campeonato Baiano', 10, [league(), ko('semifinal', [at('liga', 1, 4)], 1), ko('final', [winners('semifinal')], 1)],
  [at('liga', 9, 10)], ['https://www.bahianoticias.com.br/esportes/noticia/80689-arbitral-define-detalhes-do-campeonato-baiano-2027-competicao-inicia-no-dia-9-de-janeiro'], [TIE]);

export const CEARENSE = state('Campeonato Cearense', 10, [league(), ko('semifinal', [at('liga', 1, 4)], 1), ko('final', [winners('semifinal')], 2)],
  [at('liga', 9, 10)], ['https://diariodonordeste.verdesmares.com.br/jogada/conheca-novo-formato-do-campeonato-cearense-para-2027-1.3799201'], [TIE, 'o mando extra do turno é sorteado, e não de quem está melhor no ranking estadual', 'na semifinal, o melhor colocado joga em casa']);

export const GOIANO = state('Campeonato Goiano', 12, [
  { key: 'grupos', kind: 'groups', from: [{ pool: 'clubes' }], groups: 3, legs: 1, table: TABLE, meet: 'outside', overall: true },
  ko('permanencia', [at('grupos', 10, 11)], 1, 'ranked', true),
  ko('quartas', [at('grupos', 1, 8)], 1), ko('semifinal', [winners('quartas')], 2), ko('final', [winners('semifinal')], 2),
], [losers('permanencia'), at('grupos', 12)], ['https://www.maisgoias.com.br/esportes/futebol/futebol-goiano/campeonato-goiano/fgf-divulga-tabela-do-goianao-2027-confira-datas-dos-classicos-e-jogos-da-primeira-fase/'],
[BRACKET, TIE, 'o 10º e o 11º sempre disputam a permanência, em jogo único; no regulamento, só se a diferença for de até 6 pontos']);

export const PERNAMBUCANO = state('Campeonato Pernambucano', 10, [
  league(), ko('quartas', [at('liga', 3, 6)], 2), ko('semifinal', [at('liga', 1, 2), winners('quartas')], 2), ko('final', [winners('semifinal')], 2),
], [at('liga', 9, 10)], ['https://www.diariodepernambuco.com.br/esportes-dp/interior/2026/11/11729567-conselho-tecnico-define-pernambucano-2027-com-15-datas-e-inicio-previsto-para-3-de-janeiro.html'],
[TIE, 'só a fase principal é jogada: a preliminar, de 2026, terminou antes de o mundo começar', 'caem dois: a federação propôs esse número, mas ainda não foi aprovado']);

export const STATES: readonly Published[] = [PAULISTA, CARIOCA, MINEIRO, GAUCHO, PARANAENSE, CATARINENSE, BAIANO, CEARENSE, GOIANO, PERNAMBUCANO];
