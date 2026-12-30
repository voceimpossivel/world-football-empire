import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import type { Db } from '../src/platform/db.ts';
import { runConsumers } from '../src/app/consumers.ts';
import { completeMatch, kickOff, LiveMatch, rollback, submitCommand } from '../src/modules/matches/contract.ts';
import { start } from './api-support.ts';

const cli = (db: Db, ...args: string[]) =>
  spawnSync(process.execPath, [new URL('../src/app/operator.ts', import.meta.url).pathname, ...args], { encoding: 'utf8', env: { ...process.env, WFE_DATABASE_URL: (db.options as { connectionString: string }).connectionString } });
const audited = async (db: Db, action: string) => (await db.query('SELECT actor_user_id, target, detail FROM platform.audit WHERE action = $1 ORDER BY id', [action])).rows;

test('painel é só de operador, e o papel só nasce por comando no servidor', async (t) => {
  const { db, s, call, login } = await start(t);
  const token = await login('coach0'), get = (p = '') => call('GET', `/v1/operations${p}`, { token });
  // Mandar em um clube, mesmo como dono, não abre a operação.
  await db.query(`UPDATE permissions.club_role SET role = 'owner'`);
  for (const p of ['', '/audit', `/matches/${s.match}`]) assert.deepEqual([(await get(p)).status, (await get(p)).body['code']], [403, 'forbidden'], p);

  assert.equal(cli(db, 'grant', 'coach0').status, 2, 'sem motivo não concede');
  assert.match(cli(db, 'grant', 'ninguem', 'teste').stderr, /conta não encontrada/);
  const me = async () => (await call('GET', '/v1/me', { token })).body['operator'];
  assert.equal(await me(), false);
  assert.equal(cli(db, 'grant', 'coach0', 'plantão').status, 0);
  assert.equal(await me(), true);
  assert.match(cli(db, 'list').stdout, /coach0.*plantão/);
  const [added] = await audited(db, 'permissions.operator_added');
  assert.deepEqual([added.target, added.detail.after.note], [`user:${s.users[0]}`, 'plantão']);

  await kickOff(db, s.match);
  const r = await get();
  assert.equal(r.status, 200);
  assert.deepEqual([r.body['days'], r.body['alerts'], r.body['server'].liveMatches, r.body['live'][0].recoveries], [7, [], 0, 0]);
  assert.ok(r.body['server'].memoryMb > 0);
  assert.equal(cli(db, 'revoke', 'coach0').status, 0);
  assert.equal((await get()).status, 403, 'vale na hora');
  assert.equal(cli(db, 'revoke', 'coach0').status, 1);
  assert.equal((await audited(db, 'permissions.operator_removed')).length, 1);
});

test('investigação diz quem mandou cada ordem e o que o motor fez dela; olhar também deixa rastro', async (t) => {
  const { db, s, call, login } = await start(t);
  const order = (side: 0 | 1, type: number, a: number, b: number, tick: number) => submitCommand(db, { matchId: s.match, userId: s.users[side]!, side, clientKey: randomUUID(), type, a, b }, tick);
  await order(0, 1, 70, 0, 100);
  await order(1, 4, 0, 99, 200); // reserva que não existe
  const third = (await db.query(`INSERT INTO identity.app_user (handle) VALUES ('fiscal') RETURNING id`)).rows[0].id as string;
  await db.query(`INSERT INTO identity.external_identity (issuer, subject, user_id) VALUES ('test', 'fiscal', $1)`, [third]);
  for (const who of ['coach0', 'fiscal']) assert.equal(cli(db, 'grant', who, 'plantão').status, 0);
  const token = await login('fiscal'), path = `/v1/operations/matches/${s.match}`;
  const before = (await call('GET', path, { token })).body;
  assert.deepEqual([before['match'].status, before['orders'].map((o: any) => o.result)], ['live', [null, null]]);
  const coach = await login('coach0');
  assert.equal((await call('GET', path, { token: coach })).status, 403, 'operador que treina não vê a prancheta do rival durante o jogo');
  await completeMatch(db, s.match);
  assert.equal((await call('GET', path, { token: coach })).status, 200);
  const r = (await call('GET', path, { token })).body;
  assert.equal(r['match'].status, 'completed');
  assert.deepEqual(r['orders'].map((o: any) => [o.side, o.userId, o.type, o.tick, o.undone, o.result]), [
    ['home', s.users[0], 'set_line', 100, false, 'applied'], ['away', s.users[1], 'substitute', 200, false, 'player_in_unavailable']]);
  assert.deepEqual((await audited(db, 'operations.match_viewed')).map((a) => [a.actor_user_id, a.target]), [third, s.users[0], third].map((u) => [u, `match:${s.match}`]));
  assert.equal((await call('GET', '/v1/operations/matches/999999', { token })).status, 404);
  const log = await call('GET', '/v1/operations/audit', { token });
  assert.equal(log.status, 200);
  assert.ok(log.body['entries'].some((e: any) => e.action === 'operations.match_viewed'));
  // Recarregar a lista não empurra nada para fora, e as páginas seguintes alcançam o resto.
  await call('GET', '/v1/operations/audit', { token });
  assert.deepEqual((await call('GET', '/v1/operations/audit', { token })).body['entries'], log.body['entries']);
  assert.equal((await audited(db, 'operations.audit_viewed')).length, 3);
  const [first, ...older] = log.body['entries'];
  assert.deepEqual((await call('GET', `/v1/operations/audit/before/${first.id}`, { token })).body['entries'], older);
});

