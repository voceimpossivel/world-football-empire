import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { createApi, type Deps } from '../src/api/server.ts';
import { document } from '../src/api/v1.ts';
import { toProblem } from '../src/platform/errors.ts';
import { freshDb, seed } from './support.ts';

async function start(t: TestContext, over: Partial<Deps> = {}) {
  const db = await freshDb(t);
  const s = await seed(db);
  const logged: unknown[] = [];
  const api = createApi({
    db, currentTick: async () => 200, logError: (_, e) => logged.push(e),
    authenticate: async (r) => (r.headers['x-test-user'] as string | undefined) ?? null, ...over,
  });
  await new Promise<void>((ok) => api.listen(0, '127.0.0.1', ok));
  t.after(() => { api.closeAllConnections(); api.close(); });
  const url = `http://127.0.0.1:${(api.address() as AddressInfo).port}`;
  const send = async (b: unknown, o: { user?: string | null; path?: string; raw?: string } = {}) => {
    const user = o.user === undefined ? s.users[0]! : o.user;
    const r = await fetch(url + (o.path ?? `/v1/matches/${s.match}/commands`), { method: 'POST', body: o.raw ?? JSON.stringify(b), headers: user ? { 'x-test-user': user } : {} });
    return { status: r.status, type: r.headers.get('content-type'), body: await r.json() as Record<string, unknown> };
  };
  return { db, s, send, logged };
}
const line = (extra = {}) => ({ clientKey: randomUUID(), side: 'home', type: 'set_line', value: 70, ...extra });

test('contrato publicado confere com o código', () => {
  const file = new URL('../../docs/api/v1.json', import.meta.url);
  const now = JSON.stringify(document(), null, 2) + '\n';
  if (process.env['WFE_UPDATE_CONTRACT']) writeFileSync(file, now);
  assert.equal(readFileSync(file, 'utf8'), now, 'contrato mudou: se for compatível, rode com WFE_UPDATE_CONTRACT=1; senão, crie a v2');
});

test('comando por HTTP é gravado uma vez e com o tick do servidor', async (t) => {
  const { db, send } = await start(t);
  const c = line();
  const a = await send(c), b = await send(c);
  assert.deepEqual([a.status, a.body], [202, { seq: 1, replayed: false }]);
  assert.deepEqual([b.status, b.body], [202, { seq: 1, replayed: true }]);
  const { rows } = await db.query('SELECT type, a, received_tick FROM matches.command');
  assert.deepEqual(rows, [{ type: 1, a: 70, received_tick: '200' }]);
});

test('cada erro tem código estável', async (t) => {
  const { send, s, logged } = await start(t);
  const expect = async (p: ReturnType<typeof send>, status: number, code: string) => {
    const r = await p;
    assert.deepEqual([r.status, r.body['code'], r.type], [status, code, 'application/problem+json']);
    return r.body;
  };
  await expect(send(line(), { user: null }), 401, 'unauthenticated');
  await expect(send(line({ side: 'away' })), 403, 'forbidden');
  await expect(send(line(), { path: '/v1/matches/999999/commands' }), 404, 'match_not_found');
  await expect(send(line(), { path: '/v2/nada' }), 404, 'route_not_found');
  await expect(send(line(), { path: '/v1/matches/1;drop/commands' }), 400, 'invalid_request');
  await expect(send(null, { raw: '{' }), 400, 'invalid_request');
  await expect(send(null, { raw: `"${'x'.repeat(20_000)}"` }), 413, 'payload_too_large');
  assert.deepEqual((await expect(send(line({ value: 101 })), 400, 'invalid_request'))['fields'], ['value']);
  await expect(send(line({ receivedTick: 1 })), 400, 'invalid_request'); // cliente não escolhe o tick
  assert.ok(s.match);
  assert.equal(logged.length, 0);
});

test('defeito interno não vaza detalhe e fica registrado', async (t) => {
  const { send, logged } = await start(t, { currentTick: async () => { throw new Error('senha=segredo'); } });
  const r = await send(line());
  assert.equal(r.status, 500);
  assert.ok(!JSON.stringify(r.body).includes('segredo'));
  assert.equal(logged.length, 1);
});

test('sem servidor de partida, o cliente pode tentar de novo', async (t) => {
  const { send } = await start(t, { currentTick: async () => null });
  const r = await send(line());
  assert.deepEqual([r.status, r.body['code'], r.body['retry']], [503, 'match_server_unavailable', true]);
  assert.equal(toProblem({ code: '40001' }, 'x').code, 'conflict');
});
