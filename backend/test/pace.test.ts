import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { inTx, type Db } from '../src/platform/db.ts';
import { AppError } from '../src/platform/errors.ts';
import { smallUniverse } from '../src/app/universe/generate.ts';
import { foundUniverse } from '../src/app/world/found.ts';
import { advanceDay } from '../src/app/world/clock.ts';
import { settings } from '../src/app/world/pace.ts';
import { Pacer, stepUniverse } from '../src/app/world/pacer.ts';
import { candidates, pickLineup } from '../src/app/world/lineup.ts';
import { goUntil } from '../src/modules/world/contract.ts';
import { registerWorld } from '../src/modules/permissions/contract.ts';
import { claimClub } from '../src/app/claims.ts';
import { getLineup, putLineup } from '../src/app/management.ts';
import { club, fixtures, match, universes } from '../src/app/reads.ts';
import * as v1 from '../src/api/v1.ts';
import { evaluate } from '../src/app/alerts.ts';
import { summary } from '../src/app/ops.ts';
import { completeMatch, concludeOverdue, LiveMatch, LiveMatches, verifyReplay } from '../src/modules/matches/contract.ts';
import { paceOf, pausePace, setPace, type PaceSettings } from '../src/modules/world/contract.ts';
import { freshDb, walkTo } from './support.ts';
import { fakeEngine, story, today } from './world-support.ts';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const until = async (ok: () => unknown, ms = 20_000) => { const t0 = performance.now(); while (!(await ok())) { assert.ok(performance.now() - t0 < ms, 'demorou demais'); await sleep(15); } };
const code = (c: string) => (e: unknown) => e instanceof AppError && e.code === c;
const one = async <T = string>(db: Db, sql: string, args: unknown[] = []): Promise<T> => Object.values((await db.query(sql, args)).rows[0]!)[0] as T;
const TINY = { ...smallUniverse, countries: 1, confederations: 1 };
const PACE: PaceSettings = { daySeconds: 1000, lineupSeconds: 100, kickoffSeconds: [101], speed: 8 };
const pace = (db: Db, u: string, s: Partial<PaceSettings> = {}) => inTx(db, (tx) => setPace(tx, u, { ...PACE, ...s }));
/** Põe o relógio real em tantos segundos do dia corrente. */
const at = (db: Db, u: string, seconds: number) => db.query(`UPDATE world.pace SET day_starts_at = clock_timestamp() - $2 * interval '1 s' WHERE universe_id = $1`, [u, seconds]);
/** Quanto falta, em segundos, para o começo do dia corrente. */
const startsIn = (db: Db, u: string) => one<number>(db, 'SELECT extract(epoch FROM day_starts_at - clock_timestamp())::float8 FROM world.pace WHERE universe_id = $1', [u]);

