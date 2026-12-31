/**
 * Quanto os minutos em campo mudam a evolução de um garoto em três meses e em um ano. Só contas puras: node bench/minutes-lab.ts
 * Os mesmos atletas em todas as colunas; treino equilibrado em 50.
 */
import { advanceWeek, constant, drawCeiling, drawTraits, POINT, rating } from '../src/modules/academy/growth.ts';
import { normal } from '../src/modules/academy/random.ts';

const N = Number(process.env['LAB_N'] ?? 2000);
function gain(age: number, weeks: number, minutes: number): number[] {
  return Array.from({ length: N }, (_, n) => {
    const seed = n * 7919 + 13, me = { seed, goalkeeper: false, ...drawTraits(seed) };
    let values = constant(Math.round(36 + (age - 14) * 4 + 4 * normal(seed, 90, 0, 0))), carry = constant(0);
    const a = { ...me, ceiling: drawCeiling(me, rating(values, false), age * 365.25) }, start = rating(values, false);
    for (let w = 0; w < weeks; w++) ({ values, carry } = advanceWeek(a, { ageDays: age * 365.25 + 7 * w, week: 3000 + w, focus: 'balanced', intensity: 50, minutes, environment: 1, motivation: 1 }, values, carry));
    return rating(values, false) + rating(carry, false) / POINT - start;
  });
}
const mean = (l: number[]): number => l.reduce((a, b) => a + b, 0) / l.length;
for (const [label, weeks] of [['3 meses', 13], ['1 ano', 52]] as const) {
  console.log(`\n${label}: ganho médio de nível (quantos ganham 1 ponto ou mais) por minutos por semana`);
  for (const age of [15, 17, 19, 21]) console.log(`${age} anos  ` + [0, 20, 45, 90].map((m) => { const g = gain(age, weeks, m); return `${m}min ${mean(g).toFixed(2)} (${Math.round(100 * g.filter((x) => x >= 1).length / N)}%)`; }).join('  '));
}
