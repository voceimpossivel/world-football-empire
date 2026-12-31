import type { PlayOff } from './europe.ts';
import type { Published } from './regulations.ts';
import type { TableRule } from './standings.ts';
import type { KnockoutStage, Source, Stage } from './tournament.ts';

/**
 * A segunda divisão dos países de europe-single.ts, com o acesso, a queda e os mata-matas entre as duas. Temporada 2026–27, conferida em 30/12/2026.
 */
export interface Lower {
  /** Nome da divisão no catálogo de clubes e nos placares. */
  list: string; league: Published;
  /** Quem cai da primeira divisão e quem vai decidir a permanência. */
  fall: Readonly<Record<string, readonly Source[]>>;
  playoffs?: readonly PlayOff[];
  /** O que o jogo simplifica na queda da primeira. */
  note?: string;
}
type Tie = TableRule['tiebreakers'][number];
const table = (...tiebreakers: Tie[]): TableRule => ({ pointsWin: 3, pointsDraw: 1, tiebreakers });
const GOALS = table('goal_difference', 'goals_for', 'head_to_head'), DIRECT = table('head_to_head', 'goal_difference', 'goals_for');
const at = (stage: string, from: number, to = from, except?: string): Source => ({ stage, from, to, ...(except ? { except } : {}) }), first = (from: number, to = from): Source => at('liga', from, to), own = (from: number, to = from): Source => at('liga', from, to, 'reservas');
const winners = (stage: string): Source => ({ stage, take: 'winners' });
const league = (rule: TableRule, legs: 1 | 2 | 4, reserves = false): Stage => ({ key: 'liga', kind: 'groups', from: (reserves ? ['clubes', 'reservas'] : ['clubes']).map((pool) => ({ pool })), groups: 1, legs, table: rule });
const split = (key: string, from: number, to: number, legs: 1 | 2, more: { groups?: number; beside?: true } = {}): Stage =>
  ({ key, kind: 'groups', from: [first(from, to)], groups: more.groups ?? 1, legs, table: DIRECT, carry: { stages: ['liga'] }, ...(more.beside ? { beside: true } : {}) });
/** Mata-mata com prorrogação e pênaltis. A volta, ou o jogo único, é na casa de quem fez melhor campanha. */
const ko = (key: string, from: readonly Source[], legs: 1 | 2, more: Partial<KnockoutStage> = {}): Stage => ({ key, kind: 'knockout', from, legs, tie: ['penalties'], extraTime: true, pairing: 'ranked', host: 'merit', ...more });
const wiki = (page: string): string => `https://en.wikipedia.org/wiki/2026%E2%80%9327_${page}`;

const THIRD = 'ninguém é rebaixado: a terceira divisão do país ainda não é jogada', DAYS = 'as datas do mata-mata são estimadas', BREAK = 'a pausa de inverno e a data da volta são estimadas', TIES = 'a ordem dos critérios de desempate é a da primeira divisão, sem conferência em fonte';
const COMMON = ['cinco amarelos suspendem por um jogo do começo ao fim, e o número de reservas no banco não foi conferido em fonte', 'a lista de inscritos por clube e o prazo dela não são aplicados', 'os contratos acabam em 31 de dezembro, e não em 30 de junho, como na vida real'];
const NO_VAR = 'sem árbitro de vídeo, o que não foi conferido em fonte';
const second = (name: string, pools: Record<string, number>, stages: Stage[], awards: Published['awards'], sources: string[], simplified: string[], more: Partial<Published> = {}): Published =>
  ({ name, version: 2027, pools, stages, conduct: { yellows: 5, bench: 9 }, champion: first(1), ...(awards ? { awards } : {}), sources, simplified: [...simplified, THIRD, ...COMMON], ...more });
/** Dois clubes, um de cada divisão, em ida e volta por um lugar na primeira. */
const decider = (name: string, back: 'primeira' | 'segunda', sources: string[], simplified: string[], from: PlayOff['from'] = { primeira: 'permanencia', segunda: 'acesso_playoff' }): PlayOff => ({
  regulation: { name, version: 2027, pools: { primeira: 1, segunda: 1 }, conduct: { yellows: 5, bench: 9, varFrom: 'final' }, champion: winners('final'), sources, simplified: [...simplified, ...COMMON],
    stages: [ko('final', [{ pool: 'primeira' }, { pool: 'segunda' }], 2, { host: { pool: back } })] },
  from,
});
const BACK = 'a volta na casa do clube da primeira não foi conferida';
/** Dois mata-matas: o melhor dos dois da primeira contra o pior dos dois da segunda, e o contrário. */
const pair = (name: string, sources: string[], simplified: string[]): PlayOff[] => [
  decider(`${name} A`, 'primeira', sources, [...simplified, BACK], { primeira: 'permanencia', segunda: 'acesso_playoff2' }),
  decider(`${name} B`, 'primeira', sources, [...simplified, BACK], { primeira: 'permanencia2', segunda: 'acesso_playoff' }),
];
const CROSS = 'quem enfrenta quem nas duas repescagens é suposição';

