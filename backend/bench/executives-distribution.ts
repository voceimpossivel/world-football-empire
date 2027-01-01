/**
 * Distribuição dos dirigentes gerados: 500 por faixa e cargo, com as notas, a média, o salário e se aceitam o clube.
 * Uso: node bench/executives-distribution.ts [--out=arquivo.csv]
 */
import { writeFileSync } from 'node:fs';
import { EXEC, draftOf, qualityOf, salaryFrom, type Evaluations, willAccept, type Role } from '../src/modules/executives/rules.ts';

// Referência de receita só para medir: faixas de teste, não são produto.
const REF_TEST = [76_000, 15_500, 3_000, 800];
const salaryOf = (tier: number, ev: Evaluations): number => salaryFrom(REF_TEST[tier - 1] ?? 800, ev);


const out = process.argv.find((a) => a.startsWith('--out='))?.slice(6);
const rows: string[] = ['universo,faixa,cargo,nome,finanças,negociação,base,torcida,média,salário_mil,aceita_clube_da_faixa'];
const quality: number[] = [], histogram = new Map<number, number>(), spreads: number[] = [];
let n = 0, refusedBy = [0, 0, 0, 0];
for (let tier = 1; tier <= 4; tier++) {
  for (let i = 0; i < 500; i++) {
    const role: Role = i % 2 ? 'director' : 'president';
    const name = `Dirigente ${tier}-${i}`;
    const median = EXEC.medianByTier[tier - 1] ?? 50;
    const { ev } = draftOf('universo-teste', role, name, median);
    const q = qualityOf(ev), salary = salaryOf(tier, ev), ok = willAccept(tier, ev);
    quality.push(q); n++;
    spreads.push(Math.max(ev.finance, ev.negotiation, ev.youth, ev.fans) - Math.min(ev.finance, ev.negotiation, ev.youth, ev.fans));
    for (const v of [ev.finance, ev.negotiation, ev.youth, ev.fans]) histogram.set(Math.floor(v / 10) * 10, (histogram.get(Math.floor(v / 10) * 10) ?? 0) + 1);
    if (!ok) refusedBy[tier - 1]!++;
    rows.push(`universo-teste,${tier},${role},${name},${ev.finance},${ev.negotiation},${ev.youth},${ev.fans},${q.toFixed(1)},${salary},${ok ? 'sim' : 'não'}`);
  }
}
const sorted = [...quality].sort((a, b) => a - b), pct = (p: number) => sorted[Math.floor(p * (sorted.length - 1))]!;
const share = (f: (v: number) => boolean) => (quality.filter(f).length / quality.length * 100).toFixed(1);
const stats = {
  generated: n,
  mediaMin: sorted[0], p10: pct(0.1), mediana: pct(0.5), p90: pct(0.9), mediaMax: sorted[sorted.length - 1],
  shareAbove80: share((v) => v >= 80), shareBelow30: share((v) => v < 30), shareBetween40and70: share((v) => v >= 40 && v <= 70),
  sharePersonalityGap10: (spreads.filter((s) => s >= 10).length / spreads.length * 100).toFixed(1),
  refusedPerTier: refusedBy,
  histogramByDecade: Object.fromEntries([...histogram.entries()].sort((a, b) => a[0] - b[0])),
};
if (out) writeFileSync(out, rows.join('\n') + '\n');
console.log(JSON.stringify(stats, null, 2));
