import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import type { Db } from '../src/platform/db.ts';
import { runConsumers } from '../src/app/consumers.ts';
import { completeMatch, submitCommand } from '../src/modules/matches/contract.ts';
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
  assert.equal(cli(db, 'grant', 'coach0', 'plantão').status, 0);
  assert.match(cli(db, 'list').stdout, /coach0.*plantão/);
  const [added] = await audited(db, 'permissions.operator_added');
  assert.deepEqual([added.target, added.detail.after.note], [`user:${s.users[0]}`, 'plantão']);

  const r = await get();
  assert.equal(r.status, 200);
  assert.deepEqual([r.body['days'], r.body['alerts'], r.body['server'].liveMatches], [7, [], 0]);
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
});

test('apagar a conta tira o papel', async (t) => {
  const { db, call, login } = await start(t);
  assert.equal(cli(db, 'grant', 'coach1', 'teste').status, 0);
  assert.equal((await call('DELETE', '/v1/me', { token: await login('coach1') })).status, 204);
  await runConsumers(db);
  assert.equal((await db.query('SELECT 1 FROM permissions.operator')).rowCount, 0);
});
