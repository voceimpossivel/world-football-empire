// Idades dos elencos profissionais depois de anos de viradas, ao lado das idades reais das Séries A e B de 2027. Uso: ages-lab.ts [semente] [anos]
import { readFileSync } from 'node:fs';
import { freshDb } from '../test/support.ts';
import { census, liveYear, mean, world } from '../test/season-support.ts';
import { smallUniverse } from '../src/app/universe/generate.ts';
import { levelOf } from '../src/app/world/season-plan.ts';

const seed = Number(process.argv[2] ?? 1), years = Number(process.argv[3] ?? 15), ends: (() => unknown)[] = [];
const squads = (JSON.parse(readFileSync(new URL('../src/app/universe/real-2027.json', import.meta.url), 'utf8')) as { clubs: { players: { birth?: string }[] }[] }).clubs.flatMap((c) => c.players);
const real = squads.flatMap((p) => (p.birth ? [2027 - Number(p.birth.slice(0, 4))] : []));
const db = await freshDb({ after: (f: () => unknown) => ends.push(f) } as never), w = await world(db, smallUniverse, seed), ages: number[] = [], levels: number[] = [];
for (let y = 2027; y < 2027 + years; y++) {
  await liveYear(db, w.universeId, y);
  if (y < 2027 + years / 2) continue; // só depois de o elenco inicial ter sido trocado
  for (const p of await census(db, w.universeId, `${y + 1}-01-01`)) if (p.category === 'men_first') { ages.push(p.age); levels.push(levelOf(p as never, p.position)); }
}
const over = (l: readonly number[], n: number, age: number): string => `${(100 * l.filter((a) => a >= age).length / n).toFixed(1)}%`;
// O piso real conta como jovem todo atleta sem data publicada: quem tem data costuma ser mais conhecido e mais velho.
for (const age of [30, 32, 34, 36, 38]) console.log(`${age}+ jogo ${over(ages, ages.length, age)} real entre ${over(real, squads.length, age)} e ${over(real, real.length, age)}`);
console.log(`nível médio ${mean(levels).toFixed(1)}`);
for (const f of ends.reverse()) await f();
process.exit(0);
