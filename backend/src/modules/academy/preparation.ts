import type { Focus } from './growth.ts';
import { nextFatigue, FATIGUE } from './condition.ts';

/**
 * O que o treino dos últimos dias leva para o jogo. sharpness, o ritmo de jogo: fôlego, força, técnica e um pouco de velocidade, pela intensidade
 * média (80 dá +4%, 30 tira 2,7%, 50 não muda). head: posicionamento e calma, pela parte dos dias em foco tático. settle: dias a mais de adaptação por dia tático de quem acabou de chegar.
 * Clube sem plano (o computador) fica em 50 e equilibrado: nada muda para ele.
 */
export const PREPARATION = { days: 7, sharpness: .04, head: .04, full: 30, settle: .25 } as const;
export interface DayPlan { focus: Focus; intensity: number }
export interface Preparation { sharpness: number; head: number }

const thousandth = (n: number): number => Math.round(1000 * n) / 1000 || 0;

/** days: o plano de cada um dos dias antes do jogo. */
export function preparation(days: readonly DayPlan[]): Preparation {
  if (!days.length) return { sharpness: 0, head: 0 };
  const mean = days.reduce((n, d) => n + d.intensity, 0) / days.length;
  return {
    sharpness: thousandth(PREPARATION.sharpness * Math.max(-1, Math.min(1, (mean - 50) / PREPARATION.full))),
    head: thousandth(PREPARATION.head * days.filter((d) => d.focus === 'tactical').length / days.length),
  };
}

/**
 * Quanto de condição, de 0 a 1, a intensidade destes dias custou para o jogo seguinte em relação a treinar em 50; negativo: poupou.
 * Conta de um atleta que não jogou na semana e recupera a taxa comum. days: do mais antigo ao da véspera.
 */
export function conditionCost(days: readonly DayPlan[], recovery = 42): number {
  let mine = 0, usual = 0;
  for (const d of days) { mine = nextFatigue(mine, 0, d.intensity, recovery); usual = nextFatigue(usual, 0, 50, recovery); }
  return thousandth((mine - usual) / FATIGUE.max);
}
