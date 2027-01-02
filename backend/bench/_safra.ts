// Medida por safra sem simular o mundo: mistura de uso realista, estoque em anos-atleta por garoto, auge por grupo.
import { advanceWeek, constant, drawCeiling, drawTraits, rating } from '../src/modules/academy/growth.ts';
import { rookieLevel, PRODIGY, TAIL, GENIUS } from '../src/app/world/season-plan.ts';
const N = Number(process.argv[2] ?? 20000), seedBase = Number(process.argv[3] ?? 5);
const TQ = Number(process.env.TQ ?? TAIL.chance), TB0 = Number(process.env.TB0 ?? TAIL.from), TB1 = Number(process.env.TB1 ?? TAIL.extra);
let a = seedBase >>> 0; const rnd = (): number => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const gauss = () => Math.sqrt(-2 * Math.log(rnd() + 1e-12)) * Math.cos(2 * Math.PI * rnd());
const FROM = 15, TO = 36, ages = TO - FROM + 1;
const MIX = [[90, 0.3], [20, 0.4], [0, 0.3]] as const; // titular, reserva, pouco uso
const GROUPS: Record<string, string[]> = { fisico: ['pace', 'acceleration', 'stamina', 'strength'], tecnico: ['passing', 'dribbling', 'finishing', 'tackling'], mental: ['positioning', 'composure'] };
const mk = () => ({ sum: new Array(ages).fill(0), n: new Array(ages).fill(0), t85: new Array(ages).fill(0), t90: new Array(ages).fill(0), t94: new Array(ages).fill(0) });
const R: Record<string, ReturnType<typeof mk>> = { out: mk(), gk: mk() };
const grp: Record<string, number[]> = { fisico: new Array(ages).fill(0), tecnico: new Array(ages).fill(0), mental: new Array(ages).fill(0) };
let prod80 = 0, prod85 = 0;
for (let i = 0; i < N; i++) {
  const gk = rnd() < 0.08, aim = 45 + 30 * rnd() - (gk ? Number(process.env.GKD ?? 0) : 0), s = Math.floor(rnd() * 2 ** 31);
  const u = rnd(); const minutes = u < MIX[0][1] ? MIX[0][0] : u < MIX[0][1] + MIX[1][1] ? MIX[1][0] : MIX[2][0];
  const level = rookieLevel(aim, FROM) + 1.5 * gauss() + 5.5 * gauss() + (rnd() < Number(process.env.PC ?? PRODIGY.chance) ? PRODIGY.from + PRODIGY.extra * rnd() : 0) + (rnd() < GENIUS.chance ? GENIUS.boost : 0);
  const me: any = { seed: s, goalkeeper: gk, ...drawTraits(s) }; me.ceiling = drawCeiling(me, level, FROM * 365.25);
  const tail = rnd() < TQ ? TB0 + TB1 * rnd() : 0;
  let values: any = constant(Math.round(level)), carry: any = constant(0), early80 = false, early85 = false; const Rg = R[gk ? 'gk' : 'out']!;
  for (let y = 0; y < ages; y++) {
    const ramp = Math.min(1, 0.4 + 0.6 * (FROM + y - 15) / 7); const r = rating(values, gk) + tail * ramp; Rg.sum[y]! += r; Rg.n[y]! += 1;
    if (r >= 85) Rg.t85[y]!++; if (r >= 90) Rg.t90[y]!++; if (r >= 94) Rg.t94[y]!++;
    for (const [g, names] of Object.entries(GROUPS)) { const m = names.reduce((x, n) => x + (values[n] ?? 50), 0) / names.length; grp[g]![y]! += m; }
    if (y <= 5 && r >= 80) early80 = true; if (y <= 6 && r >= 85) early85 = true;
    for (let w = 0; w < 52; w++) ({ values, carry } = advanceWeek(me, { ageDays: (FROM + y) * 365.25 + 7.024 * w, week: 3000 + y * 52 + w, focus: 'balanced', intensity: 55, minutes, environment: 1, motivation: 1, plain: true } as any, values, carry));
  }
  if (early80) prod80++; if (early85) prod85++;
}
const peakOf = (sum: number[], n: number[]) => { const m = sum.map((x, y) => x / Math.max(1, n[y]!)); const mx = Math.max(...m); const p = m.findIndex((x) => x >= mx - 0.2); return `${FROM + p} (${mx.toFixed(1)})`; };
for (const g of ['out', 'gk']) { const X = R[g]!; const st = (arr: number[]) => (arr.reduce((x, y) => x + y, 0) / N * 1200).toFixed(0); console.log(`${g}: auge ${peakOf(X.sum, X.n)} | anos-atleta por safra de 1.200: 85+ ${st(X.t85)}, 90+ ${st(X.t90)}, 94+ ${st(X.t94)}`); }
const all = { sum: R.out!.sum.map((x, i) => x + R.gk!.sum[i]!), n: R.out!.n.map((x, i) => x + R.gk!.n[i]!) };
console.log(`geral: auge ${peakOf(all.sum, all.n)}`);
for (const g of Object.keys(GROUPS)) console.log(`${g}: auge ${peakOf(grp[g]!, new Array(ages).fill(N))}`);
console.log(`prodigios: ate 20 anos com 80 ${(prod80 / N * 100).toFixed(2)}%; ate 21 com 85 ${(prod85 / N * 100).toFixed(2)}% (por safra de 1.200: ${(prod85 / N * 1200).toFixed(2)})`);
