/**
 * Como um atleta evolui dos 14 aos 36 anos, e quanto cada coisa muda nisso. Só contas puras: segundos. node bench/growth-lab.ts
 * Os mesmos atletas em todas as linhas; só muda o que a linha diz.
 */
import { advanceWeek, constant, drawCeiling, drawTraits, rating, type Week } from '../src/modules/academy/growth.ts';
import { normal } from '../src/modules/academy/random.ts';

const N = Number(process.env['LAB_N'] ?? 1500), FROM = 14, UNTIL = 36;
type Life = Partial<Omit<Week, 'ageDays' | 'week'>>;
const USUAL = { focus: 'balanced', intensity: 55, minutes: 45, environment: 1, motivation: 1 } as const;
const mean = (l: number[]): number => l.reduce((a, b) => a + b, 0) / l.length;
const cut = (l: number[], p: number): number => [...l].sort((a, b) => a - b)[Math.min(l.length - 1, Math.floor(p * l.length))]!;

const ceilings: number[] = [];
/** Nível em cada aniversário; `life` pode depender da idade. */
export function career(n: number, life: (age: number) => Life, start = 36): number[] {
  const seed = n * 7919 + 13, me = { seed, goalkeeper: false, ...drawTraits(seed) }, out: number[] = [];
  let values = constant(Math.round(start + 4 * normal(seed, 90, 0, 0))), carry = constant(0);
  const a = { ...me, ceiling: drawCeiling(me, rating(values, false), FROM * 365.25) };
  ceilings[n] = a.ceiling;
  for (let w = 0; w <= (UNTIL - FROM) * 52; w++) {
    if (w % 52 === 0) out.push(rating(values, false));
    ({ values, carry } = advanceWeek(a, { ageDays: FROM * 365.25 + 7.024 * w, week: 3000 + w, ...USUAL, ...life(FROM + w / 52) }, values, carry));
  }
  return out;
}
const lives: [string, (age: number) => Life][] = [
  ['comum', () => ({})],
  ['tudo no máximo', () => ({ intensity: 100, minutes: 180, environment: 1.5, motivation: 1.1 })],
  ['treina bem e joga bem', () => ({ intensity: 75, minutes: 90, environment: 1.12, motivation: 1.05 })],
  ['não joga', () => ({ minutes: 0 })],
  ['reserva, 20 min', () => ({ minutes: 20 })],
  ['treino leve', () => ({ intensity: 25 })],
  ['estrutura fraca', () => ({ environment: 0.8 })],
  ['estrutura ótima', () => ({ environment: 1.2 })],
  ['parado dos 17 aos 19', (age) => (age >= 17 && age < 19 ? { intensity: 0, minutes: 0 } : {})],
];
const show = [15, 18, 21, 24, 27, 30, 33, 36];
console.log(['vida'.padEnd(24), ...show.map((a) => `${a}a`.padStart(6)), 'pico90', 'pico99', ' máx', 'maior salto em 1 ano'].join(' '));
for (const [name, life] of lives) {
  const all = Array.from({ length: N }, (_, n) => career(n, life)), peak = all.map((l) => Math.max(...l)), leap = Math.max(...all.map((l) => Math.max(...l.slice(1).map((x, i) => x - l[i]!))));
  console.log([name.padEnd(24), ...show.map((a) => mean(all.map((l) => l[a - FROM]!)).toFixed(1).padStart(6)), cut(peak, 0.9).toFixed(1).padStart(6), cut(peak, 0.99).toFixed(1).padStart(6), Math.max(...peak).toFixed(1), leap.toFixed(1)].join(' '));
}
const c = ceilings;
console.log(`teto: média ${mean(c).toFixed(1)}, um em dez passa de ${cut(c, 0.9).toFixed(1)}, um em cem de ${cut(c, 0.99).toFixed(1)}, máximo ${Math.max(...c).toFixed(1)}`);