const TFF = ['https://www.tff.org/Resources/TFF/Documents/STATULER/2026-2027/2026-2027-sezonu-tff-1-lig-musabakalari-statusu.pdf', wiki('TFF_1._Lig')];
const SPFL = ['https://spfl.co.uk/news/key-dates-for-202627'], SUISSE = [wiki('Swiss_Super_League')], UKRAINE = [wiki('Ukrainian_First_League'), 'https://suspilne.media/sport/1320817-viznacilisa-pari-perehidnih-matciv-za-vihid-v-upl-hto-i-koli-zigrae/'], ROMANIA = [wiki('Liga_II'), 'https://ro.soccerway.com/stiri/fotbal-liga-2-casa-pariurilor-program-play-off-liga-2-sase-echipe-lupta-pentru-promovarea-in-superliga/AcSPvqIr', 'https://ro.soccerway.com/stiri/fotbal-superliga-frf-a-anuntat-datele-barajelor-pentru-mentinerea-promovarea-in-superliga/6NzRdxsf'];

const RUSSIA = [wiki('Russian_First_League'), 'https://bookmaker-ratings.ru/tips/tournament-pervaya-liga/', 'https://www.sportsdaily.ru/articles/rpl-kubok-rossii-2026-2027-daty-nachala-turnirov-kalendar-matchey-kakoy-format-superfinal-stykovye-matchi-izmeneniya/'];
const TUNISIA = ['https://en.wikipedia.org/wiki/2026%E2%80%9327_Tunisian_Ligue_Professionnelle_2', 'https://letemps.news/2026/07/14/ligue-2-saison-2026-2027-coup-denvoi-les-19-et-20-septembre-et-repartition-des-groupes-devoilee/',
  'https://letemps.news/2026/12/21/la-ftf-annonce-une-treve-de-trois-semaines-en-ligue-2-et-fixe-la-date-du-tirage-de-la-coupe-de-tunisie/'];
const BULGARIA = [wiki('Second_Professional_Football_League_(Bulgaria)'), 'https://vtoraliga.bg/programa/'];

