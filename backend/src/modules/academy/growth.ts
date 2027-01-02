import { ATTRIBUTES, type Attribute, type AttributeValues } from '../players/contract.ts';
import { normal } from './random.ts';
import { DRILL, isSetPiece, type Drill } from './drill.ts';

/**
 * Modelo de evolução. Puro: mesma entrada, mesma saída, em qualquer ordem.
 * Só usa + - * / e arredondamento, para dar o mesmo resultado em qualquer plataforma.
 */

export type Group = 'physical' | 'technical' | 'mental';
export type Focus = 'balanced' | 'physical' | 'technical' | 'tactical' | 'goalkeeping';

/** Fatores individuais, em milésimos (idades em dias). Aceleram ou atrasam; o limite de cada um é `ceiling`. Nunca vão para a API. */
export interface GrowthTraits {
  /** Idade biológica menos idade civil: positivo é quem amadurece o corpo cedo. */
  maturationDays: number;
  /** O mesmo para técnica e leitura de jogo. */
  learningDays: number;
  physical: number; technical: number; mental: number;
  /** Acima de 1000, o declínio é mais lento. */
  longevity: number;
}
export interface Athlete extends GrowthTraits {
  seed: number; goalkeeper: boolean;
  /** Nível geral (rating) a que este atleta pode chegar, em qualquer clube. Treino, jogo, estrutura e moral só mudam quanto ele se aproxima. */
  ceiling: number;
}

export interface Week {
  ageDays: number;
  /** Número da semana desde uma origem fixa; escolhe o sorteio. */
  week: number;
  focus: Focus; intensity: number; minutes: number;
  /** Qualidade da academia e do treinador; 1 é neutro. */
  environment: number;
  /** 1 é neutro. */
  motivation: number;
  /** Joga entre profissionais: até os 22 anos, cada minuto ensina mais do que contra garotos. */
  senior?: boolean;
  /** Conta sem o peso de jogar ou não (PLAY_WEIGHT): é a régua do teto, que não muda com os minutos. */
  plain?: boolean;
  /** Treino individual da semana: um atributo, falta ou pênalti. Toma o lugar do redesenho do foco da equipe. */
  drill?: Drill | null;
}

/** Progresso ainda não convertido em ponto inteiro, em milionésimos de ponto. */
export const POINT = 1_000_000;
/** Limite de environment e motivation. */
export const MODIFIER = { min: 0.5, max: 1.5 } as const;

const GROUP: Record<Attribute, Group> = {
  pace: 'physical', acceleration: 'physical', stamina: 'physical', strength: 'physical',
  passing: 'technical', dribbling: 'technical', finishing: 'technical', tackling: 'technical', goalkeeping: 'technical',
  positioning: 'mental', composure: 'mental',
};
type Curve = readonly (readonly [age: number, value: number])[];
const GROWTH: Record<Group, Curve> = {
  physical: [[10, 0.3], [12, 0.6], [14, 1.2], [16, 1.05], [18, 0.65], [21, 0.3], [24, 0.05], [25, 0]],
  technical: [[10, 1], [13, 1.1], [17, 0.9], [20, 0.6], [24, 0.45], [26, 0.2], [28, 0.05], [30, 0]],
  mental: [[10, 0.5], [14, 0.7], [18, 1], [22, 0.85], [26, 0.4], [30, 0.15], [33, 0]],
};
/** Pontos perdidos por ano, para quem está em 60. */
const DECLINE: Record<Group, Curve> = {
  physical: [[29, 0], [31, 1], [34, 2.2], [37, 4], [40, 6]],
  technical: [[32, 0], [36, 1.2], [40, 2.5]],
  mental: [[35, 0], [40, 1.8]],
};
/** Anos a mais até o declínio: velocidade cai primeiro, força por último. */
const LATER: Partial<Record<Attribute, number>> = { stamina: 1, strength: 3 };
/** Anos de atraso da curva dos goleiros. */
const KEEPER_DELAY: Record<Group, number> = { physical: 0, technical: 0, mental: 0 };
/** O treino sozinho forma um garoto, mas não um adulto: dali em diante quem ensina é o jogo. */
const TRAINING: Curve = [[17, 1], [22, 0.75]], MATCH: Curve = [[17, 1], [22, 1.5]];
/** Quanto 90 minutos de jogo valem perto de uma semana de treino no máximo. */
const MATCH_VALUE: Record<Group, number> = { physical: 0.35, technical: 0.5, mental: 0.8 };
/** Quanto mais um minuto entre profissionais ensina a quem tem até 20 anos; some aos 23, quando todos jogam ali. */
const SENIOR: Curve = [[20, 1.35], [23, 1]];
/** Pontos perdidos por semana sem treino nem jogo, para quem está em 60. */
const IDLE_LOSS: Record<Group, number> = { physical: 0.12, technical: 0.03, mental: 0.01 };
const FOCUS: Record<Focus, Record<Group, number>> = {
  balanced: { physical: 1, technical: 1, mental: 1 },
  physical: { physical: 1.5, technical: 0.75, mental: 0.75 },
  technical: { physical: 0.75, technical: 1.4, mental: 0.8 },
  tactical: { physical: 0.75, technical: 0.85, mental: 1.6 },
  goalkeeping: { physical: 0.8, technical: 0.7, mental: 1 },
};
/**
 * O foco escolhido redesenha o atleta, sem mudar o nível geral: os atributos do grupo sobem e os outros nove décimos
 * cedem a mesma soma. Por semana, por atributo do grupo, com o treino no máximo. SPREAD é a distância (grupo menos o resto)
 * a partir da qual não anda mais, para anos no mesmo foco não criarem um atleta de um lado só.
 * No goleiro a soma é a que o nível geral dele pesa (KEEPER_RATING), e o foco em goleiro puxa o fundamento; ele já nasce bem
 * acima do resto, por isso a distância permitida é maior.
 */
