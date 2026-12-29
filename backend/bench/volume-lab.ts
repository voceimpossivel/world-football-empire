// Laboratório de volume: exporta, importa, copia e restaura um universo do tamanho de muitas temporadas.
// Uso: node bench/volume-lab.ts [--seasons=1,5,10] [--clubs=100] [--no-backup] [--out=arquivo.json]
// As linhas são inventadas e só servem para dar tamanho: não são temporadas simuladas e nada dizem sobre equilíbrio ou futebol.
import { fork } from 'node:child_process';
import { mkdtempSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { cpus, tmpdir, totalmem } from 'node:os';
import { join } from 'node:path';
import type { TestContext } from 'node:test';
import { cluster, pgBin } from '../test/cluster.ts';
import { backup, restore } from '../src/app/backup.ts';
import { checkIntegrity } from '../src/app/integrity.ts';
import { exportUniverse, importUniverse } from '../src/app/universe-transfer.ts';
import { connect, inTx, migrate, type Db } from '../src/platform/db.ts';

const opt = (k: string, d: string): string => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;

// Cada operação roda em processo próprio, para a memória medida ser só dela.
if (process.send) {
  const [op, url, dir, universe] = process.argv.slice(2) as [string, string, string, string];
  const db = connect(url), t0 = performance.now();
  if (op === 'export') await exportUniverse(db, universe, dir);
  if (op === 'import') await importUniverse(db, dir);
  if (op === 'backup') await backup(url, dir);
  if (op === 'restore') await restore(dir, url);
  if (op === 'integrity') { const bad = (await checkIntegrity(db, 0)).filter((c) => c.problems.length); if (bad.length) throw new Error(JSON.stringify(bad)); }
  await db.end();
  process.send({ seconds: Math.round((performance.now() - t0) / 100) / 10, nodeMb: Math.round(process.resourceUsage().maxRSS / 1024) });
  process.disconnect();
} else await main();

function run(op: string, ...args: string[]): Promise<{ seconds: number; nodeMb: number }> {
  return new Promise((ok, no) => {
    const c = fork(new URL(import.meta.url), [op, ...args], { stdio: ['ignore', 'ignore', 'inherit', 'ipc'] });
    let r: { seconds: number; nodeMb: number } | undefined;
    c.on('message', (m) => { r = m as typeof r; });
    c.on('exit', (code) => (code === 0 && r ? ok(r) : no(new Error(`${op} falhou (${code})`))));
  });
}
function folderMb(dir: string): number { return Math.round(readdirSync(dir).reduce((n, f) => n + statSync(join(dir, f)).size, 0) / 2 ** 20); }

/** 5 divisões por 100 clubes, ida e volta, 18 relacionados por lado e cerca de 100 lances por partida, como o motor de futebol produz. */
async function fill(db: Db, clubs: number, seasons: number): Promise<string> {
  return inTx(db, async (tx) => {
    await tx.query(`SET LOCAL session_replication_role = replica`); // sem gatilhos nem chaves: quem os exercita é a importação
    const q = (sql: string, args: unknown[] = []) => tx.query<{ id: string }>(sql, args);
    const u = (await q(`INSERT INTO world.universe (name, kind, current_day) VALUES ('Volume','custom',$1) RETURNING id`, [`${2026 + seasons}-12-31`])).rows[0]!.id;
    await q(`INSERT INTO world.universe_version (universe_id, version) VALUES ($1, 1) ON CONFLICT DO NOTHING`, [u]);
    const c = (await q(`INSERT INTO world.country (universe_id, code, name) VALUES ($1,'VOL','Volume') RETURNING id`, [u])).rows[0]!.id;
    await q(`INSERT INTO identity.app_user (handle) SELECT 'volume' || g FROM generate_series(1, 50) g`);
    await q(`INSERT INTO clubs.club (universe_id, country_id, name, short_name, control, content_origin) SELECT $1, $2, 'Clube ' || g, 'C' || g % 100, 'ai', 'procedural' FROM generate_series(1, $3::int) g`, [u, c, clubs]);
    await q(`INSERT INTO clubs.team (universe_id, club_id, category) SELECT $1, id, 'men_first' FROM clubs.club ORDER BY id`, [u]);
    await q(`INSERT INTO finance.account (club_id, code, kind) SELECT id, x.c, x.k FROM clubs.club, (VALUES ('cash','asset'),('tickets','revenue'),('wages','expense')) x(c, k)`);
    // Três atletas novos por clube e ano, oito anos de carreira: elenco de 24. Os nomes guardam clube e ano de chegada.
    await q(`INSERT INTO players.player (universe_id, country_id, full_name, birth_date, gender, preferred_foot, height_cm)
      SELECT $1, $2, 'Atleta ' || c || ' ' || y || ' ' || k, make_date(y - 19, 1 + k, 1), 'men', 'right', 180 FROM generate_series(1, $3::int) c, generate_series(2020, 2026 + $4::int) y, generate_series(1, 3) k`, [u, c, clubs, seasons]);
    await q(`CREATE TEMP TABLE p ON COMMIT DROP AS SELECT id, split_part(full_name, ' ', 2)::int c, split_part(full_name, ' ', 3)::int y, split_part(full_name, ' ', 4)::int k FROM players.player`);
    await q(`INSERT INTO contracts.contract (universe_id, club_id, player_id, period, wage_cents_month) SELECT $1, c.id, p.id, daterange(make_date(y, 1, 1), make_date(y + 8, 1, 1)), 500000 FROM p JOIN clubs.club c ON c.name = 'Clube ' || p.c`, [u]);
    await q(`INSERT INTO players.attribute_history SELECT id, make_date(y + a, 1 + 3 * t, 1), 50,50,50,50,50,50,50,50,50,50,50 FROM p, generate_series(0, 7) a, generate_series(0, 3) t WHERE y + a BETWEEN 2027 AND 2026 + $1::int`, [seasons]);
    await q(`INSERT INTO finance.transaction (club_id, world_day, description, idempotency_key) SELECT c.id, make_date(s, 1, 1) + d * 6, 'Movimento', s || ':' || d FROM clubs.club c, generate_series(2027, 2026 + $1::int) s, generate_series(0, 59) d`, [seasons]);
    await q(`INSERT INTO finance.entry (club_id, transaction_id, account_id, amount_cents) SELECT t.club_id, t.id, a.id, CASE a.code WHEN 'cash' THEN 10000 ELSE -10000 END FROM finance.transaction t JOIN finance.account a ON a.club_id = t.club_id AND a.code IN ('cash', 'tickets')`);
    const r = (await q(`INSERT INTO competitions.rule_set (name, version, half_seconds, max_substitutions, pitch_length_m, pitch_width_m) VALUES ('volume',1,2700,5,105,68) RETURNING id`)).rows[0]!.id;
    await q(`INSERT INTO competitions.competition (universe_id, name, category) SELECT $1, 'Divisão ' || g, 'men_first' FROM generate_series(0, $2::int / 20 - 1) g`, [u, clubs]);
    await q(`INSERT INTO competitions.edition (universe_id, competition_id, category, season, rule_set_id) SELECT $1, id, 'men_first', s::text, $2 FROM competitions.competition, generate_series(2027, 2026 + $3::int) s`, [u, r, seasons]);
    await q(`INSERT INTO calendar.fixture (universe_id, edition_id, category, home_team_id, away_team_id, world_day)
      WITH t AS (SELECT t.id, (row_number() OVER (ORDER BY t.id) - 1) n FROM clubs.team t)
      SELECT $1, e.id, 'men_first', h.id, a.id, make_date(e.season::int, 2, 1) + (h.n * 7 + a.n * 13)::int % 300 FROM competitions.edition e JOIN competitions.competition c ON c.id = e.competition_id
      JOIN t h ON h.n / 20 = split_part(c.name, ' ', 2)::int JOIN t a ON a.n / 20 = h.n / 20 AND a.n <> h.n`, [u]);
    await q(`INSERT INTO matches.match (fixture_id, status, engine_rules_version, seed, half_seconds, max_substitutions, pitch_length_m, pitch_width_m, surface, final_hash, final_tick, completed_at, state_format, engine_version, engine_build)
      SELECT id, 'completed', 1, id, 2700, 5, 105, 68, 'dry_grass', md5(id::text), 270000, now(), 1, 'volume', 'volume' FROM calendar.fixture ORDER BY id`);
    await q(`CREATE TEMP TABLE squad ON COMMIT DROP AS SELECT t.id team, s, p.id, row_number() OVER (PARTITION BY t.id, s ORDER BY p.id) - 1 i
      FROM p JOIN clubs.club c ON c.name = 'Clube ' || p.c JOIN clubs.team t ON t.club_id = c.id JOIN generate_series(2027, 2026 + $1::int) s ON s - p.y BETWEEN 0 AND 7`, [seasons]);
    await q('ANALYZE squad');
    await q(`INSERT INTO matches.lineup SELECT m.id, side, q.i, q.id, 8, 4, 0.7 FROM matches.match m JOIN calendar.fixture f ON f.id = m.fixture_id CROSS JOIN (VALUES (0), (1)) x(side)
      JOIN squad q ON q.team = CASE side WHEN 0 THEN f.home_team_id ELSE f.away_team_id END AND q.s = extract(year FROM f.world_day) AND q.i < 18`);
    await q(`INSERT INTO matches.command (match_id, side, seq, user_id, client_key, received_tick, type, a) SELECT m.id, 0, n, (SELECT min(id) FROM identity.app_user) + m.id % 50, gen_random_uuid(), n * 40000, 1, n * 10 FROM matches.match m, generate_series(1, 5) n`);
    await q(`INSERT INTO matches.match_event SELECT m.id, n, n * 2600, 'shot', n % 2, NULL, 'volume' FROM matches.match m, generate_series(0, 99) n`);
    await q(`INSERT INTO matches.state_track SELECT m.id, 500, decode(repeat(md5(m.id::text), 270), 'hex') FROM matches.match m`);
    await q(`INSERT INTO platform.event (type, version, source, universe_id, data, dedupe_key) SELECT 'matches.match_completed', 1, 'matches', $1, jsonb_build_object('matchId', id::text, 'hash', final_hash), 'match-completed:' || id FROM matches.match`, [u]);
    return u;
  });
}

async function main(): Promise<void> {
  const seasons = opt('seasons', '1,5,10').split(',').map(Number), clubs = Number(opt('clubs', '100')), copies = !process.argv.includes('--no-backup');
  process.env['WFE_PG_BIN'] ??= pgBin;
  const cleanups: (() => unknown)[] = [];
  const c = await cluster({ after: (f: () => unknown) => { cleanups.unshift(f); } } as unknown as TestContext);
  const root = connect(c.url), levels: object[] = [];
  const fresh = async (name: string): Promise<string> => { await root.query(`CREATE DATABASE ${name}`); const u = new URL(c.url); u.pathname = `/${name}`; return u.href; };
  try {
    for (const n of seasons) {
      const dir = mkdtempSync(join(tmpdir(), 'wfe-vol-')), from = await fresh(`v${n}`), to = await fresh(`v${n}_dest`), empty = await fresh(`v${n}_empty`);
      const a = connect(from), b = connect(to);
      await migrate(a); await migrate(b);
      const universe = await fill(a, clubs, n);
      await a.query('VACUUM ANALYZE');
      const count = async (t: string) => Number((await a.query(`SELECT count(*) n FROM ${t}`)).rows[0].n);
      const level = {
        seasons: n, clubs, matches: await count('matches.match'), players: await count('players.player'), lineups: await count('matches.lineup'), events: await count('matches.match_event'),
        databaseMb: Math.round(Number((await a.query('SELECT pg_database_size(current_database()) n')).rows[0].n) / 2 ** 20),
        integrity: await run('integrity', from, '-', universe),
        export: await run('export', from, join(dir, 'u'), universe), exportMb: folderMb(join(dir, 'u')),
        import: await run('import', to, join(dir, 'u'), universe),
        ...(copies ? { backup: await run('backup', from, join(dir, 'c'), universe), backupMb: folderMb(join(dir, 'c')), restore: await run('restore', empty, join(dir, 'c'), universe) } : {}),
      };
      levels.push(level);
      console.log(JSON.stringify(level));
      await a.end(); await b.end();
      for (const d of [`v${n}`, `v${n}_dest`, `v${n}_empty`]) await root.query(`DROP DATABASE ${d} WITH (FORCE)`);
      rmSync(dir, { recursive: true, force: true });
    }
  } finally { await root.end(); for (const f of cleanups) await f(); }
  const out = opt('out', '');
  if (out) writeFileSync(out, JSON.stringify({ warning: 'Linhas inventadas, só para dar tamanho. Não são temporadas simuladas. Vale para esta máquina.', at: new Date().toISOString(),
    machine: { cpu: cpus()[0]!.model, cores: cpus().length, memoryGb: Math.round(totalmem() / 2 ** 30) }, levels }, null, 2) + '\n');
}
