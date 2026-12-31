// Compara a partida resumida com o motor nas mesmas entradas guardadas de uma temporada:
// WFE_MATCH_RUNNER=... node bench/summary-lab.ts <entradas.json.gz> [--tier=1] [--motor=4] [--resumida=200]
// motor e resumida: quantas temporadas (sementes diferentes) cada um joga.
import { readFileSync } from 'node:fs';
import { cpus } from 'node:os';
import { gunzipSync } from 'node:zlib';
import { simulate, summarize, type EngineInput, type EngineResult } from '../src/modules/engine/contract.ts';

const opt = (k: string, d: number): number => Number(process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d), tier = opt('tier', 1);
const games = (JSON.parse(gunzipSync(readFileSync(process.argv[2]!)).toString()) as { tier: number; h: string; a: string; input: EngineInput }[]).filter((g) => g.tier === tier);
const strength = (side: 0 | 1, i: EngineInput): number => {
  const v = i.rosters[side]!.slice(0, 11).flatMap((p) => Object.entries(p.skills as unknown as Record<string, number>).filter(([k]) => k !== 'height' && k !== 'goalkeeping').map(([, x]) => x));
  return 100 * v.reduce((m, x) => m + x, 0) / v.length;
};
interface Season { points: Map<string, number>; goals: number; home: number; draw: number; rout: number; yellows: number; reds: number; injuries: number; favourite: number; favourites: number; scorer: number }
const season = async (play: (i: EngineInput) => Promise<EngineResult>, shift: number, parallel: number): Promise<Season> => {
  const s: Season = { points: new Map(), goals: 0, home: 0, draw: 0, rout: 0, yellows: 0, reds: 0, injuries: 0, favourite: 0, favourites: 0, scorer: 0 };
  const queue = [...games], scorers = new Map<string, number>(), add = (m: Map<string, number>, k: string, v: number) => m.set(k, (m.get(k) ?? 0) + v);
  await Promise.all(Array.from({ length: parallel }, async () => {
    for (let g; (g = queue.shift());) {
      const gap = strength(0, g.input) - strength(1, g.input), r = await play({ ...g.input, seed: String(BigInt(g.input.seed) + BigInt(shift)) }), [x, y] = r.score!;
      add(s.points, g.h, x > y ? 3 : +(x === y)); add(s.points, g.a, y > x ? 3 : +(x === y));
      s.goals += x + y; s.home += +(x > y); s.draw += +(x === y); s.rout += +(Math.abs(x - y) >= 5);
      if (Math.abs(gap) >= 4) { s.favourites++; s.favourite += +(Math.sign(x - y) === Math.sign(gap)); }
      for (const e of r.events) {
        if (e.type === 'yellow_card') s.yellows++; else if (e.type === 'red_card') s.reds++; else if (e.type === 'injury') s.injuries++;
        else if (e.type === 'goal' && !e.detail.includes('own=1')) {
          const p = g.input.rosters[e.team!]![Number(/player=(\d+)/.exec(e.detail)![1])]!.skills!;
          add(scorers, [e.team ? g.a : g.h, p.height, p.strength, p.goalkeeping, p.tackling].join(' '), 1);
        }
      }
    }
  }));
  s.scorer = Math.max(...scorers.values());
  return s;
};
const engine: Season[] = [], summary: Season[] = [];
for (let i = 0; i < opt('motor', 4); i++) engine.push(await season((x) => simulate(x), i, cpus().length));
for (let i = 0; i < opt('resumida', 200); i++) summary.push(await season(async (x) => summarize(x), i, 1));
const mean = (v: number[]) => v.reduce((a, b) => a + b, 0) / v.length;
const row = (all: Season[]) => {
  const n = games.length, table = (s: Season) => [...s.points.values()].sort((a, b) => b - a), pct = (f: (s: Season) => number) => `${(100 * mean(all.map(f))).toFixed(1)}%`;
  return {
    temporadas: all.length, 'gols por jogo': mean(all.map((s) => s.goals / n)).toFixed(2), mandante: pct((s) => s.home / n), empate: pct((s) => s.draw / n), 'goleada (5+)': pct((s) => s.rout / n),
    'favorito vence': pct((s) => s.favourite / s.favourites), 'pontos do campeão': mean(all.map((s) => table(s)[0]!)).toFixed(1), 'pontos do 17º': mean(all.map((s) => table(s).at(-4)!)).toFixed(1),
    'pontos do lanterna': mean(all.map((s) => table(s).at(-1)!)).toFixed(1), 'gols do artilheiro': mean(all.map((s) => s.scorer)).toFixed(1),
    'amarelos por jogo': mean(all.map((s) => s.yellows / n)).toFixed(2), 'vermelhos por jogo': mean(all.map((s) => s.reds / n)).toFixed(3), 'lesões por jogo': mean(all.map((s) => s.injuries / n)).toFixed(2),
  };
};
console.log(`divisão ${tier}: ${games.length} jogos por temporada`);
console.table({ motor: row(engine), resumida: row(summary) });
const champions = (all: Season[]) => {
  const c = new Map<string, number>();
  for (const s of all) { const best = Math.max(...s.points.values()), top = [...s.points].filter(([, p]) => p === best); for (const [k] of top) c.set(k, (c.get(k) ?? 0) + 1 / top.length); }
  return c;
};
const [a, b] = [champions(engine), champions(summary)], clubs = [...engine[0]!.points.keys()];
const points = (all: Season[], c: string) => mean(all.map((s) => s.points.get(c)!));
const list = clubs.map((c) => ({ clube: c, 'pontos motor': +points(engine, c).toFixed(1), 'pontos resumida': +points(summary, c).toFixed(1), 'títulos motor': `${(100 * (a.get(c) ?? 0) / engine.length).toFixed(0)}%`, 'títulos resumida': `${(100 * (b.get(c) ?? 0) / summary.length).toFixed(0)}%` }))
  .sort((x, y) => y['pontos motor'] - x['pontos motor']);
console.table(list);
const corr = (x: number[], y: number[]) => { const mx = mean(x), my = mean(y); return x.reduce((s, v, i) => s + (v - mx) * (y[i]! - my), 0) / Math.sqrt(x.reduce((s, v) => s + (v - mx) ** 2, 0) * y.reduce((s, v) => s + (v - my) ** 2, 0)); };
console.log(`correlação dos pontos por clube: ${corr(list.map((l) => l['pontos motor']), list.map((l) => l['pontos resumida'])).toFixed(3)}; diferença média: ${mean(list.map((l) => Math.abs(l['pontos motor'] - l['pontos resumida']))).toFixed(1)} pontos`);
