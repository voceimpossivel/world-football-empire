import type { PlayOff } from './europe.ts';
import type { Published } from './regulations.ts';
import type { TableRule } from './standings.ts';
import type { Conduct, Source, Stage } from './tournament.ts';

/**
 * Primeira divisão de países de fora da América do Sul em que a temporada cabe no ano civil: vira em 31 de dezembro, com as do Brasil.
 * Conferido em 30/12/2026.
 */
export interface CalendarLeague {
  code: string; league: Published;
  /** A segunda divisão, com o nome da lista no catálogo de clubes, e o mata-mata entre as duas. */
  second?: { list: string; league: Published }; playoff?: PlayOff;
}
type Tie = TableRule['tiebreakers'][number];
const table = (...tiebreakers: Tie[]): TableRule => ({ pointsWin: 3, pointsDraw: 1, tiebreakers });
const at = (stage: string, from: number, to = from): Source => ({ stage, from, to }), winners = (stage: string): Source => ({ stage, take: 'winners' });
const BOTTOM = 'ninguém é rebaixado: a terceira divisão do país ainda não é jogada, e o mata-mata de permanência também não';
const CARDS = 'cinco amarelos para suspensão e o tamanho do banco não foram conferidos na regra do país', WINDOWS = 'as datas das janelas de transferência são estimadas', LIST = 'o limite de estrangeiros e o prazo de inscrição não são aplicados';
const TIES = 'a ordem dos critérios de desempate não foi conferida em fonte: saldo, gols feitos e confronto direto';
const VAR: Conduct = { yellows: 5, bench: 9, varFrom: 'liga' };
const single = (name: string, clubes: number, legs: 2 | 3, rule: TableRule, conduct: Conduct, sources: string[], simplified: string[], awards: Readonly<Record<string, readonly Source[]>>, playoff: readonly Stage[] = []): Published => ({
  name, version: 2027, pools: { clubes }, conduct, stages: [{ key: 'liga', kind: 'groups', from: [{ pool: 'clubes' }], groups: 1, legs, table: rule }, ...playoff], champion: at('liga', 1), awards, sources,
  simplified: [...simplified, CARDS, WINDOWS, LIST],
});
/** Mata-mata com prorrogação e pênaltis. A volta, ou o jogo único, é na casa de quem fez melhor campanha. */
const tie = (key: string, from: readonly Source[], legs: 1 | 2): Stage => ({ key, kind: 'knockout', from, legs, tie: ['penalties'], extraTime: true, pairing: 'ranked', host: 'merit' });
/** Dois clubes, um de cada divisão, em ida e volta por um lugar na primeira. */
const decider = (name: string, back: 'primeira' | 'segunda', conduct: Conduct, sources: string[], simplified: string[]): PlayOff => ({
  regulation: { name, version: 2027, pools: { primeira: 1, segunda: 1 }, conduct, champion: winners('final'), sources, simplified: [...simplified, CARDS, LIST],
    stages: [{ key: 'final', kind: 'knockout', from: [{ pool: 'primeira' }, { pool: 'segunda' }], legs: 2, tie: ['penalties'], extraTime: true, pairing: 'ranked', host: { pool: back } }] },
  from: { primeira: 'permanencia', segunda: 'acesso_playoff' },
});

