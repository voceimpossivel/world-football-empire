import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { mkdir, open, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { connect, type Db, type Tx } from '../platform/db.ts';
import { compare, fingerprint, type Fingerprint } from '../platform/fingerprint.ts';

interface Manifest { format: 1; createdAt: string; serverVersion: string; dumpSha256: string; migrations: string[]; tables: Fingerprint }

export const sha256 = async (file: string): Promise<string> => {
  const h = createHash('sha256');
  await pipeline(createReadStream(file), h);
  return h.digest('hex');
};

/** A URL vai pelo ambiente: na linha de comando, a senha apareceria na lista de processos. */
async function pgTool(name: string, args: string[], url: string): Promise<void> {
  const u = new URL(url);
  const env: NodeJS.ProcessEnv = {
    ...process.env, PGHOST: u.hostname, PGPORT: u.port || '5432', PGUSER: decodeURIComponent(u.username), PGDATABASE: decodeURIComponent(u.pathname.slice(1)),
    ...(u.password ? { PGPASSWORD: decodeURIComponent(u.password) } : {}), ...(u.searchParams.get('sslmode') ? { PGSSLMODE: u.searchParams.get('sslmode')! } : {}),
  };
  const bin = process.env['WFE_PG_BIN'];
  const p = spawn(bin ? join(bin, name) : name, args, { env, stdio: ['ignore', 'ignore', 'pipe'] });
  let err = '';
  p.stderr.setEncoding('utf8').on('data', (d: string) => { err += d; });
  const code = await new Promise<number | null>((ok, no) => { p.on('error', no); p.on('close', ok); });
  if (code !== 0) throw new Error(`${name} falhou (${code}): ${err.trim().slice(0, 2000)}`);
}

async function readOnly<T>(db: Db, work: (tx: Tx) => Promise<T>): Promise<T> {
  const tx = await db.connect();
  try {
    await tx.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
    return await work(tx);
  } finally {
    await tx.query('ROLLBACK').then(() => tx.release(), (e: Error) => tx.release(e));
  }
}

/** Cópia consistente com o jogo em uso. A pasta só ganha o nome final quando está completa. */
export async function backup(url: string, folder: string): Promise<Manifest> {
  const db = connect(url);
  const partial = `${folder}.partial`;
  try {
    await rm(partial, { recursive: true, force: true });
    await mkdir(partial, { recursive: true, mode: 0o700 });
    const dump = join(partial, 'data.dump');
    await writeFile(dump, '', { mode: 0o600 }); // o pg_dump mantém a permissão do arquivo existente
    // Resumo e cópia enxergam exatamente o mesmo instante do banco.
    const m = await readOnly(db, async (tx) => {
      const snap = (await tx.query<{ s: string }>('SELECT pg_export_snapshot() s')).rows[0]!.s;
      await pgTool('pg_dump', ['--format=custom', '--no-owner', '--no-privileges', '--no-unlogged-table-data', `--snapshot=${snap}`, `--file=${dump}`], url);
      return {
        serverVersion: (await tx.query<{ v: string }>(`SELECT current_setting('server_version') v`)).rows[0]!.v,
        migrations: (await tx.query<{ name: string }>('SELECT name FROM public.schema_migration ORDER BY name')).rows.map((r) => r.name),
        tables: await fingerprint(tx),
      };
    });
    const manifest: Manifest = { format: 1, createdAt: new Date().toISOString(), dumpSha256: await sha256(dump), ...m };
    await writeFile(join(partial, 'manifest.json'), JSON.stringify(manifest, null, 2), { mode: 0o600 });
    for (const f of [dump, join(partial, 'manifest.json'), partial]) { const h = await open(f); await h.sync(); await h.close(); }
    await rename(partial, folder); // falha se já existir uma cópia com esse nome
    return manifest;
  } finally {
    await db.end();
  }
}

/** Restaura em um banco vazio, em uma única transação, e confere tabela por tabela. */
export async function restore(folder: string, url: string): Promise<Manifest> {
  const manifest = JSON.parse(await readFile(join(folder, 'manifest.json'), 'utf8')) as Manifest;
  if (manifest.format !== 1) throw new Error('formato de cópia desconhecido');
  const dump = join(folder, 'data.dump');
  if ((await sha256(dump)) !== manifest.dumpSha256) throw new Error('cópia corrompida: a soma de verificação não confere');
  const db = connect(url);
  try {
    const { rowCount } = await db.query(`SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE c.relkind IN ('r','v','S') AND n.nspname !~ '^pg_' AND n.nspname <> 'information_schema' LIMIT 1`);
    if (rowCount) throw new Error('o banco de destino não está vazio; nada foi alterado');
    await pgTool('pg_restore', ['--exit-on-error', '--single-transaction', '--no-owner', '--no-privileges', `--dbname=${decodeURIComponent(new URL(url).pathname.slice(1))}`, dump], url);
    const bad = compare(manifest.tables, await readOnly(db, fingerprint));
    if (bad.length) throw new Error(`restauração divergente em: ${bad.join(', ')}`);
    return manifest;
  } finally {
    await db.end();
  }
}

if (import.meta.main) {
  const [op, folder] = process.argv.slice(2);
  const url = process.env['WFE_DATABASE_URL'];
  if (!url || !folder || (op !== 'create' && op !== 'restore')) {
    console.error('uso: WFE_DATABASE_URL=... node src/app/backup.ts create|restore <pasta>');
    process.exit(2);
  }
  try {
    const m = op === 'create' ? await backup(url, folder) : await restore(folder, url);
    const rows = Object.values(m.tables).reduce((n, t) => n + BigInt(t.rows), 0n);
    console.log(`${op === 'create' ? 'cópia criada' : 'restaurado e conferido'}: ${Object.keys(m.tables).length} tabelas, ${rows} linhas`);
  } catch (e) {
    console.error((e as Error).message);
    process.exit(1);
  }
}
