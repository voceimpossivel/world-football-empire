import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { inTx, type Db } from '../src/platform/db.ts';
import { publish, subscriptions } from '../src/platform/events.ts';
import { SERVER_NAME } from '../src/platform/metrics.ts';
import { AlertLog, evaluate, THRESHOLDS, type Alert } from '../src/app/alerts.ts';
import { runConsumers } from '../src/app/consumers.ts';
import { CONSUMERS, summary } from '../src/app/ops.ts';
import { kickOff, LiveMatch, LiveMatches, rollback } from '../src/modules/matches/contract.ts';
import { freshDb, seed } from './support.ts';
import { RULES } from './rules.ts';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const until = async (ok: () => boolean | Promise<boolean>) => { while (!(await ok())) await sleep(5); };
const failures = async (db: Db) => (await db.query<{ n: number }>('SELECT count(*)::int n FROM matches.failure')).rows[0]!.n;
const cli = (db: Db, file: string, ...args: string[]) =>
  spawnSync(process.execPath, [new URL(`../src/app/${file}`, import.meta.url).pathname, ...args], { encoding: 'utf8', env: { ...process.env, WFE_DATABASE_URL: (db.options as { connectionString: string }).connectionString } });
async function setup(t: TestContext) { const db = await freshDb(t); return { db, s: await seed(db) }; }

test('falha de partida fica no banco, com servidor e motivo, e vira alerta quando se repete', async (t) => {
  const { db, s } = await setup(t);
  await db.query(`ALTER TABLE matches.match DISABLE TRIGGER protect_match; UPDATE matches.match SET engine_rules_version = 99; ALTER TABLE matches.match ENABLE TRIGGER protect_match`);
  await kickOff(db, s.match);
  // Três servidores tentam a mesma partida, que nenhum consegue abrir.
  for (let i = 0; i < 3; i++) { const live = new LiveMatches(db); await live.poll(); assert.equal(live.running.size, 0); await live.stop(); }
  const r = await summary(db);
  assert.equal(r.failures.length, 1);
  const { lastAt: _, ...f } = r.failures[0]!;
  assert.deepEqual(f, { matchId: s.match, stillLive: true, count: 3, lastHour: 3, servers: [SERVER_NAME], lastPhase: 'open', lastTick: null, lastMessage: 'engine rules ' + RULES + ', match expects 99' });
  assert.deepEqual(evaluate(r).map((a) => [a.rule, a.severity, a.subject]), [['match_failing', 'critical', `match:${s.match}`]]);
  await assert.rejects(db.query('DELETE FROM matches.failure'), /append-only/);
  await assert.rejects(db.query('TRUNCATE matches.failure'), /append-only/);
});

test('interrupção no meio do jogo registra o tick, e a partida se recupera sozinha', async (t) => {
  const { db, s } = await setup(t);
  await kickOff(db, s.match);
  const live = new LiveMatches(db, { speed: 40 });
  assert.equal(live.lagSeconds(), 0);
  live.start(20);
  await until(() => live.running.size === 1);
  await db.query('ALTER TABLE matches.checkpoint RENAME TO hidden');
  await until(async () => (await failures(db)) > 0);
  await db.query('ALTER TABLE matches.hidden RENAME TO checkpoint');
  await until(async () => (await db.query(`SELECT 1 FROM matches.match WHERE status = 'completed'`)).rowCount === 1);
  await live.stop();
  const f = (await summary(db)).failures[0]!;
  assert.equal(f.stillLive, false);
  assert.ok(f.lastPhase === 'play' && f.lastTick! > 0 && /checkpoint/.test(f.lastMessage));
  assert.deepEqual(evaluate(await summary(db)), []);  // partida resolvida não alerta
});

test('atraso da simulação aparece quando o banco segura a partida', async (t) => {
  const { db, s } = await setup(t);
  await kickOff(db, s.match);
  const live = new LiveMatches(db, { speed: 10 });
  live.start(20);
  await until(() => live.running.size === 1 && [...live.running.values()][0]!.head > 100);
  assert.ok(live.lagSeconds() < 5);
  await inTx(db, async (tx) => {
    await tx.query('SELECT 1 FROM matches.live FOR UPDATE'); // a renovação do prazo fica esperando
    await until(() => live.lagSeconds() > 10);
  });
  await until(() => live.lagSeconds() < 5);           // e alcança o relógio depois
  await live.stop();
  assert.equal(live.lagSeconds(), 0);
  assert.equal(await failures(db), 0);
});