const LIGA_MX: TableRule = table('goal_difference', 'goals_for', 'away_goals');
/** Liguilla: oito, em ida e volta, com o melhor contra o pior a cada fase. Só a final tem prorrogação e pênaltis; antes dela, passa quem fez melhor campanha. */
const liguilla = (half: 'apertura' | 'clausura'): Stage[] => (['quartas', 'semifinal', 'final'] as const).map((k, i, all) => ({
  key: `${half}_${k}`, kind: 'knockout', from: [i ? winners(`${half}_${all[i - 1]}`) : at(half, 1, 8)], legs: 2, pairing: 'ranked', host: 'merit', ...(k === 'final' ? { tie: ['penalties'], extraTime: true } : { tie: ['merit'] }),
}));
const MEXICO: Published = {
  name: 'Liga MX', version: 2027, pools: { clubes: 18 }, conduct: { yellows: 5, bench: 10, varFrom: 'clausura' },
  // No ano civil vem primeiro o Clausura da temporada 2026–27 e depois o Apertura da seguinte. Cada um dá um título.
  stages: [{ key: 'clausura', kind: 'groups', from: [{ pool: 'clubes' }], groups: 1, legs: 2, table: LIGA_MX, rounds: [1, 17] }, ...liguilla('clausura'),
    { key: 'apertura', kind: 'groups', from: [at('clausura', 1, 18)], groups: 1, legs: 2, table: LIGA_MX, like: 'clausura', rounds: [18, 34] }, ...liguilla('apertura')],
  champion: winners('apertura_final'), awards: { primeiro_semestre: [winners('clausura_final')] },
  sources: ['https://blog.pickwin.mx/2026/11/22/como-funciona-la-liguilla-de-la-liga-mx-formato-desempates-y-fechas-del-apertura-2026/',
    'https://www.record.com.mx/historia/liga-mx-confirma-cambio-de-formato-en-sistema-de-competencia-2026042322235638633'],
  simplified: ['o campeão registrado do ano é o do segundo semestre; o do primeiro fica como vaga "primeiro_semestre", embora os dois títulos valham igual na vida real', 'fair play e cociente não entram no desempate: depois dos gols fora vem o sorteio',
    'as datas do Apertura 2027 são estimadas', 'não há rebaixamento, como na vida real', CARDS, WINDOWS, LIST],
};

/**
 * Estado ou província de cada clube, na ordem que junta tanto as cinco divisões de 2027–28, de seis em seis, quanto as duas conferências, de quinze em quinze.
 * A Califórnia vai em duas partes (CAN e CAS), porque o San Jose fica na divisão Noroeste, longe dos vizinhos do sul.
 */
