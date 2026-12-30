import type { Conduct, Source, Stage } from './tournament.ts';
import type { TableRule } from './standings.ts';
import type { Published } from './regulations.ts';

/** Primeira divisão dos outros nove países da Conmebol em 2027. O nome é o do catálogo de clubes. */
const TABLE: TableRule = { pointsWin: 3, pointsDraw: 1, tiebreakers: ['goal_difference', 'goals_for', 'wins'] };
const CONDUCT: Conduct = { yellows: 5, bench: 12 };
const GAPS = ['cinco amarelos para suspensão e banco de 12 não foram conferidos na regra do país', 'o desempate da classificação segue a ordem mais comum: saldo, gols e vitórias',
  'a disputa de pênaltis é sorteada, sem usar os atletas, até o motor jogar a dele'];
const STAY = 'ninguém é rebaixado: a segunda divisão do país ainda não é jogada';
const at = (stage: string, from: number, to = from): Source => ({ stage, from, to }), annual = (from: number, to = from): Source => ({ annual: true, from, to }), winners = (stage: string): Source => ({ stage, take: 'winners' });
type Knockout = Extract<Stage, { kind: 'knockout' }>;
const ko = (key: string, from: Source[], legs: 1 | 2, pairing: Knockout['pairing'] = 'ranked'): Stage => ({ key, kind: 'knockout', from, legs, tie: ['penalties'], pairing, host: 'merit' });
const decider = (key: string, from: Source[], legs: 1 | 2): Stage => ({ ...ko(key, from, legs), once: true } as Stage);
const league = (legs: 1 | 2 = 2): Stage => ({ key: 'liga', kind: 'groups', from: [{ pool: 'clubes' }], groups: 1, legs, table: TABLE });
/** Apertura e Clausura: as duas partes de uma mesma tabela de jogos. */
const halves = (clubs: number, legs: 1 | 2, first: number, total: number, between: Stage[] = []): Stage[] => [
  { key: 'apertura', kind: 'groups', from: [{ pool: 'clubes' }], groups: 1, legs, table: TABLE, rounds: [1, first] }, ...between,
  { key: 'clausura', kind: 'groups', from: [at('apertura', 1, clubs)], groups: 1, legs, table: TABLE, like: 'apertura', rounds: [first + 1, total] },
];
/** Mata-mata do fim de um turno, dos primeiros colocados até o campeão dele. */
const playoffs = (half: 'apertura' | 'clausura', teams: 8 | 16, legs: 1 | 2): Stage[] => {
  const keys = ['oitavas', 'quartas', 'semifinal', 'final'].slice(teams === 16 ? 0 : 1).map((k) => `${half}_${k}`);
  return keys.map((k, i) => ko(k, [i ? winners(keys[i - 1]!) : at(half, 1, teams)], legs));
};
const make = (name: string, clubes: number, body: Pick<Published, 'stages' | 'champion' | 'sources' | 'simplified'> & Partial<Published>): Published =>
  ({ name, version: 2027, pools: { clubes }, conduct: CONDUCT, ...body, simplified: [...body.simplified, ...GAPS] });
const RESEED = 'os cruzamentos do mata-mata são refeitos a cada fase, melhor contra pior, e não por uma chave fixa', SECOND = 'o campeão registrado do ano é o do segundo semestre; o do primeiro fica como vaga "primeiro_semestre", embora os dois títulos valham igual na vida real';

