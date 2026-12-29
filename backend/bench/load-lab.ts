// Laboratório de carga da partida ao vivo, em tempo real, com PostgreSQL próprio e fsync ligado. Rode por scripts/load-lab.sh.
// Uso: node bench/load-lab.ts [--levels=1,10,100] [--seconds=12] [--workers=3] [--spectators=100:10] [--extra] [--out=arquivo.json]
// Mede o motor que existir em WFE_MATCH_RUNNER. O número só vale para esse motor e esta máquina.
import { fork, type ChildProcess } from 'node:child_process';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { cpus, totalmem } from 'node:os';
import type { TestContext } from 'node:test';
import { cluster } from '../test/cluster.ts';
import { seed } from '../test/support.ts';
import { connect, inTx, migrate, type Db } from '../src/platform/db.ts';

const opt = (k: string, d: string): string => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const levels = opt('levels', '1,10,100').split(',').filter(Boolean).map(Number), seconds = Number(opt('seconds', '12')), workers = Number(opt('workers', '3'));
const sleep = (ms: number) => new Promise((ok) => setTimeout(ok, ms));
const pct = (v: number[], p: number): number | null => (v.length ? Math.round([...v].sort((a, b) => a - b)[Math.min(v.length - 1, Math.floor(v.length * p))]! * 10) / 10 : null);
const cleanups: (() => unknown)[] = [];
const ctx = { after: (f: () => unknown) => { cleanups.unshift(f); } } as unknown as TestContext;

type Kind = 'engine' | 'node' | 'postgres' | 'lab' | 'viewers';
/** Por processo: CPU em segundos, com precisão de nanossegundos (o contador comum arredonda para 10 ms e perderia os motores), e memória proporcional. */
function usage(memory = false): Map<string, { kind: Kind; cpu: number; mb: number }> {
  const out = new Map<string, { kind: Kind; cpu: number; mb: number }>();
  for (const pid of readdirSync('/proc').filter((d) => /^\d+$/.test(d))) try {
    const stat = readFileSync(`/proc/${pid}/stat`, 'utf8'), name = stat.slice(stat.indexOf('(') + 1, stat.lastIndexOf(')'));
    const kind = Number(pid) === process.pid ? 'lab' : name.startsWith('wfe_match_runne') ? 'engine' : name === 'postgres' ? 'postgres' : children.some((c) => c.pid === Number(pid)) ? 'node' : viewers.some((c) => c.pid === Number(pid)) ? 'viewers' : null;
    if (!kind) continue;
    let cpu = 0;
    for (const t of readdirSync(`/proc/${pid}/task`)) cpu += Number(readFileSync(`/proc/${pid}/task/${t}/schedstat`, 'utf8').split(' ')[0]) / 1e9;
    out.set(pid, { kind, cpu, mb: memory ? Number(/^Pss:\s+(\d+)/m.exec(readFileSync(`/proc/${pid}/smaps_rollup`, 'utf8'))?.[1] ?? 0) / 1024 : 0 });
  } catch { /* o processo acabou no meio da leitura */ }
  return out;
}
let children: ChildProcess[] = [], viewers: ChildProcess[] = [];
const spawnWorker = (cfg: object): ChildProcess => { const c = fork(new URL('./load-worker.ts', import.meta.url), [JSON.stringify(cfg)], { stdio: ['ignore', 'ignore', 'inherit', 'ipc'] }); children.push(c); return c; };
interface Stats { running: number; resumed: number; lags: number[]; orders: number[]; refused: number; failures: string[]; failed: number; loopP99: number }
const ask = (c: ChildProcess): Promise<Stats> => new Promise((ok) => { c.once('message', (m) => ok(m as Stats)); c.send('stats'); });
const askAll = () => Promise.all(children.map(ask));
async function stopAll(): Promise<void> {
  for (const v of viewers.splice(0)) v.kill('SIGKILL');
  const gone = children.map((c) => new Promise((ok) => { if (c.exitCode !== null || c.signalCode) ok(0); else c.once('exit', ok); }));
  for (const c of children) c.kill('SIGKILL');
  await Promise.all(gone); children = []; await sleep(300); // os motores percebem o fim da entrada e saem
}

