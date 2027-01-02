// Laboratório de regime: leva de 1.200 por ano aos 16 anos, evolução pela curva até 34, estoque = leva x soma de P(nível >= T) por idade.
import { advanceWeek, constant, drawCeiling, drawTraits, NORMAL_CARE, rating } from '../src/modules/academy/growth.ts';
import { rookieLevel, PRODIGY } from '../src/app/world/season-plan.ts';
const TAIL = { chance: Number(process.env.TQ ?? .002), from: Number(process.env.TB0 ?? 15), extra: Number(process.env.TB1 ?? 15) };
const [seedArg = '1', nArg = '2000', levy = '1200', aimLo = '45', aimHi = '75'] = process.argv.slice(2);
let a = Number(seedArg) >>> 0; const rnd = (): number => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const gauss = () => Math.sqrt(-2 * Math.log(rnd() + 1e-12)) * Math.cos(2 * Math.PI * rnd());
const N = Number(nArg), FROM = 16, TO = 34, ages = TO - FROM + 1;
const T = [85, 90, 94], P: Record<number, number[]> = { 85: new Array(ages).fill(0), 90: new Array(ages).fill(0), 94: new Array(ages).fill(0) };
for (let i = 0; i < N; i++) {
  const aim = Number(aimLo) + (Number(aimHi) - Number(aimLo)) * rnd(), s = Math.floor(rnd() * 2 ** 31);
  let level = rookieLevel(aim, FROM) + 1.5 * gauss() + 5.5 * gauss() + (rnd() < PRODIGY.chance ? PRODIGY.from + PRODIGY.extra * rnd() : 0) + (rnd() < TAIL.chance ? TAIL.from + TAIL.extra * rnd() : 0) + (rnd() < Number(process.env.GQ ?? 1 / 12000) ? Number(process.env.GB ?? 40) : 0);
  const me: any = { seed: s, goalkeeper: false, ...drawTraits(s) }; me.ceiling = drawCeiling(me, level, FROM * 365.25);
  let values: any = constant(Math.round(level)), carry: any = constant(0);
  for (let y = 0; y < ages; y++) {
    const r = rating(values, false); for (const t of T) if (r >= t) P[t]![y]! += 1;
    for (let w = 0; w < 52; w++) ({ values, carry } = advanceWeek(me, { ageDays: (FROM + y) * 365.25 + 7.024 * w, week: 3000 + y * 52 + w, ...NORMAL_CARE, environment: 1, motivation: 1, plain: true } as any, values, carry));
  }
}
const stock = (t: number) => Number(levy) * P[t]!.reduce((x, y) => x + y, 0) / N;
const per = (t: number) => (P[t]!.reduce((x, y) => x + y, 0) / N * 100).toFixed(2) + '%';
console.log(`SEED ${seedArg} leva ${levy} aim ${aimLo}-${aimHi} N ${N} | estoque 85+ ${stock(85).toFixed(1)} 90+ ${stock(90).toFixed(2)} 94+ ${stock(94).toFixed(3)} | por jovem (soma de idades) 85 ${per(85)} 90 ${per(90)} 94 ${per(94)}`);
process.exit(0);
