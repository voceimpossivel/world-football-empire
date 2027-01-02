/**
 * Modelo de lesões. Puro. Quem se machuca em campo vem da súmula, e aqui se decide o quê e por quanto tempo. O resto é sorteado aqui pela carga real do dia: o que só aparece depois do jogo, e o treino.
 * SUPOSIÇÕES: as taxas e os prazos abaixo são ordens de grandeza plausíveis para futebol profissional, escolhidas por nós e calibradas em
 * src/app/world/injury-lab.ts. Não saem de um estudo específico nem de dados reais.
 */
export type Origin = 'match' | 'training';
export type Severity = 'mild' | 'moderate' | 'severe' | 'long_term';
export type InjuryType = 'muscle_strain' | 'bruise' | 'ankle_sprain' | 'tendon_overload' | 'back_pain' | 'knee_ligament' | 'fracture' | 'head_knock';

/** Lesões por 1000 horas de um atleta adulto, com o cansaço de costume e sem histórico. No jogo, só as que aparecem depois: em campo o motor mostra outras, e dessas só ENGINE viram ausência. */
const RATE: Record<Origin, number> = { match: 7, training: 2.2 };
/** Dos que caem em campo na súmula do motor, a fração que fica mesmo fora. O resto foi pancada: sai do jogo e treina no dia seguinte. */
export const ENGINE = .6;
/** Risco em campo alagado, sobre o comum. Estimativa: há estudo de campo apenas molhado, que não machuca mais (docs/ESTADIOS_REAIS.md), e nenhum confiável de campo com poças. */
export const FLOODED = 1.5;
/** Risco em gramado sintético. Os estudos acham o total de lesões parecido com o da grama e mais lesão de tornozelo (docs/ESTADIOS_REAIS.md): o acréscimo pequeno é estimativa. */
export const SYNTHETIC = 1.1;
/** Horas de campo em um dia de treino, na média da semana. A intensidade entra como risco, não como tempo. */
export const TRAINING_HOURS = 1;
/** Dias fora de cada gravidade, do menor ao maior. */
export const DAYS: Record<Severity, readonly [number, number]> = { mild: [2, 7], moderate: [8, 21], severe: [22, 60], long_term: [90, 220] };
const SEVERITIES = Object.keys(DAYS) as Severity[];
/** Peso no jogo, peso no treino, e pesos de cada gravidade. returns: pode voltar no mesmo lugar logo depois da volta. */
const CATALOG: Record<InjuryType, { match: number; training: number; severity: readonly [number, number, number, number]; returns: boolean }> = {
  muscle_strain: { match: 32, training: 40, severity: [50, 40, 10, 0], returns: true },
  bruise: { match: 24, training: 12, severity: [90, 10, 0, 0], returns: false },
  ankle_sprain: { match: 17, training: 15, severity: [60, 32, 8, 0], returns: true },
  tendon_overload: { match: 7, training: 16, severity: [55, 35, 10, 0], returns: true },
  back_pain: { match: 4, training: 10, severity: [80, 19, 1, 0], returns: true },
  knee_ligament: { match: 7, training: 4, severity: [20, 40, 28, 12], returns: true },
  fracture: { match: 5, training: 2, severity: [0, 30, 55, 15], returns: false },
  head_knock: { match: 4, training: 1, severity: [65, 35, 0, 0], returns: false },
};
const TYPES = Object.keys(CATALOG) as InjuryType[];
/** Dias depois da volta em que o risco ainda é maior, e quanto ele é maior no primeiro deles. */
export const RELAPSE = { days: 56, extra: .8, sameType: .5 } as const;
/** Cada lesão que terminou no último ano pesa um pouco, até o teto. */
const HISTORY = { each: .06, max: .25 } as const;
export const MAX_PAST_FACTOR = (1 + RELAPSE.extra) * (1 + HISTORY.max);

/** O dia de um atleta. fatigue de 0 a 10000, como estava antes da carga de hoje. */
export interface Exposure { minutes: number; intensity: number; fatigue: number; ageDays: number }
/** lastReturn: dias desde a última volta, e de que lesão; nulo se nunca se machucou. */
export interface Past { recent: number; lastReturn: { days: number; type: InjuryType } | null }

