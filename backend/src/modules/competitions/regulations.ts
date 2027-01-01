import type { Conduct, Regulation, Source } from './tournament.ts';
import type { TableRule } from './standings.ts';
import { SOUTH_AMERICA } from './south-america.ts';
import { STATES } from './states.ts';
import { EUROPE } from './europe.ts';
import { AUTUMN_SINGLE, EUROPE_SINGLE, WORLD_AUTUMN } from './europe-single.ts';
import { EUROPE_CUPS } from './europe-cups.ts';
import { UEFA } from './uefa.ts';
import { CONCACAF_CHAMPIONS } from './concacaf.ts';
import { AFC_2027, AFC_CHAMPIONS, AFC_TWO, AFC_TWO_2027 } from './afc.ts';
import { CAF_2027, CAF_CHAMPIONS, CAF_CUP, CAF_CUP_2027 } from './caf.ts';
import { INTERCONTINENTAL_2027, INTERCONTINENTAL_2028 } from './intercontinental.ts';
import { NATIONS } from './nations.ts';
import { EURO_FINALS } from './euro.ts';
import { MLS_FULL, MLS_REGIONS, MLS_SPRINT, WORLD_CALENDAR } from './world.ts';
import { NATIONAL_PAIRS, LOWER_ONLY } from './national-pairs.ts';
export { NATIONAL_PAIRS, LOWER_ONLY };
import { NATIONAL_CUPS, NATIONAL_CUP_ENTRANTS } from './national-cups.ts';
export { NATIONAL_CUPS, NATIONAL_CUP_ENTRANTS };

export { MLS_FULL, MLS_REGIONS, MLS_SPRINT, AUTUMN_SINGLE, EUROPE, EUROPE_CUPS, EUROPE_SINGLE, WORLD_AUTUMN, SOUTH_AMERICA, STATES, UEFA, WORLD_CALENDAR };
export { CONCACAF_CHAMPIONS, CONCACAF_HEADS } from './concacaf.ts';
export { AFC_2027, AFC_CHAMPIONS, AFC_COLUMNS, AFC_TWO, AFC_TWO_2027 } from './afc.ts';
export { CAF_2027, CAF_CHAMPIONS, CAF_CUP, CAF_CUP_2027 } from './caf.ts';
export { intercontinentalOf, OCEANIA } from './intercontinental.ts';
export { AFRICA_CUP, AFRICA_GROUPS, AFRICA_QUALIFIERS, AFRICA_RANKING } from './nations-africa.ts';
export { CONCACAF_ENTRIES, CONCACAF_FINALS, CONCACAF_RANKING, GOLD_CUP, GOLD_PRELIMS } from './nations-concacaf.ts';
export { ASIA_CUP, ASIA_GROUPS, ASIA_RANKING } from './nations-asia.ts';
export { AFRICA_NEXT, ASIA_WORLD, CONCACAF_WORLD, WORLD_ENTRIES } from './nations-world.ts';
export { EURO_GROUPS, EURO_QUALIFIERS, EURO_RANKING, LATE_ENTRIES, LEAGUE_WINNERS, NATION_DATES, NATIONS, NATIONS_LEAGUE, QUARTERS } from './nations.ts';
export { EURO, EURO_HEADS, EURO_HOSTS, EURO_PLAYOFFS_2, EURO_PLAYOFFS_3, EURO_PLAYOFFS_4 } from './euro.ts';
export type { EuropeanCup } from './europe-cups.ts';
export type { EuropeanCountry, LowerDivisions, PlayOff } from './europe.ts';
export type { EuropeanLeague } from './europe-single.ts';
export type { CalendarLeague } from './world.ts';

