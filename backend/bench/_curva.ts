// Medida da curva nova: idade do auge por grupo, prodígios (nível 80 até 20 anos) e a variação dos veteranos de 30 a 34.
import { advanceWeek, constant, drawCeiling, drawTraits, NORMAL_CARE, rating } from '../src/modules/academy/growth.ts';
import { rookieLevel, PRODIGY } from '../src/app/world/season-plan.ts';
const [seedArg = '5', nArg = '3000', levy = '1200', aimLo = '45', aimHi = '75'] = process.argv.slice(2);
let a = Number(seedArg) >>> 0; const rnd = (): number => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const gauss = () => Math.sqrt(-2 * Math.log(rnd() + 1e-12)) * Math.cos(2 * Math.PI * rnd());
const N = Number(nArg), FROM = 16, TO = 34, ages = TO - FROM + 1;
const TAIL = { chance: Number(process.env.TQ ?? .003), from: Number(process.env.TB0 ?? 15), extra: Number(process.env.TB1 ?? 10) }, GQ = 1 / 20000;
const sum = new Array(ages).fill(0), top85 = new Array(ages).fill(0), top90 = new Array(ages).fill(0), top94 = new Array(ages).fill(0);
let prodigies = 0, prodigyPeak = 0;
for (let i = 0; i < N; i++) {
  const aim = Number(aimLo) + (Number(aimHi) - Number(aimLo)) * rnd(), s = Math.floor(rnd() * 2 ** 31);
  const level = rookieLevel(aim, FROM) + 1.5 * gauss() + 5.5 * gauss() + (rnd() < PRODIGY.chance ? PRODIGY.from + PRODIGY.extra * rnd() : 0) + (rnd() < TAIL.chance ? TAIL.from + TAIL.extra * rnd() : 0) + (rnd() < GQ ? 50 : 0);
  const me: any = { seed: s, goalkeeper: false, ...drawTraits(s) }; me.ceiling = drawCeiling(me, level, FROM * 365.25);
  let values: any = constant(Math.round(level)), carry: any = constant(0), early = false;
  for (let y = 0; y < ages; y++) {
    const r = rating(values, false); sum[y] += r;
    if (r >= 85) top85[y]++; if (r >= 90) top90[y]++; if (r >= 94) top94[y]++;
    if (y <= 4 && r >= 80) early = true;
    for (let w = 0; w < 52; w++) ({ values, carry } = advanceWeek(me, { ageDays: (FROM + y) * 365.25 + 7.024 * w, week: 3000 + y * 52 + w, ...NORMAL_CARE, environment: 1, motivation: 1, plain: true } as any, values, carry));
  }
  if (early) prodigies++;
}
let peakAge = FROM, peakVal = -1;
for (let y = 0; y < ages; y++) { const m = sum[y] / N; if (m > peakVal) { peakVal = m; peakAge = FROM + y; } }
const mean = (y: number) => sum[y] / N;
const vet = [30, 31, 32, 33, 34].map((age) => (mean(age - FROM) - mean(age - FROM - 1)).toFixed(2)).join(' ');
const stock = (arr: number[]) => (levy as any) * arr.reduce((x, y) => x + y, 0) / N;
console.log(`SEED ${seedArg} | media por idade ${[16, 20, 24, 26, 28, 30, 32, 34].map((g) => `${g}:${mean(g - FROM).toFixed(1)}`).join(' ')} | auge ${peakAge} | prodigios (80 aos <=20) ${(prodigies / N * 100).toFixed(2)}% | variacao 30..34 ${vet} | estoque 85+ ${stock(top85).toFixed(1)} 90+ ${stock(top90).toFixed(2)} 94+ ${stock(top94).toFixed(2)}`);
process.exit(0);
