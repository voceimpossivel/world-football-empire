import type { Conduct, Source, Stage } from './tournament.ts';
import type { TableRule } from './standings.ts';
import type { Published } from './regulations.ts';

/** Primeira divisão dos outros nove países da Conmebol em 2027. O nome é o do catálogo de clubes. */
const TABLE: TableRule = { pointsWin: 3, pointsDraw: 1, tiebreakers: ['goal_difference', 'goals_for', 'wins'] };
const CONDUCT: Conduct = { yellows: 5, bench: 12 };
const GAPS = ['cinco amarelos para suspensão e banco de 12 não foram conferidos na regra do país', 'o desempate da classificação segue a ordem mais comum: saldo, gols e vitórias'];
const STAY = 'ninguém é rebaixado: a segunda divisão do país ainda não é jogada', BOTTOM = 'ninguém cai da segunda divisão: a terceira do país ainda não é jogada';
const AVERAGES = 'caem os dois últimos da tabela anual: a tabela de médias dos últimos anos, usada na vida real, não é calculada';
const at = (stage: string, from: number, to = from): Source => ({ stage, from, to }), annual = (from: number, to = from): Source => ({ annual: true, from, to }), winners = (stage: string): Source => ({ stage, take: 'winners' });
const losers = (stage: string): Source => ({ stage, take: 'losers' });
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
  awards: { campeao_apertura: [winners('apertura_final')], campeao_clausura: [winners('clausura_final')], relegated: [annual(29, 30)] },
  sources: ['https://www.airedesantafe.com.ar/deportes/liga-argentina-2027-como-se-jugara-que-cambios-tendra-el-torneo-y-cuando-empieza-n681330', 'https://lapaginamillonaria.com/river-plate/torneo-de-30-apertura-y-clausura-descensos-y-var-semiautomatico-asi-sera-la-liga-profesional-en-2027'],
  simplified: ['caem os dois últimos da tabela anual; na vida real, um sai dela e o outro da tabela de médias', 'a rodada de clássicos, que repete um jogo por turno, não é jogada: são 29 rodadas, e não 30', 'semifinal e final dos turnos têm mandante, e não campo neutro', RESEED],
});
const URUGUAY = make('Liga AUF', 16, {
  stages: [...halves(16, 2, 15, 30), decider('semifinal', [at('apertura', 1), at('clausura', 1)], 1), decider('final', [annual(1), winners('semifinal')], 2)], annual: ['apertura', 'clausura'], champion: winners('final'), awards: { relegated: [annual(14, 16)] },
  sources: ['https://rsssf.org/tablesu/uru2026.html', 'https://www.espn.com.ar/futbol/uruguay/nota/_/id/17673942/fixture-torneo-inicial-penarol-nacional-copa-liga-auf-2027-fecha-hora-resultados-partidos'],
  simplified: ['caem os três últimos da tabela anual: a tabela de médias, usada na vida real, não é calculada', 'a decisão do título segue 2026: não foi achada a de 2027', 'a Copa de la Liga não soma na tabela anual, como o Torneo Intermedio somava: não foi achada a regra nova'],
});
const COPA_AUF = make('Copa de la Liga AUF', 16, {
  stages: [{ key: 'grupos', kind: 'groups', from: [{ pool: 'clubes' }], groups: 2, legs: 1, table: TABLE }, ko('final', [at('grupos', 1)], 1)], champion: winners('final'),
  sources: ['https://www.espn.com.ar/futbol/uruguay/nota/_/id/17673942/fixture-torneo-inicial-penarol-nacional-copa-liga-auf-2027-fecha-hora-resultados-partidos'], simplified: ['as duas séries são sorteadas por potes, e não montadas pela tabela anterior'],
});
const CHILE = make('Liga de Primera', 16, {
  stages: [league()], champion: at('liga', 1), awards: { relegated: [at('liga', 15, 16)] }, sources: ['https://cooperativa.cl/noticias/site/artic/20261214/pags-amp/20261214202212.html', 'https://en.wikipedia.org/wiki/2026_Copa_de_la_Liga_(Chile)'],
  simplified: ['turno e returno como em 2026: não foi achado o regulamento de 2027'],
});
const COLOMBIA_HALF = (half: 'apertura' | 'clausura'): Stage[] => [
  { key: `${half}_quadrangular`, kind: 'groups', from: [at(half, 1, 8)], groups: 2, legs: 2, table: TABLE }, ko(`${half}_final`, [at(`${half}_quadrangular`, 1)], 2)];
