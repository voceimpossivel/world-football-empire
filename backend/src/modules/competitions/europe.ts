import type { Published } from './regulations.ts';
import type { TableRule } from './standings.ts';
import type { Conduct, KnockoutStage, Source, Stage } from './tournament.ts';

/**
 * As duas primeiras divisões dos sete países da Europa que o jogo disputa, de agosto a maio. `version` é o ano em que a temporada acaba: 2027 é 2026–27.
 * Conferido em 30/12/2026.
 */
type Tie = TableRule['tiebreakers'][number];
const table = (...tiebreakers: Tie[]): TableRule => ({ pointsWin: 3, pointsDraw: 1, tiebreakers });
/** Saldo primeiro: Inglaterra, Alemanha e Holanda. */
const GOALS = table('goal_difference', 'goals_for', 'head_to_head'), DIRECT = table('head_to_head', 'goal_difference', 'goals_for');
const at = (from: number, to = from, except?: string): Source => ({ stage: 'liga', from, to, ...(except ? { except } : {}) });
const winners = (stage: string): Source => ({ stage, take: 'winners' });
const ko = (key: string, from: Source[], legs: 1 | 2, { extraTime = true, ...more }: Partial<Omit<KnockoutStage, 'extraTime'>> & { extraTime?: boolean } = {}): Stage =>
  ({ key, kind: 'knockout', from, legs, tie: ['penalties'], ...(extraTime ? { extraTime } : {}), pairing: 'ranked', host: 'merit', ...more });
const league = (rule: TableRule, ...pools: string[]): Stage => ({ key: 'liga', kind: 'groups', from: (pools.length ? pools : ['clubes']).map((pool) => ({ pool })), groups: 1, legs: 2, table: rule });
const conduct = (bench: number, varFrom?: string): Conduct => ({ yellows: 5, bench, ...(varFrom ? { varFrom } : {}) });

const CARDS = 'cinco amarelos suspendem por um jogo do começo ao fim: os prazos em que a contagem zera, os limites seguintes e as regras próprias de cada país não são aplicados';
const FILES = 'a lista de inscritos por clube e o prazo dela não são aplicados', SQUADS = 'os contratos acabam em 31 de dezembro, e não em 30 de junho, como na vida real';
const BENCH = 'o número de reservas no banco não foi conferido em fonte';
const THIRD = 'ninguém é rebaixado: a terceira divisão do país ainda não é jogada', RESEED = 'depois da fase preliminar, os cruzamentos são refeitos: o terceiro pega o classificado de pior campanha';
const PLACES = 'as vagas europeias mostram só as da liga: as das copas e a vaga extra por desempenho não entram';
const COMMON = [CARDS, FILES, SQUADS, BENCH];

/** Decisão entre a primeira e a segunda divisão: o campeão joga a primeira no ano seguinte. */
export interface PlayOff { regulation: Published; /** Vagas que levam a ela, pelo caminho de entrada. */ from: { primeira: string; segunda: string } }
/** Da terceira divisão para baixo, para quem cria o mundo com elas: `second` é a segunda divisão com queda. */
export interface LowerDivisions { second: Published; leagues: readonly Published[]; /** Entre a segunda, no lugar da primeira, e a terceira. */ playoff?: PlayOff }
export interface EuropeanCountry { code: string; first: Published; second: Published; playoff?: PlayOff; lower?: LowerDivisions }

