/**
 * Metas da diretoria: a colocação que a diretoria espera pelo porte do clube. Regra pura, sem banco: a cobrança no meio e no
 * fim do ano e a consequência (confiança e verba) saem daqui; a gravação e o aviso no Início entram depois, com a migração.
 * Nunca tira o clube de quem joga: no pior caso, um ultimato com texto.
 */
export const BOARD = {
  /** Colocação esperada = rank × share, arredondada; o clube mais forte tem a meta mais dura. */
  share: 0.9,
  /** No meio do ano a cobrança tolera mais folga que no fim. */
  midSlack: 2,
  confidenceStart: 60,
  missPenalty: 20,
  hitGain: 10,
  /** Corte de verba, em fração da verba de patrocínio do ano, quando a meta falha. */
  budgetCut: 0.05,
} as const;

export type Checkpoint = 'mid' | 'end';
export type Status = 'ontrack' | 'behind' | 'met' | 'missed';

/** A colocação que a diretoria espera: `rank` é a posição do clube pela reputação na divisão, de 1 até `size`. */
export function goalPosition(rank: number, size: number): number {
  if (!Number.isInteger(rank) || !Number.isInteger(size) || rank < 1 || size < 1 || rank > size) throw new RangeError('rank fora da divisão');
  return Math.min(size, Math.max(1, Math.round(rank * BOARD.share)));
}

/** Cobrança no meio do ano (com folga) e no fim (sem folga). Posição 1 é a melhor. */
export function checkpoint(kind: Checkpoint, position: number, goal: number): Status {
  if (kind === 'mid') return position <= goal + BOARD.midSlack ? 'ontrack' : 'behind';
  return position <= goal ? 'met' : 'missed';
}

export interface Consequence { confidence: number; budgetCut: number; ultimatum: boolean }

/** Consequência no fim do ano: a confiança sobe ou cai; falhar com confiança zerada dá o ultimato (o clube segue com a gente). */
export function consequenceOf(status: Extract<Status, 'met' | 'missed'>, confidence: number): Consequence {
  const next = status === 'met' ? Math.min(100, confidence + BOARD.hitGain) : Math.max(0, confidence - BOARD.missPenalty);
  return { confidence: next, budgetCut: status === 'missed' ? BOARD.budgetCut : 0, ultimatum: status === 'missed' && next === 0 };
}
