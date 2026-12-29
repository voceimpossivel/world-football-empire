import pg from 'pg';
import { createHash, randomUUID } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { mkdir, open, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { connect, inTx, type Db, type Tx } from '../platform/db.ts';
import { CANONICAL_TEXT } from '../platform/fingerprint.ts';
import { currentVersion } from '../modules/world/contract.ts';
import { sha256 } from './backup.ts';
import { PERSON, ROOT, universeTables, type Inside, type Table } from './universe-catalog.ts';
import { UNIVERSE_STEPS } from './universe-version.ts';

interface FileInfo { rows: number; sha256: string }
interface Content { users: number; tables: Record<string, FileInfo> }
export interface UniverseManifest extends Content {
  kind: 'universe'; format: 1; exportId: string; createdAt: string;
  universe: { name: string; version: number };
  migrations: { name: string; checksum: string }[];
}
const BATCH = 1000;
const MATCH = 'matches.match', TURN = 'world.season_turn';

const ident = pg.escapeIdentifier;
const table = (name: string): string => name.split('.').map(ident).join('.');
const migrationsOf = async (tx: Tx) => (await tx.query<{ name: string; checksum: string }>('SELECT name, checksum FROM public.schema_migration ORDER BY name')).rows;
const count = async (tx: Tx, from: string): Promise<number> => Number((await tx.query<{ n: string }>(`SELECT count(*) n FROM ${from}`)).rows[0]!.n);

/** Tabela temporária k → v que traduz identificadores; `select` devolve k e v. */
async function makeMap(tx: Tx, name: string, select: string): Promise<string> {
  await tx.query(`CREATE TEMP TABLE ${name} ON COMMIT DROP AS ${select}`);
  await tx.query(`ALTER TABLE ${name} ADD PRIMARY KEY (k)`);
  await tx.query(`ANALYZE ${name}`);
  return name;
}
const joins = (t: Table, maps: Map<string, string>): string =>
  t.columns.map((c, i) => (c.ref && maps.has(c.ref) ? ` LEFT JOIN ${maps.get(c.ref)} j${i} ON j${i}.k = x.${ident(c.name)}` : '')).join('');
/** O jsonb com os ids traduzidos pelo mapa; id desconhecido vira nulo. */
const translated = (from: string, i: Inside, map: string): string => `jsonb_set(${from}, '{${i.list}}', (SELECT coalesce(jsonb_agg(h || jsonb_build_object('${i.field}',
  (SELECT v::text FROM ${map} WHERE k = (h->>'${i.field}')::bigint)) ORDER BY n), '[]') FROM jsonb_array_elements(${from}->'${i.list}') WITH ORDINALITY l (h, n)), false)`;
/** Id sem tradução, ou um campo com nome de id que o catálogo não conhece. */
const unknownInside = (from: string, i: Inside, map: string): string => `EXISTS (SELECT 1 FROM jsonb_array_elements(${from}->'${i.list}') h WHERE NOT EXISTS (SELECT 1 FROM ${map} WHERE k = (h->>'${i.field}')::bigint))
  OR jsonb_path_exists(${from}, '$.** ? (@.type() == "object").keyvalue().key ? (@ like_regex "Ids?$" && @ != "${i.field}")')`;

/**
 * Escreve as linhas do universo em forma canônica: ids trocados por números de ordem e usuários por números anônimos.
 * Não depende dos ids do banco; por isso serve também para conferir uma importação byte a byte.
 */
async function dump(tx: Tx, universeId: string, exportId: string, write: (table: string, text: string) => Promise<void>): Promise<Content> {
  await tx.query(`${CANONICAL_TEXT}; SET LOCAL cursor_tuple_fraction = 1`);
  const tables = await universeTables(tx), maps = new Map<string, string>();
  const add = async (name: string, select: string): Promise<unknown> => maps.set(name, await makeMap(tx, `x_${maps.size}`, select));
  const own = tables.filter((t) => !t.shared);
  const links = (t: Table) => t.columns.map((c, i) => ({ ...c, i })).filter((c) => c.ref && c.name !== t.id);
  // Basta uma ligação com o universo para a linha entrar; se outra apontar para fora, a exportação para.
  const belongs = (t: Table): string => links(t).filter((c) => c.ref !== t.name && own.some((o) => o.name === c.ref)).map((c) => `j${c.i}.k IS NOT NULL`).join(' OR ');

  if (!/^\d+$/.test(universeId) || !(await tx.query(`SELECT 1 FROM ${ROOT} WHERE id = $1`, [universeId])).rowCount) throw new Error(`universo ${universeId} não existe`);
  await add(ROOT, `SELECT ${universeId}::bigint k, 1::bigint v`);
  for (const t of own) if (t.id && t.name !== ROOT)
    await add(t.name, `SELECT x.${ident(t.id)} k, row_number() OVER (ORDER BY x.${ident(t.id)}) v FROM ${table(t.name)} x${joins(t, maps)} WHERE ${belongs(t)}`);
  const used = (ref: string): string => own.flatMap((t) => links(t).filter((c) => c.ref === ref).map((c) => `SELECT x.${ident(c.name)} k FROM ${table(t.name)} x${joins(t, maps)} WHERE x.${ident(c.name)} IS NOT NULL AND (${belongs(t)})`)).join(' UNION ') || 'SELECT NULL::bigint k WHERE false';
  await add(PERSON, `SELECT k, row_number() OVER (ORDER BY k) v FROM (${used(PERSON)}) u`);
  for (const t of tables) if (t.shared)
    await add(t.name, `SELECT x.${ident(t.id!)} k, row_number() OVER (ORDER BY ${t.shared.map((c) => `x.${ident(c)}::text COLLATE "C"`).join()}) v FROM ${table(t.name)} x WHERE x.${ident(t.id!)} IN (${used(t.name)})`);

  const live = await count(tx, `${MATCH} m JOIN ${maps.get(MATCH)} ON k = m.id WHERE m.status = 'live'`);
  if (live) throw new Error(`o universo tem ${live} partida(s) em andamento; encerre-as antes de exportar`);
  // O aviso de fim de partida não viaja: sem o resultado já entregue, a competição do destino esperaria para sempre.
  const waiting = await count(tx, `${MATCH} m JOIN ${maps.get(MATCH)} ON k = m.id JOIN calendar.fixture f ON f.id = m.fixture_id JOIN competitions.edition e ON e.id = f.edition_id
    WHERE m.home_score IS NOT NULL AND e.entrants IS NOT NULL AND e.state <> 'finished' AND NOT EXISTS (SELECT 1 FROM competitions.result r WHERE (r.edition_id, r.round, r.slot, r.attempt) = (f.edition_id, f.round, f.slot, f.attempt))`);
  if (waiting) throw new Error(`o universo tem ${waiting} resultado(s) que ainda não chegaram à competição; termine o dia antes de exportar`);

  const out: Content = { users: await count(tx, maps.get(PERSON)!), tables: {} };
  for (const t of tables) {
    const changed = t.columns.flatMap((c, i) => {
      const from = `x.${ident(c.name)}`, to = c.ref ? `j${i}.v` : c.key ? `CASE WHEN ${from} LIKE 'imported:%' THEN ${from} ELSE 'imported:${exportId}:' || ${from} END`
        : c.inside ? translated(from, c.inside, maps.get(c.inside.ref)!) : c.fixed ? `${pg.escapeLiteral(c.fixed)}::text` : '';
      return to ? [`${pg.escapeLiteral(c.name)}, ${to}`] : [];
    });
    const broken = [...links(t).map((c) => `(x.${ident(c.name)} IS NOT NULL AND j${c.i}.k IS NULL)`),
      ...t.columns.flatMap((c) => (c.inside ? [unknownInside(`x.${ident(c.name)}`, c.inside, maps.get(c.inside.ref)!)] : []))].join(' OR ') || 'false';
    const idAt = t.columns.findIndex((c) => c.name === t.id);
    const line = `(to_jsonb(x)${changed.length ? ` || jsonb_build_object(${changed.join()})` : ''})::text`;
    const hash = createHash('sha256');
    let rows = 0;
    await tx.query(`DECLARE universe_rows NO SCROLL CURSOR FOR SELECT line, broken FROM (
      SELECT ${line} line, ${broken} broken, ${t.id ? `j${idAt}.v` : '0'} n FROM ${table(t.name)} x${joins(t, maps)} WHERE ${t.id ? `j${idAt}.k IS NOT NULL` : belongs(t)}) q ORDER BY ${t.id ? 'n' : 'line COLLATE "C"'}`);
    for (;;) {
      const r = await tx.query<{ line: string; broken: boolean }>(`FETCH ${BATCH} FROM universe_rows`);
      if (!r.rows.length) break;
      if (r.rows.some((x) => x.broken)) throw new Error(`${t.name} tem linha que aponta para outro universo ou guarda um id que o catálogo não conhece; corrija os dados antes de exportar`);
      const text = r.rows.map((x) => `${x.line}\n`).join('');
      hash.update(text);
      rows += r.rows.length;
      await write(t.name, text);
    }
    await tx.query('CLOSE universe_rows');
    out.tables[t.name] = { rows, sha256: hash.digest('hex') };
  }
  return out;
}

/** Exporta um instante único do universo, que pode continuar em uso. A pasta só ganha o nome final quando está completa. */
export async function exportUniverse(db: Db, universeId: string, folder: string): Promise<UniverseManifest> {
  const partial = `${folder}.partial`, exportId = randomUUID();
  await rm(partial, { recursive: true, force: true });
  await mkdir(partial, { recursive: true, mode: 0o700 });
  const manifest = await inTx(db, async (tx): Promise<UniverseManifest> => {
    await tx.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ');
    for (const t of await universeTables(tx)) await writeFile(join(partial, `${t.name}.jsonl`), '', { mode: 0o600 });
    const content = await dump(tx, universeId, exportId, (t, text) => writeFile(join(partial, `${t}.jsonl`), text, { flag: 'a' }));
    const universe = (await tx.query<{ name: string; version: number }>('SELECT name, version FROM world.universe JOIN world.universe_version ON universe_id = id WHERE id = $1', [universeId])).rows[0]!;
    return { kind: 'universe', format: 1, exportId, createdAt: new Date().toISOString(), universe, migrations: await migrationsOf(tx), ...content };
  });
  await writeFile(join(partial, 'manifest.json'), JSON.stringify(manifest, null, 2), { mode: 0o600 });
  for (const f of [...Object.keys(manifest.tables).map((t) => `${t}.jsonl`), 'manifest.json', '.']) { const h = await open(join(partial, f)); await h.sync(); await h.close(); }
  await rename(partial, folder); // falha se já existir uma exportação com esse nome
  return manifest;
}

/** Partes de alguns MB, sempre terminadas em fim de linha. */
async function* wholeLines(file: string): AsyncGenerator<string> {
  let rest: Buffer[] = [];
  for await (const chunk of createReadStream(file, { highWaterMark: 1 << 22 }) as AsyncIterable<Buffer>) {
    const end = chunk.lastIndexOf(10);
    if (end < 0) { rest.push(chunk); continue; }
    yield Buffer.concat([...rest, chunk.subarray(0, end)]).toString('utf8');
    rest = [chunk.subarray(end + 1)];
  }
  if (rest.some((b) => b.length)) throw new Error(`${file} termina no meio de uma linha`);
}

/** Linha que os gatilhos só aceitam aos poucos, como quando ela viveu: entra como rascunho e é completada depois. */
interface Draft {
  /** Valor provisório, em SQL, de cada coluna adiada. */
  start: Record<string, string>;
  /** Preenche estas colunas (SQL sobre x, a linha do arquivo; '' é o próprio valor) antes de carregar a tabela `before`, ou no fim. */
  steps: { before?: string; set: Record<string, string>; where?: string }[];
}
function draftOf(t: Table): Draft | undefined {
  if (t.name === MATCH) {
    // Escalação, comandos e súmula só entram com a partida aberta; público, só com ela encerrada.
    const late = t.columns.filter((c) => c.name === 'status' || (!c.notNull && !c.ref)).map((c) => c.name);
    return { start: Object.fromEntries(late.map((c) => [c, c === 'status' ? `'live'` : 'NULL'])), steps: [{ before: 'matches.attendance', set: Object.fromEntries(late.map((c) => [c, ''])) }] };
  }
  // Inscrições com a edição aberta, resultados com ela em andamento, e por fim o campeão, que precisa estar inscrito.
  if (t.name === 'competitions.edition') return {
    start: { state: `'scheduled'`, entrants: 'NULL', champion_team_id: 'NULL' },
    steps: [
      { before: 'competitions.result', set: { entrants: '', state: `CASE x.state WHEN 'finished' THEN 'running' ELSE x.state END` }, where: 'x.entrants IS NOT NULL' },
      { set: { state: '', champion_team_id: '' }, where: `x.state = 'finished'` },
    ],
  };
  if (t.name === 'finance.account') return { start: { balance_cents: '0' }, steps: [] }; // o razão refaz o saldo
  return undefined;
}

/** Leva o relógio do universo novo até o dia, um por vez, como o banco exige. */
const walk = (tx: Tx, universeId: string, day: string) => tx.query(`DO $$ BEGIN
  FOR n IN 1..${pg.escapeLiteral(day)}::date - (SELECT current_day FROM ${ROOT} WHERE id = ${BigInt(universeId)}) LOOP UPDATE ${ROOT} SET current_day = current_day + 1 WHERE id = ${BigInt(universeId)}; END LOOP;
END $$`);

/**
 * Cria um universo novo a partir da pasta, em uma única transação e com os gatilhos do banco ligados. No fim, exporta
 * o que acabou de gravar e compara com o manifesto. Importar duas vezes cria dois universos independentes.
 */
export async function importUniverse(db: Db, folder: string, steps = UNIVERSE_STEPS): Promise<{ universeId: string; manifest: UniverseManifest }> {
  const manifest = JSON.parse(await readFile(join(folder, 'manifest.json'), 'utf8')) as UniverseManifest;
  if (manifest.kind !== 'universe' || manifest.format !== 1 || !/^[0-9a-f-]{36}$/.test(manifest.exportId)) throw new Error('formato de exportação desconhecido');
  const universeId = await inTx(db, async (tx) => {
    await tx.query(CANONICAL_TEXT);
    if (JSON.stringify(await migrationsOf(tx)) !== JSON.stringify(manifest.migrations.map(({ name, checksum }) => ({ name, checksum }))))
      throw new Error('a exportação foi feita com outras migrações; importe com a mesma versão do código e só depois atualize');
    const tables = await universeTables(tx), maps = new Map<string, string>();
    if (JSON.stringify(Object.keys(manifest.tables).sort()) !== JSON.stringify(tables.map((t) => t.name).sort())) throw new Error('a exportação não tem as tabelas esperadas');
    for (const t of tables) if ((await sha256(join(folder, `${t.name}.jsonl`))) !== manifest.tables[t.name]!.sha256) throw new Error(`exportação corrompida: ${t.name}`);

    // Contas anônimas e já encerradas, só para o histórico ter a quem apontar.
    await tx.query('CREATE TEMP TABLE i_person (k bigint PRIMARY KEY, v bigint NOT NULL) ON COMMIT DROP');
    await tx.query(`WITH a AS (INSERT INTO ${PERSON} (handle, deleted_at) SELECT 'apagado-' || gen_random_uuid(), now() FROM generate_series(1, $1::int) RETURNING id)
      INSERT INTO i_person SELECT row_number() OVER (ORDER BY id), id FROM a`, [manifest.users]);
    maps.set(PERSON, 'i_person');

    const stages = new Map<string, string>();
    /** As linhas do arquivo, em x. */
    const source = async (name: string): Promise<string> => {
      let stage = stages.get(name);
      if (!stage) {
        stages.set(name, stage = `s_${stages.size}`);
        await tx.query(`CREATE TEMP TABLE ${stage} (line jsonb NOT NULL) ON COMMIT DROP`);
        for await (const text of wholeLines(join(folder, `${name}.jsonl`))) await tx.query(`INSERT INTO ${stage} SELECT l::jsonb FROM string_to_table($1::text, E'\\n') l`, [text]);
        await tx.query(`ANALYZE ${stage}`);
      }
      return `${stage} s CROSS JOIN LATERAL jsonb_populate_record(NULL::${table(name)}, s.line) x`;
    };
    const value = (t: Table, name: string): string => {
      const i = t.columns.findIndex((c) => c.name === name), c = t.columns[i]!;
      return c.ref ? `j${i}.v` : c.inside ? translated(`x.${ident(name)}`, c.inside, maps.get(c.inside.ref)!) : `x.${ident(name)}`;
    };
    const waiting: { before?: string; run: () => Promise<unknown> }[] = [];
    const complete = async (before?: string) => { for (const w of waiting) if (w.before === before) await w.run(); };

    let u = '', today = '';
    for (const [n, t] of tables.entries()) {
      await complete(t.name);
      if (t.generated) continue; // os gatilhos já a escreveram; a conferência do fim diz se ficou igual
      const from = await source(t.name), target = table(t.name), id = t.id && ident(t.id), draft = draftOf(t);
      if (id && !t.shared) maps.set(t.name, await makeMap(tx, `i_${n}`, `SELECT k, nextval(pg_get_serial_sequence('${target}', ${pg.escapeLiteral(t.id!)})) v FROM (SELECT x.${id} k FROM ${from} ORDER BY 1) q`));

      const start = { ...draft?.start }, columns = t.columns.filter((c) => !(t.shared && c.name === t.id)).map((c) => c.name);
      if (t.name === ROOT) {
        const rows = (await tx.query<{ v: string; day: string }>(`SELECT ${value(t, 'id')} v, x.current_day::text "day" FROM ${from}${joins(t, maps)}`)).rows;
        if (rows.length !== 1) throw new Error('a exportação precisa ter exatamente um universo');
        ({ v: u, day: today } = rows[0]!);
        // Cada virada só pode ser registrada no próprio dia: o universo nasce no da primeira e caminha até hoje.
        start['current_day'] = `coalesce((SELECT min(x.turned_on) FROM ${await source(TURN)}), x.current_day)`;
      }
      const insert = (where = '') => tx.query(`INSERT INTO ${target} (${columns.map(ident).join()}) OVERRIDING SYSTEM VALUE SELECT ${columns.map((c) => start[c] ?? value(t, c)).join()} FROM ${from}${joins(t, maps)}${where}${t.shared ? ` ON CONFLICT (${t.shared.map(ident).join()}) DO NOTHING` : ''}`);
      if (t.name === TURN) {
        for (const { day } of (await tx.query<{ day: string }>(`SELECT DISTINCT x.turned_on::text "day" FROM ${from} ORDER BY 1`)).rows) { await walk(tx, u, day); await insert(` WHERE x.turned_on = '${day}'`); }
        await walk(tx, u, today);
      } else await insert();

      if (t.shared) maps.set(t.name, await makeMap(tx, `i_${n}`, `SELECT x.${id} k, r.${id} v FROM ${from} JOIN ${target} r ON ${t.shared.map((c) => `r.${ident(c)} = x.${ident(c)}`).join(' AND ')}`));
      for (const { before, set, where } of draft?.steps ?? []) waiting.push({ ...(before ? { before } : {}), run: () => tx.query(
        `UPDATE ${target} t SET (${Object.keys(set).map(ident).join()}) = ROW(${Object.entries(set).map(([c, sql]) => sql || value(t, c)).join()}) FROM ${from} JOIN ${maps.get(t.name)} m ON m.k = x.${id}${joins(t, maps)} WHERE t.${id} = m.v${where ? ` AND ${where}` : ''}`) });
      if (!draft?.steps.length) await tx.query(`DROP TABLE ${stages.get(t.name)}`);
    }
    await complete();
    await tx.query('SET CONSTRAINTS ALL IMMEDIATE');

    const latest = currentVersion(steps);
    const version = (await tx.query<{ version: number }>('SELECT version FROM world.universe_version WHERE universe_id = $1', [u])).rows[0]!.version;
    if (version > latest) throw new Error(`o universo está na versão ${version}, e este código só conhece até a ${latest}`);
    const back = await dump(tx, u, manifest.exportId, async () => {});
    const bad = tables.map((t) => t.name).filter((t) => back.tables[t]!.rows !== manifest.tables[t]!.rows || back.tables[t]!.sha256 !== manifest.tables[t]!.sha256);
    if (bad.length || back.users !== manifest.users) throw new Error(`importação divergente em: ${bad.join(', ') || 'usuários'}`);
    // Os eventos e a auditoria da origem não viajam: esta linha explica a falta deles a quem conferir a integridade.
    await tx.query(`INSERT INTO platform.audit (action, target, detail) VALUES ('universe.imported', $1, $2)`, [`universe:${u}`, { exportId: manifest.exportId, name: manifest.universe.name }]);
    return u;
  });
  return { universeId, manifest };
}

if (import.meta.main) {
  const [op, a, b] = process.argv.slice(2);
  const url = process.env['WFE_DATABASE_URL'];
  if (!url || !a || !(op === 'import' || (op === 'export' && b))) {
    console.error('uso: WFE_DATABASE_URL=... node src/app/universe-transfer.ts export <universo> <pasta> | import <pasta>');
    process.exit(2);
  }
  const db = connect(url);
  try {
    const { universeId, manifest } = op === 'export' ? { universeId: a, manifest: await exportUniverse(db, a, b!) } : await importUniverse(db, a);
    const rows = Object.values(manifest.tables).reduce((n, t) => n + t.rows, 0);
    console.log(`universo ${universeId} (${manifest.universe.name}) ${op === 'export' ? 'exportado' : 'importado e conferido'}: ${Object.keys(manifest.tables).length} tabelas, ${rows} linhas`);
  } catch (e) {
    console.error((e as Error).message);
    process.exitCode = 1;
  } finally {
    await db.end();
  }
}