const ENG_1: Published = {
  name: 'Premier League', version: 2027, pools: { clubes: 20 }, stages: [league(GOALS)], conduct: conduct(9, 'liga'), champion: at(1),
  awards: { relegated: [at(18, 20)] }, outlook: { champions_league: [at(1, 4)], europa_league: [at(5)] },
  sources: ['https://www.premierleague.com/en/news/4468487/dates-for-202627-premier-league-season-confirmed'], simplified: [PLACES, ...COMMON],
};
const ENG_2: Published = {
  name: 'EFL Championship', version: 2027, pools: { clubes: 24 },
  stages: [league(GOALS), ko('eliminatoria', [at(5, 8)], 1), ko('semifinal', [at(3, 4), winners('eliminatoria')], 2), ko('final', [winners('semifinal')], 1, { neutral: true })],
  conduct: conduct(9, 'eliminatoria'), champion: at(1), awards: { promoted: [at(1, 2), winners('final')] },
  sources: ['https://www.si.com/soccer/2026-27-championship-playoffs-fixtures-dates-teams', 'https://www.skysports.com/football/news/12040/13515549/championship-play-offs-efl-confirms-expansion-from-four-to-six-teams-from-2026-27-season-onwards'],
  simplified: ['o mando do jogo único e do jogo de volta, do mais bem colocado, é suposição', RESEED, 'o árbitro de vídeo só nos mata-matas é suposição', THIRD, ...COMMON],
};
const EFL = 'https://en.wikipedia.org/wiki/2026%E2%80%9327_English_Football_League';
/** Divisão inglesa abaixo da segunda: vagas diretas, mata-mata dos quatro seguintes e quantos caem. */
const efl = (name: string, direct: number, down: Source[], source: string, simplified: string[]): Published => ({
  name, version: 2027, pools: { clubes: 24 }, stages: [league(GOALS), ko('semifinal', [at(direct + 1, direct + 4)], 2), ko('final', [winners('semifinal')], 1, { neutral: true })],
  conduct: conduct(9), champion: at(1), awards: { promoted: [at(1, direct), winners('final')], ...(down.length ? { relegated: down } : {}) },
  sources: [EFL, source], simplified: ['as datas do mata-mata são suposição: a liga ainda não as anunciou', ...simplified, ...COMMON],
});
const ENG_LOWER: LowerDivisions = {
  second: { ...ENG_2, awards: { ...ENG_2.awards, relegated: [at(22, 24)] }, simplified: ENG_2.simplified.filter((s) => s !== THIRD) },
  leagues: [
    efl('EFL League One', 2, [at(21, 24)], 'https://www.si.com/soccer/2026-27-league-one-playoffs-fixtures-dates-teams', []),
    efl('EFL League Two', 3, [], 'https://www.si.com/soccer/2026-27-league-two-playoffs-fixtures-dates-teams', ['ninguém é rebaixado: a quinta divisão do país ainda não é jogada']),
  ],
};
const ESP_1: Published = {
  name: 'La Liga', version: 2027, pools: { clubes: 20 }, stages: [league(DIRECT)], conduct: conduct(12, 'liga'), champion: at(1),
  awards: { relegated: [at(18, 20)] }, outlook: { champions_league: [at(1, 4)], europa_league: [at(5)], conference_league: [at(6)] },
  sources: ['https://rfef.es/es/noticias/la-temporada-202627-ya-tiene-establecidas-sus-fechas-clave'], simplified: [PLACES, ...COMMON],
};
const ESP_2: Published = {
  name: 'Segunda División', version: 2027, pools: { clubes: 20, reservas: 2 },
  stages: [league(DIRECT, 'clubes', 'reservas'), ko('semifinal', [at(3, 6, 'reservas')], 2, { tie: ['merit'], extraTime: false }), ko('final', [winners('semifinal')], 2, { tie: ['merit'], extraTime: false })],
  conduct: conduct(12, 'liga'), champion: at(1), awards: { promoted: [at(1, 2, 'reservas'), winners('final')] },
  sources: ['https://rfef.es/es/noticias/la-temporada-202627-ya-tiene-establecidas-sus-fechas-clave'],
  simplified: ['empate no mata-mata passa direto o mais bem colocado, sem a prorrogação que há antes', THIRD, ...COMMON],
};
const ITA_1: Published = {
  name: 'Serie A', version: 2027, pools: { clubes: 20 }, stages: [league(DIRECT)], conduct: conduct(12, 'liga'), champion: at(1),
  awards: { relegated: [at(18, 20)] }, outlook: { champions_league: [at(1, 4)], europa_league: [at(5)], conference_league: [at(6)] },
  sources: ['https://www.tuttomercatoweb.com/serie-a/serie-a-e-coppa-italia-le-date-ufficiali-della-stagione-2026-2027-il-campionato-parte-il-23-agosto-2238071'],
  simplified: ['o jogo extra que decide título ou queda entre empatados em pontos não é jogado', PLACES, ...COMMON],
};
const ITA_2: Published = {
  name: 'Serie B', version: 2027, pools: { clubes: 20 },
  stages: [league(DIRECT), ko('preliminar', [at(5, 8)], 1, { tie: ['merit'], extraTime: false }), ko('semifinal', [at(3, 4), winners('preliminar')], 2, { tie: ['merit'], extraTime: false }), ko('final', [winners('semifinal')], 2, { tie: ['merit'], extraTime: false })],
  conduct: conduct(12, 'liga'), champion: at(1), awards: { promoted: [at(1, 2), winners('final')] },
  sources: ['https://www.diretta.it/news/calcio-serie-b-serie-b-2026-27-guida-completa-date-regolamento-squadre-spareggi-e-dove-vedere-il-campionato/AZgsAS7D/', 'https://www.tuttomercatoweb.com/serie-b/assemblea-lega-b-decise-le-date-di-playoff-e-playout-ecco-il-calendario-della-stagione-sportiva-26-27-2223632'],
  simplified: ['o terceiro com 15 pontos ou mais sobre o quarto subiria sem jogar: aqui há sempre o mata-mata', 'empate no mata-mata passa o mais bem colocado, sem a prorrogação que há em parte dos jogos', RESEED, 'o playout não é jogado', THIRD, ...COMMON],
};
const GER_1: Published = {
  name: 'Bundesliga', version: 2027, pools: { clubes: 18 }, stages: [league(GOALS)], conduct: conduct(9, 'liga'), champion: at(1),
  awards: { relegated: [at(17, 18)], permanencia: [at(16)] }, outlook: { champions_league: [at(1, 4)], europa_league: [at(5)], conference_league: [at(6)] },
  sources: ['https://www.bundesliga.com/en/bundesliga/news/calendar-for-2026-27-season-world-cup-34676'], simplified: [PLACES, ...COMMON],
};
const GER_2: Published = {
  name: '2. Bundesliga', version: 2027, pools: { clubes: 18 }, stages: [league(GOALS)], conduct: conduct(9, 'liga'), champion: at(1), awards: { promoted: [at(1, 2)], acesso_playoff: [at(3)] },
  sources: ['https://www.bundesliga.com/en/bundesliga/news/calendar-for-2026-27-season-world-cup-34676'], simplified: [THIRD, ...COMMON],
};
const FRA_1: Published = {
  name: 'Ligue 1', version: 2027, pools: { clubes: 18 }, stages: [league(table('goal_difference', 'head_to_head', 'goals_for'))], conduct: conduct(9, 'liga'), champion: at(1),
  awards: { relegated: [at(17, 18)], permanencia: [at(16)] }, outlook: { champions_league: [at(1, 3)], champions_league_previa: [at(4)], europa_league: [at(5)], conference_league: [at(6)] },
  sources: ['https://ligue1.com/fr/articles/l1_article_3793-calendrier-26-27-reprise-fixee-le-week-end-du-23-aout'], simplified: ['a ordem dos critérios de desempate não foi conferida em fonte', PLACES, ...COMMON],
};
const FRA_2: Published = {
  name: 'Ligue 2', version: 2027, pools: { clubes: 18 },
  stages: [league(table('goal_difference', 'head_to_head', 'goals_for')), ko('playoff1', [at(4, 5)], 1), ko('playoff2', [at(3), winners('playoff1')], 1)],
  conduct: conduct(9, 'playoff1'), champion: at(1), awards: { promoted: [at(1, 2)], acesso_playoff: [winners('playoff2')] },
  sources: ['https://ligue1.com/fr/articles/l1_article_3795-calendrier-26-27-reprise-fixee-le-week-end-du-8-aout-l2'],
  simplified: ['a ordem dos critérios de desempate não foi conferida em fonte', 'a prorrogação e o árbitro de vídeo no mata-mata são suposição', THIRD, ...COMMON],
};
const POR_RULE = table('head_to_head', 'goal_difference', 'wins', 'goals_for');
const POR_1: Published = {
  name: 'Primeira Liga', version: 2027, pools: { clubes: 18 }, stages: [league(POR_RULE)], conduct: conduct(9, 'liga'), champion: at(1),
  awards: { relegated: [at(17, 18)], permanencia: [at(16)] }, outlook: { champions_league: [at(1, 2)], champions_league_previa: [at(3)], europa_league: [at(4)], conference_league: [at(5)] },
  sources: ['https://www.record.pt/futebol/futebol-nacional/amp/fpf-e-liga-confirmam-calendarios-de-2026-27-saiba-quando-comecam-e-terminam-todas-as-competicoes'],
  simplified: ['a ordem dos critérios de desempate não foi conferida em fonte', 'a divisão das vagas europeias não foi conferida', PLACES, ...COMMON],
};
const POR_2: Published = {
  name: 'Liga Portugal 2', version: 2027, pools: { clubes: 15, reservas: 3 }, stages: [league(POR_RULE, 'clubes', 'reservas')], conduct: conduct(9), champion: at(1),
  awards: { promoted: [at(1, 2, 'reservas')], acesso_playoff: [at(3, 3, 'reservas')] },
  sources: ['https://www.record.pt/futebol/futebol-nacional/amp/fpf-e-liga-confirmam-calendarios-de-2026-27-saiba-quando-comecam-e-terminam-todas-as-competicoes'],
  simplified: ['a ordem dos critérios de desempate e a falta de árbitro de vídeo não foram conferidas em fonte', THIRD, ...COMMON],
};
const KNVB = 'https://www.knvb.nl/downloads/bestand/30197/doc', NL_DATES = 'https://eredivisie.com/news/eredivisie-match-calendar-for-the-2026-27-season-confirmed/';
const NED_1: Published = {
  name: 'Eredivisie', version: 2027, pools: { clubes: 18 }, stages: [league(GOALS)], conduct: conduct(12, 'liga'), champion: at(1),
  awards: { relegated: [at(17, 18)], permanencia: [at(16)] }, outlook: { champions_league: [at(1, 2)], champions_league_previa: [at(3)], europa_league: [at(4)] },
  sources: [NL_DATES, KNVB], simplified: ['o mata-mata do quinto ao oitavo por uma vaga europeia não é jogado', 'a divisão das vagas europeias não foi conferida', PLACES, ...COMMON],
};
const NED_2: Published = {
  name: 'Eerste Divisie', version: 2027, pools: { clubes: 16, reservas: 4 }, stages: [league(GOALS, 'clubes', 'reservas'), ko('playoff1', [at(3, 8, 'reservas')], 2)],
  conduct: conduct(12, 'playoff1'), champion: at(1), awards: { promoted: [at(1, 2, 'reservas')], acesso_playoff: [winners('playoff1')] },
  sources: [NL_DATES, KNVB], simplified: ['entram no mata-mata os seis seguintes da tabela: os campeões de cada período não são contados', THIRD, ...COMMON],
};