const SHAPE = 0.14, SPREAD = 15, KEEPER_SPREAD = 28, FADE = 8;
/** Os pesos de rating() para goleiro. */
const KEEPER_RATING: Partial<Record<Attribute, number>> = { goalkeeping: 0.5, positioning: 0.2, composure: 0.15, strength: 0.05, acceleration: 0.05, passing: 0.05 };
const SHAPE_AGE: Curve = [[17, 1.2], [24, 1], [30, 0.8], [36, 0.6]];
/** Do declínio de quem passou dos 29, quanto o treino forte no grupo segura. */
const HOLD: Curve = [[28, 0], [30, 0.4]];
const EMPHASIS: Partial<Record<Focus, Group>> = { physical: 'physical', technical: 'technical', tactical: 'mental' };
const OUTFIELD = ATTRIBUTES.filter((x) => x !== 'goalkeeping');
/**
 * Quem joga anda mais que quem só treina. Multiplica o ganho: 1 em PLAYED.usual minutos por semana, menos para quem não joga
 * e mais para o titular. Pesa inteiro no garoto e some aos 28.
 */
const PLAYED = { usual: 45, most: 90 } as const;
const PLAY_WEIGHT: Curve = [[14, 0], [16, 0.3], [19, 0.3], [23, 0.2], [28, 0]];
const BASE = 0.0655;
const NOISE = 0.05;
/** Fases de seis meses e de três anos: o ruído semanal sozinho se anularia em uma carreira, e o futuro seria legível aos 15. */
const PHASE = { weeks: 26, size: 0.4 }, ERA = { weeks: 156, size: 0.55 };
const IDLE_BELOW = 0.15;
/** A esta distância do teto a evolução começa a frear; no teto, para. */
const BRAKE = 4;
/** Ritmo a partir do qual somar talento, treino, estrutura e boa fase rende cada vez menos; nunca passa de RUSH + 1. */
const RUSH = 1.6;

const clamp = (x: number, lo: number, hi: number): number => (x < lo ? lo : x > hi ? hi : x);
function at(curve: Curve, age: number): number {
  let [x0, y0] = curve[0]!;
  if (age <= x0) return y0;
  for (const [x1, y1] of curve) {
    if (age < x1) return y0 + ((y1 - y0) * (age - x0)) / (x1 - x0);
    x0 = x1; y0 = y1;
  }
  return y0;
}
/** Retorno decrescente: 1 em carga 1, 1,29 em carga 2, nunca acima de 1,8. */
const stimulus = (load: number): number => (1.8 * load) / (load + 0.8);

const pacing = (x: number): number => (x <= RUSH ? x : RUSH + (x - RUSH) / (1 + x - RUSH));

