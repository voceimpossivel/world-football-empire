/**
 * Quanto o foco escolhido muda o desenho do atleta, por idade. Só contas puras: node bench/focus-lab.ts
 * Os mesmos atletas em todas as linhas; treino 70, 90 minutos por semana.
 */
import { advanceWeek, constant, drawCeiling, drawTraits, POINT, rating, type Focus } from '../src/modules/academy/growth.ts';
import { normal } from '../src/modules/academy/random.ts';
import { ATTRIBUTES, type AttributeValues } from '../src/modules/players/contract.ts';

const N = Number(process.env['LAB_N'] ?? 1000);
const PHYSICAL = ['pace', 'acceleration', 'stamina', 'strength'] as const, TECHNICAL = ['passing', 'dribbling', 'finishing', 'tackling'] as const;
const mean = (l: number[]): number => l.reduce((a, b) => a + b, 0) / l.length;
const exact = (v: AttributeValues, c: AttributeValues, names: readonly (keyof AttributeValues)[]): number => mean(names.map((n) => v[n] + c[n] / POINT));

function run(age: number, weeks: number, focus: Focus): [number, number, number] {
  const all = Array.from({ length: N }, (_, n) => {
    const seed = n * 7919 + 13, me = { seed, goalkeeper: false, ...drawTraits(seed) };
    const level = Math.round(Math.min(age, 24) * 2.4 + 4 * normal(seed, 90, 0, 0));
    let values = Object.fromEntries(ATTRIBUTES.map((a, i) => [a, level + Math.round(5 * normal(seed, 91, i, 0))])) as AttributeValues, carry = constant(0);
    const a = { ...me, ceiling: drawCeiling(me, rating(values, false), age * 365.25) };
    const start = [exact(values, carry, PHYSICAL), exact(values, carry, TECHNICAL), rating(values, false)];
    for (let w = 0; w < weeks; w++) ({ values, carry } = advanceWeek(a, { ageDays: age * 365.25 + 7 * w, week: 3000 + w, focus, intensity: 70, minutes: 90, environment: 1, motivation: 1 }, values, carry));
    return [exact(values, carry, PHYSICAL) - start[0]!, exact(values, carry, TECHNICAL) - start[1]!, exact(values, carry, ATTRIBUTES.filter((x) => x !== 'goalkeeping')) - start[2]!];
  });
  return [0, 1, 2].map((i) => mean(all.map((x) => x[i]!))) as [number, number, number];
}

const f = (x: number): string => (x >= 0 ? '+' : '') + x.toFixed(1);
for (const [label, weeks] of [['3 meses', 13], ['1 ano', 52], ['3 anos', 156]] as const) {
  console.log(`\n${label}: variação em físico / técnico / geral`);
  for (const age of [17, 21, 26, 31, 34]) {
    console.log(`${age} anos  ` + (['balanced', 'physical', 'technical'] as const).map((focus) => `${focus.padEnd(9)} ${run(age, weeks, focus).map(f).join(' / ')}`).join('   '));
  }
}

console.log('\ngoleiro, 3 meses: variação em fundamento de goleiro / posicionamento e calma / passe / geral');
for (const age of [17, 21, 26, 31, 34]) {
  console.log(`${age} anos  ` + (['balanced', 'goalkeeping', 'tactical'] as const).map((focus) => `${focus.padEnd(11)} ${keeper(age, focus).map(f).join(' / ')}`).join('   '));
}

function keeper(age: number, focus: Focus): number[] {
  const shape = [-18, -14, -20, 0, -12, -28, -38, -34, 2, 9, 3];
  const all = Array.from({ length: N }, (_, n) => {
    const seed = n * 7919 + 13, me = { seed, goalkeeper: true, ...drawTraits(seed) };
    const level = Math.round(Math.min(age, 24) * 2.4 + 4 * normal(seed, 90, 0, 0));
    let values = Object.fromEntries(ATTRIBUTES.map((a, i) => [a, Math.max(1, level + shape[i]! + Math.round(3 * normal(seed, 91, i, 0)))])) as AttributeValues, carry = constant(0);
    const a = { ...me, ceiling: drawCeiling(me, rating(values, true), age * 365.25) };
    const read = (): number[] => [exact(values, carry, ['goalkeeping']), exact(values, carry, ['positioning', 'composure']), exact(values, carry, ['passing']), rating(values, true) + rating(carry, true) / POINT];
    const start = read();
    for (let w = 0; w < 13; w++) ({ values, carry } = advanceWeek(a, { ageDays: age * 365.25 + 7 * w, week: 3000 + w, focus, intensity: 70, minutes: 90, environment: 1, motivation: 1 }, values, carry));
    return read().map((x, i) => x - start[i]!);
  });
  return [0, 1, 2, 3].map((i) => mean(all.map((x) => x[i]!)));
}