const ARGENTINA = make('Primera División', 30, {
  // Um turno só, cortado ao meio: a tabela anual dá o título de campeão da liga, e cada metade tem o seu mata-mata.
  stages: halves(30, 1, 15, 29, playoffs('apertura', 16, 1)).concat(playoffs('clausura', 16, 1)), annual: ['apertura', 'clausura'], champion: annual(1),
  awards: { campeao_apertura: [winners('apertura_final')], campeao_clausura: [winners('clausura_final')] },
  sources: ['https://www.airedesantafe.com.ar/deportes/liga-argentina-2027-como-se-jugara-que-cambios-tendra-el-torneo-y-cuando-empieza-n681330', 'https://lapaginamillonaria.com/river-plate/torneo-de-30-apertura-y-clausura-descensos-y-var-semiautomatico-asi-sera-la-liga-profesional-en-2027'],
  simplified: [STAY, 'a rodada de clássicos, que repete um jogo por turno, não é jogada: são 29 rodadas, e não 30', 'semifinal e final dos turnos têm mandante, e não campo neutro', RESEED],
});
const URUGUAY = make('Liga AUF', 16, {
  stages: [...halves(16, 2, 15, 30), decider('semifinal', [at('apertura', 1), at('clausura', 1)], 1), decider('final', [annual(1), winners('semifinal')], 2)], annual: ['apertura', 'clausura'], champion: winners('final'),
  sources: ['https://rsssf.org/tablesu/uru2026.html', 'https://www.espn.com.ar/futbol/uruguay/nota/_/id/17673942/fixture-torneo-inicial-penarol-nacional-copa-liga-auf-2027-fecha-hora-resultados-partidos'],
  simplified: [STAY, 'a decisão do título segue 2026: não foi achada a de 2027', 'a Copa de la Liga não soma na tabela anual, como o Torneo Intermedio somava: não foi achada a regra nova'],
});
const COPA_AUF = make('Copa de la Liga AUF', 16, {
  stages: [{ key: 'grupos', kind: 'groups', from: [{ pool: 'clubes' }], groups: 2, legs: 1, table: TABLE }, ko('final', [at('grupos', 1)], 1)], champion: winners('final'),
  sources: ['https://www.espn.com.ar/futbol/uruguay/nota/_/id/17673942/fixture-torneo-inicial-penarol-nacional-copa-liga-auf-2027-fecha-hora-resultados-partidos'], simplified: ['as duas séries são sorteadas por potes, e não montadas pela tabela anterior'],
});
const CHILE = make('Liga de Primera', 16, {
  stages: [league()], champion: at('liga', 1), sources: ['https://cooperativa.cl/noticias/site/artic/20261214/pags-amp/20261214202212.html', 'https://en.wikipedia.org/wiki/2026_Copa_de_la_Liga_(Chile)'],
  simplified: [STAY, 'turno e returno como em 2026: não foi achado o regulamento de 2027'],
});
const COLOMBIA_HALF = (half: 'apertura' | 'clausura'): Stage[] => [
  { key: `${half}_quadrangular`, kind: 'groups', from: [at(half, 1, 8)], groups: 2, legs: 2, table: TABLE }, ko(`${half}_final`, [at(`${half}_quadrangular`, 1)], 2)];