test('regra de atraso: um dia por vez, sem recuperar o tempo perdido e sem sair do horário', async (t) => {
  fakeEngine(t);
  const db = await freshDb(t), u = (await foundUniverse(db, TINY, 3)).universeId;
  assert.equal(await stepUniverse(db, u), 'idle', 'sem ritmo, nada anda');
  await pace(db, u);
  assert.equal(await stepUniverse(db, u), 'idle', 'ainda não é hora');
  await at(db, u, 100);
  assert.equal(await stepUniverse(db, u), 'opened');
  assert.equal(await stepUniverse(db, u), 'idle');
  // Quatro dias e meio parado: fecha o dia aberto, e só ele. O próximo começa na hora de sempre.
  await at(db, u, 4500);
  assert.equal(await stepUniverse(db, u), 'closed');
  assert.equal(await today(db, u), '2027-01-11');
  assert.ok(Math.abs(await startsIn(db, u) - 500) < 5, String(await startsIn(db, u)));
  assert.equal(await stepUniverse(db, u), 'idle');
  // Fechou no horário: o seguinte começa no fim deste, sem deriva.
  await at(db, u, 100); await stepUniverse(db, u); await at(db, u, 1003);
  assert.equal(await stepUniverse(db, u), 'closed');
  assert.ok(Math.abs(await startsIn(db, u) + 3) < 2);
  // Passou do primeiro horário sem abrir: espera o próximo, em vez de fechar as escalações numa hora que ninguém viu.
  await at(db, u, 700);
  assert.equal(await stepUniverse(db, u), 'skipped');
  assert.equal(await today(db, u), '2027-01-12');
  assert.ok(Math.abs(await startsIn(db, u) - 300) < 5);
  // Pausado, nada abre nem fecha.
  await at(db, u, 100);
  await inTx(db, (tx) => pausePace(tx, u, true));
  assert.equal(await stepUniverse(db, u), 'idle');
  assert.deepEqual([(await paceOf(db, [u])).get(u)!.nextCloseAt, (await paceOf(db, [u])).get(u)!.lineups.closeAt], [null, null]);
  await inTx(db, (tx) => pausePace(tx, u, false));
  assert.equal(await stepUniverse(db, u), 'opened');

  for (const bad of [{ kickoffSeconds: [50] }, { kickoffSeconds: [200, 150] }, { kickoffSeconds: [1000] }, { kickoffSeconds: [] }, { speed: 3 as 4 }]) await assert.rejects(pace(db, u, bad), /check constraint/);
  assert.deepEqual(settings({ dayMinutes: '30' }), { daySeconds: 1800, lineupSeconds: 540, kickoffSeconds: [600], speed: 8 });
  assert.throws(() => settings({ dayMinutes: '30', speed: '4' }), /depois do fim do dia/);
  const cli = (file: string, ...args: string[]) => spawnSync(process.execPath, [new URL(`../src/app/world/${file}`, import.meta.url).pathname, '--universe', u, ...args], { encoding: 'utf8', env: { ...process.env, WFE_DATABASE_URL: (db.options as { connectionString: string }).connectionString } });
  assert.match(cli('run.ts', '--days', '1').stderr, /tem ritmo: pause antes/);
  assert.match(cli('pace.ts', '--pause').stdout, /^pausado; um dia a cada/);
  assert.deepEqual((await db.query(`SELECT actor_user_id, target, detail FROM platform.audit WHERE action = 'world.pace'`)).rows, [{ actor_user_id: null, target: `universe:${u}`, detail: { paused: true } }]);
  assert.equal(cli('pace.ts', '--day-minutes', '10', '--pause').status, 1);
});

test('dois servidores e um universo com defeito: cada dia anda uma vez, e os outros universos seguem', async (t) => {
  fakeEngine(t);
  const db = await freshDb(t), good = (await foundUniverse(db, TINY, 3)).universeId, bad = (await foundUniverse(db, TINY, 4)).universeId;
  await pace(db, good, { daySeconds: 2, lineupSeconds: 0, kickoffSeconds: [1] });
  await pace(db, bad, { daySeconds: 1000, lineupSeconds: 0, kickoffSeconds: [900] });
  await db.query(`CREATE FUNCTION public.boom() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.universe_id = ${bad} AND NEW.opened_day IS NOT NULL THEN RAISE 'boom'; END IF; RETURN NEW; END $$;
    CREATE TRIGGER boom BEFORE UPDATE OF opened_day ON world.pace FOR EACH ROW EXECUTE FUNCTION public.boom()`);
  const errors: string[] = [], servers = [1, 2].map(() => new Pacer(db, { onError: (w) => errors.push(w) }));
  for (const s of servers) s.start(20);
  await until(async () => (await today(db, good)) >= '2027-01-11');
  await Promise.all(servers.map((s) => s.stop()));
  const days = Number((await today(db, good)).slice(8)) - 10;
  assert.equal(await one(db, `SELECT count(*)::int FROM platform.event WHERE type = 'world.day_advanced' AND universe_id = $1`, [good]), days);
  assert.equal(await today(db, bad), '2027-01-10');
  assert.ok(errors.length > 0 && errors.every((e) => e === `world universo ${bad}`), errors.join());
  assert.ok(errors.length <= 4, 'quem falha espera antes de tentar de novo');
  await db.query('UPDATE world.pace SET failures = 3 WHERE universe_id = $1', [bad]);
  assert.deepEqual(evaluate(await summary(db)).map((a) => [a.rule, a.subject]), [['world_failing', `universe:${bad}`]]);
  await db.query('DROP TRIGGER boom ON world.pace; UPDATE world.pace SET retry_at = NULL');
  await new Pacer(db).poll();
  await until(async () => (await one<number>(db, 'SELECT failures FROM world.pace WHERE universe_id = $1', [bad])) === 0);
  await at(db, bad, 1400);
  assert.deepEqual(evaluate(await summary(db)).map((a) => [a.rule, a.subject]), [['world_late', `universe:${bad}`]]);
});