const playoff = (name: string, segunda: number, stages: Stage[], sources: string[], simplified: string[], bench = 9): PlayOff => ({
  regulation: { name, version: 2027, pools: { primeira: 1, segunda }, stages, conduct: conduct(bench, stages[0]!.key), champion: winners('final'), sources, simplified: [...simplified, ...COMMON] },
  from: { primeira: 'permanencia', segunda: 'acesso_playoff' },
});
const last = (host: 'primeira' | 'segunda'): Stage => ko('final', [{ pool: 'primeira' }, { pool: 'segunda' }], 2, { host: { pool: host } });

const DFB = 'https://www.dfb.de/news/rahmenterminkalender-fuer-saison-2026/2027-festgelegt', LIGA_3 = 'https://en.wikipedia.org/wiki/2026%E2%80%9327_3._Liga';
const GER_LOWER: LowerDivisions = {
  second: { ...GER_2, awards: { ...GER_2.awards, relegated: [at(17, 18)], permanencia: [at(16)] }, simplified: GER_2.simplified.filter((s) => s !== THIRD) },
  leagues: [{
    name: '3. Liga', version: 2027, pools: { clubes: 18, reservas: 2 }, stages: [league(GOALS, 'clubes', 'reservas')], conduct: conduct(9), champion: at(1),
    awards: { promoted: [at(1, 2, 'reservas')], acesso_playoff: [at(3, 3, 'reservas')] }, sources: [DFB, LIGA_3],
    simplified: ['ninguém é rebaixado, e na vida real caem quatro: a quarta divisão do país ainda não é jogada', ...COMMON],
  }],
  playoff: playoff('Repescagem da 2. Bundesliga', 1, [last('primeira')], [DFB, 'https://www.dfb.de/news/detail/von-bundesliga-bis-3-liga-alle-infos-zu-den-relegationen-260997'], ['os dias são suposição', 'o jogo de volta na casa do clube da segunda divisão é o que vale nos últimos anos, não conferido para 2027']),
};