const GROUPS: readonly Group[] = ['physical', 'technical', 'mental'];

/** Sorteia os fatores de um atleta. */
export function drawTraits(seed: number): GrowthTraits {
  const z = (k: number): number => normal(seed, 1, k, 0);
  const talent = z(0);
  const factor = (k: number): number => {
    const x = 1 + 0.1 * talent + 0.08 * z(k);
    return Math.round(1000 * clamp(x * x, 0.35, 2.2));
  };
  return {
    maturationDays: Math.round(clamp(500 * z(1), -1300, 1300)), learningDays: Math.round(clamp(800 * z(2), -2000, 2000)),
    physical: factor(3), technical: factor(4), mental: factor(5), longevity: Math.round(1000 * clamp(1 + 0.15 * z(6), 0.6, 1.5)),
  };
}

/** Quanto a bola parada ganha na semana, em milionésimos; bonus é o que o atleta já tem. */
export function setPieceGain(ageDays: number, intensity: number, bonus: number): number {
  const room = clamp((DRILL.cap - bonus / POINT) / FADE, 0, 1);
  return Math.round(DRILL.piece * (intensity / 100) * at(SHAPE_AGE, ageDays / 365.25) * room * POINT);
}

/**
 * Avança uma semana e devolve valores inteiros e o resto acumulado; não altera a entrada.
 * O inteiro só muda quando o resto completa um ponto, para um ruído em volta da fronteira não criar mudanças falsas.
 * luck 0 desliga o sorteio e dá a trajetória típica; serve às estimativas, nunca à evolução real.
 */
export function advanceWeek(a: Athlete, w: Week, values: AttributeValues, carry: AttributeValues, luck: 0 | 1 = 1): { values: AttributeValues; carry: AttributeValues; changed: boolean } {
  const age = w.ageDays / 365.25;
  const phase = Math.floor(w.week / PHASE.weeks), era = Math.floor((w.week + (a.seed % ERA.weeks)) / ERA.weeks);
  const level = rating(values, a.goalkeeper) + rating(carry, a.goalkeeper) / POINT;
  const brake = clamp((a.ceiling - level) / BRAKE, 0, 1);
  const state = {} as Record<Group, { gain: number; loss: number; idle: number }>;
  for (const [i, g] of GROUPS.entries()) {
    const delay = a.goalkeeper ? KEEPER_DELAY[g] : 0;
    const own = (g === 'physical' ? a.maturationDays : a.learningDays) / 365.25;
    const load = (w.intensity / 100) * FOCUS[w.focus][g] * at(TRAINING, age) + (at(MATCH, age) * (w.senior ? at(SENIOR, age) : 1) * MATCH_VALUE[g] * Math.min(w.minutes, 180)) / 90;
    const s = stimulus(load);
    const played = w.plain ? 1 : 1 + at(PLAY_WEIGHT, age) * ((Math.min(w.minutes, PLAYED.most) - PLAYED.usual) / 45);
    state[g] = {
      gain: BASE * played * brake * at(GROWTH[g], age + own - delay) * pacing((a[g] / 1000) * s * w.environment * w.motivation
        * clamp(1 + luck * (PHASE.size * normal(a.seed, 2, phase, i) + ERA.size * normal(a.seed, 4, era, i)), 0.1, 2.2)),
      loss: (1.25 - 0.25 * Math.min(s, 1)) * (1000 / a.longevity) / 52,
      idle: IDLE_LOSS[g] * Math.max(0, 1 - load / IDLE_BELOW),
    };
  }
  const piece = w.drill && isSetPiece(w.drill) ? w.drill : null, drill = w.drill && !isSetPiece(w.drill) ? w.drill : null;
  const effort = w.intensity / 100, emphasis = drill || piece ? undefined : EMPHASIS[w.focus], alone = drill ? drill === 'goalkeeping' : !piece && a.goalkeeper && w.focus === 'goalkeeping';
  const weight = (n: Attribute): number => (a.goalkeeper ? KEEPER_RATING[n] ?? 0 : n === 'goalkeeping' ? 0 : 1);
  const inside = ATTRIBUTES.filter((n) => weight(n) > 0 && (drill ? n === drill : alone ? n === 'goalkeeping' : GROUP[n] === emphasis && n !== 'goalkeeping'));
  let push = 0, others = 0;
  if (inside.length) {
    const rest = ATTRIBUTES.filter((n) => weight(n) > 0 && !inside.includes(n));
    const mean = (l: readonly Attribute[]): number => l.reduce((t, n) => t + values[n], 0) / l.length, total = (l: readonly Attribute[]): number => l.reduce((t, n) => t + weight(n), 0);
    push = (drill ? DRILL.rate : SHAPE) * effort * at(SHAPE_AGE, age) * clamp(((alone ? KEEPER_SPREAD : SPREAD) - (mean(inside) - mean(rest))) / FADE, 0, 1);
    others = -(push * total(inside)) / total(rest);
  } else if (piece) others = -(DRILL.piece * DRILL.cost * effort) / ATTRIBUTES.filter((n) => weight(n) > 0).length;
  const out = { values: {} as AttributeValues, carry: {} as AttributeValues, changed: false };
  for (const [i, name] of ATTRIBUTES.entries()) {
    const g = GROUP[name], s = state[g], v = values[name], exact = v + carry[name] / POINT;
    let gain = s.gain * ((100 - exact) / 50);
    if (name === 'goalkeeping') gain *= a.goalkeeper ? (w.focus === 'goalkeeping' ? 1.5 : 1) : 0.1;
    else if (a.goalkeeper && (name === 'dribbling' || name === 'finishing' || name === 'tackling')) gain *= 0.3;
    const stressed = inside.includes(name), held = stressed ? 1 - at(HOLD, age) * effort : 1;
    const decline = at(DECLINE[g], age - (LATER[name] ?? 0) - (a.goalkeeper ? KEEPER_DELAY[g] : 0)) * s.loss * held;
    const shape = stressed ? push : weight(name) > 0 ? others : 0;
    const delta = gain + shape - (decline + s.idle) * (exact / 60) + luck * NOISE * normal(a.seed, 3, w.week, i);
    let rest = carry[name] + Math.round(delta * POINT), value = v;
    while (rest >= POINT && value < 100) { rest -= POINT; value++; }
    while (rest <= -POINT && value > 1) { rest += POINT; value--; }
    // Nos extremos não há para onde ir: o excedente não fica guardado.
    if (value === 100) rest = Math.min(rest, 0);
    if (value === 1) rest = Math.max(rest, 0);
    out.values[name] = value; out.carry[name] = rest;
    if (value !== v) out.changed = true;
  }
  return out;
}