/** Regulamento de um campeonato real, com a origem de cada regra e o que o jogo ainda simplifica. */
export interface Published extends Regulation {
  /** De onde vieram as regras, conferidas em 29/12/2026. */
  sources: readonly string[];
  /** Diferenças conhecidas entre o jogo e o regulamento. Nada pode ficar de fora em silêncio. */
  simplified: readonly string[];
}
const NO_CARDS = 'cartões não entram no desempate: depois do confronto direto vem o sorteio';
const BRAZIL: TableRule = { pointsWin: 3, pointsDraw: 1, tiebreakers: ['wins', 'goal_difference', 'goals_for', 'head_to_head_pair'] };
// Três amarelos em qualquer competição do Brasil (Regulamento Geral da CBF). O banco de 12 está confirmado na Série A.
const CBF: Conduct = { yellows: 3, bench: 12 };
const CBF_GAPS = ['banco de 12 e contagem única de amarelos seguem a Série A e o regulamento geral: não foi achada regra própria', 'o limite de estrangeiros de 2027 só foi confirmado na Série A'];
const VAR_CD = 'https://www.diariodepernambuco.com.br/esportes-dp/santa-cruz/2026/09/11722767-serie-c-com-santa-cruz-presente-quadrangular-do-acesso-tera-var.html';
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
    { key: 'final', from: [winners('semifinal')], ...one, pairing: 'open', host: 'draw', neutral: true },
  ],
  conduct: { ...CBF, clearBefore: ['fase5', 'semifinal'], varFrom: 'fase5' },
  registration: { until: { stage: 'semifinal' }, maxClubs: 2 },
  champion: winners('final'), awards: { libertadores_previa: [{ stage: 'final', take: 'losers' }] },
  sources: [RGC, 'https://www.cbf.com.br/futebol-brasileiro/noticias/copa-brasil/a/copa-do-brasil-de-2026-dara-duas-vagas-a-libertadores', 'https://www.band.com.br/esportes/var-copa-do-brasil-2026-quando-arbitro-video-entra-202603181730', 'https://stcbfsiteprdimgbrs.blob.core.windows.net/img-site/cdn/REC_Copa_do_Brasil_2027_2b7fe1f8f7.pdf', 'https://cartolanews.com.br/copa-do-brasil-2027-classificados/', 'https://bahia.ba/esporte/cbf-muda-regulamento-da-copa-do-brasil-veja-o-que-muda/'],
  simplified: ['a inscrição até o jogo de ida de cada fase, o limite de cinco vindos de clubes da competição e a proibição de trocar depois da 7ª fase não são aplicados', 'o limite de estrangeiros de 2027 só foi confirmado na Série A', 'a regionalização de até 800 km não é aplicada; só a proibição de confronto entre clubes do mesmo estado', 'na 2ª fase, clubes da Série B ainda podem se enfrentar', 'a proibição de clubes do mesmo estado também é aplicada na 4ª fase', 'a final é em campo neutro; no regulamento a CBF escolhe o local', 'o árbitro de vídeo a partir da 5ª fase segue o regulamento de 2026'],
};
export const SUPERCOPA: Published = {
  name: 'Supercopa Rei', version: 2027, pools: { campeoes: 2 }, stages: [{ key: 'final', from: [{ pool: 'campeoes' }], ...one, pairing: 'open', host: 'draw', neutral: true }], conduct: { ...CBF, varFrom: 'final' }, registration: { maxClubs: 2 },
  champion: winners('final'),
  sources: [RGC, 'https://www.gazetaesportiva.com/campeonatos/brasileiro-serie-a/calendario-futebol-brasileiro-2027-cbf-datas-mudancas/'], simplified: ['o prazo de inscrição não foi achado, e por isso não há; dois clubes por atleta segue a Série A', ...CBF_GAPS, 'o árbitro de vídeo é suposição: não foi achada fonte para esta final'],
};
export const SERIE_A: Published = {
  name: 'Série A', version: 2027, pools: { clubes: 20 }, stages: [{ key: 'liga', kind: 'groups', from: [{ pool: 'clubes' }], groups: 1, legs: 2, table: BRAZIL }],
  conduct: { ...CBF, foreigners: 8, varFrom: 'liga' },
  registration: { until: { stage: 'liga', round: 30 }, maxClubs: 2 },
  champion: at('liga', 1), awards: { libertadores_grupos: [at('liga', 1, 4)], libertadores_previa: [at('liga', 5)], relegated: [at('liga', 17, 20)] }, outlook: { sudamericana: [at('liga', 6, 11)] },
  sources: [RGC, 'https://stcbfsiteprdimgbrs.blob.core.windows.net/img-site/cdn/REC_Brasileiro_Serie_A_2027_bf53ea2cb5.pdf'],
  simplified: ['as listas A e B, o teto de 50 inscritos e as oito trocas até a rodada 32 não são aplicados', NO_CARDS, 'as vagas da Copa do Brasil e da Sul-Americana, que dependem de quem já se classificou, são decididas fora do torneio'],
};
export const SERIE_B: Published = {
  name: 'Série B', version: 2027, pools: { clubes: 20 },
  stages: [
    { key: 'liga', kind: 'groups', from: [{ pool: 'clubes' }], groups: 1, legs: 2, table: BRAZIL },
    // 3º contra 6º e 4º contra 5º; a melhor campanha joga a volta em casa e passa no empate. Não há pênaltis.
    { key: 'playoff', kind: 'knockout', from: [at('liga', 3, 6)], legs: 2, tie: ['merit'], pairing: 'ranked', host: 'merit' },
  ],
  conduct: { ...CBF, varFrom: 'liga' },
  registration: { maxClubs: 2 },
  champion: at('liga', 1), awards: { promoted: [at('liga', 1, 2), winners('playoff')], relegated: [at('liga', 17, 20)] },
  sources: [RGC, VAR_CD, 'https://www.itatiaia.com.br/esportes/futebol/futebol-nacional/brasileirao-serie-b/ida-e-volta-penaltis-o-regulamento-dos-playoffs-de-acesso-da-serie-b/'], simplified: ['o prazo de inscrição não foi achado, e por isso não há; dois clubes por atleta segue a Série A', ...CBF_GAPS, 'o árbitro de vídeo em todos os jogos segue 2026', NO_CARDS],
};
export const SERIE_C: Published = {
  name: 'Série C', version: 2027, pools: { clubes: 24 },
  stages: [
    { key: 'liga', kind: 'groups', from: [{ pool: 'clubes' }], groups: 1, legs: 1, table: BRAZIL },
    { key: 'quadrangular', kind: 'groups', from: [at('liga', 1, 8)], groups: 2, legs: 2, table: BRAZIL },
    { key: 'final', from: [at('quadrangular', 1)], ...two, pairing: 'ranked', host: 'merit' },
  ],
  conduct: { ...CBF, varFrom: 'quadrangular' },
  registration: { maxClubs: 2 },
  champion: winners('final'), awards: { promoted: [at('quadrangular', 1, 2)], relegated: [at('liga', 23, 24)] },
  sources: [RGC, VAR_CD, 'https://dol.com.br/esporte/esporte-brasil/965274/serie-c-de-2027-tera-mais-clubes-e-jogos-veja-todos-os-detalhes'],
  simplified: ['o prazo de inscrição não foi achado, e por isso não há; dois clubes por atleta segue a Série A', ...CBF_GAPS, 'o árbitro de vídeo a partir do quadrangular segue 2026', 'a divisão dos dois quadrangulares é sorteada por potes', NO_CARDS],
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
    { key: 'final', from: [winners('semifinal')], ...one, extraTime: true, pairing: 'bracket', host: 'merit', neutral: true },
  ],
  conduct: { ...CONMEBOL_CARDS, varFrom: 'fase1' },
  registration: { until: { stage: 'semifinal' } },
  champion: winners('final'), awards: { sudamericana_grupos: [{ stage: 'fase3', take: 'losers' }], sudamericana_playoff: [at('grupos', 3)], intercontinental: [winners('final')] },
  sources: ['https://libero.pe/futbol-internacional/2022/10/11/conmebol-confirmo-var-se-usara-fase-1-copa-libertadores-sudamericana-recopa-83665', 'https://en.wikipedia.org/wiki/2027_Copa_Libertadores', 'https://en.wikipedia.org/wiki/2026_Copa_Libertadores', 'http://www.eldestapeweb.com/centroatras/futbol/16-cambios-conmebol-reglamento-copa-libertadores-2027-20261217144718'],
  simplified: ['antes da semifinal, as trocas na lista não têm limite: no regulamento são sete nas oitavas e quatro nas quartas', 'não foi achado o limite de clubes por atleta', CONMEBOL_GAP, 'quem vem da fase 3 também evita rival do mesmo país nos grupos, quando dá; no regulamento pode cair com ele'],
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
    { key: 'final', from: [winners('semifinal')], ...one, extraTime: true, pairing: 'bracket', host: 'merit', neutral: true },
  ],
  conduct: { ...CONMEBOL_CARDS, varFrom: 'fase1' },
  registration: { until: { stage: 'semifinal' } },
  champion: winners('final'),
  sources: ['https://libero.pe/futbol-internacional/2022/10/11/conmebol-confirmo-var-se-usara-fase-1-copa-libertadores-sudamericana-recopa-83665', 'https://canalshowsport.com.ar/como-se-jugara-la-copa-sudamericana-2027-el-nuevo-formato-y-las-claves-del-torneo/'], simplified: ['antes da semifinal, as trocas na lista não têm limite: no regulamento são sete nas oitavas e quatro nas quartas', 'não foi achado o limite de clubes por atleta', CONMEBOL_GAP, 'os potes seguem o caminho de entrada, e não o ranking da Conmebol'],
};
/** O campeão da Libertadores contra o da Sul-Americana do ano anterior. O da Libertadores decide em casa. */
export const RECOPA: Published = {
  name: 'Recopa Sul-Americana', version: 2027, pools: { campeoes: 2 }, stages: [{ key: 'final', from: [{ pool: 'campeoes' }], ...two, extraTime: true, pairing: 'ranked', host: 'merit' }],
  conduct: { yellows: 3, bench: 12, varFrom: 'final' },
  champion: winners('final'),
  sources: ['https://www.gazetaesportiva.com/times/palmeiras/palmeiras-x-boca-juniors-conmebol-define-detalhes-da-recopa-sul-americana/', 'https://libero.pe/futbol-internacional/2022/10/11/conmebol-confirmo-var-se-usara-fase-1-copa-libertadores-sudamericana-recopa-83665'],
  simplified: ['não foram achados o prazo de inscrição, o tamanho do banco nem a regra dos cartões: valem os da Libertadores, sem prazo'],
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
  conduct: { ...CBF, varFrom: 'quartas' },
  registration: { maxClubs: 2 },
  champion: winners('final'), awards: { promoted: [winners('quartas'), winners('acesso')] },
  sources: [RGC, 'https://www.agazeta.com.br/colunas/wallace-valente/cbf-age-e-enfim-amplia-a-ferramenta-do-var-em-todas-as-divisoes-do-brasil-0721', 'https://www.tnh1.com.br/noticia/nid/serie-d-tudo-o-que-voce-precisa-saber-sobre-as-quartas-de-final-e-os-playoffs/'],
  simplified: ['o prazo de inscrição não foi achado, e por isso não há; dois clubes por atleta segue a Série A', ...CBF_GAPS, 'o árbitro de vídeo a partir das quartas segue a última regra achada, de 2021', 'quartas, acesso e desempates seguem o regulamento de 2026: o de 2027 não foi encontrado', 'a campanha é a da fase de grupos, e não a soma de todas as fases', 'os confrontos da 2ª fase são sorteados, e não fixos entre grupos vizinhos',
    'os grupos seguem uma ordem de estados do Norte ao Sul, e não a distância', NO_CARDS],
};