const COLOMBIA = make('Liga DIMAYOR', 20, {
  stages: [...halves(20, 2, 19, 38, COLOMBIA_HALF('apertura')), ...COLOMBIA_HALF('clausura')], annual: ['apertura', 'clausura'], champion: winners('clausura_final'), awards: { primeiro_semestre: [winners('apertura_final')], relegated: [annual(19, 20)] },
  sources: ['https://minuto60.com/deportes/asi-se-jugara-liga-betplay-2027-sistema-juego-fecha-clasicos/20711'],
  simplified: [AVERAGES, SECOND, 'a rodada de clássicos não é jogada: são 19 rodadas por semestre, e não 20'],
});
const ECUADOR = make('LigaPro Serie A', 16, {
  stages: [league(), { key: 'permanencia', kind: 'groups', from: [at('liga', 13, 16)], groups: 1, legs: 2, table: TABLE, beside: true, carry: { stages: ['liga'] } }, ko('repescagem', [at('liga', 5, 12)], 1),
    ko('quartas', [at('liga', 1, 4), winners('repescagem')], 2), ko('semifinal', [winners('quartas')], 2), ko('final', [winners('semifinal')], 2)],
  champion: winners('final'), awards: { relegated: [at('permanencia', 3, 4)] }, sources: ['https://www.primicias.ec/deportes/ligapro-2027-nuevo-formato-equipos-cupos-internacionales-fixture-playoffs-copa-liga-139975/'],
  simplified: ['caem os dois últimos do quadrangular de permanência, que leva os pontos da primeira fase: o número foi tirado dos dois acessos da Serie B', 'repescagem em jogo único e as outras fases em ida e volta: a fonte não diz quantos jogos', 'a Copa de la Liga ainda não é jogada', RESEED],
});
const PERU = make('Liga 1', 18, {
  stages: [...halves(18, 2, 17, 34), ko('semifinal', [annual(1, 4)], 2), ko('final', [winners('semifinal')], 2)], annual: ['apertura', 'clausura'], champion: winners('final'), awards: { relegated: [annual(17, 18)] },
  sources: ['https://www.infobae.com/peru/deportes/2026/01/07/como-se-jugara-la-liga-1-2026-nuevo-formato-y-definicion-del-campeon-del-torneo-peruano/', 'https://libero.pe/futbol-peruano/liga-1/2026/12/25/liga-1-2027-formato-como-se-jugara-torneo-cuando-empieza-futbol-peruano-1953644'],
  simplified: ['caem dois: o número de 2027 ainda depende de quantos clubes terá a liga', 'formato de 2026: o de 2027 ainda não foi confirmado', 'quem vence os dois turnos também disputa o mata-mata, e não é campeão direto', 'mata-mata em ida e volta: a fonte não diz quantos jogos'],
});
const PARAGUAY = make('Copa de Primera', 12, {
  stages: [{ key: 'apertura', kind: 'groups', from: [{ pool: 'clubes' }], groups: 1, legs: 2, table: TABLE }, { key: 'clausura', kind: 'groups', from: [at('apertura', 1, 12)], groups: 1, legs: 2, table: TABLE, like: 'apertura' }],
  annual: ['apertura', 'clausura'], champion: at('clausura', 1), awards: { primeiro_semestre: [at('apertura', 1)], relegated: [annual(11, 12)] },
  sources: ['https://www.abc.com.py/deportes/futbol/2026/12/25/el-recorrido-del-campeonato-apertura-2027-que-arranca-el/'], simplified: [AVERAGES, SECOND, 'o Clausura repete a tabela de jogos do Apertura: a de 2027 ainda não saiu'],
});
const BOLIVIA = make('División Profesional', 16, {
  stages: [league()], champion: at('liga', 1), sources: ['https://diez.bo/futbol/la-temporada-2027-comenzara-con-el-torneo-de-grupos-y-dara-dos-premios-a-la-libertadores_1798076875', 'https://eju.tv/2026/12/torneos-para-2027-liga-copa-y-tambien-una-supercopa/'],
  simplified: [STAY, 'o regulamento de 2027 ainda depende de aprovação', 'empate em primeiro não leva a jogo extra', 'a Supercopa ainda não é jogada'],
});
const COPA_BOLIVIA = make('Torneio por grupos da Bolívia', 16, {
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

const neutralFinal = (key: string, from: Source[]): Stage => ({ ...ko(key, from, 1), extraTime: true, neutral: true } as Stage), byMerit = (key: string, from: Source[], legs: 1 | 2): Stage => ({ ...ko(key, from, legs), tie: ['merit'] } as Stage);
const ARGENTINA_2 = make('Primera Nacional', 36, {
  // Os vencedores das duas zonas decidem o primeiro acesso; quem perde entra nas quartas do Reducido, que dá o segundo.
  stages: [{ key: 'zonas', kind: 'groups', from: [{ pool: 'clubes' }], groups: 2, legs: 2, table: TABLE }, { ...neutralFinal('final', [at('zonas', 1)]), beside: true } as Stage, byMerit('reducido_oitavas', [at('zonas', 2, 8)], 1),
    byMerit('reducido_quartas', [losers('final'), winners('reducido_oitavas')], 2), byMerit('reducido_semifinal', [winners('reducido_quartas')], 2), neutralFinal('reducido_final', [winners('reducido_semifinal')])],
  champion: winners('final'), awards: { promoted: [winners('final'), winners('reducido_final')] },
  sources: ['https://www.vavel.com/ar/futbol-argentino/2026/12/01/1279871-como-funciona-ascenso-primera-nacional-final-reducido-ventaja-deportiva.html', 'https://mundoascenso.com.ar/noticia/172052'],
  simplified: [BOTTOM, 'o mata-mata segue a regra de 2026', 'as duas zonas são sorteadas, e não as publicadas', 'as duas rodadas entre zonas não são jogadas: são 34 rodadas, e não 36', 'nas oitavas do Reducido, melhor contra pior no geral, e não sempre entre zonas'],
});
const COLOMBIA_2 = make('Torneo DIMAYOR', 16, {
  // O campeão de cada semestre vai à grande final, que dá o primeiro acesso; quem ganha os dois sobe sem jogá-la.
  stages: [...halves(16, 2, 15, 30, COLOMBIA_HALF('apertura')), ...COLOMBIA_HALF('clausura'), decider('final', [winners('apertura_final'), winners('clausura_final')], 2),
    ko('repescagem', [{ annual: true, best: 2, besides: { stage: 'final', take: 'winners' } }], 2)],
  annual: ['apertura', 'clausura'], champion: winners('final'), awards: { promoted: [winners('final'), winners('repescagem')] },
  sources: ['https://espndeportes.espn.com/futbol/colombia/nota/_/id/12855333/asi-se-definen-dos-ascensos-colombia-liga-betplay-2024', 'https://www.vanguardia.com/deportes/futbol/2026/11/30/envigado-vs-real-cartagena-fechas-horarios-y-sedes-del-repechaje-que-definira-el-ultimo-ascenso-a-la-liga-betplay-2027/'],
  simplified: ['não há queda, como na vida real', 'formato de 2026: o de 2027 não foi achado', 'a repescagem é entre os dois melhores do ano sem o campeão; na vida real, o vice da grande final tem lugar garantido nela, ou sobe direto se fez a melhor campanha', 'a tabela do ano soma só a primeira fase de cada semestre', 'o número de rodadas por semestre não foi conferido'],
});
/** Departamentos do Peru, do Norte ao Sul. */
const PERU_NORTH = ['TUM', 'PIU', 'LOR', 'AMA', 'SAM', 'LAM', 'CAJ', 'LAL', 'ANC', 'UCA', 'HUC', 'PAS', 'JUN', 'CAL', 'LIM', 'HUV', 'ICA', 'AYA', 'APU', 'CUS', 'MDD', 'ARE', 'PUN', 'MOQ', 'TAC'];
const PERU_2: Published = { ...make('Liga 2', 18, {
  stages: [{ key: 'regional', kind: 'groups', from: [{ pool: 'clubes' }, { pool: 'reservas' }], groups: 2, legs: 2, table: TABLE, near: PERU_NORTH }, { key: 'grupos', kind: 'groups', from: [{ stage: 'regional', from: 1, to: 6, except: 'reservas' }], groups: 3, legs: 2, table: TABLE },
    ko('semifinal', [at('grupos', 1), { stage: 'grupos', from: 2, to: 2, best: 1 }], 2), { ...ko('repescagem', [losers('semifinal')], 1), beside: true } as Stage, { ...ko('final', [winners('semifinal')], 1), neutral: true } as Stage, ko('acesso', [losers('final'), winners('repescagem')], 1)],
  champion: winners('final'), awards: { promoted: [winners('final'), winners('acesso')] },
  sources: ['https://en.wikipedia.org/wiki/2026_Liga_2_(Peru)', 'https://libero.pe/futbol-peruano/liga-1/2026/11/16/controversial-formato-tiene-liga-2-definir-ascenso-liga-1-2027-1377664'],
  simplified: [BOTTOM, 'formato de 2026: o de 2027 não foi achado', 'os dois grupos seguem uma ordem de departamentos do Norte ao Sul, e não os publicados', 'os jogos únicos da final e das repescagens são suposição', 'a equipe filial não passa da primeira fase; na vida real, só não pode subir'],
}), pools: { clubes: 16, reservas: 2 } };
const CHILE_2 = make('Liga de Ascenso', 16, {
  // O campeão sobe direto; do segundo ao oitavo, a liguilla dá a outra vaga, e o vice só entra na semifinal.
  stages: [league(), ko('liguilla_quartas', [at('liga', 3, 8)], 2), ko('liguilla_semifinal', [at('liga', 2), winners('liguilla_quartas')], 2), ko('liguilla_final', [winners('liguilla_semifinal')], 2)],
  champion: at('liga', 1), awards: { promoted: [at('liga', 1), winners('liguilla_final')] },
  sources: ['https://es.wikipedia.org/wiki/Liga_de_Ascenso_de_Chile_2027', 'https://www.alairelibre.cl/futbol/primera-b/primera-b-2027-equipos-la-calera-udec-trasandino'],
  simplified: [BOTTOM, 'ida e volta em toda a liguilla é suposição', RESEED],
});
const PARAGUAY_2 = make('División Intermedia', 16, {
  stages: [league()], champion: at('liga', 1), awards: { promoted: [at('liga', 1, 2)] }, sources: ['https://es.wikipedia.org/wiki/División_Intermedia_2027'], simplified: [BOTTOM],
});
const URUGUAY_2 = make('Segunda División AUF', 14, {
  // O Torneo Competencia abre o ano e os pontos dele contam na tabela acumulada.
  stages: [{ key: 'competencia', kind: 'groups', from: [{ pool: 'clubes' }], groups: 2, legs: 1, table: TABLE }, { key: 'liga', kind: 'groups', from: [at('competencia', 1, 7)], groups: 1, legs: 2, table: TABLE, carry: { stages: ['competencia'] } },
    ko('semifinal', [at('liga', 3, 6)], 2), ko('final', [winners('semifinal')], 2)],
  order: [at('liga', 1, 14)], champion: at('liga', 1), awards: { promoted: [at('liga', 1, 2), winners('final')] },
  sources: ['https://es.wikipedia.org/wiki/Campeonato_Uruguayo_de_Segunda_División_2027'],
  simplified: [BOTTOM, 'a final do Torneo Competencia não é jogada, e o vencedor dele não tem lugar garantido no mata-mata: vão do terceiro ao sexto da tabela acumulada', 'as duas séries são sorteadas'],
});
const ECUADOR_2: Published = { ...make('LigaPro Serie B', 12, {
  stages: [{ key: 'liga', kind: 'groups', from: [{ pool: 'clubes' }, { pool: 'reservas' }], groups: 1, legs: 2, table: TABLE },
    { key: 'acesso', kind: 'groups', from: [at('liga', 1, 6)], groups: 1, legs: 2, table: TABLE, carry: { stages: ['liga'] }, beside: true }, { key: 'queda', kind: 'groups', from: [at('liga', 7, 12)], groups: 1, legs: 2, table: TABLE, carry: { stages: ['liga'] } }],
  order: [at('acesso', 1, 6), at('queda', 1, 6)], champion: at('acesso', 1), awards: { promoted: [{ stage: 'acesso', from: 1, to: 2, except: 'reservas' }] },
  sources: ['https://es.wikipedia.org/wiki/Serie_B_de_Ecuador_2027'], simplified: [BOTTOM],
}), pools: { clubes: 9, reservas: 3 } };

/** league: a divisão principal. second: a segunda, com o nome da lista no catálogo. cups: torneios dos mesmos clubes da principal. */
export const SOUTH_AMERICA: readonly { code: string; league: Published; second?: { list: string; league: Published }; cups: readonly Published[] }[] = [
  { code: 'ARG', league: ARGENTINA, second: { list: 'Primera Nacional', league: ARGENTINA_2 }, cups: [] }, { code: 'URU', league: URUGUAY, second: { list: 'Segunda División', league: URUGUAY_2 }, cups: [COPA_AUF] }, { code: 'CHI', league: CHILE, second: { list: 'Liga de Ascenso', league: CHILE_2 }, cups: [] }, { code: 'COL', league: COLOMBIA, second: { list: 'Torneo DIMAYOR', league: COLOMBIA_2 }, cups: [] },
  { code: 'ECU', league: ECUADOR, second: { list: 'LigaPro Serie B', league: ECUADOR_2 }, cups: [] }, { code: 'PER', league: PERU, second: { list: 'Liga 2', league: PERU_2 }, cups: [] }, { code: 'PAR', league: PARAGUAY, second: { list: 'División Intermedia', league: PARAGUAY_2 }, cups: [] }, { code: 'BOL', league: BOLIVIA, cups: [COPA_BOLIVIA] }, { code: 'VEN', league: VENEZUELA, cups: [] },
];
