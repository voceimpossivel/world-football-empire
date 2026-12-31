import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createServer, request, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { site } from '../scripts/site.ts';
import { liveMethod } from '../src/api/client.ts';

let dir: string, api: Server, web: Server, at: string, apiAt: string;
const open = async (s: Server): Promise<string> => { await new Promise<void>((ok) => s.listen(0, '127.0.0.1', ok)); return `http://127.0.0.1:${(s.address() as AddressInfo).port}`; };
/** fetch arrumaria o caminho antes de enviar. */
const raw = (path: string): Promise<number> => new Promise((ok, no) => { request({ port: new URL(at).port, path }, (r) => { r.resume(); ok(r.statusCode!); }).on('error', no).end(); });

before(async () => {
  dir = await mkdtemp(join(tmpdir(), 'site-'));
  await mkdir(join(dir, 'web/assets'), { recursive: true });
  await writeFile(join(dir, 'segredo.txt'), 'não');
  await writeFile(join(dir, 'web/index.html'), '<p>jogo</p>');
  await writeFile(join(dir, 'web/config.json'), '{}');
  await writeFile(join(dir, 'web/assets/a-1.js'), '1');
  api = createServer((req, res) => {
    if (req.url === '/v1/stream') { res.writeHead(200, { 'content-type': 'text/event-stream' }); res.write('data: 1\n\n'); return; }
    if (req.url === '/v1/matches/7/live') { res.writeHead(200, { 'content-type': 'text/event-stream' }).end(`data: ${req.method}\n\n`); return; }
    let body = '';
    req.on('data', (d) => { body += d; }).on('end', () => res.writeHead(201, { 'content-type': 'application/json' }).end(JSON.stringify({ url: req.url, from: req.headers['x-forwarded-for'], body })));
  });
  apiAt = await open(api);
  web = site(join(dir, 'web'), apiAt); at = await open(web);
});
after(async () => { web.closeAllConnections(); web.close(); api.closeAllConnections(); api.close(); await rm(dir, { recursive: true }); });

test('endereço de tela devolve a página inicial, sem cache e sem moldura de outro site', async () => {
  const r = await fetch(`${at}/clube/7`);
  assert.equal(await r.text(), '<p>jogo</p>');
  assert.equal(r.headers.get('cache-control'), 'no-cache');
  assert.equal(r.headers.get('content-security-policy'), "frame-ancestors 'none'");
  assert.equal((await fetch(`${at}/config.json`)).headers.get('cache-control'), 'no-cache');
  assert.match((await fetch(`${at}/assets/a-1.js`)).headers.get('cache-control')!, /immutable/);
});
test('arquivo que falta é 404 e nada fora da pasta sai', async () => {
  assert.equal((await fetch(`${at}/photos/x.jpg`)).status, 404);
  for (const p of ['/../segredo.txt', '/%2e%2e/segredo.txt', '/..%2fsegredo.txt', '/%2e%2e%2f%2e%2e%2fetc%2fpasswd', '/%']) assert.ok([400, 404].includes(await raw(p)), p);
});
test('pedido da API passa inteiro, com o endereço que o túnel informou no lugar do que a pessoa inventou', async () => {
  const r = await fetch(`${at}/v1/x?a=1`, { method: 'POST', body: '{"b":2}', headers: { 'cf-connecting-ip': '203.0.113.9', 'x-forwarded-for': '1.1.1.1' } });
  assert.equal(r.status, 201);
  assert.deepEqual(await r.json(), { url: '/v1/x?a=1', from: '203.0.113.9', body: '{"b":2}' });
});
test('a transmissão ao vivo chega sem esperar o fim', async () => {
  const stop = new AbortController(), r = await fetch(`${at}/v1/stream`, { signal: stop.signal });
  assert.equal(new TextDecoder().decode((await r.body!.getReader().read()).value), 'data: 1\n\n');
  stop.abort();
});
test('a partida ao vivo pedida por POST pelo túnel sorteado chega ao backend como GET', async () => {
  assert.equal(liveMethod('a-b.trycloudflare.com'), 'POST');
  assert.equal(liveMethod('jogo.exemplo.com'), 'GET');
  assert.equal(liveMethod(undefined), 'GET');
  assert.equal(await (await fetch(`${at}/v1/matches/7/live`, { method: 'POST' })).text(), 'data: GET\n\n');
});
test('backend fora do ar vira 502', async () => {
  const gone = createServer(), url = await open(gone); await new Promise((ok) => gone.close(ok));
  const s = site(join(dir, 'web'), url), here = await open(s);
  assert.equal((await fetch(`${here}/v1/x`)).status, 502);
  s.closeAllConnections(); s.close();
});