/** Banco novo com `n` partidas prontas para começar. */
async function prepare(root: Db, url: string, n: number, halfSeconds: number): Promise<{ db: Db; url: string; user: string }> {
  const name = `lab_${Date.now()}`;
  await root.query(`CREATE DATABASE ${name}`);
  const u = new URL(url); u.pathname = `/${name}`;
  const db = connect(u.href);
  await migrate(db);
  const s = await seed(db, 'men_first', { half: halfSeconds, l: 105, w: 68 });
  await inTx(db, async (tx) => {
    await tx.query(`INSERT INTO calendar.fixture (universe_id, home_team_id, away_team_id, world_day) SELECT $1, $2, $3, date '2027-01-09' + g FROM generate_series(2, $4::int) g`, [s.universe, s.teams[0], s.teams[1], n]);
    await tx.query(`INSERT INTO matches.match (fixture_id, engine_rules_version, seed, half_seconds, max_substitutions, pitch_length_m, pitch_width_m, surface)
      SELECT f.id, engine_rules_version, f.id, half_seconds, max_substitutions, pitch_length_m, pitch_width_m, surface FROM calendar.fixture f, matches.match m WHERE m.id = $1 AND f.id <> m.fixture_id`, [s.match]);
    await tx.query('INSERT INTO matches.lineup SELECT m.id, side, roster_index, player_id, max_speed, accel, stamina FROM matches.match m, matches.lineup l WHERE l.match_id = $1 AND m.id <> $1', [s.match]);
    await tx.query('INSERT INTO matches.live (match_id) SELECT id FROM matches.match');
  });
  await db.query('ANALYZE');
  return { db, url: u.href, user: s.users[0]! };
}
const dbCounters = async (db: Db) => {
  // O PostgreSQL guarda as contagens de uma conexão parada por até 10 s; sem isto a preparação entraria na medida.
  await db.query('SELECT pg_stat_force_next_flush()');
  return (await db.query<{ commits: number; wal: number }>(`SELECT xact_commit::float8 commits, (pg_current_wal_lsn() - '0/0')::float8 wal FROM pg_stat_database WHERE datname = current_database()`)).rows[0]!;
};

async function level(root: Db, url: string, n: number, o: { orderEveryMs: number; attendEveryMs: number }) {
  const p = await prepare(root, url, n, 2700), w = Math.min(workers, n);
  const t0 = performance.now();
  for (let i = 0; i < w; i++) spawnWorker({ url: p.url, capacity: Math.ceil(n / w), user: p.user, ...o });
  for (;;) { await sleep(200); const r = await askAll(); if (r.reduce((k, x) => k + x.running, 0) >= n) break; if (performance.now() - t0 > 90_000) break; }
  const openSeconds = (performance.now() - t0) / 1000;
  await sleep(2000); // assenta
  await dbCounters(p.db);
  for (const c of children) c.send('reset');
  const [u0, d0, m0] = [usage(), await dbCounters(p.db), performance.now()];
  await sleep(seconds * 1000);
  const [r, u1, d1] = [await askAll(), usage(true), await dbCounters(p.db)], secs = (performance.now() - m0) / 1000;
  const lags = r.flatMap((x) => x.lags), orders = r.flatMap((x) => x.orders), of = (k: Kind) => [...u1].filter(([, x]) => x.kind === k);
  const cores = (k: Kind) => Math.round(of(k).reduce((sum, [pid, x]) => sum + x.cpu - (u0.get(pid)?.cpu ?? 0), 0) / secs * 1000) / 1000;
  const mb = (k: Kind) => Math.round(of(k).reduce((sum, [, x]) => sum + x.mb, 0));
  const running = r.reduce((k, x) => k + x.running, 0), all = cores('engine') + cores('node') + cores('postgres');
  const result = {
    matches: n, running, failed: r.reduce((k, x) => k + x.failed, 0), refusedCalls: r.reduce((k, x) => k + x.refused, 0), errors: [...new Set(r.flatMap((x) => x.failures))].slice(0, 5),
    openSeconds: Math.round(openSeconds * 10) / 10,
    lagMs: { p50: pct(lags, 0.5), p95: pct(lags, 0.95), p99: pct(lags, 0.99), max: pct(lags, 1) },
    orderMs: { count: orders.length, p50: pct(orders, 0.5), p95: pct(orders, 0.95), p99: pct(orders, 0.99) },
    cpuCores: { engine: cores('engine'), node: cores('node'), postgres: cores('postgres'), total: Math.round(all * 100) / 100 }, matchesPerCore: Math.round(running / all),
    memoryMb: { engine: mb('engine'), node: mb('node'), postgres: mb('postgres') }, nodeLoopP99Ms: Math.round(Math.max(...r.map((x) => x.loopP99))),
    database: { commitsPerSecond: Math.round((d1.commits - d0.commits) / secs), walKbPerSecond: Math.round((d1.wal - d0.wal) / secs / 1024) },
  };
  await stopAll(); await p.db.end();
  return result;
}