/** Nível geral de 1 a 100, sem depender de posição tática. */
export function rating(v: AttributeValues, goalkeeper: boolean): number {
  if (goalkeeper) return 0.5 * v.goalkeeping + 0.2 * v.positioning + 0.15 * v.composure + 0.05 * (v.strength + v.acceleration + v.passing);
  return (v.pace + v.acceleration + v.stamina + v.strength + v.passing + v.dribbling + v.finishing + v.tackling + v.positioning + v.composure) / 10;
}

/** O melhor cuidado que um clube de verdade dá, semana após semana; o teto é medido com ele. */
/** Treino e jogo normais: o que sustenta o piso da faixa observada. */
export const NORMAL_CARE = { focus: 'balanced', intensity: 55, minutes: 45 } as const;
const USUAL_PATH = { ...NORMAL_CARE, environment: 1, motivation: 1, plain: true } as const;
/** Quanto o teto de quem tem menos de until anos pode passar do que ele alcança com uso normal. */
const ABOVE_USUAL = { until: 21, points: 4 } as const;
const GOOD_CARE = { focus: 'balanced', intensity: 75, minutes: 90, environment: 1.15, motivation: 1.05, plain: true } as const;
const START = 12 * 365, WEEKS = 24 * 52, UNLIMITED = 1000;
const forecasts = new Map<string, readonly number[]>();
/**
 * Quanto da distância até 100 ainda sobra no auge, para cada semana de idade dos 12 aos 36 anos, sem sorteio e sem teto.
 * O ganho é proporcional ao que falta para 100, então a mesma razão vale para qualquer nível de hoje.
 */
