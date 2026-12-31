import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join, relative, resolve, dirname } from 'node:path';
import { freshDb } from './support.ts';

interface Mod { spec: number; schema: string | null; dependsOn: string[]; publishes: string[]; listensTo: string[] }
const root = resolve(import.meta.dirname, '../src/modules');
const mods = (JSON.parse(readFileSync(join(root, 'modules.json'), 'utf8')) as { modules: Record<string, Mod> }).modules;
const names = Object.keys(mods);

test('os 23 módulos da especificação existem no manifesto', () => {
  const specs = names.map((n) => mods[n]!.spec).filter((s) => s > 0).sort((a, b) => a - b);
  assert.deepEqual(specs, Array.from({ length: 23 }, (_, i) => i + 1));
});

test('dependências são conhecidas e sem ciclos', () => {
  const state = new Map<string, 'open' | 'done'>();
  const visit = (n: string, path: string[]): void => {
    assert.ok(mods[n], `módulo desconhecido: ${n}`);
    assert.notEqual(state.get(n), 'open', `ciclo: ${[...path, n].join(' > ')}`);
    if (state.get(n) === 'done') return;
    state.set(n, 'open');
    for (const d of mods[n]!.dependsOn) visit(d, [...path, n]);
    state.set(n, 'done');
  };
  for (const n of names) visit(n, []);
});

test('todo evento escutado é publicado pelo dono do prefixo', () => {
  const published = new Set<string>();
  for (const n of names) for (const e of mods[n]!.publishes) { assert.equal(e.split('.')[0], n); published.add(e); }
  for (const n of names) for (const e of mods[n]!.listensTo) assert.ok(published.has(e), `${n} escuta ${e}, que ninguém publica`);
});

test('código só importa outro módulo pelo contract.ts e se declarado', () => {
  let cross = 0;
  for (const f of readdirSync(root, { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.ts'))) {
    const owner = f.split('/')[0]!;
    assert.ok(mods[owner], `${owner} fora do manifesto`);
    for (const [, spec] of readFileSync(join(root, f), 'utf8').matchAll(/(?:from|import)\s*\(?\s*'(\.[^']+)'/g)) {
      const target = relative(root, resolve(root, dirname(f), spec!));
      if (target.startsWith('..')) { assert.match(target, /^\.\.\/platform\//); continue; }
      const [other, file] = target.split('/');
      if (other === owner) continue;
      cross++;
      assert.equal(file, 'contract.ts', `${f} importa ${target}`);
      assert.ok(mods[owner]!.dependsOn.includes(other!), `${owner} não declara ${other}`);
      assert.ok(existsSync(join(root, target)));
    }
  }
  assert.ok(cross > 0, 'o teste precisa enxergar ao menos uma dependência real');
});

test('schemas e chaves estrangeiras respeitam o manifesto', async (t) => {
  const db = await freshDb(t);
  const owner = new Map(names.flatMap((n) => (mods[n]!.schema ? [[mods[n]!.schema!, n] as const] : [])));
  const schemas = await db.query<{ s: string }>(`SELECT nspname s FROM pg_namespace WHERE nspname !~ '^pg_' AND nspname NOT IN ('information_schema','public','platform')`);
  for (const { s } of schemas.rows) assert.ok(owner.has(s), `schema sem dono: ${s}`);
  const fks = await db.query<{ a: string; b: string; name: string }>(
    `SELECT n1.nspname a, n2.nspname b, conname name FROM pg_constraint k JOIN pg_class c1 ON c1.oid = conrelid JOIN pg_namespace n1 ON n1.oid = c1.relnamespace
     JOIN pg_class c2 ON c2.oid = confrelid JOIN pg_namespace n2 ON n2.oid = c2.relnamespace WHERE contype = 'f' AND n1.oid <> n2.oid`);
  assert.ok(fks.rows.length > 0);
  for (const { a, b, name } of fks.rows) assert.ok(mods[owner.get(a)!]!.dependsOn.includes(owner.get(b)!), `${name}: ${a} referencia ${b} sem declarar`);
});

test('migração nova não repete o número de outra', () => {
  const byNumber = new Map<string, string[]>();
  for (const f of readdirSync(resolve(import.meta.dirname, '../migrations')).filter((f) => f.endsWith('.sql')))
    byNumber.set(f.split('_')[0]!, [...(byNumber.get(f.split('_')[0]!) ?? []), f]);
  // As duas 0093 já foram aplicadas e não mudam de nome. São independentes, e a ordem entre elas é a do nome do arquivo.
  assert.deepEqual([...byNumber.values()].filter((v) => v.length > 1).map((v) => v.sort()), [['0093_mentor.sql', '0093_runner_up_news.sql']]);
});
