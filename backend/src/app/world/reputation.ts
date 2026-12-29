// Reputação que acompanha os resultados. Puro e só com + - * / e raiz: o mesmo ano dá a mesma conta em qualquer máquina.
// Tudo em centésimos de ponto inteiros: o clube mostra o ponto cheio, e o histórico guarda o valor exato e de onde veio cada parte.
import { compareText } from './season-plan.ts';

export const REPUTATION = {
  /** Do primeiro ao último lugar em relação ao esperado. */
  performance: 500,
  /** Campeão da divisão principal, de outra divisão e de copa: poucos jogos, às vezes um sorteio, valem menos que uma liga inteira. */
  title: 100, lowerTitle: 50, cup: 60,
  promoted: 150, relegated: -200,
  /** Quanto se aproxima, por ano, do tamanho médio da liga quem está fora do lugar: um grande na segunda divisão encolhe, um pequeno na primeira cresce. */
  pull: .04,
  /** Entrar em acordo de dívida e romper um. */
  recovery: -300, broken: -300,
  /** Limites: mudança por ano e valor. */
  yearly: 600, min: 500, max: 9500,
  /** Dispersão mínima de um país, para um mundo de clubes iguais poder se diferenciar, e quanto ela é corrigida por ano, no máximo. */
  spread: 500, correction: .2,
} as const;

export interface Season { league: string; tier: number; clubs: number; position: number; outcome: 'promoted' | 'relegated' | null }
export interface Subject {
  /** Nome do clube, único no universo. */
  key: string; country: string;
  /** Valor exato antes da virada, em centésimos. */
  before: number;
  /** Liga profissional encerrada no ano; nulo se não houve. */
  season: Season | null; cups: number;
  recoveries: number; broken: number;
}
/** Média e desvio dos clubes do país quando a história começou, em centésimos. */
export interface Baseline { mean: number; spread: number }
/** before + performance + titles + division + finance + adjustment = after. */
export interface ReputationChange { key: string; before: number; after: number; performance: number; titles: number; division: number; finance: number; adjustment: number; expected: number | null }

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));
export function shape(values: readonly number[]): Baseline {
  const mean = values.reduce((a, b) => a + b, 0) / values.length;
  return { mean, spread: Math.sqrt(values.reduce((a, b) => a + (b - mean) * (b - mean), 0) / values.length) };
}

/**
 * A mudança de cada clube no ano. Reputação é relativa: depois dos fatos, os clubes de cada país voltam à média e à dispersão
 * com que o país começou. Subir é passar à frente de alguém, e o mundo não infla nem achata, por mais anos que passem.
 */
export function turnReputations(subjects: readonly Subject[], baselines: ReadonlyMap<string, Baseline>): ReputationChange[] {
  const all = [...subjects].sort((a, b) => compareText(a.key, b.key)), leagues = new Map<string, Subject[]>();
  for (const s of all) if (s.season) leagues.set(s.season.league, [...(leagues.get(s.season.league) ?? []), s]);
  for (const l of leagues.values()) l.sort((a, b) => b.before - a.before || compareText(a.key, b.key));
  const drafts = all.map((s) => {
    const l = s.season ? leagues.get(s.season.league)! : [], expected = s.season ? l.indexOf(s) + 1 : null, R = REPUTATION;
    let performance = 0, titles = s.cups * R.cup, division = 0;
    if (s.season) {
      const { position, clubs, outcome, tier } = s.season;
      performance = clubs > 1 ? Math.round(R.performance * (expected! - position) / (clubs - 1)) : 0;
      if (position === 1) titles += tier === 1 ? R.title : R.lowerTitle;
      const gap = shape(l.map((x) => x.before)).mean - s.before;
      division = (tier === 1 ? gap > 0 : gap < 0) ? Math.round(R.pull * gap) : 0;
      if (outcome) division += R[outcome];
    }
    const finance = s.recoveries * R.recovery + s.broken * R.broken;
    return { s, expected, performance, titles, division, finance, raw: s.before + performance + titles + division + finance };
  });
  const factors = new Map([...new Set(all.map((s) => s.country))].map((country) => {
    const now = shape(drafts.filter((d) => d.s.country === country).map((d) => d.raw)), start = baselines.get(country) ?? shape(all.filter((s) => s.country === country).map((s) => s.before));
    const scale = now.spread > 0 ? clamp(Math.max(start.spread, REPUTATION.spread) / now.spread, 1 - REPUTATION.correction, 1 + REPUTATION.correction) : 1;
    return [country, { from: now.mean, to: start.mean, scale }] as const;
  }));
  return drafts.map(({ s, raw, expected, performance, titles, division, finance }) => {
    const f = factors.get(s.country)!, wanted = f.to + (raw - f.from) * f.scale;
    const after = Math.round(clamp(clamp(wanted, s.before - REPUTATION.yearly, s.before + REPUTATION.yearly), REPUTATION.min, REPUTATION.max));
    return { key: s.key, before: s.before, after, performance, titles, division, finance, adjustment: after - raw, expected };
  });
}