export function distanceLeft(goalkeeper: boolean, growth: number, care: Omit<Week, 'ageDays' | 'week'>, ageDays: number): number {
  const key = [goalkeeper, growth, care.focus, care.intensity, care.minutes, care.environment, care.motivation, care.plain].join();
  let left = forecasts.get(key);
  if (!left) {
    const a: Athlete = { seed: 0, goalkeeper, maturationDays: 0, learningDays: 0, physical: growth, technical: growth, mental: growth, longevity: 1000, ceiling: UNLIMITED };
    let values = constant(25), carry = constant(0);
    const path = Array.from({ length: WEEKS }, (_, week) => {
      ({ values, carry } = advanceWeek(a, { ...care, ageDays: START + week * 7, week }, values, carry, 0));
      return rating(values, goalkeeper);
    });
    let peak = 0;
    left = path.reverse().map((x) => { peak = Math.max(peak, x); return (100 - peak) / (100 - x); }).reverse();
    forecasts.set(key, left);
  }
  return left[clamp(Math.floor((ageDays - START) / 7), 0, WEEKS - 1)]!;
}

/** Diferença entre o que os fatores prometem e o teto de verdade, aos 14 anos; some aos 26. */
const SURPRISE = 6, HIGHEST = 96;
/** Folga de quem entra no mundo já adulto: sem ela o teto cola no nível de hoje, e o auge cairia para os 22 anos. */
const HEADROOM: Curve = [[17, 0], [21, 2.5], [28, 2.5], [32, 0]];
/** Teto de um atleta que tem este nível nesta idade. Sorteado uma vez, quando ele entra no mundo; nunca abaixo do que já é. */
export function drawCeiling(a: Omit<Athlete, 'ceiling'>, level: number, ageDays: number): number {
  const growth = clamp(Math.round((a.physical + a.technical + a.mental) / 300) * 100, 400, 2200);
  const own = (a.maturationDays + 2 * a.learningDays) / 3;
  const forecast = 100 - (100 - level) * distanceLeft(a.goalkeeper, growth, GOOD_CARE, ageDays + own);
  const open = clamp((26 - ageDays / 365.25) / 12, 0, 1);
  // O garoto não tem teto muito acima do que alcança com uso normal: é o que deixa a faixa observada, de 10 pontos, ser cumprida.
  const usual = ageDays < ABOVE_USUAL.until * 365 ? 100 - (100 - level) * distanceLeft(a.goalkeeper, growth, USUAL_PATH, ageDays + own) + ABOVE_USUAL.points : HIGHEST;
  const raw = Math.round(100 * Math.max(level, Math.min(HIGHEST, usual, forecast + at(HEADROOM, ageDays / 365.25) + SURPRISE * open * normal(a.seed, 5, 0, 0)))) / 100;
  // Cauda íngreme acima de 85: o teto cresce só `keep` do que cresceria. Abaixo de 85 nada muda, então o garoto comum fica igual.
  return raw > TOP.above && level < TOP.genius ? Math.round(100 * (TOP.above + (raw - TOP.above) * TOP.keep)) / 100 : raw;
}
/** Quem entra com nível de gênio (o sorteio raro dá salto grande) não passa pelo corte do teto. */
export const TOP = { above: 85, keep: 0.4, genius: 85 } as const;

export type Room = 'wide' | 'some' | 'little';
/** Quanto a comissão acha que ainda dá para crescer. É vago e erra de propósito: o teto exato nunca sai daqui. */
export function roomLeft(level: number, ceiling: number, observer: number): Room {
  const seen = ceiling - level + 2.5 * normal(observer, 6, 0, 0);
  return seen >= 12 ? 'wide' : seen >= 4 ? 'some' : 'little';
}

export const constant = (x: number): AttributeValues => Object.fromEntries(ATTRIBUTES.map((a) => [a, x])) as AttributeValues;

/** Aonde ele chega se a semana dada se repetir até o auge, sem sorteio. */
export function paceReach(a: Athlete, values: AttributeValues, care: Pick<Week, 'focus' | 'intensity' | 'minutes'>, ageDays: number): number {
  let v = values, carry = constant(0), best = rating(values, a.goalkeeper);
  for (let w = 0, age = ageDays; age < 28 * 365; w++, age += 7) {
    const r = advanceWeek(a, { ...care, ageDays: age, week: w, environment: 1, motivation: 1, senior: age >= 18 * 365 }, v, carry, 0);
    v = r.values; carry = r.carry; best = Math.max(best, rating(v, a.goalkeeper));
  }
  return best;
}
