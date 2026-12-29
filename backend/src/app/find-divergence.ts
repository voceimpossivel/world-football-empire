// Uso: node src/app/find-divergence.ts <motorA> <motorB> <entrada> [entradaB]
// A entrada é o protocolo de texto do wfe_match_runner. Sai com 0 se iguais, 1 se divergem.
import { readFile } from 'node:fs/promises';
import { findDivergence } from '../modules/engine/contract.ts';

const [a, b, fileA, fileB] = process.argv.slice(2);
if (!a || !b || !fileA) { console.error('uso: find-divergence.ts <motorA> <motorB> <entrada> [entradaB]'); process.exit(2); }
const inputA = await readFile(fileA, 'utf8');
const d = await findDivergence({ runner: a, input: inputA }, { runner: b, input: fileB ? await readFile(fileB, 'utf8') : inputA });
if (!d) console.log('idênticas');
else {
  const what = { setup: 'configuração ou elenco diferente', state: 'estado diferente', events: 'evento diferente' }[d.where];
  console.log(`primeira divergência no tick ${d.tick} (${(d.tick / 50).toFixed(2)} s): ${what}\nA: ${d.builds[0]}\nB: ${d.builds[1]}`);
  for (const f of d.fields.slice(0, 20)) console.log(`  ${f.field}\n    A ${f.a}\n    B ${f.b}`);
  if (d.fields.length > 20) console.log(`  e mais ${d.fields.length - 20} campos`);
  process.exitCode = 1;
}
