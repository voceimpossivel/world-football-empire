import type { PlayOff } from './europe.ts';
import { LOWER } from './europe-lower.ts';
import type { Published } from './regulations.ts';
import type { TableRule } from './standings.ts';
import type { Conduct, GroupStage, Source, Stage } from './tournament.ts';
import { MLS_SPRINT } from './world.ts';

/**
 * A primeira divisão de outros países, de julho ou agosto a maio; a segunda, onde o jogo já a disputa, vem de europe-lower.ts. `version` é o ano em que a temporada acaba: 2027 é 2026–27.
 * Conferido em 30/12/2026.
 */
export interface EuropeanLeague {
  code: string;
  /** Nome da divisão no catálogo de clubes, que se repete entre países. */
  list: string;
  first: Published;
  /** Quem ganha a vaga `vaga_europeia` fica com esta colocação na distribuição das vagas da Uefa. */
  extra?: { place: number };
  /** A segunda divisão, com o nome da lista no catálogo, e os mata-matas entre as duas. */
  second?: { list: string; league: Published }; playoffs?: readonly PlayOff[];
}
type Tie = TableRule['tiebreakers'][number];
const table = (...tiebreakers: Tie[]): TableRule => ({ pointsWin: 3, pointsDraw: 1, tiebreakers });
const GOALS = table('goal_difference', 'goals_for', 'head_to_head'), DIRECT = table('head_to_head', 'goal_difference', 'goals_for');
const ISRAEL = table('goal_difference', 'wins', 'goals_for', 'head_to_head'), AUSTRIA = table('head_to_head', 'goal_difference', 'goals_for', 'wins', 'away_wins', 'away_goals'), DENMARK = table('goal_difference', 'goals_for', 'away_goals');
const at = (stage: string, from: number, to = from): Source => ({ stage, from, to });
const league = (rule: TableRule, legs: GroupStage['legs'] = 2): Stage => ({ key: 'liga', kind: 'groups', from: [{ pool: 'clubes' }], groups: 1, legs, table: rule });
/** Grupo por colocação, que continua a classificação da fase regular. Todos menos o último correm ao lado do seguinte. */
const split = (key: string, from: number, to: number, legs: 1 | 2, rule: TableRule, more: { half?: true; beside?: true } = {}): Stage =>
  ({ key, kind: 'groups', from: [at('liga', from, to)], groups: 1, legs, table: rule, carry: { stages: ['liga'], ...(more.half ? { half: true } : {}) }, ...(more.beside ? { beside: true } : {}) });
const conduct: Conduct = { yellows: 5, bench: 9, varFrom: 'liga' };

const ALONE = 'ninguém é rebaixado: a segunda divisão do país ainda não é jogada, e o mata-mata de permanência também não';
const COMMON = ['cinco amarelos suspendem por um jogo do começo ao fim, e o número de reservas no banco não foi conferido em fonte', 'a lista de inscritos por clube e o prazo dela não são aplicados',
  'os contratos acabam em 31 de dezembro, e não em 30 de junho, como na vida real', ALONE];
const PLAYOFF = 'o jogo extra por vaga europeia não é disputado: os participantes não foram achados em fonte';
const RESUME = 'a data da volta depois da pausa de inverno é estimada', DAYS = 'as datas da fase final são estimadas', TIES = 'a ordem dos critérios de desempate vem de uma fonte só', TIES_UNREAD = 'a ordem dos critérios de desempate não foi achada em fonte';
const wiki = (page: string): string => `https://en.wikipedia.org/wiki/2026%E2%80%9327_${page}`;
const one = (name: string, clubes: number, stages: Stage[], sources: string[], simplified: string[], more: Partial<Published> = {}): Published =>
  ({ name, version: 2027, pools: { clubes }, stages, conduct, champion: at('liga', 1), sources, simplified: [...simplified, ...COMMON], ...more });