const COLOMBIA = make('Liga DIMAYOR', 20, {
  stages: [...halves(20, 2, 19, 38, COLOMBIA_HALF('apertura')), ...COLOMBIA_HALF('clausura')], annual: ['apertura', 'clausura'], champion: winners('clausura_final'), awards: { primeiro_semestre: [winners('apertura_final')] },
  sources: ['https://minuto60.com/deportes/asi-se-jugara-liga-betplay-2027-sistema-juego-fecha-clasicos/20711'],
  simplified: [STAY, SECOND, 'a rodada de clássicos não é jogada: são 19 rodadas por semestre, e não 20'],
});
const ECUADOR = make('LigaPro Serie A', 16, {
  stages: [league(), { key: 'permanencia', kind: 'groups', from: [at('liga', 13, 16)], groups: 1, legs: 2, table: TABLE, beside: true }, ko('repescagem', [at('liga', 5, 12)], 1),
    ko('quartas', [at('liga', 1, 4), winners('repescagem')], 2), ko('semifinal', [winners('quartas')], 2), ko('final', [winners('semifinal')], 2)],
  champion: winners('final'), sources: ['https://www.primicias.ec/deportes/ligapro-2027-nuevo-formato-equipos-cupos-internacionales-fixture-playoffs-copa-liga-139975/'],
  simplified: [STAY, 'o quadrangular de permanência é jogado, mas começa do zero e não derruba ninguém', 'repescagem em jogo único e as outras fases em ida e volta: a fonte não diz quantos jogos', 'a Copa de la Liga ainda não é jogada', RESEED],
});
const PERU = make('Liga 1', 18, {
  stages: [...halves(18, 2, 17, 34), ko('semifinal', [annual(1, 4)], 2), ko('final', [winners('semifinal')], 2)], annual: ['apertura', 'clausura'], champion: winners('final'),
  sources: ['https://www.infobae.com/peru/deportes/2026/01/07/como-se-jugara-la-liga-1-2026-nuevo-formato-y-definicion-del-campeon-del-torneo-peruano/', 'https://libero.pe/futbol-peruano/liga-1/2026/12/25/liga-1-2027-formato-como-se-jugara-torneo-cuando-empieza-futbol-peruano-1953644'],
  simplified: [STAY, 'formato de 2026: o de 2027 ainda não foi confirmado', 'quem vence os dois turnos também disputa o mata-mata, e não é campeão direto', 'mata-mata em ida e volta: a fonte não diz quantos jogos'],
});
const PARAGUAY = make('Copa de Primera', 12, {
  stages: [{ key: 'apertura', kind: 'groups', from: [{ pool: 'clubes' }], groups: 1, legs: 2, table: TABLE }, { key: 'clausura', kind: 'groups', from: [at('apertura', 1, 12)], groups: 1, legs: 2, table: TABLE, like: 'apertura' }],
  annual: ['apertura', 'clausura'], champion: at('clausura', 1), awards: { primeiro_semestre: [at('apertura', 1)] },
  sources: ['https://www.abc.com.py/deportes/futbol/2026/12/25/el-recorrido-del-campeonato-apertura-2027-que-arranca-el/'], simplified: [STAY, SECOND, 'o Clausura repete a tabela de jogos do Apertura: a de 2027 ainda não saiu'],
});
const BOLIVIA = make('División Profesional', 16, {
  stages: [league()], champion: at('liga', 1), sources: ['https://diez.bo/futbol/la-temporada-2027-comenzara-con-el-torneo-de-grupos-y-dara-dos-premios-a-la-libertadores_1798076875', 'https://eju.tv/2026/12/torneos-para-2027-liga-copa-y-tambien-una-supercopa/'],
  simplified: [STAY, 'o regulamento de 2027 ainda depende de aprovação', 'empate em primeiro não leva a jogo extra', 'a Supercopa ainda não é jogada'],
});
const COPA_BOLIVIA = make('Torneo por grupos da Bolívia', 16, {
  stages: [{ key: 'grupos', kind: 'groups', from: [{ pool: 'clubes' }], groups: 2, legs: 2, table: TABLE }, ko('quartas', [at('grupos', 1, 4)], 2), ko('semifinal', [winners('quartas')], 2), ko('final', [winners('semifinal')], 2)],
  champion: winners('final'), awards: { libertadores_previa: [winners('final'), { stage: 'final', take: 'losers' }] },
  sources: ['https://www.reduno.com.bo/deportes/el-futbol-boliviano-ya-tiene-formato-para-el-2027-conozca-como-se-jugaran-los-torneos-20261224094015'],
  simplified: ['o regulamento ainda depende de aprovação; ida e volta em todas as fases é suposição', 'a rodada extra do quinto ao oitavo não é jogada'],
});
const VENEZUELA = make('Liga FUTVE', 14, {
  stages: [...halves(14, 2, 13, 26, playoffs('apertura', 8, 2)), ...playoffs('clausura', 8, 2), decider('final', [winners('apertura_final'), winners('clausura_final')], 2)], annual: ['apertura', 'clausura'], champion: winners('final'),
  sources: ['https://ligafutve.org/clubes-aprueban-el-formato-de-competicion-de-la-temporada-2027-de-la-liga-futve/', 'https://www.liderendeportes.com/futbol/futve/la-liga-futve-confirma-el-nuevo-formato-de-competicion-para-la-temporada-2027/'],
  simplified: [STAY, 'na final absoluta, decide em casa quem fez melhor campanha no último turno, e não na tabela somada', RESEED],
});

/** league: a divisão principal. cups: torneios dos mesmos clubes. */
export const SOUTH_AMERICA: readonly { code: string; league: Published; cups: readonly Published[] }[] = [
  { code: 'ARG', league: ARGENTINA, cups: [] }, { code: 'URU', league: URUGUAY, cups: [COPA_AUF] }, { code: 'CHI', league: CHILE, cups: [] }, { code: 'COL', league: COLOMBIA, cups: [] },
  { code: 'ECU', league: ECUADOR, cups: [] }, { code: 'PER', league: PERU, cups: [] }, { code: 'PAR', league: PARAGUAY, cups: [] }, { code: 'BOL', league: BOLIVIA, cups: [COPA_BOLIVIA] }, { code: 'VEN', league: VENEZUELA, cups: [] },
];