/** Partidas transmitidas por HTTP. Quem assiste roda nesta mesma máquina e disputa processador: na prática sobra mais para o servidor. */
async function spectators(root: Db, url: string, n: number, each: number) {
  const p = await prepare(root, url, n, 2700), w = Math.min(workers, n);
  await p.db.query(`INSERT INTO identity.external_identity (issuer, subject, user_id) VALUES ('lab', 'lab', $1)`, [p.user]);
  const ports = await Promise.all(Array.from({ length: w }, () => new Promise<number>((ok) => spawnWorker({ url: p.url, capacity: Math.ceil(n / w), user: p.user, orderEveryMs: 5000, attendEveryMs: 5000, serve: true }).once('message', (m) => ok((m as { port: number }).port)))));
  while ((await askAll()).reduce((k, x) => k + x.running, 0) < n) await sleep(200);
  const token = ((await (await fetch(`http://127.0.0.1:${ports[0]}/v1/sessions`, { method: 'POST', body: JSON.stringify({ loginToken: String(Date.now()), device: 'lab' }) })).json()) as { token: string }).token;
  const own = await Promise.all(children.map((c) => new Promise<string[]>((ok) => { c.once('message', (m) => ok(m as string[])); c.send('matches'); })));
  const targets = own.flatMap((ids, i) => ids.flatMap((id) => Array.from({ length: each }, () => ({ port: ports[i]!, id }))));
  viewers.push(fork(new URL('./load-viewers.ts', import.meta.url), [token], { stdio: ['ignore', 'ignore', 'inherit', 'ipc'] }));
  const view = viewers[0]!, say = <T>(m: unknown): Promise<T> => new Promise((ok) => { view.once('message', (x) => ok(x as T)); view.send(m as object); });
  await say({ targets });
  await sleep(2000);
  for (const c of children) c.send('reset');
  await say('reset');
  const [u0, m0] = [usage(), performance.now()];
  await sleep(seconds * 1000);
  const [r, v, u1] = [await askAll(), await say<{ open: number; bytes: number; messages: number; late: number[]; gaps: number }>('stats'), usage(true)], secs = (performance.now() - m0) / 1000;
  const lags = r.flatMap((x) => x.lags), orders = r.flatMap((x) => x.orders);
  const cores = (k: Kind) => Math.round([...u1].filter(([, x]) => x.kind === k).reduce((sum, [pid, x]) => sum + x.cpu - (u0.get(pid)?.cpu ?? 0), 0) / secs * 1000) / 1000;
  const out = {
    matches: n, viewers: targets.length, open: v.open, framesMissing: v.gaps, messagesPerSecond: Math.round(v.messages / secs), megabitsPerSecond: Math.round(v.bytes * 8 / secs / 1e5) / 10,
    kbPerSecondEach: Math.round(v.bytes / secs / targets.length / 102.4) / 10, lateMs: { p50: pct(v.late, 0.5), p95: pct(v.late, 0.95), p99: pct(v.late, 0.99) },
    lagMs: { p50: pct(lags, 0.5), p99: pct(lags, 0.99) }, orderMs: { p50: pct(orders, 0.5), p99: pct(orders, 0.99) }, failed: r.reduce((k, x) => k + x.failed, 0),
    cpuCores: { engine: cores('engine'), node: cores('node'), postgres: cores('postgres'), viewers: cores('viewers') }, nodeMb: Math.round([...u1.values()].filter((x) => x.kind === 'node').reduce((sum, x) => sum + x.mb, 0)),
  };
  await stopAll(); await p.db.end();
  return out;
}

