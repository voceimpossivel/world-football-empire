// Dirigentes contratáveis: presidente e diretor de cada clube. Puro, sem banco. Os números são escolha do projeto, sem dado real por trás.
// Os traços de honestidade e competência ficam só no servidor; a tela recebe só as avaliações (publicView).

export const EXEC = {
  /** Bônus de assinatura, em fração do salário anual. */
  signingShare: 0.5,
  /** Multa de rescisão, em fração dos salários dos meses que faltam. */
  releaseShare: 0.5,
  /** Salário anual por faixa da divisão (1 é a primeira), em milhares. */
  salaryByTier: [400, 140, 35, 12] as readonly number[],
  /** Quanto a avaliação anda por mês em direção ao alvo (competência), em fração da distância. */
  pull: 0.1,
  /** Efeitos reais, no máximo, entre a pior e a melhor avaliação (cada lado vale metade disso). */
  cap: { sponsor: 0.05, buy: 0.03, growth: 0.03, attendance: 0.02, fanMood: 1 },
  /** Salário cresce com a média das avaliações: 0 vira ×1, 100 vira ×1,25. */
  payBoost: 0.25,
  /** Teto de dirigentes livres no mercado por universo. */
  marketSize: 12,
} as const;

export type Role = 'president' | 'director';
export interface Traits { honesty: number; competence: number; ambition: number }
export interface Evaluations { finance: number; negotiation: number; youth: number; fans: number }

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

/** FNV-1a de 32 bits sobre um texto: o nome e o rótulo decidem o sorteio, nunca o id. */
function hash32(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h >>> 0;
}

/** Número entre 0 e 1 de um texto, sempre igual para o mesmo texto (mulberry32 sobre o hash). */
export function unitOf(text: string): number {
  let t = hash32(text) + 0x6d2b79f5 | 0;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

/** Traços escondidos de um dirigente, da semente do universo e do nome (universo importado sorteia igual). */
export function traitsOf(universeSeed: string, role: Role, name: string): Traits {
  const u = (label: string): number => Math.round(unitOf(`${universeSeed}|${role}|${name}|${label}`) * 100);
  return { honesty: u('honesty'), competence: u('competence'), ambition: u('ambition') };
}

/** Avaliação inicial: perto da competência, sem revelar a honestidade. */
export function startEvaluations(t: Traits): Evaluations {
  const near = (v: number): number => clamp(Math.round(v + (v - 50) * 0.2), 0, 100);
  return { finance: near(t.competence), negotiation: near(t.competence), youth: near(t.competence), fans: 50 };
}

/** Uma avaliação no mês. O alvo vem da competência; um desonesto sai do alvo aos poucos (sinais no passo 2). */
export function stepEvaluations(prev: Evaluations, t: Traits, news: Partial<Record<keyof Evaluations, number>> = {}): Evaluations {
  const step = (key: keyof Evaluations, target: number): number =>
    clamp(Math.round(prev[key] + (target - prev[key]) * EXEC.pull + (news[key] ?? 0)), 0, 100);
  return {
    finance: step('finance', t.competence),
    negotiation: step('negotiation', t.competence),
    youth: step('youth', t.competence),
    fans: step('fans', 50 + (t.competence - 50) / 5),
  };
}

/** Salário anual em milhares: cresce com a competência escondida e com a média das avaliações (dirigente bom custa caro). */
export function salaryOf(tier: number, t: Traits, ev: Evaluations): number {
  const base = EXEC.salaryByTier[clamp(tier - 1, 0, EXEC.salaryByTier.length - 1)] ?? 0;
  const avg = (ev.finance + ev.negotiation + ev.youth + ev.fans) / 4;
  return Math.round(base * (0.6 + t.competence / 100) * (1 + (EXEC.payBoost * avg) / 100));
}

/** Bônus pago ao contratar (milhares). */
export function signingFee(salary: number): number { return Math.round(salary * EXEC.signingShare); }

/** Multa para demitir com `monthsLeft` meses de contrato (milhares). */
export function releaseFee(salary: number, monthsLeft: number): number {
  return Math.round((salary / 12) * Math.max(0, monthsLeft) * EXEC.releaseShare);
}

/** Efeitos reais. Finanças: patrocínio (até ±5%). Negociação: preço de compra (até ±3%). Base: evolução dos garotos (até ±3%). Torcida: público (até ±2%) e humor por mês (até ±1 ponto). */
export function effectsOf(ev: Evaluations): { sponsor: number; buy: number; growth: number; attendance: number; fanMood: number } {
  const side = (v: number): number => clamp((v - 50) / 50, -1, 1);
  return {
    sponsor: 1 + side(ev.finance) * EXEC.cap.sponsor,
    buy: 1 - side(ev.negotiation) * EXEC.cap.buy,
    growth: 1 + side(ev.youth) * EXEC.cap.growth,
    attendance: 1 + side(ev.fans) * EXEC.cap.attendance,
    fanMood: side(ev.fans) * EXEC.cap.fanMood,
  };
}

/** O que a API pode mostrar: sem honestidade, sem competência, sem ambição. */
export function publicView<T extends { traits: Traits; evaluations: Evaluations }>(e: T): Omit<T, 'traits'> {
  const { traits: _hidden, ...rest } = e;
  return rest;
}
