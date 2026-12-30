import type { KnockoutStage, Source } from './tournament.ts';
import type { Published } from './regulations.ts';

/**
 * Os três torneios de clubes da Uefa no ciclo 2024–27: 36 clubes numa classificação só, os oito primeiros nas oitavas e do 9º ao 24º numa repescagem.
 * O mundo os pega em andamento em 2026–27 e repete o formato nas temporadas seguintes.
 */
const winners = (stage: string): Source => ({ stage, take: 'winners' }), league = (from: number, to: number): Source => ({ stage: 'liga', from, to });
const tie = (key: string, from: Source[]): KnockoutStage => ({ key, kind: 'knockout', from, legs: 2, tie: ['penalties'], extraTime: true, pairing: 'duos', host: 'merit' });
const SIMPLIFIED = [
  'o sorteio de cada fase do mata-mata sai quando a anterior acaba: na vida real a chave inteira fica pronta antes das oitavas, com as mesmas possibilidades de confronto',
  'nas quartas e semifinais decide em casa quem fez melhor campanha na fase de liga, e não quem herdou a posição do adversário que eliminou',
  'depois das vitórias fora, a Uefa ainda compara os adversários, os cartões e o coeficiente do clube: aqui vem o sorteio',
  'as listas A e B e o limite de três atletas novos depois de janeiro não são aplicados: vale só o prazo',
  'todos os jogos de uma rodada são no mesmo dia, e não em dois ou três', 'não há fases preliminares: entram direto os 36 da fase de liga',
  'os potes seguem a reputação do clube no jogo, e não o coeficiente da Uefa', 'a fase em que o árbitro de vídeo começa e o banco de 12 não foram conferidos em fonte',
];
const make = (name: string, pots: number, sources: string[]): Published => ({
  name, version: 2027, pools: { clubes: 36 },
  stages: [
    { key: 'liga', kind: 'groups', from: [{ pool: 'clubes' }], groups: pots, legs: 1, meet: 'pots', overall: true, table: { pointsWin: 3, pointsDraw: 1, tiebreakers: ['goal_difference', 'goals_for', 'away_goals', 'wins', 'away_wins'] } },
    // Nona e décima contra 23ª e 24ª, e assim por diante; nas oitavas, primeira e segunda contra quem sai do confronto da 15ª à 18ª.
    tie('repescagem', [league(9, 24)]), tie('oitavas', [league(1, 8), winners('repescagem')]), tie('quartas', [winners('oitavas')]), tie('semifinal', [winners('quartas')]),
    { ...tie('final', [winners('semifinal')]), legs: 1, neutral: true },
  ],
  champion: winners('final'), conduct: { yellows: 4, clearBefore: ['semifinal'], bench: 12, varFrom: 'liga' }, registration: { until: { stage: 'repescagem' } },
  sources: [...sources, 'https://rfef.es/sites/default/files/uefa_ucl_2627.pdf', 'https://note.com/liverpooool/n/n1cd5240f6808?hl=en'], simplified: SIMPLIFIED,
});

/** Do mais importante ao menos importante. */
export const UEFA: readonly [Published, Published, Published] = [
  make('Liga dos Campeões da UEFA', 4, ['https://www.uefa.com/uefachampionsleague/news/02a8-2174c9e9019d-f909a77bd77a-1000--2026-27-uefa-champions-league-all-the-league-phase-fixtures/']),
  make('Liga Europa da UEFA', 4, ['https://uefa.com/uefaeuropaleague/news/02a6-20d57d095740-e1e0b3de85df-1000--2026-27-europa-league-teams-dates-draws-format-final/']),
  make('Liga Conferência da UEFA', 6, ['https://www.uefa.com/uefaconferenceleague/news/02a6-20d57d15f093-a90cf54c928f-1000--202627-conference-league-teams-dates-draws-format-final/']),
];