/** Universo pequeno na véspera da primeira rodada, com duas pessoas em clubes que se enfrentam e partidas de dois minutos. */
async function eve(t: TestContext, seed = 5) {
  const db = await freshDb(t), u = (await foundUniverse(db, TINY, seed)).universeId;
  await inTx(db, async (tx) => { await tx.query('SET LOCAL session_replication_role = replica'); await tx.query('UPDATE competitions.rule_set SET half_seconds = 60'); });
  const day = await one(db, `SELECT min(world_day)::text FROM calendar.fixture WHERE universe_id = $1 AND category = 'men_first'`, [u]);
  await walkTo(db, u, day);
  const g = (await db.query<{ home: string; away: string; hc: string; ac: string }>(`SELECT f.home_team_id home, f.away_team_id away, h.club_id hc, a.club_id ac FROM calendar.fixture f JOIN clubs.team h ON h.id = f.home_team_id JOIN clubs.team a ON a.id = f.away_team_id
    WHERE f.universe_id = $1 AND f.world_day = $2 AND f.category = 'men_first' ORDER BY f.id LIMIT 1`, [u, day])).rows[0]!;
  const users: string[] = [];
  for (const [i, c] of [g.hc, g.ac].entries()) { users.push(await one(db, 'INSERT INTO identity.app_user (handle) VALUES ($1) RETURNING id', [`tecnico${i}`])); await claimClub(db, users[i]!, c); }
  return { db, u, day, clubs: [g.hc, g.ac] as const, teams: [g.home, g.away] as const, users };
}
type Eve = Awaited<ReturnType<typeof eve>>;
const booked = ({ db }: Eve) => one(db, 'SELECT match_id FROM matches.kickoff');
const status = ({ db }: Eve, m: string) => one(db, 'SELECT status FROM matches.match WHERE id = $1', [m]);
async function open(x: Eve, o = {}): Promise<string> {
  await at(x.db, x.u, 100);
  assert.equal(await stepUniverse(x.db, x.u, o), 'opened');
  return booked(x);
}
const order = (x: Eve, matchId: string, side: 0 | 1, a: number) => ({ matchId, userId: x.users[side]!, side, clientKey: randomUUID(), type: 1 + side, a });

test('sem ordens, a história com ritmo e partida ao vivo é igual à do mundo por comando', async (t) => {
  const [a, b] = await Promise.all([eve(t), eve(t)]);
  await pace(a.db, a.u);
  const live = new LiveMatches(a.db, { speed: 20, halfTimeSeconds: 0 });
  t.after(() => live.stop());
  live.start(20);
  const m = await open(a);
  assert.equal(await one(a.db, 'SELECT count(*)::int FROM matches.kickoff'), 1, 'só a principal do clube de gente; a base e a IA jogam na hora');
  assert.equal(await one(a.db, `SELECT count(*)::int FROM matches.match WHERE status = 'live'`), 1);
  await until(async () => (await status(a, m)) === 'completed');
  await at(a.db, a.u, 1000);
  assert.equal(await stepUniverse(a.db, a.u), 'closed');
  await advanceDay(b.db, b.u);
  assert.deepEqual(await story(a.db, a.u), await story(b.db, b.u));
});

