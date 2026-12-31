/** Marca em looks.json quem ganhou homônimo: rode `npm run homonyms` depois de mudar elencos. Sem a marca, um atleta receberia o rosto de outro com o mesmo nome. */
import { readFileSync, writeFileSync } from 'node:fs';
const at = (path: string): URL => new URL(path, import.meta.url), times = new Map<string, number>(), looks = at('../public/match3d/looks.json');
for (const f of ['real-2027', 'real-lower-2027', 'real-europe-squads']) {
  const { clubs } = JSON.parse(readFileSync(at(`../../backend/src/app/universe/${f}.json`), 'utf8')) as { clubs: { players: { name: string }[] }[] };
  for (const c of clubs) for (const p of c.players) times.set(p.name, (times.get(p.name) ?? 0) + 1);
}
let marked = 0;
// Cada nome ocupa uma linha: só ela muda, e o resto do arquivo fica igual.
const out = readFileSync(looks, 'utf8').split('\n').map((line) => {
  const found = /^("(?:[^"\\]|\\.)*"): (\[\{.*\}\])(,?)$/.exec(line);
  if (!found) return line;
  const list = JSON.parse(found[2]!) as { only?: boolean }[];
  if ((times.get(JSON.parse(found[1]!) as string) ?? 0) < 2 || list.length > 1 || list[0]!.only) return line;
  marked++; return line.replace(/^("(?:[^"\\]|\\.)*": \[\{"club": "(?:[^"\\]|\\.)*")/, '$1, "only": true');
});
writeFileSync(looks, out.join('\n'));
console.log(`${marked} marcados`);