/** Junta a segunda divisão de quem já a tem: a primeira passa a rebaixar. */
const withLower = (e: EuropeanLeague): EuropeanLeague => {
  const l = LOWER[e.code];
  if (!l) return e;
  const simplified = e.first.simplified!.filter((x) => x !== ALONE).concat(l.note ?? []);
  return { ...e, first: { ...e.first, awards: { ...e.first.awards, ...l.fall }, simplified }, second: { list: l.list, league: l.league }, ...(l.playoffs ? { playoffs: l.playoffs } : {}) };
};

export const EUROPE_SINGLE: readonly EuropeanLeague[] = ([
  { code: 'BEL', list: 'Pro League', first: one('Pro League da Bélgica', 18, [league(table('wins', 'goal_difference', 'goals_for', 'away_wins', 'away_difference', 'away_goals'))], [wiki('Belgian_Pro_League')], [RESUME]) },
  { code: 'TUR', list: 'Süper Lig', first: one('Süper Lig', 18, [league(DIRECT)], [wiki('S%C3%BCper_Lig')], [RESUME]) },
  // Três turnos e, depois, os seis de cima e os seis de baixo mais uma vez entre si.
  { code: 'SCO', list: 'Premiership', first: one('Premiership da Escócia', 12, [league(GOALS, 3), split('titulo', 1, 6, 1, GOALS, { beside: true }), split('permanencia', 7, 12, 1, GOALS)],
    ['https://spfl.co.uk/news/key-dates-for-season-202627', wiki('Scottish_Premiership')], [DAYS], { champion: at('titulo', 1), order: [at('titulo', 1, 6), at('permanencia', 1, 6)] }) },
  // Desde 2026–27 os pontos já não são divididos ao meio.
  { code: 'AUT', list: 'Bundesliga', extra: { place: 3 }, first: one('Bundesliga da Áustria', 12, [league(AUSTRIA), split('titulo', 1, 6, 2, AUSTRIA, { beside: true }), split('permanencia', 7, 12, 2, AUSTRIA),
    { key: 'vaga1', kind: 'knockout', from: [at('permanencia', 1), at('titulo', 4)], legs: 1, tie: ['penalties'], extraTime: true, pairing: 'bracket', host: 'first' },
    { key: 'vaga2', kind: 'knockout', from: [at('titulo', 3), { stage: 'vaga1', take: 'winners' }], legs: 2, tie: ['penalties'], extraTime: true, pairing: 'bracket', host: 'first' }],
    ['https://cdn.bundesliga.at/website_content/2026-06-17/BL1-Spielbetriebsrichtlinien_ab%2001072026.pdf', wiki('Austrian_Football_Bundesliga')], [DAYS, 'o terceiro colocado escolhe em qual dos dois jogos da vaga europeia é mandante; aqui a ordem é sempre a mesma', 'a troca de vagas quando o campeão da copa está entre eles não é aplicada'],
    { champion: at('titulo', 1), awards: { vaga_europeia: [{ stage: 'vaga2', take: 'winners' }] }, order: [at('titulo', 1, 6), at('permanencia', 1, 6)] }) },
  { code: 'SUI', list: 'Super League', first: one('Super League da Suíça', 12, [league(GOALS, 3), split('titulo', 1, 6, 1, GOALS, { beside: true }), split('permanencia', 7, 12, 1, GOALS)],
    [wiki('Swiss_Super_League')], [DAYS], { champion: at('titulo', 1), order: [at('titulo', 1, 6), at('permanencia', 1, 6)] }) },
  { code: 'GRE', list: 'Super League', first: one('Super League da Grécia', 14, [league(DIRECT), split('titulo', 1, 4, 2, DIRECT, { beside: true }), split('europa', 5, 8, 2, DIRECT, { half: true, beside: true }), split('permanencia', 9, 14, 2, DIRECT)],
    [wiki('Super_League_Greece')], [RESUME, TIES, 'os pontos levados a cada grupo seguem a regra de 2025–26'], { champion: at('titulo', 1), order: [at('titulo', 1, 4), at('europa', 1, 4), at('permanencia', 1, 6)] }) },
  { code: 'DEN', list: 'Superliga', extra: { place: 4 }, first: one('Superliga da Dinamarca', 12, [league(DENMARK), split('titulo', 1, 6, 2, DENMARK, { beside: true }), split('permanencia', 7, 12, 2, DENMARK),
    { key: 'vaga1', kind: 'knockout', from: [at('titulo', 4), at('permanencia', 1)], legs: 1, tie: ['penalties'], extraTime: true, pairing: 'bracket', host: 'first' }],
    ['https://divisionsforeningen.dk/wp-content/uploads/2026/03/Datoplan-Foraar-2027.pdf', wiki('Danish_Superliga')], [DAYS], { champion: at('titulo', 1), awards: { vaga_europeia: [{ stage: 'vaga1', take: 'winners' }] }, order: [at('titulo', 1, 6), at('permanencia', 1, 6)] }) },
  // Depois da divisão, o primeiro desempate são os pontos da fase regular.
  { code: 'CZE', list: 'Primeira Liga', first: one('Primeira Liga da Tchéquia', 16, [league(DIRECT), split('titulo', 1, 6, 1, table('before', 'head_to_head', 'goal_difference', 'goals_for'), { beside: true }), split('permanencia', 11, 16, 1, table('before', 'head_to_head', 'goal_difference', 'goals_for'))],
    [wiki('Czech_First_League')], [DAYS, RESUME, 'a ordem dos desempates depois da divisão, com os pontos da fase regular primeiro, tem uma fonte só', 'os clubes do sétimo ao décimo não jogam depois da fase regular: o formato do grupo deles não foi confirmado'], { champion: at('titulo', 1), order: [at('titulo', 1, 6), at('liga', 7, 10), at('permanencia', 1, 6)] }) },
  { code: 'POL', list: 'Ekstraklasa', first: one('Ekstraklasa', 18, [league(DIRECT)], [wiki('Ekstraklasa')], [RESUME]) },
  { code: 'CRO', list: 'HNL', first: one('HNL da Croácia', 10, [league(DIRECT, 4)], [wiki('Croatian_Football_League')], [RESUME]) },
  { code: 'HUN', list: 'NB I', first: one('NB I da Hungria', 12, [league(table('wins', 'goal_difference', 'goals_for', 'head_to_head'), 3)], [wiki('Nemzeti_Bajnoks%C3%A1g_I'), 'https://infostart.hu/sport/2026/12/23/itt-az-nb-i-menetrendje-ekkor-jonnek-a-rangadok'], [TIES]) },
  { code: 'UKR', list: 'Premier Liga', first: one('Premier Liga da Ucrânia', 16, [league(DIRECT)], [wiki('Ukrainian_Premier_League'), 'https://glavcom.ua/sport/news/kalendar-matchiv-upl-sezonu-202627-ukrajinske-klasichne-ta-borotba-za-chempionstvo-1130917.html'], [TIES]) },
  // Os pontos da fase regular vão inteiros para a final.
  { code: 'SRB', list: 'Superliga', first: one('Superliga da Sérvia', 14, [league(DIRECT), split('titulo', 1, 6, 1, DIRECT, { beside: true }), split('permanencia', 7, 14, 1, DIRECT)],
    ['https://superbet.rs/wiki/kako-funkcionise', 'https://srbijasport.net/vest/superliga-srbije/91292-superliga-sa-14-klubova-vec-od-naredne-sezone---evo-sta-se-sve-menja', wiki('Serbian_SuperLiga')], [DAYS, TIES, 'a redução para 12 clubes em 2027–28 não é aplicada'],
    { champion: at('titulo', 1), order: [at('titulo', 1, 6), at('permanencia', 1, 8)] }) },
  // Metade dos pontos, arredondada para cima. O melhor dos dois primeiros de baixo enfrenta o quarto por uma vaga.
  { code: 'ROU', list: 'Liga I', extra: { place: 4 }, first: one('Liga I da Romênia', 16, [league(DIRECT), split('titulo', 1, 6, 2, DIRECT, { half: true, beside: true }), split('permanencia', 7, 16, 1, DIRECT, { half: true }),
    { key: 'vaga1', kind: 'knockout', from: [at('permanencia', 1, 2)], legs: 1, tie: ['penalties'], extraTime: true, pairing: 'bracket', host: 'first' },
    { key: 'vaga2', kind: 'knockout', from: [at('titulo', 4), { stage: 'vaga1', take: 'winners' }], legs: 1, tie: ['penalties'], extraTime: true, pairing: 'bracket', host: 'first' }],
    [wiki('Liga_I'), 'https://golazo.ro/liga-1-frf-lpf-calendar-173304'], [DAYS, 'nos grupos finais o desempate começa pelo confronto direto; o meio ponto do arredondamento e os pontos da fase regular não contam', 'a vaga europeia extra é sempre disputada pelo quarto colocado, mesmo quando a copa muda a distribuição'],
    { champion: at('titulo', 1), awards: { vaga_europeia: [{ stage: 'vaga2', take: 'winners' }] }, order: [at('titulo', 1, 6), at('permanencia', 1, 10)] }) },
  // A Uefa suspende os clubes russos: a liga não dá vaga europeia.
  { code: 'RUS', list: 'Premier Liga', first: one('Premier Liga da Rússia', 16, [league(table('head_to_head', 'wins', 'goal_difference', 'goals_for', 'away_wins', 'away_goals'))], [wiki('Russian_Premier_League'), 'https://www.rsssf.org/tablesr/rus2027.html'], []) },
  { code: 'BUL', list: 'Primeira Liga', first: one('Primeira Liga da Bulgária', 14, [league(DIRECT), split('titulo', 1, 4, 2, DIRECT, { beside: true }), split('europa', 5, 8, 2, DIRECT, { beside: true }), split('permanencia', 9, 14, 1, DIRECT)],
    [wiki('First_Professional_Football_League_(Bulgaria)'), 'https://topsport.bg/parva-liga/noviyat-sezon-v-parva-liga-zapochva-sled-kraya-na-svetovnoto-parvenstvo.html'], [RESUME, DAYS, 'levar todos os pontos da fase regular para os grupos é suposição: a fonte não diz', PLAYOFF],
    { champion: at('titulo', 1), order: [at('titulo', 1, 4), at('europa', 1, 4), at('permanencia', 1, 6)] }) },
  { code: 'SVK', list: 'Primeira Liga', first: one('Primeira Liga da Eslováquia', 12, [league(DIRECT), split('titulo', 1, 6, 2, DIRECT, { beside: true }), split('permanencia', 7, 12, 2, DIRECT)],
    [wiki('Slovak_First_Football_League'), 'https://www.nikeliga.sk/clanok/4784-majster-zacne-u-novacika-pozname-program-nike-ligy-2026-2027', 'https://7sport.sk/futbal/1-slovenska-futbalova-liga-kompletny-prehlad'], [PLAYOFF, 'os gols fora no confronto direto não entram no desempate'],
    { champion: at('titulo', 1), order: [at('titulo', 1, 6), at('permanencia', 1, 6)] }) },
  { code: 'SVN', list: 'PrvaLiga', first: one('PrvaLiga da Eslovênia', 10, [league(DIRECT, 4)], [wiki('Slovenian_PrvaLiga')], [RESUME]) },
  { code: 'ISR', list: 'Ligat ha’Al', first: one('Ligat ha’Al de Israel', 14, [league(ISRAEL), split('titulo', 1, 6, 2, ISRAEL, { beside: true }), split('permanencia', 7, 14, 1, ISRAEL)],
    [wiki('Israeli_Premier_League'), 'https://en.wikipedia.org/wiki/Israeli_Premier_League'], [DAYS, 'os turnos da fase final e os pontos levados inteiros seguem a regra geral da liga, sem confirmação para 2026–27'], { champion: at('titulo', 1), order: [at('titulo', 1, 6), at('permanencia', 1, 8)] }) },
  { code: 'CYP', list: 'Primeira Divisão', first: one('Primeira Divisão de Chipre', 14, [league(DIRECT), split('titulo', 1, 6, 2, DIRECT, { beside: true }), split('permanencia', 7, 14, 1, DIRECT)],
    [wiki('Cypriot_First_Division'), 'https://www.cfa.com.cy/Gr/news/53560'], [DAYS, 'os dois turnos do grupo do título não foram confirmados'], { champion: at('titulo', 1), order: [at('titulo', 1, 6), at('permanencia', 1, 8)] }) },
] as EuropeanLeague[]).map(withLower);

