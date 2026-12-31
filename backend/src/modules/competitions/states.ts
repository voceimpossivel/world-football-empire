import type { Conduct, Source, Stage } from './tournament.ts';
import type { TableRule } from './standings.ts';
import type { Published } from './regulations.ts';

/** Regulamentos dos campeonatos estaduais de 2027. O nome é o do catálogo de clubes. */
const TABLE: TableRule = { pointsWin: 3, pointsDraw: 1, tiebreakers: ['wins', 'goal_difference', 'goals_for'] };
const PAIR: TableRule = { ...TABLE, tiebreakers: [...TABLE.tiebreakers, 'head_to_head_pair'] };
const CONDUCT: Conduct = { yellows: 3, bench: 12 };
const GAPS = ['três amarelos e banco de 12 seguem o regulamento geral da CBF: a regra própria do estado não foi conferida', 'cartões não entram no desempate da classificação'];
const BRACKET = 'os cruzamentos do mata-mata não foram achados: valem a melhor campanha contra a pior', TIE = 'o desempate da classificação segue a ordem mais comum: vitórias, saldo e gols';
const at = (stage: string, from: number, to = from): Source => ({ stage, from, to }), winners = (stage: string): Source => ({ stage, take: 'winners' }), losers = (stage: string): Source => ({ stage, take: 'losers' });
type Knockout = Extract<Stage, { kind: 'knockout' }>;
const ko = (key: string, from: Source[], legs: 1 | 2, pairing: Knockout['pairing'] = 'ranked', beside = false): Stage => ({ key, kind: 'knockout', from, legs, tie: ['penalties'], pairing, host: 'merit', ...(beside ? { beside: true as const } : {}) });
/** Dois grupos, e cada clube só enfrenta os do outro. */
const crossed = (table = TABLE): Stage => ({ key: 'grupos', kind: 'groups', from: [{ pool: 'clubes' }], groups: 2, legs: 1, table, meet: 'outside' });
const league = (table = TABLE): Stage => ({ key: 'liga', kind: 'groups', from: [{ pool: 'clubes' }], groups: 1, legs: 1, table });
const quadrangular = (legs: 1 | 2): Stage => ({ key: 'permanencia', kind: 'groups', from: [at('grupos', 5, 6)], groups: 1, legs, table: TABLE, beside: true });
const state = (name: string, clubes: number, stages: Stage[], relegated: Source[], sources: string[], simplified: string[] = [], conduct: Partial<Conduct> = {}): Published => ({
  name, version: 2027, pools: { clubes }, stages, conduct: { ...CONDUCT, ...conduct }, champion: winners('final'), awards: { relegated }, sources, simplified: [...simplified, ...GAPS],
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

const GROUPS = 'os grupos são sorteados por potes de força, e não os oficiais';

export const PARAENSE = state('Campeonato Paraense', 12, [
  { ...crossed(), overall: true } as Stage, ko('quartas', [at('grupos', 1, 8)], 1), ko('semifinal', [winners('quartas')], 1), ko('final', [winners('semifinal')], 2),
], [at('grupos', 11, 12)], ['https://www.oliberal.com/esportes/futebol/fpf-divulga-tabela-detalhada-do-paraz-o-2027-veja-datas-horarios-e-locais-1.1197290'],
[GROUPS, TIE, 'a Copa Grão-Pará dos eliminados e a Supercopa Grão-Pará não são disputadas', 'as datas das quartas e da semifinal são suposição, entre a última rodada e a final']);

export const MARANHENSE = state('Campeonato Maranhense', 8, [league(), ko('semifinal', [at('liga', 1, 4)], 2), ko('final', [winners('semifinal')], 2)],
  [at('liga', 8)], ['https://m.imirante.com/esporte/sao-luis/2026/11/19/maranhense-2027-tabela-definida-veja-jogos-datas', 'https://m.imirante.com/esporte/sao-luis/2026/11/19/fmf-divulga-novidades-campeonato-maranhense-2027'],
  [BRACKET, TIE, 'as datas da volta da semifinal e da ida da final são suposição']);

export const SUL_MATO_GROSSENSE = state('Campeonato Sul-Mato-Grossense', 10, [
  league(), ko('quartas', [at('liga', 3, 6)], 2), ko('semifinal', [at('liga', 1, 2), winners('quartas')], 2), ko('final', [winners('semifinal')], 2),
], [at('liga', 9, 10)], ['https://acritica.net/esportes/estadual-2027-comeca-16-janeiro-mesmo-formato-comercial-operario/', 'https://acritica.net/esportes/operario-naviraiense-abrem-estadual-2027-9-janeiro/'],
[BRACKET, TIE, 'a fonte dá duas datas para a semifinal e para a final, mas não diz que são ida e volta: é suposição, e a fase do 3º ao 6º segue o mesmo']);

export const POTIGUAR = state('Campeonato Potiguar', 8, [
  league(PAIR), ko('quartas', [at('liga', 3, 6)], 2), ko('semifinal', [at('liga', 1, 2), winners('quartas')], 2), ko('final', [winners('semifinal')], 2),
], [at('liga', 7, 8)], ['https://portaln10.com.br/esporte/futebol/campeonato-potiguar-2027-arena-das-dunas-13-anos-regulamento-361793/', 'https://portaln10.com.br/esporte/futebol/campeonato-potiguar-2027-tabela-detalhada-jogos-horarios-361106/'],
['cada jogo da final tem mandante, e não a Arena das Dunas nos dois', 'na final vale a campanha da primeira fase, sem somar a semifinal', 'as datas da final ainda não foram marcadas: são suposição', 'o mando extra do turno é sorteado, e não dos quatro melhores de 2026']);

export const PARAIBANO = state('Campeonato Paraibano', 10, [league(), ko('semifinal', [at('liga', 1, 4)], 2), ko('final', [winners('semifinal')], 1)],
  [at('liga', 9, 10)], ['https://jornaldaparaiba.com.br/esportes/campeonato-paraibano-2027-formato-de-disputa'],
  [TIE, 'só o começo, em 16 de janeiro, tem fonte: as outras datas são suposição', 'na final vale a campanha da primeira fase, sem somar a semifinal'], { varFrom: 'semifinal' });

export const CAPIXABA = state('Campeonato Capixaba', 10, [
  league(), { ...ko('quartas', [at('liga', 1, 8)], 2), tie: ['merit'] } as Stage, ko('semifinal', [winners('quartas')], 2), ko('final', [winners('semifinal')], 2),
], [at('liga', 9, 10)], ['https://eshoje.com.br/esportes/2026/11/capixabao-2027-veja-tabela/', 'https://www.folhavitoria.com.br/esportes/quando-comeca-o-capixabao-2027-confira-os-jogos-da-primeira-rodada/'],
[BRACKET, TIE, 'só o começo e o fim têm fonte: as datas do meio são suposição', 'empate na semifinal e na final vai aos pênaltis: a fonte só diz a regra das quartas']);

export const ALAGOANO = state('Campeonato Alagoano', 8, [league(PAIR), ko('semifinal', [at('liga', 1, 4)], 2), ko('final', [winners('semifinal')], 2)],
  [at('liga', 8)], ['https://www.tnh1.com.br/noticia/nid/faf-divulga-tabela-basica-do-campeonato-alagoano-2027-veja-os-confrontos/', 'https://en.wikipedia.org/wiki/2026_Campeonato_Alagoano'],
  ['datas de 2027; classificados, desempates e um rebaixado seguem o regulamento de 2026']);

const GUESS = 'as datas das rodadas são suposição entre o começo e o fim publicados';

export const AMAPAENSE = state('Campeonato Amapaense', 8, [league(), ko('semifinal', [at('liga', 1, 4)], 2), ko('final', [winners('semifinal')], 1)],
  [at('liga', 8)], ['https://www.diariodoamapa.com.br/cadernos/esportes/faf-divulga-tabela-do-amapazao-2027/'],
  [TIE, 'a fonte não fala em rebaixamento: aqui cai o último', GUESS]);

export const AMAZONENSE = state('Campeonato Amazonense', 8, [
  league(), ko('quartas', [at('liga', 3, 6)], 2), ko('semifinal', [at('liga', 1, 2), winners('quartas')], 2), ko('final', [winners('semifinal')], 1),
], [at('liga', 8)], ['https://portalraizdigital.com.br/barezao-2027-tabela-detalhada/'],
[TIE, 'empate no mata-mata vai aos pênaltis: no regulamento, a melhor campanha leva vantagem', 'começa no dia 10, um dia depois do real, porque o mundo abre no dia 10', GUESS]);

export const ACREANO = state('Campeonato Acreano', 8, [league(), ko('semifinal', [at('liga', 1, 4)], 2), ko('final', [winners('semifinal')], 1)],
  [at('liga', 7, 8)], ['https://agendadopoder.com.br/campeonato-acreano-tabela-primeira-fase/'],
  [TIE, 'empate na semifinal vai aos pênaltis: no regulamento, 1º e 2º levam vantagem', 'o jogo do terceiro lugar não é disputado', 'começa no dia 10, um dia depois do real', GUESS]);

export const SERGIPANO = state('Campeonato Sergipano', 10, [
  { ...crossed(), legs: 2 } as Stage, ko('quartas', [at('grupos', 2, 3)], 1, 'inside'), ko('semifinal', [at('grupos', 1), winners('quartas')], 2), ko('final', [winners('semifinal')], 2),
], [{ stage: 'grupos', from: 1, to: 5, worst: 2 }], ['https://fsf-se.com.br/fsf-divulga-regulamento-e-tabela-do-sergipao-2027/'],
[GROUPS, TIE, 'começa no dia 10, um dia depois do real', GUESS]);

export const PIAUIENSE = state('Campeonato Piauiense', 8, [league(), ko('semifinal', [at('liga', 1, 4)], 2), ko('final', [winners('semifinal')], 2)],
  [at('liga', 8)], ['https://conectapiaui.com.br/blog/conecta-esporte/confira-todos-os-detalhes-do-campeonato-piauiense-serie-a-2027-33790.html'],
  [TIE, 'a fonte não fala em rebaixamento: aqui cai o último', GUESS]);

export const TOCANTINENSE = state('Campeonato Tocantinense', 8, [league(PAIR), ko('semifinal', [at('liga', 1, 4)], 2), ko('final', [winners('semifinal')], 2)],
  [at('liga', 7, 8)], ['https://folhadobico.com.br/tocantinense-2027-comeca-em-16-de-janeiro-veja-os-oito-clubes-e-o-formato-da-disputa/'], [GUESS]);

export const BRASILIENSE = state('Campeonato Brasiliense', 10, [league(), ko('semifinal', [at('liga', 1, 4)], 2), ko('final', [winners('semifinal')], 1)],
  [at('liga', 9, 10)], ['https://www.correiobraziliense.com.br/esportes/2026/11/7535989-candangao-2027-mantem-regulamento-e-tera-bola-rolando-a-partir-de-janeiro.html'],
  [TIE, 'a final tem mandante, e não o Mané Garrincha como campo neutro', 'começa no dia 10, um dia depois do real', GUESS]);

export const MATO_GROSSENSE = state('Campeonato Mato-Grossense', 10, [
  league(), ko('quartas', [at('liga', 3, 6)], 1), ko('semifinal', [at('liga', 1, 2), winners('quartas')], 2), ko('final', [winners('semifinal')], 2),
], [at('liga', 9, 10)], ['https://www.sonoticias.com.br/esportes/fmf-define-formato-e-datas-do-campeonato-mato-grossense-de-2027/'],
[TIE, 'a fonte não diz quantos jogos têm a semifinal e a final: aqui são dois', 'começa no dia 10, um dia depois do real', GUESS]);

export const RORAIMENSE = state('Campeonato Roraimense', 7, [league(), ko('semifinal', [at('liga', 1, 4)], 1), ko('final', [winners('semifinal')], 1)],
  [at('liga', 7)], ['https://www.futebolroraimense.com.br/post/roraimense-giroagro-2027-re%C3%BAne-sete-clubes-na-disputa-pelo-t%C3%ADtulo-a-partir-de-janeiro'],
  [TIE, 'a fonte não fala em rebaixamento: aqui cai o último', GUESS]);

export const RONDONIENSE = state('Campeonato Rondoniense', 8, [
  { key: 'grupos', kind: 'groups', from: [{ pool: 'clubes' }], groups: 2, legs: 2, table: TABLE },
  ko('quartas', [at('grupos', 2, 3)], 1, 'crossed'), ko('semifinal', [at('grupos', 1), winners('quartas')], 2), ko('final', [winners('semifinal')], 2),
], [{ stage: 'grupos', from: 1, to: 4, worst: 1 }], ['https://extraderondonia.com.br/2026/10/30/ffer-e-clubes-definem-novo-formato-de-disputa-para-o-rondoniense-sicredi-2027/'],
['os grupos são sorteados, e não os de capital e interior', TIE, 'a fonte não fala em rebaixamento: aqui cai o pior da primeira fase', 'o jogo do terceiro lugar não é disputado', GUESS]);

export const STATES: readonly Published[] = [PAULISTA, CARIOCA, MINEIRO, GAUCHO, PARANAENSE, CATARINENSE, BAIANO, CEARENSE, GOIANO, PERNAMBUCANO,
  PARAENSE, MARANHENSE, SUL_MATO_GROSSENSE, POTIGUAR, PARAIBANO, CAPIXABA, ALAGOANO,
  AMAPAENSE, AMAZONENSE, ACREANO, SERGIPANO,
  PIAUIENSE, TOCANTINENSE, BRASILIENSE, MATO_GROSSENSE, RORAIMENSE, RONDONIENSE];
