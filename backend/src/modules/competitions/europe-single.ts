import type { Published } from './regulations.ts';
import type { TableRule } from './standings.ts';
import type { Conduct, GroupStage, Source, Stage } from './tournament.ts';

/**
 * A primeira divisão de outros países da Europa, de julho ou agosto a maio, sem a segunda. `version` é o ano em que a temporada acaba: 2027 é 2026–27.
 * Conferido em 30/12/2026.
 */
export interface EuropeanLeague {
  code: string;
  /** Nome da divisão no catálogo de clubes, que se repete entre países. */
  list: string;
  first: Published;
  /** Quem ganha a vaga `vaga_europeia` fica com esta colocação na distribuição das vagas da Uefa. */
  extra?: { place: number };
}
type Tie = TableRule['tiebreakers'][number];
const table = (...tiebreakers: Tie[]): TableRule => ({ pointsWin: 3, pointsDraw: 1, tiebreakers });
const GOALS = table('goal_difference', 'goals_for', 'head_to_head'), DIRECT = table('head_to_head', 'goal_difference', 'goals_for');
const AUSTRIA = table('head_to_head', 'goal_difference', 'goals_for', 'wins', 'away_wins', 'away_goals'), DENMARK = table('goal_difference', 'goals_for', 'away_goals');
const at = (stage: string, from: number, to = from): Source => ({ stage, from, to });
const league = (rule: TableRule, legs: GroupStage['legs'] = 2): Stage => ({ key: 'liga', kind: 'groups', from: [{ pool: 'clubes' }], groups: 1, legs, table: rule });
/** Grupo por colocação, que continua a classificação da fase regular. Todos menos o último correm ao lado do seguinte. */
const split = (key: string, from: number, to: number, legs: 1 | 2, rule: TableRule, more: { half?: true; beside?: true } = {}): Stage =>
  ({ key, kind: 'groups', from: [at('liga', from, to)], groups: 1, legs, table: rule, carry: { stages: ['liga'], ...(more.half ? { half: true } : {}) }, ...(more.beside ? { beside: true } : {}) });
const conduct: Conduct = { yellows: 5, bench: 9, varFrom: 'liga' };

const COMMON = ['cinco amarelos suspendem por um jogo do começo ao fim, e o número de reservas no banco não foi conferido em fonte', 'a lista de inscritos por clube e o prazo dela não são aplicados',
  'os contratos acabam em 31 de dezembro, e não em 30 de junho, como na vida real', 'ninguém é rebaixado: a segunda divisão do país ainda não é jogada, e o mata-mata de permanência também não'];
const RESUME = 'a data da volta depois da pausa de inverno é estimada', DAYS = 'as datas da fase final são estimadas', TIES = 'a ordem dos critérios de desempate vem de uma fonte só';
const wiki = (page: string): string => `https://en.wikipedia.org/wiki/2026%E2%80%9327_${page}`;
const one = (name: string, clubes: number, stages: Stage[], sources: string[], simplified: string[], more: Partial<Published> = {}): Published =>
  ({ name, version: 2027, pools: { clubes }, stages, conduct, champion: at('liga', 1), sources, simplified: [...simplified, ...COMMON], ...more });

export const EUROPE_SINGLE: readonly EuropeanLeague[] = [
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
];