test('resumo: dono, prazo vencido, ordens recusadas, rollback e ausência por clube', async (t) => {
  const { db, s } = await setup(t);
  await kickOff(db, s.match);
  let now = 0, live = await LiveMatch.open(db, s.match, { now: () => now });
  const order = (type: number, a: number, b = 0) => live.submit({ matchId: s.match, userId: s.users[0]!, side: 0, clientKey: randomUUID(), type, a, b });
  await live.advanceTo(600);
  await order(1, 40);
  await live.advanceTo(800);
  let r = await summary(db);
  assert.deepEqual([r.live.length, r.live[0]!.server, r.live[0]!.hasOwner, r.live[0]!.overdueSeconds, r.live[0]!.recoveries], [1, SERVER_NAME, true, 0, 0]);
  assert.deepEqual(await rollback(db, { matchId: s.match, toTick: 600, reason: 'infrastructure', note: 'teste', actorUserId: s.users[0]! }), { tick: 500, voided: 1 });
  await live.stop();
  await db.query(`UPDATE matches.live SET lease_until = now() - interval '45 seconds'`);
  r = await summary(db);
  assert.equal(r.live[0]!.hasOwner, false);
  assert.ok(r.live[0]!.overdueSeconds >= 45 && r.live[0]!.overdueSeconds < 60);
  assert.deepEqual(evaluate(r).map((a) => a.rule), ['match_without_owner']);

  live = await LiveMatch.open(db, s.match, { now: () => now });
  for (let i = 0; i < 3; i++) await order(4, 0, 99);  // reserva que não existe
  now = 60_000;
  await live.checkAttendance();
  await live.advanceTo(1e9);
  await live.finish();
  await live.stop();
  r = await summary(db);
  assert.equal(r.live.length, 0);
  assert.equal(r.refusedOrders.length, 1);
  assert.deepEqual([r.refusedOrders[0]!.matchId, r.refusedOrders[0]!.side, r.refusedOrders[0]!.count], [s.match, 'home', 3]);
  assert.ok(r.refusedOrders[0]!.reason.length > 0);
  assert.deepEqual([r.rollbacks.length, r.rollbacks[0]!.fromTick, r.rollbacks[0]!.toTick, r.rollbacks[0]!.voided], [1, 800, 500, 1]);
  assert.deepEqual(r.autopilot, [{ clubId: s.clubs[0], club: 'Atlético Farol', matches: 1, switches: 1, ended: 1 }]);

  const json = cli(db, 'ops.ts', '--json', '--days=1');
  assert.deepEqual([json.status, JSON.parse(json.stdout).refusedOrders], [0, r.refusedOrders]);
  const text = cli(db, 'ops.ts');
  assert.match(text.stdout, /Atlético Farol \(\d+\): 1 trocas em 1 partidas, 1 concluídas sem o treinador/);
  assert.match(text.stdout, /mandante: 3 × /);
  assert.equal(cli(db, 'ops.ts', '--dias=1').status, 2);
});

test('eventos pendentes: contados por consumidor, e a lista de consumidores é a que o jogo usa', async (t) => {
  const { db } = await setup(t);
  await runConsumers(db);
  assert.deepEqual([...subscriptions], CONSUMERS);
  await inTx(db, (tx) => publish(tx, { type: 'identity.user_deleted', version: 1, source: 'identity', data: { userId: '999' } }));
  await inTx(db, (tx) => publish(tx, { type: 'identity.user_created', version: 1, source: 'identity', data: { userId: '999' } })); // ninguém escuta
  assert.deepEqual((await summary(db)).pending.map((p) => [p.consumer, p.pending]), [['calendar', 0], ['multiplayer', 1], ['notifications', 1], ['permissions', 1]]);
  await runConsumers(db);
  assert.deepEqual((await summary(db)).pending, [{ consumer: 'calendar', pending: 0, oldestSeconds: 0 }, { consumer: 'multiplayer', pending: 0, oldestSeconds: 0 }, { consumer: 'notifications', pending: 0, oldestSeconds: 0 }, { consumer: 'permissions', pending: 0, oldestSeconds: 0 }]);
});

test('alertas: cada regra dispara no limiar, não antes, e o log só fala quando muda', async (t) => {
  const { db } = await setup(t);
  const base = await summary(db);
  assert.deepEqual(evaluate(base), []);
  const at = new Date(), id = '7', T = THRESHOLDS;
  const at_ = (d: number) => evaluate({
    ...base,
    live: [{ matchId: id, server: 'a', hasOwner: true, overdueSeconds: T.ownerlessSeconds - d, recoveries: 0, tick: 0, startedAt: at }],
    failures: [{ matchId: id, stillLive: true, count: 9, lastHour: T.failuresPerHour - d, servers: ['a'], lastAt: at, lastPhase: 'open', lastTick: null, lastMessage: 'x' }],
    pending: [{ consumer: 'c', pending: 1, oldestSeconds: T.pendingEventSeconds - d }],
    refusedOrders: [{ matchId: id, side: 'home', reason: 'x', count: T.refusedOrdersPerSide - 1 - d }, { matchId: id, side: 'home', reason: 'y', count: 1 }, { matchId: id, side: 'away', reason: 'x', count: 1 }],
    rollbacks: Array.from({ length: T.rollbacksPerMatch - d }, () => ({ matchId: id, fromTick: 1, toTick: 0, reason: 'integrity', note: 'x', actorUserId: '1', voided: 0, at })),
    autopilot: [{ clubId: '3', club: 'C', matches: T.autopilotMatches - d, switches: 9, ended: 0 }],
  });
  assert.deepEqual(at_(0).map((a) => a.rule), ['match_without_owner', 'match_failing', 'events_stuck', 'orders_refused', 'repeated_rollback', 'coach_absent_often']);
  assert.deepEqual(at_(1), []);
  const out: string[] = [], log = new AlertLog((l) => out.push(l));
  const a = at_(0)[0] as Alert;
  log.update([a]); log.update([{ ...a, value: 99 }]); log.update([]); log.update([]);
  assert.deepEqual(out.map((l) => { const x = JSON.parse(l); return [x.kind, x.state, x.rule, x.subject, x.server]; }), [['alert', 'firing', a.rule, a.subject, SERVER_NAME], ['alert', 'resolved', a.rule, a.subject, SERVER_NAME]]);

  // Pela linha de comando, com um evento parado de verdade.
  assert.deepEqual([cli(db, 'alerts.ts').status, cli(db, 'alerts.ts').stdout], [0, '']);
  await db.query(`INSERT INTO platform.event (type, version, source, data, occurred_at) VALUES ('identity.user_deleted', 1, 'identity', '{"userId":"9"}', now() - interval '5 minutes')`);
  const r = cli(db, 'alerts.ts');
  assert.equal(r.status, 1);
  assert.deepEqual(r.stdout.trim().split('\n').map((l) => JSON.parse(l).subject), ['consumer:multiplayer', 'consumer:notifications', 'consumer:permissions']);
});
