import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import net, { type AddressInfo } from 'node:net';
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { connect, inTx, LIVE_LIMITS, type Db } from '../src/platform/db.ts';
import { AppError } from '../src/platform/errors.ts';
import { publish } from '../src/platform/events.ts';
import { runConsumers } from '../src/app/consumers.ts';
import { evaluate } from '../src/app/alerts.ts';
import { summary } from '../src/app/ops.ts';
import { deleteAccount, login, purgeSessions } from '../src/modules/identity/contract.ts';
import { RateLimiter } from '../src/platform/rate-limit.ts';
import { completeMatch, kickOff, LiveMatch, LiveMatches, rollback, submitCommand } from '../src/modules/matches/contract.ts';
import { start } from './api-support.ts';
import { freshDb, seed } from './support.ts';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const code = (c: string) => (e: unknown) => e instanceof AppError && e.code === c;
const urlOf = (db: Db) => (db.options as { connectionString: string }).connectionString;
type Seed = Awaited<ReturnType<typeof seed>>;
const order = (s: Seed, a = 50) => ({ matchId: s.match, userId: s.users[0]!, side: 0 as const, clientKey: randomUUID(), type: 1, a });
/** Outra partida entre os mesmos clubes. */
async function another(db: Db, s: Seed): Promise<string> {
  const f = (await db.query(`INSERT INTO calendar.fixture (universe_id, home_team_id, away_team_id, world_day) SELECT $1,$2,$3, max(world_day) + 1 FROM calendar.fixture RETURNING id`, [s.universe, s.teams[0], s.teams[1]])).rows[0].id;
  const m = (await db.query(`INSERT INTO matches.match (fixture_id, engine_rules_version, seed, half_seconds, max_substitutions, pitch_length_m, pitch_width_m, surface) SELECT $1, engine_rules_version, 7, half_seconds, 5, 105, 68, surface FROM matches.match WHERE id = $2 RETURNING id`, [f, s.match])).rows[0].id;
  await db.query('INSERT INTO matches.lineup SELECT $1, side, roster_index, player_id, max_speed, accel, stamina FROM matches.lineup WHERE match_id = $2', [m, s.match]);
  return m;
}
const until = async (ok: () => unknown, ms = 20_000) => { const t0 = performance.now(); while (!(await ok())) { assert.ok(performance.now() - t0 < ms, 'demorou demais'); await sleep(20); } };

test('conexão com o banco que morre em silêncio não congela a partida', async (t) => {
  const real = await freshDb(t), s = await seed(real);
  await kickOff(real, s.match);
  const u = new URL(urlOf(real)), port = Number(u.port), pairs: { dead: boolean; a: net.Socket; b: net.Socket }[] = [];
  const proxy = net.createServer((a) => {
    const b = net.connect(port, '127.0.0.1'), p = { dead: false, a, b };
    pairs.push(p);
    a.on('data', (d) => p.dead || b.write(d)).on('error', () => {}).on('close', () => p.dead || b.destroy());
    b.on('data', (d) => p.dead || a.write(d)).on('error', () => {}).on('close', () => p.dead || a.destroy());
  });
  await new Promise<void>((ok) => proxy.listen(0, '127.0.0.1', ok));
  u.port = String((proxy.address() as AddressInfo).port);
  const db = connect(u.href, LIVE_LIMITS), live = new LiveMatches(db, { leaseMs: 5000 });
  t.after(() => { for (const p of pairs) { p.a.destroy(); p.b.destroy(); } proxy.close(); });
  live.start(200);
  await until(() => [...live.running.values()][0]?.last?.tick);
  await Promise.all(Array.from({ length: 10 }, () => db.query('SELECT pg_sleep(0.05)'))); // todas as conexões abertas
  const at = [...live.running.values()][0]!.head;
  for (const p of pairs) p.dead = true;          // nada chega, nada avisa
  await until(() => ([...live.running.values()][0]?.head ?? 0) > at + 150);
  await live.stop();
  await db.end();
});