export const MLS_REGIONS = ['QC', 'MA', 'NY', 'NJ', 'PA', 'ON', 'GA', 'NC', 'DC', 'FL', 'TN', 'IL', 'OH', 'MO', 'MN', 'TX', 'CAS', 'CO', 'OR', 'UT', 'WA', 'CAN', 'BC'] as const;
const MLS_TABLE = table('wins', 'goal_difference', 'goals_for', 'away_difference', 'away_goals'), MLS_CONDUCT: Conduct = { yellows: 5, bench: 9, varFrom: 'conferencias' };
const MLS_LIMITS = ['fair play não entra no desempate, e depois dos gols fora vem o sorteio', 'ninguém é rebaixado, como na vida real', 'as regras de elenco da liga, como o teto salarial e os jogadores designados, não são aplicadas', CARDS, WINDOWS, LIST];
const mlsTie = (key: string, from: readonly Source[], legs: 1 | 2, pairing: 'inside' | 'fixed' | 'bracket'): Stage => ({ key, kind: 'knockout', from, legs, tie: ['penalties'], extraTime: true, pairing, host: 'merit' });
/** A temporada curta de fevereiro a maio de 2027, só dentro de cada conferência, que leva a liga ao calendário de julho a maio. */
export const MLS_SPRINT: Published = {
  name: 'Major League Soccer', version: 2027, pools: { clubes: 30 }, conduct: MLS_CONDUCT,
  stages: [{ key: 'conferencias', kind: 'groups', from: [{ pool: 'clubes' }], groups: 2, legs: 1, table: MLS_TABLE, near: MLS_REGIONS },
    mlsTie('oitavas', [at('conferencias', 1, 8)], 1, 'inside'), mlsTie('quartas', [winners('oitavas')], 1, 'bracket'), mlsTie('semifinal', [winners('quartas')], 1, 'bracket'), mlsTie('final', [winners('semifinal')], 1, 'bracket')],
  champion: winners('final'),
  sources: ['https://www.mlssoccer.com/2027sprintseason/news/2027-mls-sprint-season-what-to-know', 'https://en.wikipedia.org/wiki/2027_Major_League_Soccer_season'],
  simplified: ['as datas do mata-mata são estimadas, menos a da final, e prorrogação e pênaltis nele não foram achados em fonte', 'na final joga em casa quem ficou mais bem colocado na conferência; no empate de colocação, quem fez mais pontos', ...MLS_LIMITS],
};
/** De julho a maio: cinco divisões, todos contra todos ao menos uma vez e uma tabela só. */
export const MLS_FULL: Published = {
  name: 'Major League Soccer', version: 2028, pools: { clubes: 30 }, conduct: { ...MLS_CONDUCT, varFrom: 'divisoes' },
  stages: [{ key: 'divisoes', kind: 'groups', from: [{ pool: 'clubes' }], groups: 5, legs: 2, table: MLS_TABLE, near: MLS_REGIONS, rounds: [1, 5] },
    { key: 'geral', kind: 'groups', from: [at('divisoes', 1, 6)], groups: 5, legs: 1, table: MLS_TABLE, near: MLS_REGIONS, meet: 'outside', overall: true },
    { key: 'divisoes_final', kind: 'groups', from: [at('divisoes', 1, 6)], groups: 5, legs: 2, table: MLS_TABLE, like: 'divisoes', rounds: [6, 10], carry: { stages: ['divisoes'] } },
    mlsTie('oitavas', [at('divisoes_final', 1), { annual: true, best: 11, besides: { stage: 'divisoes_final', from: 1, to: 1 } }], 2, 'fixed'), mlsTie('quartas', [winners('oitavas')], 2, 'bracket'),
    mlsTie('semifinal', [winners('quartas')], 1, 'bracket'), mlsTie('final', [winners('semifinal')], 1, 'bracket')],
  annual: ['divisoes', 'geral', 'divisoes_final'], champion: winners('final'),
  sources: ['https://www.mlssoccer.com/news/mls-new-competition-format-divisions-playoffs-structure-2027-28', 'https://www.nbcwashington.com/news/sports/soccer/mls-new-competition-format-postseason-2027-28/4191222/'],
  simplified: ['a ordem dos 16 no mata-mata é a da tabela geral, mesmo para os campeões de divisão: a liga ainda não disse como os ordena', 'a liga ainda não decidiu entre prorrogação e pênaltis diretos; o jogo usa a prorrogação',
    'quem recebe quem nos jogos entre divisões é sorteado', 'as datas são estimadas dentro dos meses anunciados', ...MLS_LIMITS],
};

const NORDIC = table('goal_difference', 'goals_for', 'head_to_head'), NO_VAR: Conduct = { yellows: 5, bench: 9 };
const FALL: Readonly<Record<string, readonly Source[]>> = { relegated: [at('liga', 15, 16)], permanencia: [at('liga', 14)] };
const OBOS = ['https://tipsbladet.no/slik-blir-fotballsesongen-2027-seriestart-og-kollen-femmila-pa-samme-dag/', 'https://obosligaenkamper.com/kampanalyse/nar-starter-obos-ligaen/', 'https://en.wikipedia.org/wiki/2026_Norwegian_First_Division'];
const KVAL = ['https://hurbra.se/kval-till-allsvenskan/', 'https://news.bet365.com/sv-sv/article/hur-fungerar-kvalet-fran-superettan-till-allsvenskan-spelschema-datum-tv-och-stream/2026110509243200451'];
const KLEAGUE = ['https://www.mt.co.kr/sports/2026/02/16/2026020922102565073', 'https://isplus.com/article/view/isp202612150104', 'https://www.wikitree.co.kr/articles/1182889'];
const KOREAN_GUESS = 'o acesso e a queda ao fim de 2027 ainda não foram publicados: o jogo usa parte da regra de 2025, em que o último caía, o campeão subia e o vice da segunda jogava contra o penúltimo da primeira. A outra repescagem daquele ano não é jogada';

