import { advanceWeek, constant, rating, type Athlete } from './growth.ts';
import { normal } from './random.ts';

export interface Observation {
  /** Nível geral visível hoje. */
  level: number;
  ageDays: number; goalkeeper: boolean;
  /** Semanas no clube e jogos vistos nele. */
  weeks: number; matches: number;
}
/** confidence é a segurança declarada pelo observador, não a probabilidade medida de acerto. */
export interface Estimate { low: number; high: number; confidence: number }

/** A faixa que se mostra não começa abaixo do nível que o atleta já tinha: ninguém aposta que um jovem vá acabar pior. A gravada continua inteira. */
export function seenPotential(e: { low: number; high: number }, level: number): { low: number; high: number } {
  const low = Math.min(99, Math.max(e.low, Math.floor(level)));
  return { low, high: Math.max(e.high, low + 1) };
}

const START = 12 * 365, WEEKS = 22 * 52;
const typical = new Map<boolean, readonly number[]>();
/** Nível de um atleta médio a cada semana, dos 12 aos 34 anos. */
function typicalPath(goalkeeper: boolean): readonly number[] {
  let path = typical.get(goalkeeper);
  if (!path) {
    const a: Athlete = { seed: 0, goalkeeper, maturationDays: 0, learningDays: 0, physical: 1000, technical: 1000, mental: 1000, longevity: 1000 };
    let values = constant(25), carry = constant(0);
    path = Array.from({ length: WEEKS }, (_, week) => {
      ({ values, carry } = advanceWeek(a, { ageDays: START + week * 7, week, focus: 'balanced', intensity: 55, minutes: 45, environment: 1, motivation: 1 }, values, carry, 0));
      return rating(values, goalkeeper);
    });
    typical.set(goalkeeper, path);
  }
  return path;
}

/**
 * Até onde o clube acha que o atleta chega. Usa só o que se vê: idade, nível de hoje e quanto foi observado.
 * Os fatores de crescimento não entram, então quem amadurece cedo é superestimado e a faixa pode errar.
 * O erro do observador (observer) é persistente e perde peso com a observação: a faixa estreita e também se desloca.
 */
export function estimatePotential(o: Observation, observer: number): Estimate {
  const path = typicalPath(o.goalkeeper);
  const now = Math.min(WEEKS - 1, Math.max(0, Math.floor((o.ageDays - START) / 7)));
  let peak = 0;
  for (let i = now; i < WEEKS; i++) peak = Math.max(peak, path[i]!);
  // O ganho semanal é proporcional ao que falta para 100, então a distância encolhe na mesma razão em qualquer nível.
  const forecast = 100 - ((100 - o.level) * (100 - peak)) / (100 - path[now]!);
  const seen = o.weeks + 2 * o.matches, known = seen / (seen + 60);
  const yearsLeft = Math.max(0, 25 - o.ageDays / 365.25);
  const center = forecast + 6 * (1 - known) * normal(observer, 1, 0, 0);
  const half = 2 + 4 * (1 - known) + 0.4 * yearsLeft;
  const low = Math.min(98, Math.max(1, Math.round(center - half)));
  return {
    low, high: Math.min(100, Math.max(low + 1, Math.round(center + half))),
    confidence: Math.round(1000 * Math.min(0.95, Math.max(0.05, 0.4 + 0.55 * known - 0.02 * yearsLeft))) / 1000,
  };
}