test('duas pessoas jogam ao vivo uma partida do calendário, o servidor cai no meio, e o placar chega ao mundo', async (t) => {
  const x = await eve(t), { db, u, users, clubs, teams, day } = x;
  await pace(db, u);
  // O prazo e os horários estão na API antes de abrir.
  const before = (await getLineup(db, users[0]!, teams[0])).deadline!;
  assert.deepEqual([before.day, (await club(db, users[0]!, clubs[0])).pace!.lineups, (await universes(db)).universes[0]!.pace!.speed], [day, before, 8]);
  const xi = pickLineup((await candidates(db, [teams[0]], day)).get(teams[0])!, 7)!.map((c) => c.playerId);
  // Um titular de 16 anos: a estreia dele é notícia certa, seja qual for o placar.
  await inTx(db, async (tx) => { await tx.query('SET LOCAL session_replication_role = replica'); await tx.query(`UPDATE players.player SET birth_date = $2::date - interval '16 years 1 month' WHERE id = $1`, [xi[8], day]); });
  const choice = (version: number, line: number) => putLineup(db, users[0]!, teams[0], { version, starters: xi.slice(0, 11), bench: xi.slice(11), orders: { formation: null, line, width: null, intensity: null } });
  await choice(0, 77);
  const m = await open(x);
  // Depois do fechamento, a troca vale só para o dia seguinte, e a API diz isso.
  const after = (await choice(1, 11)).deadline!;
  assert.equal(after.day, new Date(Date.parse(day) + 86_400_000).toISOString().slice(0, 10));
  assert.equal(Date.parse(after.closeAt!) > Date.parse((await club(db, users[0]!, clubs[0])).pace!.nextCloseAt!), true);
  assert.equal(await one<number>(db, 'SELECT a FROM matches.command WHERE match_id = $1 AND side = 0 AND seq = 1', [m]), 77);
  const shown = (await fixtures(db, users[1]!, clubs[1], { from: day, to: day, teamId: teams[1], limit: 5 } as never)).fixtures[0]!.match!;
  assert.deepEqual([shown.id, shown.status, shown.kickoffAt], [m, 'live', (await match(db, users[1]!, m)).kickoffAt]);

  for (const [schema, body] of [[v1.Fixtures, await fixtures(db, users[1]!, clubs[1], { limit: 50 } as never)], [v1.Match, await match(db, users[1]!, m)], [v1.Universes, await universes(db)], [v1.Club, await club(db, users[0]!, clubs[0])], [v1.Lineup, await getLineup(db, users[0]!, teams[0])]] as const) schema.parse(body);

  // O primeiro servidor manda ordens do mandante, confirma algumas e morre.
  const w = spawn(process.execPath, [new URL('./live-worker.ts', import.meta.url).pathname, users[0]!], { env: { ...process.env, WFE_DATABASE_URL: (db.options as { connectionString: string }).connectionString }, stdio: ['ignore', 'pipe', 'inherit'] });
  t.after(() => w.kill('SIGKILL'));
  let out = '';
  w.stdout.setEncoding('utf8').on('data', (d: string) => { out += d; });
  await until(() => (out.match(/^ack/gm)?.length ?? 0) > 3);
  assert.ok(Date.now() >= Date.parse(shown.kickoffAt!), 'ninguém joga antes da hora');
  w.kill('SIGKILL');
  await once(w, 'close');
  assert.equal(await status(x, m), 'live');

  const live = new LiveMatches(db, { speed: 2, leaseMs: 1000, halfTimeSeconds: 0 });
  t.after(() => live.stop());
  live.start(20);
  await until(() => live.running.has(m));
  const running = live.running.get(m)!;
  assert.deepEqual([running.speed, running.mode, running.recoveries], [8, 'competitive', 1]);
  // Os dois lados ao mesmo tempo.
  await Promise.all([1, 2, 3].flatMap((i) => [live.submit(order(x, m, 0, 40 + i)), live.submit(order(x, m, 1, 60 + i))]));
  await assert.rejects(live.submit({ ...order(x, m, 0, 5), userId: users[1]! }), code('forbidden'));
  await at(db, u, 1000);
  assert.equal(await stepUniverse(db, u), 'waiting', 'o mundo espera a partida');
  assert.equal(await today(db, u), day);
  await until(async () => (await status(x, m)) === 'completed');
  assert.equal(await stepUniverse(db, u), 'closed');

  assert.equal((await verifyReplay(db, m)).ok, true);
  assert.deepEqual((await db.query(`SELECT side, count(*)::int > 2 "ok" FROM matches.match_event WHERE match_id = $1 AND type = 'command_applied' GROUP BY side ORDER BY side`, [m])).rows, [{ side: 0, ok: true }, { side: 1, ok: true }]);
  const [home, away] = [await one<number>(db, 'SELECT home_score FROM matches.match WHERE id = $1', [m]), await one<number>(db, 'SELECT away_score FROM matches.match WHERE id = $1', [m])];
  assert.deepEqual((await db.query(`SELECT r.home_score, r.away_score FROM competitions.result r JOIN calendar.fixture f ON (f.edition_id, f.round, f.slot, f.attempt) = (r.edition_id, r.round, r.slot, r.attempt) JOIN matches.match m ON m.fixture_id = f.id WHERE m.id = $1`, [m])).rows, [{ home_score: home, away_score: away }]);
  assert.ok(await one<number>(db, `SELECT count(*)::int FROM finance.transaction x JOIN finance.entry e ON e.transaction_id = x.id JOIN finance.account a ON a.id = e.account_id WHERE e.club_id = $1 AND x.world_day = $2 AND a.kind = 'revenue'`, [clubs[0], day]) > 0, 'bilheteria');
  assert.equal(await one(db, 'SELECT count(*)::int FROM matches.attendance WHERE match_id = $1', [m]), 1);
  assert.equal(await one(db, `SELECT count(*)::int FROM press.news WHERE match_id = $1 AND code = 'youth_debut' AND player_id = $2`, [m, xi[8]]), 1);
});