test('partida quebrada não toma a vaga das outras, e a espera recomeça depois de um tempo sem falhas', async (t) => {
  const db = await freshDb(t), s = await seed(db);
  await kickOff(db, s.match);
  const rules = (await db.query('SELECT engine_rules_version v FROM matches.match')).rows[0].v; // as do motor em teste
  await inTx(db, async (tx) => { await tx.query('SET LOCAL session_replication_role = replica'); await tx.query('UPDATE matches.match SET engine_rules_version = 99'); });
  const good = await another(db, s);
  await inTx(db, async (tx) => { await tx.query('SET LOCAL session_replication_role = replica'); await tx.query(`UPDATE matches.match SET engine_rules_version = ${rules} WHERE id = ${good}`); });
  await kickOff(db, good);
  const live = new LiveMatches(db, { capacity: 1, healthyMs: 300 });
  t.after(() => live.stop().catch(() => {}));
  live.start(30);
  await until(() => live.running.has(good));

  // Motor morto três vezes, com um trecho saudável entre elas: a contagem, que define a espera, volta sempre à primeira. O relógio só prova que houve espera: máquina lenta demora mais.
  const engines = () => execFileSync('ps', ['-o', 'pid=,comm=', '--ppid', String(process.pid)], { encoding: 'utf8' }).split('\n').filter((l) => /wfe_match/.test(l)).map((l) => Number(l.trim().split(' ')[0]));
  for (let i = 0; i < 3; i++) {
    await until(() => live.running.has(good) && live.streak(good) === 0);
    const t0 = performance.now();
    for (const pid of engines()) process.kill(pid, 'SIGKILL');
    await until(() => !live.running.has(good));
    assert.equal(live.streak(good), 1, `queda ${i}`);
    await until(() => live.running.has(good));
    assert.ok(performance.now() - t0 > 800, `espera ${i}: ${performance.now() - t0} ms`);
  }
  await live.stop();
});

test('partida sem escalação completa nem começa', async (t) => {
  const db = await freshDb(t), s = await seed(db);
  await inTx(db, async (tx) => { await tx.query('SET LOCAL session_replication_role = replica'); await tx.query('DELETE FROM matches.lineup WHERE side = 1 AND roster_index = 4'); });
  await assert.rejects(kickOff(db, s.match), /lineup is not complete/);
});

test('ordens: último instante, chave repetida com outro valor, desfeita, limite e reenvio depois do fim', async (t) => {
  const db = await freshDb(t), s = await seed(db), total = 6000;
  await assert.rejects(submitCommand(db, order(s), total - 5), code('match_over'));
  const last = order(s);
  await submitCommand(db, last, total - 10);
  await assert.rejects(submitCommand(db, { ...last, a: 51 }, total - 10), code('invalid_request'));
  assert.deepEqual(await submitCommand(db, last, total - 10), { seq: 1, replayed: true });

  await kickOff(db, s.match);
  const live = await LiveMatch.open(db, s.match);
  await live.advanceTo(1200);
  const gone = order(s);
  await live.submit(gone);
  await live.stop();
  await rollback(db, { matchId: s.match, toTick: 1000, reason: 'infrastructure', note: 'teste', actorUserId: s.users[0]! });
  await assert.rejects(submitCommand(db, gone, 1100), code('order_undone'));
  const end = order(s);
  assert.equal((await submitCommand(db, end, total - 10)).seq, 3);

  await db.query(`INSERT INTO matches.command (match_id, side, seq, user_id, client_key, received_tick, type, a) SELECT $1, 0, g, $2, gen_random_uuid(), 1500, 1, g % 100 FROM generate_series(4, 600) g`, [s.match, s.users[0]]);
  await assert.rejects(submitCommand(db, order(s), 1600), code('order_limit'));
  assert.equal((await submitCommand(db, { ...order(s), userId: s.users[1]!, side: 1 }, 1600)).seq, 1, 'o limite é de cada lado');

  // Este processo não simula a partida: enquanto está ao vivo, tente de novo; depois do fim, a resposta é definitiva.
  const elsewhere = new LiveMatches(db);
  await assert.rejects(elsewhere.submit(end), code('match_server_unavailable'));
  await db.query('DELETE FROM matches.live');
  await completeMatch(db, s.match);
  assert.deepEqual(await elsewhere.submit(end), { seq: 3, replayed: true });
  await assert.rejects(elsewhere.submit(order(s)), code('match_not_live'));
  const ev = await db.query(`SELECT 1 FROM matches.match_event WHERE side = 0 AND command_seq = 3`);
  assert.equal(ev.rowCount, 1, 'a última ordem aceita tem resposta na súmula');
});