/** Todas as partidas de uma rodada terminam juntas: quanto demora até todas terem resultado oficial. */
async function round(root: Db, url: string, n: number, half: number) {
  const p = await prepare(root, url, n, half);
  for (let i = 0; i < workers; i++) spawnWorker({ url: p.url, capacity: Math.ceil(n / workers), user: p.user, orderEveryMs: 0, attendEveryMs: 0 });
  const left = async () => (await p.db.query<{ n: number }>(`SELECT count(*)::int n FROM matches.match WHERE status = 'live'`)).rows[0]!.n;
  const t0 = performance.now();
  while (await left() && performance.now() - t0 < 120_000) await sleep(100);
  // Do último lance da última partida até o resultado gravado, partida a partida.
  const { rows } = await p.db.query<{ s: number }>(`SELECT extract(epoch FROM m.completed_at - (SELECT min(completed_at) FROM matches.match))::float8 s FROM matches.match m WHERE status = 'completed'`);
  const out = { matches: n, completed: rows.length, matchSeconds: half * 2, wallSeconds: Math.round((performance.now() - t0) / 100) / 10, spreadSeconds: Math.round(Math.max(...rows.map((r) => r.s)) * 10) / 10 };
  await stopAll(); await p.db.end();
  return out;
}

/** SIGKILL em um servidor: quanto tempo até os outros assumirem todas as partidas dele. */
async function crash(root: Db, url: string, n: number) {
  const p = await prepare(root, url, n, 2700);
  for (let i = 0; i < workers; i++) spawnWorker({ url: p.url, capacity: n, user: p.user, orderEveryMs: 5000, attendEveryMs: 0 });
  while ((await askAll()).reduce((k, x) => k + x.running, 0) < n) await sleep(200);
  await sleep(4000);
  const counts = (await askAll()).map((x) => x.running), victim = counts.indexOf(Math.max(...counts));
  const [dead] = children.splice(victim, 1), t0 = performance.now();
  dead!.kill('SIGKILL');
  let resumed = 0;
  const base = (await askAll()).reduce((k, x) => k + x.resumed, 0);
  while (performance.now() - t0 < 60_000) { resumed = (await askAll()).reduce((k, x) => k + x.resumed, 0) - base; if (resumed >= counts[victim]!) break; await sleep(100); }
  const out = { matches: n, orphaned: counts[victim], resumed, secondsUntilAll: Math.round((performance.now() - t0) / 100) / 10, leaseSeconds: 5 };
  await stopAll(); await p.db.end();
  return out;
}

const c = await cluster(ctx);
const root = connect(c.url);
try {
  const report: Record<string, unknown> = { at: new Date().toISOString(), machine: { cpu: cpus()[0]!.model, cores: cpus().length, memoryGb: Math.round(totalmem() / 2 ** 30) }, seconds, workers, scenarios: {} };
  const sc = report['scenarios'] as Record<string, unknown[]>;
  const show = (name: string, r: unknown) => { (sc[name] ??= []).push(r); console.log(name, JSON.stringify(r)); };
  for (const n of levels) {
    show('orders_and_presence', await level(root, c.url, n, { orderEveryMs: 5000, attendEveryMs: 5000 }));
  }
  // --spectators=partidas:quem assiste cada uma,...
  for (const s of opt('spectators', '').split(',').filter(Boolean)) { const [n, each] = s.split(':').map(Number); show('spectators', await spectators(root, c.url, n!, each!)); }
  const mid = Math.min(100, Math.max(1, ...levels));
  if (process.argv.includes('--extra')) {
    show('no_orders', await level(root, c.url, mid, { orderEveryMs: 0, attendEveryMs: 0 }));
    show('round_ends_together', await round(root, c.url, mid, 5));
    show('server_killed', await crash(root, c.url, mid));
  }
  const out = opt('out', '');
  if (out) writeFileSync(out, JSON.stringify(report, null, 2) + '\n');
} finally {
  await stopAll(); await root.end();
  for (const f of cleanups) await f();
}
