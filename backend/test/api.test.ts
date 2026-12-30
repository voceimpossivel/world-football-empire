import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { connect } from '../src/platform/db.ts';
import { LiveMatches } from '../src/modules/matches/contract.ts';
import { randomUUID } from 'node:crypto';
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import type { Deps } from '../src/api/server.ts';
import { document } from '../src/api/v1.ts';
import { toProblem } from '../src/platform/errors.ts';
import { idle, start } from './api-support.ts';

async function setup(t: TestContext, over: Partial<Deps> = {}) {
  const x = await start(t, over);
  const own = await x.login('coach0');
  const send = (b: unknown, o: { anonymous?: boolean; path?: string; raw?: string } = {}) =>
    x.call('POST', o.path ?? `/v1/matches/${x.s.match}/commands`, { token: o.anonymous ? null : own, body: b, ...(o.raw === undefined ? {} : { raw: o.raw }) });
  return { ...x, send };
}
const line = (extra = {}) => ({ clientKey: randomUUID(), side: 'home', type: 'set_line', value: 70, ...extra });

test('contrato publicado confere com o código', () => {
  // Um arquivo por rota: dois ramos só conflitam se mudam a mesma. _v1.json tem a versão e os erros.
  const dir = new URL('../../docs/api/v1/', import.meta.url), { routes, ...common } = document(), text = (v: unknown): string => JSON.stringify(v, null, 2) + '\n';
  for (const name of Object.keys(routes)) assert.match(name, /^[a-z][A-Za-z]*$/, 'o nome da rota é nome de arquivo');
  assert.equal(new Set(Object.keys(routes).map((n) => n.toLowerCase())).size, Object.keys(routes).length, 'no Windows, nomes que só mudam em maiúsculas são o mesmo arquivo');
  const now = new Map([['_v1.json', text(common)], ...Object.entries(routes).map(([name, r]) => [`${name}.json`, text(r)] as const)]);
  if (process.env['WFE_UPDATE_CONTRACT']) {
    rmSync(dir, { recursive: true, force: true });
    mkdirSync(dir, { recursive: true });
    for (const [name, body] of now) writeFileSync(new URL(name, dir), body);
  }
  const why = 'contrato mudou: se for compatível, rode com WFE_UPDATE_CONTRACT=1; senão, crie a v2';
  assert.deepEqual(readdirSync(dir).sort(), [...now.keys()].sort(), why);
  for (const [name, body] of now) assert.equal(readFileSync(new URL(name, dir), 'utf8'), body, `${name}: ${why}`);
});

test('comando por HTTP é gravado uma vez e com o tick do servidor', async (t) => {
  const { db, send } = await setup(t);
  const c = line();
  const a = await send(c), b = await send(c);
  assert.deepEqual([a.status, a.body], [202, { seq: 1, replayed: false }]);
  assert.deepEqual([b.status, b.body], [202, { seq: 1, replayed: true }]);
  const { rows } = await db.query('SELECT type, a, received_tick FROM matches.command');
  assert.deepEqual(rows, [{ type: 1, a: 70, received_tick: '200' }]);
});

test('cada erro tem código estável', async (t) => {
  const { send, s, logged } = await setup(t);
  const expect = async (p: ReturnType<typeof send>, status: number, code: string) => {
    const r = await p;
    assert.deepEqual([r.status, r.body['code'], r.type], [status, code, 'application/problem+json']);
    return r.body;
  };
  await expect(send(line(), { anonymous: true }), 401, 'unauthenticated');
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
  const { send, logged } = await setup(t, { live: { submit: async () => { throw new Error('senha=segredo'); }, attend: async () => { throw new Error(); }, watch: async () => { throw new Error(); }, mayWatch: async () => { throw new Error(); }, ...idle } });
  const r = await send(line());
  assert.equal(r.status, 500);
  assert.ok(!JSON.stringify(r.body).includes('segredo'));
  assert.equal(logged.length, 1);
});

test('sem servidor de partida, o cliente pode tentar de novo', async (t) => {
  const { send } = await setup(t, { live: new LiveMatches(connect('postgresql://nao-usado')) }); // nenhuma partida neste processo
  const r = await send(line());
  assert.deepEqual([r.status, r.body['code'], r.body['retry']], [503, 'match_server_unavailable', true]);
  assert.equal(toProblem({ code: '40001' }, 'x').code, 'conflict');
});