const NO_RESERVES = 'a equipe B não sobe nem cai: a vaga passa ao clube seguinte da tabela, porque o número delas em cada divisão é fixo no jogo', SEED = 'de 2027–28 em diante os grupos são sorteados, sem olhar a região';
const BEST = 'o campeão registrado é o primeiro colocado de melhor campanha entre os grupos: não há decisão entre eles';
const tables = (groups: number, rule: TableRule, ...pools: string[]): Stage => ({ key: 'liga', kind: 'groups', from: pools.map((pool) => ({ pool })), groups, legs: 2, table: rule });
const own = (stage: string, from: number, to = from): Source => ({ stage, from, to, except: 'reservas' });
/** Ordem final de uma divisão em grupos: todos os primeiros, todos os segundos e assim por diante. */
const mixed = (groups: number, size: number): Source[] => Array.from({ length: size }, (_, i) => ({ stage: 'liga', from: i + 1, to: i + 1, best: groups }));
const FFF = 'https://media.fff.fr/uploads/documents/reglements-sportif-l3-saison-2026-2027.pdf', FPF = 'https://www.fpf.pt/DownloadDocument.ashx?id=33177', CNL = 'https://rfef.es/sites/default/files/2026-06/2._CNL_Primera_Federacion_FINAL.pdf';
const FRA_LOWER: LowerDivisions = {
  second: { ...FRA_2, awards: { ...FRA_2.awards, relegated: [at(17, 18)], permanencia: [at(16)] }, simplified: FRA_2.simplified.filter((s) => s !== THIRD) },
  leagues: [{
    name: 'Ligue 3', version: 2027, pools: { clubes: 18 },
    stages: [league(table('goal_difference', 'head_to_head', 'goals_for', 'wins', 'away_wins')), ko('semifinal', [at(3, 6)], 1, { extraTime: false }), ko('final', [winners('semifinal')], 1, { extraTime: false })],
    conduct: conduct(7), champion: at(1), awards: { promoted: [at(1, 2)], acesso_playoff: [winners('final')] }, sources: [FFF],
    simplified: ['ninguém é rebaixado, e na vida real caem três: a quarta divisão do país ainda não é jogada', 'as datas do mata-mata são suposição', CARDS, FILES, SQUADS],
  }],
  playoff: playoff('Repescagem da Ligue 2', 1, [last('primeira')], [FFF], ['os dias são suposição']),
};
/** Vão ao título os quatro primeiros de cada série, do zero; os outros doze jogam em dois grupos. */
const POR_LOWER: LowerDivisions = {
  second: { ...POR_2, awards: { ...POR_2.awards, relegated: [at(14, 15, 'reservas')], permanencia: [at(13, 13, 'reservas')] }, simplified: [...POR_2.simplified.filter((s) => s !== THIRD), 'a queda dos dois últimos vem do regulamento da Liga 3, que põe o antepenúltimo na repescagem', NO_RESERVES] },
  leagues: [{
    name: 'Liga 3', version: 2027, pools: { clubes: 19, reservas: 1 },
    stages: [tables(2, table('head_to_head', 'goal_difference', 'wins', 'goals_for'), 'clubes', 'reservas'),
      { key: 'titulo', kind: 'groups', from: [{ stage: 'liga', from: 1, to: 4 }], groups: 1, legs: 2, table: table('head_to_head', 'goal_difference', 'wins', 'goals_for'), beside: true },
      { key: 'permanencia', kind: 'groups', from: [{ stage: 'liga', from: 5, to: 10 }], groups: 2, legs: 2, table: table('head_to_head', 'goal_difference', 'wins', 'goals_for') }],
    conduct: conduct(9), champion: { stage: 'titulo', from: 1, to: 1 }, awards: { promoted: [own('titulo', 1, 2)], acesso_playoff: [own('titulo', 3)] },
    order: [{ stage: 'titulo', from: 1, to: 8 }, { stage: 'permanencia', from: 1, to: 6 }], sources: [FPF],
    simplified: ['ninguém é rebaixado, e na vida real caem quatro: a quarta divisão do país ainda não é jogada', 'os doze de baixo começam a segunda fase do zero, sem a bonificação por colocação e por pontos, e os dois grupos deles são sorteados', 'as datas da segunda fase são suposição', NO_RESERVES, SEED, ...COMMON],
  }],
  playoff: playoff('Repescagem da Liga Portugal 2', 1, [last('primeira')], [FPF], ['os dias e o jogo de volta na casa do clube da segunda divisão são suposição']),
};
const ESP_LOWER: LowerDivisions = {
  second: { ...ESP_2, awards: { ...ESP_2.awards, relegated: [at(17, 20, 'reservas')] }, simplified: [...ESP_2.simplified.filter((s) => s !== THIRD), NO_RESERVES] },
  leagues: [{
    name: 'Primera Federación', version: 2027, pools: { clubes: 36, reservas: 4 },
    stages: [tables(2, DIRECT, 'clubes', 'reservas'), ko('semifinal', [own('liga', 2, 5)], 2, { pairing: 'crossed', tie: ['merit'], extraTime: false }), ko('final', [winners('semifinal')], 2, { tie: ['merit'], extraTime: false })],
    conduct: conduct(12), champion: { ...own('liga', 1), best: 1 } as Source, awards: { promoted: [own('liga', 1), winners('final')] }, order: mixed(2, 20), sources: [CNL, 'https://rfef.es/es/noticias/la-temporada-202627-ya-tiene-establecidas-sus-fechas-clave'],
    simplified: ['ninguém é rebaixado, e na vida real caem cinco de cada grupo: a quarta divisão do país ainda não é jogada', 'empate no mata-mata passa direto o mais bem colocado, sem a prorrogação que há antes', 'na final, o melhor classificado pega o pior', 'o pedido de revisão em vídeo dos treinadores não existe no jogo', BEST, NO_RESERVES, SEED, ...COMMON],
  }],
};
const merit = { tie: ['merit'], extraTime: false } as const;
/** O vigésimo oitavo do mata-mata seria o campeão da copa da divisão: no lugar dele vale a regra de quando ele já está classificado, com o melhor quarto adiantado e um décimo primeiro. */
const ITA_LOWER: LowerDivisions = {
  second: {
    ...ITA_2, stages: [ITA_2.stages[0]!, ko('playout', [at(16, 17)], 2, { ...merit, beside: true }), ...ITA_2.stages.slice(1)],
    awards: { ...ITA_2.awards, relegated: [at(18, 20), { stage: 'playout', take: 'losers' }] },
    simplified: [...ITA_2.simplified.filter((s) => s !== THIRD && s !== 'o playout não é jogado'), 'o playout é sempre jogado, qualquer que seja a distância em pontos, e os dias dele são suposição'],
  },
  leagues: [{
    name: 'Serie C', version: 2027, pools: { clubes: 57, reservas: 3 },
    stages: [tables(3, DIRECT, 'clubes', 'reservas'), ko('fase1', [own('liga', 5, 10)], 1, { ...merit, pairing: 'inside' }),
      ko('fase2', [{ ...own('liga', 4), best: 2, after: 1 } as Source, { ...own('liga', 11), best: 1 } as Source, winners('fase1')], 1, merit),
      ko('fase3', [own('liga', 3), { ...own('liga', 4), best: 1 } as Source, winners('fase2')], 2, merit), ko('quartas', [own('liga', 2), winners('fase3')], 2, merit),
      ko('semifinal', [winners('quartas')], 2), ko('final', [winners('semifinal')], 2)],
    conduct: conduct(12), champion: { ...own('liga', 1), best: 1 } as Source, awards: { promoted: [own('liga', 1), winners('final')] }, order: mixed(3, 20),
    sources: ['https://www.diretta.it/news/calcio-serie-c-girone-c-serie-c-2026-27-guida-completa-gironi-date-squadre-playoff-e-dove-vedere-il-campionato/pYuuKgY7/', 'https://quotescommessecalcio.com/playoff-serie-c/'],
    simplified: ['o mata-mata segue a fórmula das últimas temporadas: a de 2026–27 ainda não foi publicada, e os dias são suposição', 'a vaga do campeão da copa da divisão, que o jogo não tem, vai ao melhor décimo primeiro',
      'ninguém é rebaixado, e o playout não é jogado: a quarta divisão do país ainda não é jogada', 'na segunda fase, os cruzamentos não olham o grupo', BEST, NO_RESERVES, SEED, ...COMMON],
  }],
};

