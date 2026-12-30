// Joga de novo, com o motor de agora, entradas guardadas de uma temporada: WFE_MATCH_RUNNER=... node bench/season-lab.ts <entradas.json.gz> [--n=100000] [--tier=1] [--skill=goalkeeping --edge=0.15] [--shift=0]
// shift soma o valor à semente: outra temporada com as mesmas entradas.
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
/** Força de um lado: média de todos os atributos dos onze titulares, de 0 a 100. */
const strength = (side: 0 | 1, i: EngineInput): number => {
  const v = i.rosters[side]!.slice(0, 11).flatMap((p) => Object.entries(p.skills as unknown as Record<string, number>).filter(([k]) => k !== 'height' && k !== 'goalkeeping').map(([, x]) => x));
  return 100 * v.reduce((m, x) => m + x, 0) / v.length;
};
for (const g of queue) g.input.seed = String(BigInt(g.input.seed) + BigInt(opt('shift', 0)));
/** Gols por atleta. A entrada não traz o nome, e o treino muda a velocidade no ano: altura e atributos arredondados identificam cada um no clube. */
const scorers = new Map<string, { gols: number; chutes: number; jogos: number }>();
const played: { gap: number; tier: number; h: string; a: string; x: number; y: number; n: Record<string, number> }[] = [];
await Promise.all(Array.from({ length: cpus().length }, async () => {
  for (let g; (g = queue.shift());) {
    const { score, events } = await simulate(g.input), n: Record<string, number> = {};
    for (const e of events) n[e.type] = (n[e.type] ?? 0) + 1;
    if (g.tier === 1) for (const team of [0, 1]) g.input.rosters[team]!.forEach((p, i) => {
      const count = (type: string) => events.filter((e) => e.type === type && e.team === team && !e.detail.includes('own=1') && Number(/player=(\d+)/.exec(e.detail)?.[1]) === i).length;
      const made = count('goal'), tried = count('shot');
      if (i >= 11 && !tried) return;
      const q = p.skills, k = [team ? g.a : g.h, q?.height, q?.strength, q?.goalkeeping, q?.tackling].join(' '), was = scorers.get(k) ?? { gols: 0, chutes: 0, jogos: 0 };
      scorers.set(k, { gols: was.gols + made, chutes: was.chutes + tried, jogos: was.jogos + 1 });
    });
    played.push({ gap: strength(0, g.input) - strength(1, g.input), tier: g.tier, h: g.h, a: g.a, x: score![0], y: score![1], n });
  }
}));
console.table(tiers.map((t) => {
  const p = played.filter((g) => g.tier === t), points = new Map<string, number>(), add = (c: string, v: number) => points.set(c, (points.get(c) ?? 0) + v);
  for (const g of p) { add(g.h, g.x > g.y ? 3 : +(g.x === g.y)); add(g.a, g.y > g.x ? 3 : +(g.x === g.y)); }
  const share = (f: (g: (typeof p)[number]) => boolean) => `${(100 * p.filter(f).length / p.length).toFixed(1)}%`, per = (k: string) => +(p.reduce((m, g) => m + (g.n[k] ?? 0), 0) / p.length).toFixed(2), table = [...points.values()].sort((x, y) => y - x);
  return { 'divisão': t, jogos: p.length, gols: +(p.reduce((m, g) => m + g.x + g.y, 0) / p.length).toFixed(2), mandante: share((g) => g.x > g.y), empate: share((g) => g.x === g.y), '5 ou mais': share((g) => Math.abs(g.x - g.y) >= 5),
    campeão: table[0], lanterna: table.at(-1), chutes: per('shot'), defesas: per('save'), pênaltis: per('penalty'), impedimentos: per('offside'), escanteios: per('corner'), vermelhos: per('red_card') };
}));
// Quanto o favorito vence, pela diferença de força.
console.table([[0, 2], [2, 4], [4, 6], [6, 9], [9, 99]].map(([lo, hi]) => {
  const f = played.filter((g) => Math.abs(g.gap) >= lo! && Math.abs(g.gap) < hi!).map((g) => Math.sign(g.gap) * (g.x - g.y)), share = (k: number) => +(100 * f.filter((d) => Math.sign(d) === k).length / f.length).toFixed(1);
  return { 'força a mais': `${lo} a ${hi}`, jogos: f.length, vence: share(1), empata: share(0), perde: share(-1), saldo: +(f.reduce((m, d) => m + d, 0) / f.length).toFixed(2) };
}));
// Menos ruidoso que contar vitórias: quantos gols de saldo vale cada ponto de força, por mínimos quadrados.
const gx = played.reduce((m, g) => m + g.gap, 0) / played.length, dy = played.reduce((m, g) => m + g.x - g.y, 0) / played.length;
const sxx = played.reduce((m, g) => m + (g.gap - gx) ** 2, 0), slope = played.reduce((m, g) => m + (g.gap - gx) * (g.x - g.y - dy), 0) / sxx;
const rest = Math.sqrt(played.reduce((m, g) => m + (g.x - g.y - dy - slope * (g.gap - gx)) ** 2, 0) / (played.length - 2) / sxx);
console.log(`saldo por ponto de força: ${slope.toFixed(3)} (erro ${rest.toFixed(3)})`);
const best = [...scorers.values()].sort((x, y) => y.gols - x.gols);
if (best.length) console.log(`artilheiros da divisão 1: ${best.slice(0, 10).map((x) => `${x.gols} em ${x.jogos} (${x.chutes} chutes)`).join(', ')}; ${best.length} atletas, ${best.filter((x) => x.gols).length} com gol; os 20 primeiros fazem ${Math.round(100 * best.slice(0, 20).reduce((m, x) => m + x.gols, 0) / best.reduce((m, x) => m + x.gols, 0))}% dos gols`);
