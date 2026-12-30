// Joga de novo, com o motor de agora, entradas guardadas de uma temporada: WFE_MATCH_RUNNER=... node bench/season-lab.ts <entradas.json.gz> [--n=100000] [--tier=1] [--skill=goalkeeping --edge=0.15]
// skill e edge somam o valor ao atributo de todos, nos dois times: quanto o goleiro ou o finalizador muda os gols.
// Entrada: lista de { tier, h, a, input }, com input no formato de simulate(). Serve para calibrar com cansaço, moral, torcida e VAR do mundo.
import { readFileSync } from 'node:fs';
import { cpus } from 'node:os';
import { gunzipSync } from 'node:zlib';
import { simulate, type EngineInput } from '../src/modules/engine/contract.ts';

const opt = (k: string, d: number): number => Number(process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d), tier = opt('tier', 0);
const all = JSON.parse(gunzipSync(readFileSync(process.argv[2]!)).toString()) as { tier: number; h: string; a: string; input: EngineInput }[];
const tiers = [...new Set(all.map((g) => g.tier))].filter((t) => !tier || t === tier), queue = tiers.flatMap((t) => all.filter((g) => g.tier === t).slice(0, opt('n', 1e5)));
const skill = process.argv.find((a) => a.startsWith('--skill='))?.slice(8), edge = opt('edge', 0);
if (skill) for (const g of queue) for (const p of g.input.rosters.flat()) { const v = p.skills as unknown as Record<string, number>; v[skill] = Math.min(1, Math.max(0, v[skill]! + edge)); }
const played: { tier: number; h: string; a: string; x: number; y: number; n: Record<string, number> }[] = [];
await Promise.all(Array.from({ length: cpus().length }, async () => {
  for (let g; (g = queue.shift());) {
    const { score, events } = await simulate(g.input), n: Record<string, number> = {};
    for (const e of events) n[e.type] = (n[e.type] ?? 0) + 1;
    played.push({ tier: g.tier, h: g.h, a: g.a, x: score![0], y: score![1], n });
  }
}));
console.table(tiers.map((t) => {
  const p = played.filter((g) => g.tier === t), points = new Map<string, number>(), add = (c: string, v: number) => points.set(c, (points.get(c) ?? 0) + v);
  for (const g of p) { add(g.h, g.x > g.y ? 3 : +(g.x === g.y)); add(g.a, g.y > g.x ? 3 : +(g.x === g.y)); }
  const share = (f: (g: (typeof p)[number]) => boolean) => `${(100 * p.filter(f).length / p.length).toFixed(1)}%`, per = (k: string) => +(p.reduce((m, g) => m + (g.n[k] ?? 0), 0) / p.length).toFixed(2), table = [...points.values()].sort((x, y) => y - x);
  return { 'divisão': t, jogos: p.length, gols: +(p.reduce((m, g) => m + g.x + g.y, 0) / p.length).toFixed(2), mandante: share((g) => g.x > g.y), empate: share((g) => g.x === g.y), '5 ou mais': share((g) => Math.abs(g.x - g.y) >= 5),
    campeão: table[0], lanterna: table.at(-1), chutes: per('shot'), defesas: per('save'), pênaltis: per('penalty'), impedimentos: per('offside'), escanteios: per('corner'), vermelhos: per('red_card') };
}));