export const EUROPE: readonly EuropeanCountry[] = [
  { code: 'ENG', first: ENG_1, second: ENG_2, lower: ENG_LOWER }, { code: 'ESP', first: ESP_1, second: ESP_2, lower: ESP_LOWER }, { code: 'ITA', first: ITA_1, second: ITA_2, lower: ITA_LOWER },
  { code: 'GER', first: GER_1, second: GER_2, lower: GER_LOWER, playoff: playoff('Repescagem da Bundesliga', 1, [last('segunda')], GER_1.sources as string[], ['o jogo de volta na casa do clube da segunda é o costume, não conferido para 2027']) },
  { code: 'FRA', first: FRA_1, second: FRA_2, lower: FRA_LOWER, playoff: playoff('Repescagem da Ligue 1', 1, [last('primeira')], FRA_1.sources as string[], ['o jogo de volta na casa do clube da primeira é o costume, não conferido para 2027']) },
  { code: 'POR', first: POR_1, second: POR_2, lower: POR_LOWER, playoff: playoff('Repescagem da Primeira Liga', 1, [last('primeira')], POR_1.sources as string[], ['o jogo de volta na casa do clube da primeira não foi conferido']) },
  { code: 'NED', first: NED_1, second: NED_2, playoff: playoff('Play-offs da Eredivisie', 3, [
    ko('semifinal', [{ pool: 'primeira' }, { pool: 'segunda' }], 2, { pairing: 'open', host: { pool: 'primeira' } }), ko('final', [winners('semifinal')], 2, { pairing: 'open', host: { pool: 'primeira' } }),
  ], [KNVB], ['a chave é sorteada: na vida real o clube da Eredivisie pega o vencedor do confronto entre o quarto e o terceiro', 'entre dois clubes da segunda, o mando do jogo de volta é sorteado'], 12) },
];