test('apagar a conta tira o papel', async (t) => {
  const { db, call, login } = await start(t);
  assert.equal(cli(db, 'grant', 'coach1', 'teste').status, 0);
  assert.equal((await call('DELETE', '/v1/me', { token: await login('coach1') })).status, 204);
  await runConsumers(db);
  assert.equal((await db.query('SELECT 1 FROM permissions.operator')).rowCount, 0);
});

test('apelido que imita o número de outra conta não confunde o comando', async (t) => {
  const { db } = await start(t);
  const add = async (id: number, handle: string) => { await db.query('INSERT INTO identity.app_user (id, handle) OVERRIDING SYSTEM VALUE VALUES ($1,$2)', [id, handle]); };
  await add(1000, '1001'); await add(1001, '1000'); await add(1002, '5555');
  assert.match(cli(db, 'grant', '5555', 'teste').stderr, /conta não encontrada/, 'número sem conta não vira apelido');
  assert.match(cli(db, 'grant', '1000', 'teste').stdout, /conta 1000 \(1001\)/);
  assert.match(cli(db, 'grant', 'COACH0', 'teste').stdout, /\(coach0\)/);
  assert.equal(cli(db, 'revoke', '1000').status, 0);
  assert.deepEqual((await db.query('SELECT user_id FROM permissions.operator WHERE user_id >= 1000')).rows, []);
});

test('rollback em partida em andamento não conta a ninguém quantas ordens foram anuladas', async (t) => {
  const { db, s, call, login } = await start(t);
  await kickOff(db, s.match);
  const live = await LiveMatch.open(db, s.match);
  for (const side of [0, 1, 1] as const) await live.submit({ matchId: s.match, userId: s.users[side]!, side, clientKey: randomUUID(), type: 1, a: 60 });
  await live.advanceTo(200);
  await live.stop();
  assert.equal((await rollback(db, { matchId: s.match, toTick: 0, reason: 'infrastructure', note: 'teste', actorUserId: s.users[0]! })).voided, 3);
  assert.equal(cli(db, 'grant', 'coach0', 'plantão').status, 0);
  const token = await login('coach0');
  const shown = async () => [(await call('GET', '/v1/operations', { token })).body['rollbacks'][0].voided,
    (await call('GET', '/v1/operations/audit', { token })).body['entries'].find((e: any) => e.action === 'match.rollback').detail.voided];
  assert.deepEqual(await shown(), [null, undefined]);
  await db.query('DELETE FROM matches.live');
  await completeMatch(db, s.match);
  assert.deepEqual(await shown(), [3, 3]);
});

test('operador cria um mundo com as ligas que escolheu: um por vez, em outro processo, e tudo fica registrado', async (t) => {
  const { db, call, login } = await start(t);
  const token = await login('coach0'), path = '/v1/operations/worlds';
  const ask = (body: object) => call('POST', path, { token, body: { name: 'Mundo do Leste', leagues: ['CRO', 'CRO'], dayMinutes: 60, ...body } });
  assert.deepEqual([(await call('GET', path, { token })).status, (await ask({})).status], [403, 403]);
  assert.equal(cli(db, 'grant', 'coach0', 'plantão').status, 0);
  const before = (await call('GET', path, { token })).body;
  assert.deepEqual([before['latest'], before['defaultClubs'], before['options'].find((o: any) => o.code === 'BEL')], [null, 1349, { code: 'BEL', clubs: 16, adds: ['second', 'cup'] }]);
  for (const bad of [{ leagues: ['XXX'] }, { name: ' a ' }, { dayMinutes: 5 }]) assert.deepEqual([(await ask(bad)).status, (await ask(bad)).body['fields']], [400, Object.keys(bad)]);

  // Dois cliques ao mesmo tempo: só um vale.
  const both = await Promise.all([ask({}), ask({})]);
  assert.deepEqual(both.map((r) => r.status).sort(), [202, 409]);
  assert.equal(both.find((r) => r.status === 409)!.body['code'], 'world_being_created');
  let w = both.find((r) => r.status === 202)!.body;
  assert.deepEqual([w['name'], w['leagues'], w['status'], w['universeId']], ['Mundo do Leste', ['CRO'], 'creating', null]);
  for (const until = Date.now() + 90_000; w['status'] === 'creating' && Date.now() < until;) { await new Promise((ok) => setTimeout(ok, 500)); w = (await call('GET', path, { token })).body['latest']; }
  assert.deepEqual([w['status'], w['error']], ['created', null]);
  const u = (await db.query(`SELECT u.name, u.kind, (SELECT count(*)::int FROM clubs.club c WHERE c.universe_id = u.id) clubs, p.day_seconds, p.paused FROM world.universe u JOIN world.pace p ON p.universe_id = u.id WHERE u.id = $1`, [w['universeId']])).rows[0];
  assert.deepEqual(u, { name: 'Mundo do Leste', kind: 'official', clubs: 1352, day_seconds: 3600, paused: false });
  assert.deepEqual([(await audited(db, 'operations.world_requested')).length, (await audited(db, 'operations.world_created'))[0].detail], [1, { universeId: w['universeId'] }]);

  // Processo que morreu sem dizer nada: depois do prazo o pedido conta como falho e dá para pedir outro.
  await db.query(`INSERT INTO platform.audit (action, target, detail, at) VALUES ('operations.world_requested', 'request:perdido', '{"name":"Perdido","leagues":[],"dayMinutes":null}', now() - interval '11 minutes')`);
  assert.deepEqual([(await call('GET', path, { token })).body['latest'].status, (await call('GET', path, { token })).body['latest'].name], ['failed', 'Perdido']);
});
