import { createHash } from 'node:crypto';
// O que a diretoria espera e quanto confia. Puro: a mesma temporada dá a mesma cobrança. Os números são escolha do projeto, sem dado real por trás.

export const BOARD = {
  /** Onde a confiança começa, sem nada a favor nem contra. */
  start: 60,
  /** Faixas: abaixo de `angry` a reunião cobra; de `calm` para cima a cobrança acaba. */
  angry: 30, fired: 25, calm: 40, happy: 75,
  /** A tabela: pontos por lugar de distância da meta, em frações da divisão, e o teto. Só pesa inteiro depois de `settled` jogos. */
  table: 80, tableMost: 30, settled: 10,
  /** Os últimos jogos: aproveitamento comum e o peso de cada ponto por jogo acima ou abaixo. */
  usualPoints: 1.35, form: 13,
  late: -5, recovery: -15,
  /** Sem cobrança nos primeiros dias no cargo, nem antes de tantos jogos na temporada. */
  honeymoonDays: 90, reviewFrom: 10,
  /** Convite por bom trabalho: dias no cargo. */
  courtedAfterDays: 180,
  /** Desligada até a régua de demissão ser medida (ver docs/DIRETORIA.md): o aviso e o ultimato continuam, a demissão não acontece. */
  dismissals: false,
  /** Verba: com ultimato em aberto, o patrocínio do ano cai esta fração (1 não muda nada). Sem dado real por trás. */
  ultimatumSponsor: 0.95,
  /** Treinador da IA: demissão abaixo deste nível, depois do ultimato (o clube de pessoa segue em `fired`). Calibrado com board-lab. */
  /** Treinador da IA: sorteio mensal, só quando a confiança está abaixo de `angry`. Chance em aviso e em ultimato, por mês. */
  coachWarnChance: 0.1, coachUltimatumChance: 0.3,
  /** Acréscimo por lugar abaixo da meta (com teto) e por cinco jogos sem vencer. */
  coachDistanceShare: 0.02, coachDistanceCap: 0.2, coachNoWinBonus: 0.05,
  /** Treinador recém-contratado: dias sem cobrança de demissão. */
  coachTenureDays: 90,
} as const;

export type Goal = 'title' | 'top' | 'promotion' | 'upper_half' | 'survive';
export type Verdict = 'ok' | 'warning' | 'ultimatum' | 'dismissed';
export type Money = 'ok' | 'late' | 'recovery';

/** rank: lugar do clube entre os da divisão pela reputação, 1 é o maior. A meta é o pior lugar que ainda cumpre. */
export function goalFor(rank: number, teams: number, tier: number): { goal: Goal; target: number } {
  const cut = (share: number): number => Math.max(1, Math.round(teams * share));
  const half = Math.ceil(teams / 2), survive = teams - cut(.2);
  if (tier === 1 && rank <= 2) return { goal: 'title', target: Math.min(teams, 2) };
  if (tier === 1 && rank <= cut(.3)) return { goal: 'top', target: cut(.3) };
  if (tier > 1 && rank <= cut(.25)) return { goal: 'promotion', target: cut(.25) };
  if (rank <= cut(.65)) return { goal: 'upper_half', target: Math.max(half, Math.min(teams, rank + cut(.15))) };
  return { goal: 'survive', target: Math.max(1, survive) };
}

export interface Facts {
  target: number; teams: number;
  /** Lugar na tabela; nulo antes do primeiro jogo. */
  position: number | null;
  /** Jogos da liga já disputados. */
  played: number;
  /** Pontos e jogos oficiais entre os últimos cinco. */
  points: number; games: number;
  money: Money;
}

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

/** Cada parte da confiança, em pontos: tabela (meta contra posição), últimos jogos e finanças. */
export function partsOf(f: Facts): { table: number; form: number; money: number } {
  const table = f.position === null || f.teams < 2 ? 0
    : clamp((f.target - f.position) / f.teams * BOARD.table, -BOARD.tableMost, BOARD.tableMost) * Math.min(1, f.played / BOARD.settled);
  const form = f.games ? (f.points / f.games - BOARD.usualPoints) * BOARD.form * (f.games / 5) : 0;
  const money = f.money === 'recovery' ? BOARD.recovery : f.money === 'late' ? BOARD.late : 0;
  return { table: Math.round(table), form: Math.round(form), money };
}

export function confidenceOf(f: Facts): number {
  const { table, form, money } = partsOf(f);
  return Math.round(clamp(BOARD.start + table + form + money, 0, 100));
}

/**
 * A reunião do mês. Demitir pede três reuniões seguidas de cobrança: aviso, ultimato e o fim. Entre `angry` e `calm` nada anda nem volta.
 * protectedNow: começo de trabalho ou de temporada.
 */
export function judge(before: Verdict, confidence: number, protectedNow: boolean, fired: number = BOARD.fired): Verdict {
  if (protectedNow || confidence >= BOARD.calm) return 'ok';
  if (confidence >= BOARD.angry) return before === 'dismissed' ? 'ok' : before;
  if (before === 'warning') return 'ultimatum';
  // Com o ultimato dado, a demissão só vem abaixo de `fired`: entre `fired` e `angry` a cobrança segue, sem demitir.
  if (before === 'ultimatum') return confidence < fired ? 'dismissed' : 'ultimatum';
  return 'warning';
}

/** Fração do patrocínio pela última reunião: só o ultimato corta a verba. */
export const sponsorFactorOf = (verdict: Verdict | null): number => verdict === 'ultimatum' ? BOARD.ultimatumSponsor : 1;

/** Sorteio determinístico em [0, 1): a mesma chave dá o mesmo número, em qualquer máquina. */
export const coachRoll = (key: string): number => createHash('sha256').update(key).digest().readUInt32BE(0) / 0x1_0000_0000;

/**
 * Treinador da IA: abaixo de `angry`, cada mês sorteia a demissão. A chance sobe com o aviso já dado (ultimato mais que aviso), com a
 * distância da meta e com cinco jogos sem vencer. Acima de `angry` não há sorteio; `calm` encerra a cobrança; proteção não sorteia.
 */
export function coachJudge(before: Verdict, confidence: number, protectedNow: boolean, roll: number, distance: number, noWin: boolean): Verdict {
  if (protectedNow || confidence >= BOARD.calm) return 'ok';
  if (confidence >= BOARD.angry) return before === 'dismissed' ? 'ok' : before;
  if (before === 'ok') return 'warning';
  const base = before === 'ultimatum' ? BOARD.coachUltimatumChance : BOARD.coachWarnChance;
  const chance = base + Math.min(BOARD.coachDistanceCap, BOARD.coachDistanceShare * Math.max(0, distance)) + (noWin ? BOARD.coachNoWinBonus : 0);
  return roll < chance ? 'dismissed' : 'ultimatum';
}