test('com dois horários, os jogos se dividem; outro servidor cuidando do universo é respeitado', async (t) => {
  const { db, u, day } = await eve(t);
  const third = await one(db, `SELECT t.club_id FROM calendar.fixture f JOIN clubs.team t ON t.id = f.home_team_id JOIN clubs.club c ON c.id = t.club_id WHERE f.world_day = $1 AND f.category = 'men_first' AND c.control = 'ai' ORDER BY f.id LIMIT 1`, [day]);
  await claimClub(db, await one(db, `INSERT INTO identity.app_user (handle) VALUES ('tecnico9') RETURNING id`), third);
  await pace(db, u, { kickoffSeconds: [130, 400], speed: 4 });
  await at(db, u, 100);
  const other = await db.connect();
  await other.query('SELECT pg_advisory_lock(hashtextextended($1, 0))', [`wfe.pace:${u}`]);
  assert.equal(await stepUniverse(db, u), 'busy');
  other.release(true); // a conexão morre, a trava some
  await until(async () => (await stepUniverse(db, u)) === 'opened');
  assert.deepEqual((await db.query(`SELECT round(extract(epoch FROM k.kickoff_at - p.day_starts_at))::int at, k.speed, extract(epoch FROM k.deadline_at - k.kickoff_at)::int took FROM matches.kickoff k, world.pace p ORDER BY 1`)).rows,
    [{ at: 130, speed: 4, took: 638 }, { at: 400, speed: 4, took: 638 }]); // 120 s de jogo e até 30 s de acréscimos a 4x, mais dez minutos de folga
  const live = new LiveMatches(db, { halfTimeSeconds: 0 });
  await live.poll();
  assert.equal(live.running.size, 0, 'ninguém começa antes da hora');
  await live.stop();
  assert.deepEqual(evaluate(await summary(db)), []);
});

test('atualizar o motor não trava partida aberta: ela termina no executável arquivado das regras dela', async (t) => {
  const x = await eve(t), { db, u } = x;
  await pace(db, u);
  const m = await open(x, { graceSeconds: 1 });
  const real = process.env['WFE_MATCH_RUNNER']!, dir = mkdtempSync(join(tmpdir(), 'wfe-eng-')), archive = join(dir, 'motores');
  t.after(() => { process.env['WFE_MATCH_RUNNER'] = real; delete process.env['WFE_ENGINE_ARCHIVE']; rmSync(dir, { recursive: true, force: true }); });
  process.env['WFE_ENGINE_ARCHIVE'] = archive;
  execFileSync(process.execPath, [fileURLToPath(new URL('../src/app/engine-archive.ts', import.meta.url))]);
  // A atualização: o motor instalado passa a declarar outras regras.
  const newer = join(dir, 'novo');
  writeFileSync(newer, `#!/bin/sh\n'${real}' | sed -u 's/"rulesVersion":[0-9]*/"rulesVersion":9999/'\n`, { mode: 0o755 });
  process.env['WFE_MATCH_RUNNER'] = newer;
  let held: LiveMatch | undefined;
  await until(async () => LiveMatch.open(db, m).then((l) => { held = l; return true; }, () => false), 5000);
  await held!.advanceTo(1000);
  await held!.stop(); // o servidor cai para ser atualizado
  await inTx(db, async (tx) => { await tx.query('SET LOCAL session_replication_role = replica'); await tx.query(`UPDATE matches.kickoff SET kickoff_at = kickoff_at - interval '1 hour', deadline_at = clock_timestamp()`); });
  process.env['WFE_ENGINE_ARCHIVE'] = join(dir, 'vazio');
  await assert.rejects(concludeOverdue(db, m), /engine rules 9999/, 'sem o motor guardado, a partida não fecha');
  process.env['WFE_ENGINE_ARCHIVE'] = archive;
  await concludeOverdue(db, m);
  assert.equal((await verifyReplay(db, m)).ok, true);
});