export const WORLD_CALENDAR: readonly CalendarLeague[] = [
  { code: 'MEX', league: MEXICO },
  {
    code: 'NOR', league: single('Eliteserien', 16, 2, NORDIC, VAR, ['https://www.eliteserien.no/nyheter/slik-spilles-2027-sesongen', ...OBOS], [TIES], FALL),
    // Do terceiro ao sexto, em jogo único e em escada: 5º x 6º, o 4º espera quem passar e o 3º espera o seguinte.
    second: { list: '1ª Divisão', league: single('OBOS-ligaen', 16, 2, NORDIC, NO_VAR, OBOS, ['o acesso e a queda seguem o regulamento de 2026', 'sem árbitro de vídeo, o que não foi conferido em fonte', BOTTOM],
      { promoted: [at('liga', 1, 2)], acesso_playoff: [winners('playoff3')] },
      [tie('playoff1', [at('liga', 5, 6)], 1), tie('playoff2', [at('liga', 4), winners('playoff1')], 1), tie('playoff3', [at('liga', 3), winners('playoff2')], 1)]) },
    playoff: decider('Repescagem da Eliteserien', 'segunda', { ...VAR, varFrom: 'final' }, OBOS, ['ida e volta, com a volta na casa do clube da segunda divisão, como em 2026']),
  },
  // Sem árbitro de vídeo: a federação adiou a decisão, e não foi achada notícia de que tenha mudado.
  {
    code: 'SWE', league: single('Allsvenskan', 16, 2, NORDIC, NO_VAR,
      ['https://www.svenskfotboll.se/nyheter/serier/2026/12/ah-spelordning-2027/', 'https://allsvenskanmatcher.se/matchanalys/nar-borjar-allsvenskan/', 'https://www.svt.se/sport/fotboll/svff-skjuter-pa-var-beslut-infors-inte-i-allsvenskan-nasta-ar', ...KVAL],
      [TIES, 'sem árbitro de vídeo, pela última notícia achada, que não é de 2027', 'as datas do segundo semestre são estimadas, com o fim em 28 de novembro'], FALL),
    second: { list: 'Superettan', league: single('Superettan', 16, 2, NORDIC, NO_VAR, ['https://www.mynewsdesk.com/se/sef/pressreleases/spelordningen-klar-foer-superettan-2027-3491251', 'https://en.wikipedia.org/wiki/2026_Superettan', ...KVAL],
      ['o acesso segue o regulamento de 2026', BOTTOM], { promoted: [at('liga', 1, 2)], acesso_playoff: [winners('playoff')] }, [tie('playoff', [at('liga', 3, 4)], 2)]) },
    playoff: decider('Repescagem da Allsvenskan', 'primeira', NO_VAR, KVAL, ['segue o regulamento de 2026']),
  },
  // Três turnos de 13 rodadas, sem a divisão da tabela em dois grupos que havia com 12 clubes.
  {
    code: 'KOR', league: single('K League 1', 14, 3, table('goals_for', 'goal_difference', 'wins'), VAR, KLEAGUE,
      ['gols feitos antes do saldo, como nos anos anteriores: não foi achada a regra de 2027', 'as datas das rodadas são estimadas, do fim de fevereiro ao começo de dezembro', KOREAN_GUESS], { relegated: [at('liga', 14)], permanencia: [at('liga', 13)] }),
    second: { list: 'K League 2', league: single('K League 2', 15, 2, table('goals_for', 'goal_difference', 'wins'), VAR, [...KLEAGUE, 'https://www.mt.co.kr/sports/2026/01/17/2026011620035267314'],
      ['dois turnos, como em 2026: o número de rodadas de 2027 com 15 clubes não foi achado', 'as datas são estimadas', KOREAN_GUESS, BOTTOM], { promoted: [at('liga', 1)], acesso_playoff: [at('liga', 2)] }) },
    playoff: decider('Repescagem da K League 1', 'primeira', { ...VAR, varFrom: 'final' }, ['https://www.mt.co.kr/sports/2026/01/17/2026011620035267314'], ['a volta na casa do clube da primeira não foi conferida', KOREAN_GUESS]),
  },
];
