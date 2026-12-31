import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { mkdir, open, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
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

const COPY = /^copia-\d{4}-\d\d-\d\dT\d{6}-\d{3}Z$/;

/** Faz uma cópia nova em `root` e apaga as mais antigas que passam de `keep`. Só mexe nas pastas com o nome que ela mesma dá. */
export async function rotate(url: string, root: string, keep = 7, now = new Date()): Promise<string> {
  if (!Number.isInteger(keep) || keep < 1) throw new Error('quantas cópias manter: um número inteiro a partir de 1');
  await mkdir(root, { recursive: true, mode: 0o700 });
  const folder = join(root, `copia-${now.toISOString().replace(/:/g, '').replace('.', '-')}`);
  await backup(url, folder);
  const names = (await readdir(root)).sort();
  const old = names.filter((n) => COPY.test(n)).slice(0, -keep);
  // Cópia interrompida (computador desligado no meio) fica como .partial.
  const broken = names.filter((n) => n.endsWith('.partial') && COPY.test(n.slice(0, -'.partial'.length)));
  for (const n of [...old, ...broken]) await rm(join(root, n), { recursive: true, force: true });
  return folder;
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
  const [op, folder, keep = '7'] = process.argv.slice(2);
  const url = process.env['WFE_DATABASE_URL'];
  if (!url || !folder || !['create', 'restore', 'auto', 'watch'].includes(op ?? '')) {
    console.error('uso: WFE_DATABASE_URL=... node src/app/backup.ts create|restore <pasta> | auto|watch <pasta das cópias> [quantas manter]');
    process.exit(2);
  }
  try {
    if (op === 'auto') console.log(`cópia de segurança em ${await rotate(url, folder, Number(keep))}`);
    else if (op === 'watch') {
      // Uma cópia a cada 24 horas enquanto o jogo fica aberto; a falha de um dia não impede a do dia seguinte.
      for (;;) {
        await new Promise((ok) => setTimeout(ok, 24 * 60 * 60 * 1000));
        await rotate(url, folder, Number(keep)).then((f) => console.log(`cópia de segurança em ${f}`), (e: Error) => console.error(`${new Date().toISOString()} a cópia de segurança falhou: ${e.message}`));
      }
    } else {
      const m = op === 'create' ? await backup(url, folder) : await restore(folder, url);
      const rows = Object.values(m.tables).reduce((n, t) => n + BigInt(t.rows), 0n);
      console.log(`${op === 'create' ? 'cópia criada' : 'restaurado e conferido'}: ${Object.keys(m.tables).length} tabelas, ${rows} linhas`);
    }
  } catch (e) {
    console.error((e as Error).message);
    process.exit(1);
  }
}