test('muitas ordens de uma partida não tomam as conexões das outras', async (t) => {
  const db = await freshDb(t), s = await seed(db);
  await kickOff(db, s.match);
  const live = await LiveMatch.open(db, s.match);
  t.after(() => live.stop());
  const sent = await inTx(db, async (tx) => {
    await tx.query('SELECT 1 FROM matches.match FOR UPDATE'); // como durante a oficialização
    const all = Array.from({ length: 60 }, (_, i) => live.submit(order(s, i)));
    await sleep(100);
    const t0 = performance.now();
    await db.query('SELECT 1');
    assert.ok(performance.now() - t0 < 100);
    return all;
  });
  assert.deepEqual((await Promise.all(sent)).map((x) => x.seq).sort((a, b) => a - b), Array.from({ length: 60 }, (_, i) => i + 1));
});

test('limite de pedidos vem antes do banco, e estranho no mesmo endereço não expulsa quem já entrou', async (t) => {
  const x = await start(t, { userLimit: new RateLimiter(5, 0.01), strangerLimit: new RateLimiter(4, 0.01) });
  const good = await x.login('coach0');
  assert.equal((await x.call('GET', '/v1/me', { token: good })).status, 200);
  let queries = 0;
  const query = x.db.query.bind(x.db) as (...a: unknown[]) => unknown;
  (x.db as { query: unknown }).query = (...a: unknown[]) => { if (/FROM identity.session/.test(String(a[0]))) queries++; return query(...a); };
  const burst = async (n: number, token: () => string) => { const r = await Promise.all(Array.from({ length: n }, () => x.call('GET', '/v1/me', { token: token() }))); return [r.filter((q) => q.status !== 429).length, queries]; };
  assert.deepEqual(await burst(50, () => `wfe_s_${randomUUID()}`), [4, 4]);
  assert.equal((await x.call('GET', '/v1/me', { token: good })).status, 200);
  queries = 0;
  assert.deepEqual(await burst(50, () => good), [3, 3]);
});

test('token de login não vale de novo nem depois de apagar a conta; sessões velhas são apagadas', async (t) => {
  const db = await freshDb(t), verify = async () => ({ issuer: 'i', subject: 'ana' });
  const a = await login(db, verify, 'tok', 'PC');
  await deleteAccount(db, a.userId);
  await assert.rejects(login(db, verify, 'tok', 'PC'), code('login_token_used'));
  assert.equal((await db.query('SELECT 1 FROM identity.external_identity')).rowCount, 0, 'a tentativa recusada não recria a conta');
  await login(db, verify, 'tok2', 'PC'); await login(db, verify, 'tok3', 'PC');
  assert.equal(await purgeSessions(db), 0);
  await db.query(`UPDATE identity.session SET revoked_at = now() - interval '31 days' WHERE id = (SELECT id FROM identity.session LIMIT 1)`);
  assert.equal(await purgeSessions(db), 1);
  const x = await start(t);
  assert.equal((await x.call('POST', '/v1/sessions', { body: { loginToken: 'coach0', device: 'a\u0000b' } })).status, 400);
});

