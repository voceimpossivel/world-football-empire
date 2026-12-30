import type { GroupStage, KnockoutStage, Source } from './tournament.ts';
import type { Published } from './regulations.ts';

/**
 * Liga dos Campeões da AFC, a principal da Ásia ("Elite"): 16 clubes em cada região, oito jogos para cada um, os oito primeiros de cada lado nas oitavas
 * dentro da região, e das quartas em diante jogo único em sede neutra, com o Oeste contra o Leste.
 * O mundo pega a de 2026–27 com seis das oito rodadas jogadas: os placares e a tabela são os reais.
 */
type Pair = readonly [number, number];
const pairs = (text: string): Pair[] => text.split(', ').map((x) => x.split(' ').map(Number) as [number, number]);
const games = (text: string): [number, number, number, number][] => text.split(', ').map((x) => x.split(' ').map(Number) as [number, number, number, number]);

/**
 * Tabela das temporadas seguintes, do regulamento: quatro colunas de quatro clubes. Cada um recebe os quatro da coluna à direita e visita os quatro da
 * coluna à esquerda; a última coluna recebe a primeira. A ordem dos inscritos é coluna por coluna.
 */
export const AFC_COLUMNS: readonly (readonly Pair[])[] = Array.from({ length: 8 }, (_, r) => [r % 2, r % 2 + 2].flatMap((c) =>
  Array.from({ length: 4 }, (_, i): Pair => [c * 4 + i + 1, (c + 1) % 4 * 4 + (i + (r >> 1)) % 4 + 1])));

const top = (stage: string): Source => ({ stage, from: 1, to: 8 }), winners = (stage: string): Source => ({ stage, take: 'winners' });
const league = (key: string, games: Pick<GroupStage, 'fixtures' | 'played'>): GroupStage => ({ key, kind: 'groups', from: [{ pool: key }], groups: 1, legs: 1, beside: true, table: { pointsWin: 3, pointsDraw: 1, tiebreakers: ['goal_difference', 'goals_for', 'wins'] }, ...games });
const last16 = (key: string, from: string): KnockoutStage => ({ key, kind: 'knockout', from: [top(from)], legs: 2, tie: ['penalties'], extraTime: true, pairing: 'ranked', host: 'merit' });
const finals = (key: string, from: Source[], pairing: KnockoutStage['pairing']): KnockoutStage => ({ key, kind: 'knockout', from, legs: 1, tie: ['penalties'], extraTime: true, pairing, host: 'merit', neutral: true });
const make = (version: number, west: Pick<GroupStage, 'fixtures' | 'played'>, east: Pick<GroupStage, 'fixtures' | 'played'>, more: string[]): Published => ({
  name: 'Liga dos Campeões da AFC', version, pools: { oeste: 16, leste: 16 },
  stages: [
    league('oeste', west), league('leste', east), { ...last16('oitavas_oeste', 'oeste'), beside: true }, last16('oitavas_leste', 'leste'),
    finals('quartas', [winners('oitavas_oeste'), winners('oitavas_leste')], 'zones'), finals('semifinal', [winners('quartas')], 'bracket'), finals('final', [winners('semifinal')], 'bracket'),
  ],
  champion: winners('final'), conduct: { yellows: 3, bench: 12, varFrom: 'oeste' }, registration: { until: { stage: 'quartas' }, maxClubs: 1 },
  sources: ['https://assets.the-afc.com/downloads/tournament-regulations/Amended-ACL-Elite-26-27-Competition-Regulations-Apr28upd.pdf', 'https://en.wikipedia.org/wiki/2026%E2%80%9327_AFC_Champions_League_Elite'],
  simplified: [
    'depois do número de vitórias, a AFC ainda usa pênaltis entre quem acabou de se enfrentar e os cartões: aqui vem o sorteio',
    'se e quando a conta de amarelos zera, e a fase em que o árbitro de vídeo começa, não foram conferidos em fonte',
    'as listas A e B e as três janelas de inscrição não são aplicadas: vale só o prazo final, antes das quartas', 'o atleta que não entrou em campo poderia trocar de clube dentro da edição: aqui também não pode depois de jogar por um',
    'todos os jogos de uma rodada de cada região são no mesmo dia', 'não há fase preliminar: entram direto os 32 da fase de liga', ...more,
  ],
});
/** Os inscritos, em cada região, na ordem da tabela depois da sexta rodada. */
export const AFC_2027 = make(2027,
  { played: games('11 12 1 0, 8 15 1 0, 9 10 1 1, 6 14 1 1, 7 13 3 0, 1 4 2 1, 2 5 4 0, 3 16 2 1, 14 1 1 1, 15 9 0 0, 4 6 1 3, 12 2 1 4, 5 11 3 1, 16 7 1 2, 13 3 0 2, 10 8 1 2, 11 10 1 2, 6 16 2 1, 2 15 2 1, 12 14 1 0, 1 13 1 1, 8 7 2 0, 9 3 3 1, 5 4 1 2, 14 5 2 6, 15 11 2 2, 4 12 4 3, 13 6 0 0, 10 2 1 4, 16 1 0 5, 7 9 1 0, 3 8 2 0, 11 3 2 2, 2 7 1 1, 15 4 1 5, 9 6 3 2, 10 14 2 0, 12 16 2 1, 8 1 1 5, 5 13 2 1, 14 15 3 2, 4 10 4 2, 1 9 3 2, 7 11 1 1, 3 2 1 0, 13 12 6 1, 16 5 1 3, 6 8 4 0'), fixtures: [pairs('14 7, 15 13, 2 1, 12 8, 5 9, 10 16, 11 6, 4 3'), pairs('6 2, 13 10, 7 4, 8 5, 16 15, 3 14, 9 12, 1 11')] },
  { played: games('2 16 7 1, 10 7 1 0, 4 11 4 1, 13 6 4 6, 5 12 1 1, 9 15 3 1, 8 3 2 1, 14 1 1 2, 16 4 1 3, 7 13 1 0, 15 5 0 2, 6 10 1 1, 12 9 0 1, 11 2 0 1, 1 8 2 0, 3 14 5 1, 6 11 2 3, 5 14 3 0, 10 1 0 1, 7 16 5 2, 9 8 2 2, 13 3 0 0, 2 15 3 0, 4 12 1 1, 16 6 2 4, 8 5 2 0, 1 13 3 2, 3 10 2 0, 14 9 7 4, 11 7 0 0, 15 4 3 3, 12 2 0 0, 16 3 1 2, 10 9 3 2, 7 15 1 0, 6 12 3 1, 13 5 1 1, 11 1 3 1, 2 8 3 0, 4 14 2 0, 1 16 1 0, 3 11 5 0, 15 6 2 1, 5 10 3 1, 9 13 0 1, 12 7 1 0, 8 4 1 0, 14 2 1 1'), fixtures: [pairs('16 5, 6 14, 10 2, 7 8, 13 4, 11 9, 1 15, 3 12'), pairs('2 13, 8 6, 12 1, 5 11, 14 7, 9 16, 4 10, 15 3')] }, []);