/** Chance de se machucar hoje, sem contar o passado. Quem jogou não treinou. */
export function baseRisk(e: Exposure): number {
  const age = e.ageDays / 365.25, tired = .9 + 1.2 * (e.fatigue / 10_000);
  const old = age < 18 ? .8 : age < 21 ? .9 : 1 + Math.min(.5, Math.max(0, age - 29) * .05);
  const hours = e.minutes > 0 ? (RATE.match * e.minutes) / 60 : e.intensity > 0 ? RATE.training * TRAINING_HOURS * (.3 + (.7 * e.intensity) / 50) : 0;
  return (hours / 1000) * tired * old;
}
/** Teto de baseRisk para quem jogou estes minutos, seja qual for o resto. */
export const maxRisk = (minutes: number): number => baseRisk({ minutes, intensity: 100, fatigue: 10_000, ageDays: 60 * 365 });
const relapsing = (p: Past): boolean => p.lastReturn !== null && p.lastReturn.days < RELAPSE.days;
/** care: fração do risco de recaída que o fisioterapeuta do clube tira. */
export const pastFactor = (p: Past, care = 0): number =>
  (1 + Math.min(HISTORY.max, HISTORY.each * p.recent)) * (relapsing(p) ? 1 + RELAPSE.extra * (1 - care) * (1 - p.lastReturn!.days / RELAPSE.days) : 1);

/** O que o departamento médico acha do risco de cada um se jogar noventa minutos, ao lado de um atleta de 25 anos descansado e sem histórico. */
export interface Outlook { level: 'low' | 'normal' | 'high' | 'very_high'; reasons: ('tired' | 'age' | 'recent_return' | 'history')[] }
export function outlook(ageDays: number, fatigue: number, past: Past): Outlook {
  const game = (f: number, age: number): number => baseRisk({ minutes: 90, intensity: 0, fatigue: f, ageDays: age });
  const ratio = game(fatigue, ageDays) * pastFactor(past) / game(600, 25 * 365);
  return {
    level: ratio < 1.15 ? 'low' : ratio < 1.7 ? 'normal' : ratio < 2.2 ? 'high' : 'very_high',
    reasons: [...(relapsing(past) ? ['recent_return' as const] : []), ...(fatigue >= 2500 ? ['tired' as const] : []), ...(past.recent >= 2 ? ['history' as const] : []), ...(ageDays >= 32 * 365.25 ? ['age' as const] : [])],
  };
}

export interface Diagnosis {
  type: InjuryType; severity: Severity; recurrence: boolean;
  /** Dias inteiros fora, a partir do seguinte à lesão. Só o mundo sabe. */
  daysOut: number;
  /** O que o departamento médico prevê, também em dias fora. */
  expected: readonly [number, number];
}
function weighted<T>(list: readonly (readonly [T, number])[], u: number): T {
  let left = u * list.reduce((n, [, w]) => n + w, 0);
  for (const [v, w] of list) if ((left -= w) < 0) return v;
  return list.findLast(([, w]) => w > 0)![0];
}
/** draw(k): uniforme em [0, 1) e sempre o mesmo para o mesmo k. care: fração do tempo fora que o fisioterapeuta do clube poupa. */
/** Amistoso: metade da chance de lesão e gravidade no máximo moderada (decisão do coordenador). */
export const FRIENDLY = { risk: .5, maxSeverity: 'moderate' as Severity } as const;

export function diagnose(origin: Origin, past: Past, draw: (k: string) => number, care = 0, cap?: Severity): Diagnosis {
  const again = relapsing(past) && CATALOG[past.lastReturn!.type].returns && draw('relapse') < RELAPSE.sameType;
  const type = again ? past.lastReturn!.type : weighted(TYPES.map((t) => [t, CATALOG[t][origin]] as const), draw('type'));
  const rolled = weighted(SEVERITIES.map((s, i) => [s, CATALOG[type].severity[i]!] as const), draw('severity'));
  const severity = cap && SEVERITIES.indexOf(rolled) > SEVERITIES.indexOf(cap) ? cap : rolled;
  // O quadrado puxa para o começo da faixa: as mais longas são as mais raras.
  const [lo, hi] = DAYS[severity], v = draw('days'), daysOut = Math.max(1, Math.round((lo + Math.floor((hi - lo + 1) * v * v)) * (1 - care)));
  // A avaliação erra com desvio de 23% e tem uma margem em volta: medido em um ano do universo padrão, 14% das voltas caem fora da previsão.
  const seen = daysOut * (1 + .46 * (draw('a') + draw('b') + draw('c') - 1.5));
  const from = Math.max(1, Math.floor(seen * .8));
  return { type, severity, recurrence: type === past.lastReturn?.type && relapsing(past), daysOut, expected: [from, Math.max(from, Math.ceil(seen * 1.25))] };
}