const CONTINENT = 'o torneio continental de clubes de lá ainda não é jogado', FOREIGN = 'o limite de estrangeiros não é aplicado', GULF = 'a volta depois da Copa da Ásia é estimada, e a mesma pausa se repete todo ano', END = 'a data da última rodada é estimada', CUP = 'a pausa da Copa da Ásia e a volta são estimadas, e a mesma pausa se repete todo ano';
const far = (name: string, clubes: number, stages: Stage[], sources: string[], simplified: string[], more: Partial<Published> = {}): Published => one(name, clubes, stages, sources, [...simplified, CONTINENT, FOREIGN], more);
/** Fora da Europa, as ligas que também atravessam o ano. Mesmas regras de virada; não dão vaga na Uefa. */
export const WORLD_AUTUMN: readonly EuropeanLeague[] = ([
  { code: 'JPN', list: 'J1 League', first: far('J1 League do Japão', 20, [league(GOALS)], ['https://www.jleague.jp/en/outline/j1/'], []) },
  { code: 'KSA', list: 'Pro League', first: far('Saudi Pro League', 18, [league(DIRECT)], [wiki('Saudi_Pro_League')], [TIES_UNREAD, GULF]) },
  { code: 'QAT', list: 'Stars League', first: far('Stars League do Catar', 12, [league(GOALS)], [wiki('Qatar_Stars_League')], [TIES, GULF]) },
  { code: 'UAE', list: 'Pro League', first: far('Pro League dos Emirados', 14, [league(DIRECT)], [wiki('UAE_Pro_League')], [TIES, GULF, END]) },
  { code: 'AUS', list: 'A-League Men', first: far('A-League da Austrália', 12, [league(table('goal_difference', 'goals_for', 'wins', 'head_to_head')),
    { key: 'eliminatoria', kind: 'knockout', from: [at('liga', 3, 6)], legs: 1, tie: ['penalties'], extraTime: true, pairing: 'ranked', host: 'merit' },
    { key: 'semifinal', kind: 'knockout', from: [at('liga', 1, 2), { stage: 'eliminatoria', take: 'winners' }], legs: 2, tie: ['penalties'], extraTime: true, pairing: 'ranked', host: 'merit' },
    { key: 'final', kind: 'knockout', from: [{ stage: 'semifinal', take: 'winners' }], legs: 1, tie: ['penalties'], extraTime: true, pairing: 'ranked', host: 'merit' }],
    [wiki('A-League_Men')], [DAYS, 'cada clube joga 22 vezes, e não 26: as quatro rodadas a mais da vida real, contra adversários escolhidos, não são jogadas'], { champion: { stage: 'final', take: 'winners' } }) },
  { code: 'EGY', list: 'Premier League', first: far('Premier League do Egito', 20, [league(DIRECT, 1), split('titulo', 1, 6, 1, DIRECT, { beside: true }), split('permanencia', 7, 20, 1, DIRECT)],
    ['https://english.ahram.org.eg/UI/Front/Inner.aspx?NewsContentID=585870', 'https://misrconnect.com/en/news/sports-news/egyptian-premier-league-2026-2027-date-format'], [DAYS, TIES_UNREAD, 'levar todos os pontos da primeira fase para a segunda é suposição: a fonte não diz'],
    { champion: at('titulo', 1), order: [at('titulo', 1, 6), at('permanencia', 1, 14)] }) },
  { code: 'MAR', list: 'Botola Pro', first: far('Botola Pro do Marrocos', 16, [league(table('head_to_head', 'goal_difference', 'wins', 'goals_for'))], [wiki('Botola_Pro')], [END]) },
  { code: 'RSA', list: 'Premiership', first: far('Premiership da África do Sul', 16, [league(GOALS)], [wiki('South_African_Premiership'), 'https://diskizone.com/leagues/betway-premiership-2'], [TIES_UNREAD]) },
  { code: 'TUN', list: 'Ligue 1', first: far('Ligue 1 da Tunísia', 16, [league(DIRECT)], ['https://fr.wikipedia.org/wiki/Championnat_de_Tunisie_de_football_2026-2027', 'https://www.webdo.tn/fr/actualite/sport/le-calendrier-des-journees-de-ligue-1-pour-la-saison-2026-2027/401856/'], [TIES, END]) },
  { code: 'ALG', list: 'Ligue 1', first: far('Ligue 1 da Argélia', 16, [league(DIRECT)], ['https://lagazettedufennec.com/nouvelle-saison-de-la-ligue-1-mobilis-le-calendrier-complet/', wiki('Algerian_Ligue_Professionnelle_1')], ['depois do confronto direto vale o saldo geral, e não o do primeiro turno, como na regra']) },
  { code: 'IRN', list: 'Pro League', first: far('Pro League do Irã', 18, [league(DIRECT)], [wiki('Persian_Gulf_Pro_League'), 'https://www.varzesh3.com/news/2389963/'], [CUP, END, 'a liga não encolhe para 16 clubes em 2027–28']) },
  // Treze clubes: um folga por rodada. O campeão é o da tabela; a ISL Cup, dos seis primeiros, vem depois.
  { code: 'IND', list: 'Super League', first: far('Super League da Índia', 13, [league(GOALS),
    { key: 'eliminatoria', kind: 'knockout', from: [at('liga', 3, 6)], legs: 1, tie: ['penalties'], extraTime: true, pairing: 'ranked', host: 'merit' },
    { key: 'semifinal', kind: 'knockout', from: [at('liga', 1, 2), { stage: 'eliminatoria', take: 'winners' }], legs: 2, tie: ['penalties'], extraTime: true, pairing: 'ranked', host: 'merit' },
    { key: 'final', kind: 'knockout', from: [{ stage: 'semifinal', take: 'winners' }], legs: 1, tie: ['penalties'], extraTime: true, pairing: 'ranked', host: 'merit' }],
    [wiki('Indian_Super_League')], [DAYS, END, 'o campeão do país é o primeiro da tabela; a fonte não diz qual dos dois títulos é o nacional', 'prorrogação e pênaltis na ISL Cup são suposição'], { awards: { isl_cup: [{ stage: 'final', take: 'winners' }] } }) },
  { code: 'THA', list: 'Thai League 1', first: far('Thai League 1', 16, [league(GOALS)], [wiki('Thai_League_1'), 'https://soccerthai.com/league/thai-league-1/'], [CUP]) },
  { code: 'IDN', list: 'Super League', first: far('Super League da Indonésia', 18, [league(DIRECT)], [wiki('Super_League_(Indonesia)')], [CUP]) },
] as EuropeanLeague[]).map(withLower);
/** Todas as ligas de uma divisão que atravessam o ano. */
/** A MLS nasce com o mundo na temporada curta de 2027, ainda por começar, e reabre em julho como as outras. */
export const AUTUMN_SINGLE: readonly EuropeanLeague[] = [...EUROPE_SINGLE, ...WORLD_AUTUMN, { code: 'USA', list: MLS_SPRINT.name, first: MLS_SPRINT }];