export const AFC_CHAMPIONS = make(2028, { fixtures: AFC_COLUMNS }, { fixtures: AFC_COLUMNS }, ['os potes seguem a ordem de cada clube no próprio país e a reputação no jogo, e não o ranking da AFC']);

/**
 * A segunda da Ásia ("Two"): oito grupos de quatro, quatro em cada região, e mata-mata em dois jogos dentro da região até a final, em jogo único.
 * O mundo pega a de 2026–27 com os grupos encerrados e as oitavas sorteadas.
 */
const SIDES = ['oeste', 'leste'] as const;
const groups = (key: string, more: Partial<GroupStage>): GroupStage => ({ key, kind: 'groups', from: [{ pool: key }], groups: 4, legs: 2, beside: true, table: { pointsWin: 3, pointsDraw: 1, tiebreakers: ['head_to_head', 'goal_difference', 'goals_for'] }, ...more });
/** west, east: cada confronto das oitavas, com quem recebe a volta primeiro. A ordem faz o vencedor do confronto par receber a volta nas quartas e nas semifinais. */
const second = (version: number, now: Record<(typeof SIDES)[number], { played: [number, number, number, number][]; pairs: [string, string][] }> | null, more: string[]): Published => {
  const side = (key: string, from: Source[], x: (typeof SIDES)[number], rest: Pick<KnockoutStage, 'pairing' | 'host' | 'slots' | 'avoid'>): KnockoutStage => ({ key: `${key}_${x}`, kind: 'knockout', from, legs: 2, tie: ['penalties'], extraTime: true, ...(x === 'oeste' ? { beside: true } : {}), ...rest });
  return {
    name: 'Segunda Liga dos Campeões da AFC', version, pools: { oeste: 16, leste: 16 },
    stages: [
      ...SIDES.map((x) => groups(x, now ? { legs: 1, played: now[x].played, fixtures: [] } : { avoid: 'country' })),
      ...SIDES.map((x) => side('oitavas', [{ stage: x, from: 1, to: 2 }], x, now ? { pairing: 'published', slots: { pairs: now[x].pairs }, host: 'first' } : { pairing: 'seeded', avoid: 'group', host: 'merit' })),
      ...SIDES.map((x) => side('quartas', [winners(`oitavas_${x}`)], x, { pairing: 'bracket', host: 'first' })),
      ...SIDES.map((x) => side('semifinal', [winners(`quartas_${x}`)], x, { pairing: 'bracket', host: 'first' })),
      { key: 'final', kind: 'knockout', from: SIDES.map((x) => winners(`semifinal_${x}`)), legs: 1, tie: ['penalties'], extraTime: true, pairing: 'bracket', host: 'first', neutral: true },
    ],
    champion: winners('final'), conduct: { yellows: 3, bench: 12, varFrom: 'oitavas_oeste' }, registration: { until: { stage: 'quartas_leste' }, maxClubs: 2 },
    sources: ['https://assets.the-afc.com/downloads/tournament-regulations/AFC-Champions-League-Two-2026-27-Competition-Regulations---Feb12upd.pdf', 'https://en.wikipedia.org/wiki/2026%E2%80%9327_AFC_Champions_League_Two_group_stage',
      'https://www.the-afc.com/en/club/afc_champions_league_two.html/news/draw-produces-exciting-knockout-stage-ties', 'https://www.jleague.jp/en/news/article/35638/'],
    simplified: [
      'a conta de amarelos não foi achada: vale a da principal, três; o vídeo fica a critério da AFC, e aqui começa nas oitavas',
      'depois dos gols em todos os jogos, a AFC ainda usa pênaltis entre quem acabou de se enfrentar e os cartões: aqui vem o sorteio',
      'na vida real o atleta não joga por dois clubes na mesma fase: aqui pode jogar por dois na edição, até o fim das quartas; as listas A e B não são aplicadas',
      'todos os jogos de uma rodada de cada região são no mesmo dia', 'não há fase preliminar: entram direto os 32 dos grupos', ...more,
    ],
  };
};
/** Os inscritos de cada região grupo a grupo, na ordem da tabela final. */
export const AFC_TWO_2027 = second(2027, {
  oeste: { played: games('1 2 3 2, 1 4 1 2, 2 3 2 3, 2 4 3 1, 3 1 1 2, 3 2 0 1, 4 1 1 2, 4 3 0 0, 1 3 2 1, 2 1 1 2, 3 4 1 0, 4 2 0 0, 5 6 2 1, 5 7 4 2, 6 7 1 0, 6 8 1 0, 7 8 2 0, 8 5 0 0, 8 6 0 0, 7 5 0 3, 5 8 1 0, 6 5 1 2, 7 6 2 4, 8 7 0 0, 9 10 2 1, 9 12 3 1, 10 12 4 3, 10 11 2 0, 12 9 0 2, 12 11 2 0, 11 9 1 1, 11 10 1 4, 9 11 0 0, 10 9 1 3, 12 10 0 1, 11 12 3 2, 13 14 1 1, 13 15 1 0, 14 13 0 3, 14 16 2 2, 15 14 0 3, 15 16 0 0, 16 13 2 3, 16 15 0 2, 13 16 3 0, 14 15 2 0, 15 13 2 0, 16 14 1 0'), pairs: [['1A', '2D'], ['1C', '2B'], ['1B', '2C'], ['1D', '2A']] },
  leste: { played: games('1 3 2 0, 1 4 1 0, 2 1 0 1, 2 4 3 0, 3 1 1 2, 3 2 3 0, 4 2 0 5, 4 3 1 1, 1 2 3 1, 2 3 2 2, 3 4 0 0, 4 1 0 1, 5 6 1 1, 5 7 5 0, 6 7 1 2, 6 8 4 1, 7 5 0 2, 7 8 3 0, 8 5 0 1, 8 6 0 3, 5 8 3 0, 6 5 0 3, 7 6 1 2, 8 7 1 7, 9 11 2 0, 9 10 2 1, 11 10 0 0, 11 12 2 0, 10 9 0 1, 10 12 2 1, 12 9 0 1, 12 11 1 5, 9 12 2 1, 11 9 2 0, 10 11 1 0, 12 10 1 7, 14 15 2 0, 14 16 2 1, 15 14 2 1, 15 13 0 0, 16 15 1 1, 16 13 2 0, 13 14 1 2, 13 16 1 0, 14 13 0 2, 15 16 2 0, 16 14 3 0, 13 15 3 2'), pairs: [['1C', '2D'], ['1A', '2B'], ['1D', '2A'], ['1B', '2C']] },
}, ['que confrontos do Oeste se cruzam nas quartas não foi publicado onde lemos: seguimos a ordem do sorteio, como no Leste']);
export const AFC_TWO = second(2028, null, ['os potes seguem a reputação do clube no jogo, e não o ranking da AFC', 'o sorteio das oitavas não separa clubes do mesmo país']);
