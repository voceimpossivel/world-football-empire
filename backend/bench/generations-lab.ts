// Vinte viradas de temporada com evolução e nova geração reais, sem partidas nem mercado: como fica a distribuição de nível.
import { freshDb } from '../test/support.ts';
import { census, liveYear, mean, world } from '../test/season-support.ts';
import { smallUniverse } from '../src/app/universe/generate.ts';

// Com LAB_U15=1, os clubes têm sub-15.
const config = process.env['LAB_U15'] ? { ...smallUniverse, squads: { ...smallUniverse.squads, men_u15: 16 } } : smallUniverse;
const seed = Number(process.argv[2] ?? 1), years = Number(process.argv[3] ?? 20), ends: (() => unknown)[] = [];
const db = await freshDb({ after: (f: () => unknown) => ends.push(f) } as never), w = await world(db, config, seed);
const sd = (l: number[]): number => Math.sqrt(mean(l.map((x) => (x - mean(l)) ** 2)));
const show = async (y: number) => {
  const all = (await census(db, w.universeId, y === 2027 ? smallUniverse.startDay : `${y}-01-01`)).filter((p) => p.category === 'men_first'), l = all.map((p) => p.level).sort((a, b) => b - a);
  const clubs = [...new Set(all.map((p) => p.club))].map((c) => mean(all.filter((p) => p.club === c).map((p) => p.level)));
  console.log([y, `média ${mean(l).toFixed(1)}`, `desvio ${sd(l).toFixed(1)}`, `melhor ${l[0]!.toFixed(0)}`, `top5 ${mean(l.slice(0, 5)).toFixed(1)}`, `23-30 com 80+: ${all.filter((p) => p.age >= 23 && p.age <= 30 && p.level >= 80).length}`, `entre clubes ${sd(clubs).toFixed(1)}`, `n ${l.length}`].join(' | '));
};
await show(2027);
for (let y = 2027; y < 2027 + years; y++) { await liveYear(db, w.universeId, y); if ((y - 2026) % 5 === 0) await show(y + 1); }
for (const f of ends.reverse()) await f();
process.exit(0);