const FIFA_ORDER = 'fair play não entra no desempate, e no lugar do ranking da FIFA há sorteio';
const WORLD48 = (entry: string) => [
  { key: 'grupos', kind: 'groups', from: [{ pool: entry }], groups: 12, legs: 1, table: CONMEBOL, avoid: 'region', most: { UEFA: 2 }, neutral: true },
  { key: 'fase32', from: [at('grupos', 1, 2), at('grupos', 3, 3, 8)], ...one, extraTime: true, pairing: 'seeded', avoid: 'group', host: 'merit', neutral: true },
  { key: 'oitavas', from: [winners('fase32')], ...one, extraTime: true, pairing: 'bracket', host: 'merit', neutral: true },
  { key: 'quartas', from: [winners('oitavas')], ...one, extraTime: true, pairing: 'bracket', host: 'merit', neutral: true },
  { key: 'semifinal', from: [winners('quartas')], ...one, extraTime: true, pairing: 'bracket', host: 'merit', neutral: true },
] as const;
const WORLD48_GAPS = ['a lista de convocados e o prazo dela não são aplicados', 'o banco de 15 não foi confirmado em fonte', 'os confrontos da fase de 32 são sorteados entre melhores e piores campanhas, e não pela tabela fixa da FIFA', 'os países-sede também jogam em campo neutro', FIFA_ORDER];
/** A edição de 2030 ainda pode mudar; este é o formato disputado em 2026. */
export const WORLD_CUP: Published = {
  name: 'Copa do Mundo', version: 2026, pools: { selecoes: 48 },
  stages: [...WORLD48('selecoes'), { key: 'terceiro', from: [{ stage: 'semifinal', take: 'losers' }], ...one, extraTime: true, pairing: 'open', host: 'merit', neutral: true }, { key: 'final', from: [winners('semifinal')], ...one, extraTime: true, pairing: 'bracket', host: 'merit', neutral: true }],
  conduct: { yellows: 2, clearBefore: ['fase32', 'semifinal'], bench: 15, varFrom: 'grupos' },
  champion: winners('final'), sources: ['https://www.mlssoccer.com/news/2026-fifa-world-cup-tiebreakers-how-can-teams-advance', 'https://www.mlssoccer.com/news/2026-fifa-world-cup-yellow-card-and-suspension-rules'], simplified: WORLD48_GAPS,
};
export const REGULATIONS: readonly Published[] = [...Object.values(NATIONAL_CUPS), ...Object.values(LOWER_ONLY), SERIE_A, SERIE_B, SERIE_C, SERIE_C_28, SERIE_D, COPA_DO_BRASIL, SUPERCOPA, LIBERTADORES, SUDAMERICANA, RECOPA, CONCACAF_CHAMPIONS, AFC_2027, AFC_CHAMPIONS, AFC_TWO_2027, AFC_TWO, CAF_2027, CAF_CHAMPIONS, CAF_CUP_2027, CAF_CUP, INTERCONTINENTAL_2027, INTERCONTINENTAL_2028, WORLD_CUP, ...NATIONS, ...EURO_FINALS, ...STATES, ...SOUTH_AMERICA.flatMap((x) => [x.league, ...(x.second ? [x.second.league] : []), ...x.cups]), ...WORLD_CALENDAR.flatMap((x) => [x.league, ...(x.second ? [x.second.league] : []), ...(x.playoffs ?? []).map((p) => p.regulation)]), ...AUTUMN_SINGLE.flatMap((c) => [c.first, ...(c.second ? [c.second.league] : []), ...(c.playoffs ?? []).map((p) => p.regulation)]), MLS_FULL, ...EUROPE.flatMap((c) => [c.first, c.second, ...(c.lower ? [...c.lower.leagues, ...(c.lower.playoff ? [c.lower.playoff.regulation] : [])] : []), ...(c.playoff ? [c.playoff.regulation] : [])]), ...EUROPE_CUPS.flatMap((c) => [c.now, c.next]), ...UEFA, ...Object.values(NATIONAL_PAIRS).flat()];