test('consumidor com defeito não para os outros', async (t) => {
  const db = await freshDb(t), s = await seed(db);
  await inTx(db, (tx) => publish(tx, { type: 'identity.user_deleted', version: 1, source: 'identity', data: { userId: s.users[0] } }));
  await db.query(`CREATE FUNCTION public.boom() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE 'boom'; END $$; CREATE TRIGGER boom BEFORE DELETE ON permissions.club_role FOR EACH ROW EXECUTE FUNCTION public.boom()`);
  await assert.rejects(runConsumers(db), /boom/);
  assert.deepEqual((await db.query('SELECT consumer FROM platform.event_consumption ORDER BY consumer')).rows, [{ consumer: 'multiplayer' }, { consumer: 'notifications' }]);
  await db.query('DROP TRIGGER boom ON permissions.club_role');
  assert.equal(await runConsumers(db), 1);
});

test('falhas antigas em massa não escondem a partida que falha agora; motor morto não é adulteração', async (t) => {
  const db = await freshDb(t), s = await seed(db);
  await kickOff(db, s.match);
  await db.query(`INSERT INTO matches.failure (match_id, server, phase, message) SELECT $1, 's', 'open', 'agora' FROM generate_series(1, 5)`, [s.match]);
  for (let i = 0; i < 101; i++) await db.query(`INSERT INTO matches.failure (match_id, server, phase, message, at) SELECT $1, 's', 'open', 'antiga', now() - interval '3 days' FROM generate_series(1, 9)`, [await another(db, s)]);
  assert.ok(evaluate(await summary(db)).some((a) => a.rule === 'match_failing' && a.subject === `match:${s.match}`));

  await db.query('DELETE FROM matches.live');
  await completeMatch(db, s.match);
  const dir = mkdtempSync(join(tmpdir(), 'wfe-r-')), runner = join(dir, 'r');
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  writeFileSync(runner, '#!/bin/sh\nkill -9 $$\n'); chmodSync(runner, 0o755);
  const cli = spawn(process.execPath, [new URL('../src/app/integrity.ts', import.meta.url).pathname], { env: { ...process.env, WFE_DATABASE_URL: urlOf(db), WFE_MATCH_RUNNER: runner }, stdio: 'ignore' });
  assert.equal((await once(cli, 'exit'))[0], 2);
});

async function server(t: TestContext, db: Db, port: number) {
  const env = { ...process.env, WFE_DATABASE_URL: urlOf(db), WFE_OIDC_ISSUER: 'https://login.test', WFE_OIDC_AUDIENCE: 'wfe', WFE_OIDC_JWKS_URL: 'http://127.0.0.1:1/', PORT: String(port), WFE_METRICS_PORT: String(port + 1) };
  const p = spawn(process.execPath, [new URL('../src/app/main.ts', import.meta.url).pathname], { env, stdio: 'ignore' });
  t.after(() => p.kill('SIGKILL'));
  const ready = () => fetch(`http://127.0.0.1:${port + 1}/readyz`).then(async (r) => `${r.status} ${(await r.text()).trim()}`, () => 'fora');
  return { p, ready };
}
test('processo real: pronto só quando atende, e conexão muda não impede a parada', async (t) => {
  const db = await freshDb(t);
  await seed(db);
  const lock = await db.connect();
  await lock.query('BEGIN'); await lock.query('SELECT 1 FROM world.universe_version FOR UPDATE'); // segura o passo dos universos
  const { p, ready } = await server(t, db, 18575);
  await until(async () => (await ready()) !== 'fora');
  await sleep(500);
  assert.equal(await ready(), '503 iniciando');
  await lock.query('ROLLBACK'); lock.release();
  await until(async () => (await ready()) === '200 ok');
  const mute = net.connect(18575, '127.0.0.1');
  mute.on('error', () => {});
  await once(mute, 'connect');
  const t0 = performance.now(), exit = once(p, 'exit');
  p.kill('SIGTERM');
  assert.deepEqual(await Promise.race([exit, sleep(9000)]), [0, null]);
  assert.ok(performance.now() - t0 < 8000);
});