test('partida ao vivo abandonada ou presa não segura o mundo: no prazo, o motor a conclui com as ordens aceitas', async (t) => {
  const x = await eve(t), { db, u } = x;
  await pace(db, u);
  const m = await open(x, { graceSeconds: 1 }); // 1 s + 120 s de jogo a 8x: o prazo real seria de 16 s
  await assert.rejects(concludeOverdue(db, m), code('conflict'), 'antes do prazo, a partida é do servidor ao vivo');
  await assert.rejects(completeMatch(db, m), code('conflict'));
  let held: LiveMatch | undefined;
  await until(async () => LiveMatch.open(db, m).then((l) => { held = l; return true; }, () => false), 5000);
  await held!.advanceTo(1000);
  await held!.submit(order(x, m, 1, 88));
  await inTx(db, async (tx) => { await tx.query('SET LOCAL session_replication_role = replica'); await tx.query(`UPDATE matches.kickoff SET kickoff_at = kickoff_at - interval '1 hour', deadline_at = clock_timestamp()`); });
  await at(db, u, 1000);
  assert.equal(await stepUniverse(db, u), 'closed');
  assert.equal((await verifyReplay(db, m)).ok, true);
  assert.equal(await one(db, `SELECT count(*)::int FROM matches.match_event WHERE match_id = $1 AND type = 'command_applied' AND side = 1`, [m]), 1);
  await assert.rejects(held!.advanceTo(5000), /another owner/); // quem a segurava descobre que a perdeu
  await assert.rejects(held!.submit(order(x, m, 1, 5)), code('match_server_unavailable'));
  await held!.stop();
  await assert.rejects(db.query('UPDATE matches.kickoff SET speed = 1'), /append-only/);
});

test('servidor de verdade: anda sozinho com o mundo, substitui o processo que cai e para rápido', async (t) => {
  fakeEngine(t);
  const db = await freshDb(t), u = (await foundUniverse(db, TINY, 3)).universeId;
  await pace(db, u, { daySeconds: 2, lineupSeconds: 0, kickoffSeconds: [1] });
  const env = { ...process.env, WFE_DATABASE_URL: (db.options as { connectionString: string }).connectionString, WFE_OIDC_ISSUER: 'https://login.test', WFE_OIDC_AUDIENCE: 'wfe', WFE_OIDC_JWKS_URL: 'http://127.0.0.1:1/', PORT: '18675' };
  const p = spawn(process.execPath, [new URL('../src/app/main.ts', import.meta.url).pathname], { env, stdio: 'ignore' });
  t.after(() => p.kill('SIGKILL'));
  const children = () => { try { return execFileSync('ps', ['-o', 'pid=,args=', '--ppid', String(p.pid)], { encoding: 'utf8' }).split('\n').filter((l) => l.includes('worker.ts')).map((l) => Number(l.trim().split(' ')[0])); } catch { return []; } };
  await until(async () => (await today(db, u)) > '2027-01-10');
  const [first] = children();
  process.kill(first!, 'SIGKILL');
  const day = await today(db, u);
  await until(async () => (await today(db, u)) > day);
  assert.notEqual(children()[0], first);
  const [last] = children(), exit = once(p, 'exit');
  p.kill('SIGTERM');
  assert.deepEqual(await Promise.race([exit, sleep(9000)]), [0, null]);
  await until(() => { try { process.kill(last!, 0); return false; } catch { return true; } });
});

test('num mundo por comando, o solo apita em 3 s e o entre amigos dá 20 s para os outros chegarem', async (t) => {
  for (const [mode, most, least] of [['solo', 3, 0], ['shared', 20, 15]] as const) {
    const x = await eve(t);
    await inTx(x.db, async (tx) => {
      await setPace(tx, x.u, { ...settings({ dayMinutes: '30' }), byHand: true });
      await registerWorld(tx, { universeId: x.u, mode, hostUserId: x.users[0]!, maxMembers: mode === 'solo' ? 1 : 2 });
      await goUntil(tx, x.u, (await tx.query<{ d: string }>('SELECT ($1::date + 1)::text d', [x.day])).rows[0]!.d);
    });
    assert.equal(await stepUniverse(x.db, x.u), 'waiting'); // abriu o dia e espera a partida ao vivo
    const lead = await one<number>(x.db, 'SELECT extract(epoch FROM min(kickoff_at) - clock_timestamp())::float8 FROM matches.kickoff');
    assert.ok(Number(lead) <= most && Number(lead) > least, `${mode}: ${lead}`);
  }
});
