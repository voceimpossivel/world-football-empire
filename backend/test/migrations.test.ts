import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { migrate } from '../src/platform/db.ts';
import { freshDb } from './support.ts';

const FIRST = '0001_essential_model.sql';
/** Cópia das migrações reais, para o teste poder estragá-las. */
function copy(t: TestContext) {
  const path = mkdtempSync(join(tmpdir(), 'wfe-mig-'));
  t.after(() => rmSync(path, { recursive: true, force: true }));
  cpSync(join(import.meta.dirname, '../migrations'), path, { recursive: true });
  const file = (n: string) => join(path, n);
  return { url: pathToFileURL(`${path}/`), path, file, edit: (n: string, f: (s: string) => string) => writeFileSync(file(n), f(readFileSync(file(n), 'utf8'))) };
}

test('migração alterada, sumida ou desconhecida impede o início e não altera nada', async (t) => {
  const db = await freshDb(t), c = copy(t);
  assert.deepEqual(await migrate(db, c.url), []);
  writeFileSync(c.file('9000_nova.sql'), 'CREATE TABLE public.nova (id int);');
  c.edit(FIRST, (s) => `${s}\n-- retoque`);
  await assert.rejects(migrate(db, c.url), /0001_essential_model\.sql mudou depois de aplicada/);
  assert.equal((await db.query(`SELECT to_regclass('public.nova') r`)).rows[0].r, null, 'a migração nova não pode entrar antes da conferência');
  c.edit(FIRST, (s) => s.replace('\n-- retoque', ''));

  renameSync(c.file(FIRST), c.file('sumiu'));
  await assert.rejects(migrate(db, c.url), /0001_essential_model\.sql já foi aplicada, mas o arquivo sumiu/);
  renameSync(c.file('sumiu'), c.file(FIRST));

  assert.deepEqual(await migrate(db, c.url), ['9000_nova.sql']);
  await assert.rejects(migrate(db), /9000_nova\.sql, que este código não conhece/);
});

test('quebra de linha do Windows não conta como mudança', async (t) => {
  const db = await freshDb(t), c = copy(t);
  for (const f of readdirSync(c.path)) c.edit(f, (s) => s.replaceAll('\n', '\r\n'));
  assert.deepEqual(await migrate(db, c.url), []);
});

test('banco anterior às somas as adota uma vez e passa a conferir', async (t) => {
  const db = await freshDb(t), c = copy(t);
  await db.query('ALTER TABLE public.schema_migration DROP COLUMN checksum');
  assert.deepEqual((await Promise.all([migrate(db), migrate(db)])).flat(), []);
  const rows = (await db.query<{ checksum: string }>('SELECT checksum FROM public.schema_migration')).rows;
  assert.equal(rows.length, readdirSync(c.path).length);
  for (const r of rows) assert.match(r.checksum, /^[0-9a-f]{64}$/);
  c.edit(FIRST, (s) => s.replace('bigint', 'int'));
  await assert.rejects(migrate(db, c.url), /mudou depois de aplicada/);
});