export const LOWER: Readonly<Record<string, Lower>> = {
  BEL: {
    list: 'Challenger Pro League', fall: { relegated: [first(17, 18)] },
    league: second('Challenger Pro League', { clubes: 11, reservas: 4 }, [league(table('wins', 'goal_difference', 'goals_for', 'away_wins', 'away_difference', 'away_goals'), 2, true), ko('semifinal', [own(2, 5)], 2), ko('final', [winners('semifinal')], 2)],
      { promoted: [own(1), winners('final')] }, [wiki('Belgian_Pro_League'), 'https://en.wikipedia.org/wiki/Challenger_Pro_League'], [TIES, DAYS, NO_VAR, 'o pedido de revisão de lance pelo treinador não existe no jogo']),
  },
  TUR: {
    list: '1. Lig', fall: { relegated: [first(16, 18)] },
    // O terceiro espera na final, em campo neutro.
    league: second('1. Lig da Turquia', { clubes: 20 }, [league(DIRECT, 2), ko('eliminatoria', [first(4, 7)], 1), ko('semifinal', [winners('eliminatoria')], 2), ko('final', [first(3), winners('semifinal')], 1, { neutral: true })],
      { promoted: [first(1, 2), winners('final')] }, TFF, [TIES, DAYS, BREAK], { conduct: { yellows: 5, bench: 10, varFrom: 'liga' } }),
  },
  SCO: {
    list: 'Championship', fall: { relegated: [at('permanencia', 6)], permanencia: [at('permanencia', 5)] },
    league: second('Championship da Escócia', { clubes: 10 }, [league(GOALS, 4), ko('preliminar', [first(3, 4)], 2), ko('semifinal', [first(2), winners('preliminar')], 2)],
      { promoted: [first(1)], acesso_playoff: [winners('semifinal')] }, SPFL, [DAYS, NO_VAR]),
    playoffs: [decider('Repescagem da Premiership da Escócia', 'primeira', SPFL, ['a volta na casa do clube da Premiership é o costume, não conferido para 2027'])],
  },
  AUT: {
    list: '2. Liga', fall: { relegated: [at('permanencia', 6)] },
    league: second('2. Liga da Áustria', { clubes: 13, reservas: 3 }, [league(table('head_to_head', 'goal_difference', 'goals_for', 'wins', 'away_wins', 'away_goals'), 2, true)], { promoted: [own(1)] }, [wiki('Austrian_Football_Second_League')], [TIES, BREAK, NO_VAR]),
  },
  SUI: {
    list: 'Challenge League', fall: { relegated: [at('permanencia', 6)], permanencia: [at('permanencia', 5)] },
    league: second('Challenge League da Suíça', { clubes: 10 }, [league(GOALS, 4)], { promoted: [first(1)], acesso_playoff: [first(2)] }, SUISSE, [TIES, BREAK, NO_VAR]),
    playoffs: [decider('Repescagem da Super League da Suíça', 'primeira', SUISSE, [BACK])],
  },
  POL: {
    list: 'I liga', fall: { relegated: [first(16, 18)] },
    league: second('I liga da Polônia', { clubes: 18 }, [league(DIRECT, 2), ko('semifinal', [first(3, 6)], 1), ko('final', [winners('semifinal')], 1)], { promoted: [first(1, 2), winners('final')] }, [wiki('I_liga')], [TIES, BREAK, 'o mando do jogo único, do mais bem colocado, é suposição', NO_VAR]),
  },
  JPN: {
    list: 'J2 League', fall: { relegated: [first(18, 20)] },
    // No empate passa quem fez melhor campanha.
    league: second('J2 League do Japão', { clubes: 20 }, [league(GOALS, 2), ...(['semifinal', 'final'] as const).map((key, i): Stage => ({ key, kind: 'knockout', from: [i ? winners('semifinal') : first(3, 6)], legs: 1, tie: ['merit'], pairing: 'ranked', host: 'merit' }))],
      { promoted: [first(1, 2), winners('final')] }, ['https://www.jleague.jp/en/outline/j1/', 'https://www.jleague.jp/news/article/32304/'], [DAYS, 'jogo único em que o empate classifica o mais bem colocado, como nos anos anteriores: não foi achada a regra de 2026–27', NO_VAR]),
  },
  SRB: {
    list: 'Prva Liga', fall: { relegated: [at('permanencia', 7, 8)] }, note: 'caem dois: na vida real caem quatro, porque a liga encolhe',
    league: second('Prva Liga da Sérvia', { clubes: 16 }, [league(DIRECT, 2), split('titulo', 1, 6, 1, { beside: true }), split('permanencia', 7, 16, 1)], { promoted: [at('titulo', 1, 2)] },
      [wiki('Serbian_First_League'), wiki('Serbian_SuperLiga')], [TIES, DAYS, BREAK, NO_VAR, 'levar todos os pontos para os grupos finais é suposição'], { champion: at('titulo', 1), order: [at('titulo', 1, 6), at('permanencia', 1, 10)] }),
  },
  UKR: {
    list: 'Primeira Liga', fall: { relegated: [first(15, 16)], permanencia: [first(13)], permanencia2: [first(14)] },
    league: second('Primeira Liga da Ucrânia', { clubes: 14, reservas: 2 }, [league(DIRECT, 2, true)], { promoted: [own(1, 2)], acesso_playoff: [own(3)], acesso_playoff2: [own(4)] }, UKRAINE, [TIES, BREAK, NO_VAR]),
    playoffs: pair('Repescagem da Premier Liga da Ucrânia', UKRAINE, [CROSS]),
  },
  ROU: {
    list: 'Liga II', fall: { relegated: [at('permanencia', 9, 10)], permanencia: [at('permanencia', 7)], permanencia2: [at('permanencia', 8)] },
    league: second('Liga II da Romênia', { clubes: 22 }, [league(DIRECT, 1), split('titulo', 1, 6, 2, { beside: true }), split('permanencia', 7, 22, 1, { groups: 2 })],
      { promoted: [at('titulo', 1, 2)], acesso_playoff: [at('titulo', 3)], acesso_playoff2: [at('titulo', 4)] }, ROMANIA,
      [TIES, DAYS, BREAK, NO_VAR, 'a divisão dos dezesseis de baixo em dois grupos é a do jogo'], { champion: at('titulo', 1), order: [at('titulo', 1, 6), at('permanencia', 1, 8)] }),
    playoffs: pair('Repescagem da Liga I da Romênia', ROMANIA, [CROSS]),
  },
  // Sobem os dois primeiros e o vencedor do mata-mata do 3º ao 6º; caem três da primeira.
  THA: {
    list: 'Thai League 2', fall: { relegated: [first(14, 16)] },
    league: second('Thai League 2', { clubes: 18 }, [league(table('head_to_head', 'goal_difference', 'goals_for'), 2), ko('semifinal', [first(3, 6)], 2), ko('final', [winners('semifinal')], 2)],
      { promoted: [first(1, 2), winners('final')] }, [wiki('Thai_League_2')],
      ['o mata-mata do 3º ao 6º em semifinal e final de ida e volta é suposição: a fonte não descreve os jogos', 'os placares têm um jogo ou um gol de diferença da tabela publicada em três clubes', 'a data do fim é estimada', NO_VAR]),
  },
  // Começou com onze; o Mohammedan desistiu e teve os jogos anulados.
  IND: {
    list: 'Football League', fall: { relegated: [first(13)] },
    league: second('Football League da Índia', { clubes: 10 }, [league(table('head_to_head', 'goal_difference', 'goals_for'), 2)], { promoted: [first(1)] }, [wiki('Indian_Football_League')],
      ['turno e returno é suposição: o número de turnos não está publicado', NO_VAR]),
  },
  // 13º contra o 4º e 14º contra o 3º.
  RUS: {
    list: 'Primeira Liga', fall: { relegated: [first(15, 16)], permanencia: [first(13)], permanencia2: [first(14)] },
    league: second('Primeira Liga da Rússia', { clubes: 18 }, [league(table('head_to_head', 'wins', 'goal_difference', 'goals_for', 'away_wins', 'away_goals'), 2)],
      { promoted: [first(1, 2)], acesso_playoff: [first(3)], acesso_playoff2: [first(4)] }, RUSSIA, ['a data da volta em março é a do primeiro jogo listado, sem anúncio da liga', NO_VAR]),
    playoffs: pair('Repescagem da Premier Liga da Rússia', RUSSIA, []),
  },
  // 12º contra o 3º e 13º contra o 2º. As equipes B de CSKA e Ludogorets não sobem.
  BUL: {
    list: 'Segunda Liga', fall: { relegated: [at('permanencia', 6)], permanencia: [at('permanencia', 4)], permanencia2: [at('permanencia', 5)] },
    league: second('Segunda Liga da Bulgária', { clubes: 16, reservas: 2 }, [league(DIRECT, 2, true)], { promoted: [own(1)], acesso_playoff: [own(2)], acesso_playoff2: [own(3)] }, BULGARIA,
      ['a data do começo é estimada; as da volta e do fim são as da tabela da liga', NO_VAR]),
    playoffs: pair('Repescagem da Primeira Liga da Bulgária', BULGARIA, ['as datas são estimadas']),
  },
  // Dois grupos de 14: sobem os dois primeiros, e o segundo e o terceiro de cada um disputam a terceira vaga.
  TUN: {
    list: 'Ligue Professionnelle 2', fall: { relegated: [first(14, 16)] },
    league: second('Ligue 2 da Tunísia', { clubes: 28 }, [{ key: 'liga', kind: 'groups', from: [{ pool: 'clubes' }], groups: 2, legs: 2, table: DIRECT },
      ko('semifinal', [first(2, 3)], 1, { pairing: 'published', slots: { pairs: [['2A', '3B'], ['2B', '3A']] } }), ko('final', [winners('semifinal')], 1, { neutral: true })],
      { promoted: [first(1), winners('final')] }, TUNISIA,
      [TIES, DAYS, NO_VAR, 'a volta é em 23 de janeiro, depois da rodada de copa dos dias 16 e 17; o dia é estimado', 'o segundo de um grupo recebe o terceiro do outro: o cruzamento é suposição', 'o campeão registrado é o primeiro colocado de melhor campanha: não há decisão entre os dois grupos', 'de 2027–28 em diante os grupos são sorteados'],
      { champion: { ...first(1), best: 1 }, order: Array.from({ length: 14 }, (_, i) => ({ ...first(i + 1), best: 2 })) }),
  },
};
