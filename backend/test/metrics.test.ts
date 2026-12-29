import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import type { AddressInfo } from 'node:net';
import { networkInterfaces } from 'node:os';
import { connect } from '../src/platform/db.ts';
import { counter, gauge, histogram, metricsServer, render, within } from '../src/platform/metrics.ts';
import { notReady } from '../src/app/ops.ts';
import { kickOff } from '../src/modules/matches/contract.ts';
import { freshDb, seed } from './support.ts';

const lines = async (prefix: string) => (await render()).split('\n').filter((l) => l.startsWith(prefix));

test('formato de texto: histograma cumulativo, escape e teto de séries', async () => {
  const c = counter('t_c_total', 'x'), h = histogram('t_h', 'x', [0.1, 1]);
  c.inc({ a: 'aspas " barra \\ linha\n' }, 2);
  assert.deepEqual(await lines('t_c_total'), ['t_c_total{a="aspas \\" barra \\\\ linha\\n"} 2']);
  for (const v of [0.1, 0.5, 7]) h.observe(v, { r: 'x' });
  assert.deepEqual(await lines('t_h'), ['t_h_bucket{r="x",le="0.1"} 1', 't_h_bucket{r="x",le="1"} 2', 't_h_bucket{r="x",le="+Inf"} 3', 't_h_sum{r="x"} 7.6', 't_h_count{r="x"} 3']);
  for (let i = 0; i < 1000; i++) c.inc({ a: String(i) });
  const all = await lines('t_c_total');
  assert.equal(all.length, 201);
  assert.ok(all.includes('t_c_total{a="other"} 801'));
  gauge('t_broken', 'x', () => { throw new Error(); });
  assert.deepEqual(await lines('t_broken'), []);
  assert.equal((await lines('t_h_count')).length, 1); // um coletor quebrado não esconde os outros
  assert.throws(() => counter('t_h', 'x'), /twice/);
});

test('/readyz: pronto só com o banco alcançável e migrado; /healthz não depende do banco', async (t) => {
  const db = await freshDb(t);
  let use = db;
  const dead = connect('postgresql://wfe@127.0.0.1:1/x');
  const http = metricsServer(() => within(500, notReady(use)));
  await new Promise<void>((ok) => http.listen(0, '127.0.0.1', ok));
  t.after(async () => { http.closeAllConnections(); http.close(); await dead.end(); });
  const get = async (p: string) => { const r = await fetch(`http://127.0.0.1:${(http.address() as AddressInfo).port}${p}`); return [r.status, (await r.text()).trim()]; };
  assert.deepEqual(await get('/readyz'), [200, 'ok']);
  await db.query(`DELETE FROM public.schema_migration WHERE name = '0005_match_continuity.sql'`);
  assert.deepEqual(await get('/readyz'), [503, 'migrações pendentes: 0005_match_continuity.sql']);
  await db.query('DROP TABLE public.schema_migration');
  assert.deepEqual(await get('/readyz'), [503, 'banco sem migrações']);
  use = dead;
  assert.deepEqual(await get('/readyz'), [503, 'banco inalcançável']);
  assert.deepEqual(await get('/healthz'), [200, 'ok']);
  assert.equal((await get('/outra'))[0], 404);
});

test('processo real: métricas de uma partida em andamento, em outra porta, sem dado que identifique', async (t) => {
  const db = await freshDb(t);
  const s = await seed(db);
  const token = `wfe_s_${'k'.repeat(43)}`;
  await db.query(`INSERT INTO identity.session (user_id, token_hash, login_token_hash, device, expires_at) VALUES ($1,$2,'x','d',now() + interval '1 day')`, [s.users[0], createHash('sha256').update(token).digest()]);
  await kickOff(db, s.match);
  const url = (db.options as { connectionString: string }).connectionString;
  const env = { ...process.env, WFE_DATABASE_URL: url, WFE_OIDC_ISSUER: 'https://login.test', WFE_OIDC_AUDIENCE: 'wfe', WFE_OIDC_JWKS_URL: 'http://127.0.0.1:1/', PORT: '18475', WFE_METRICS_PORT: '18476', WFE_SERVER_NAME: 'servidor-a' };
  const child = spawn(process.execPath, [new URL('../src/app/main.ts', import.meta.url).pathname], { env, stdio: ['ignore', 'pipe', 'inherit'] });
  t.after(() => child.kill('SIGKILL'));
  await once(child.stdout, 'data');
  const scrape = async () => (await fetch('http://127.0.0.1:18476/metrics')).text();
  const value = (text: string, name: string) => Number(text.split('\n').find((l) => l.startsWith(`${name} `))?.split(' ')[1]);
  while (value(await scrape(), 'wfe_live_matches') !== 1) await new Promise((r) => setTimeout(r, 20));

  const path = `http://127.0.0.1:18475/v1/matches/${s.match}/commands`;
  const send = async (auth: string, side: string, clientKey: string = randomUUID()) => (await fetch(path, { method: 'POST', headers: { authorization: `Bearer ${auth}` }, body: JSON.stringify({ clientKey, side, type: 'set_line', value: 60 }) })).status;
  const key = randomUUID();
  assert.deepEqual([await send(token, 'home', key), await send(token, 'home', key), await send(token, 'away'), await send('x', 'home')], [202, 202, 403, 401]);
  await new Promise((r) => setTimeout(r, 300));

  const m = await scrape();
  for (const [name, v] of Object.entries({
    'wfe_http_requests_total{route="submitCommand",status="202"}': 2, 'wfe_http_request_seconds_count{route="submitCommand"}': 4,
    'wfe_http_errors_total{code="forbidden"}': 1, 'wfe_http_errors_total{code="unauthenticated"}': 1,
    'wfe_orders_total{result="written"}': 1, 'wfe_orders_total{result="replayed"}': 1, 'wfe_orders_total{result="refused"}': 1, 'wfe_order_write_seconds_count': 1,
    'wfe_events_pending{consumer="permissions"}': 0, 'wfe_events_pending{consumer="multiplayer"}': 0, 'wfe_db_pool_waiting': 0,
  })) assert.equal(value(m, name), v, name);
  assert.ok(value(m, 'process_resident_memory_bytes') > 1e7);
  assert.ok(value(m, 'wfe_simulation_lag_seconds') < 2);
  assert.ok(value(m, 'wfe_event_loop_delay_seconds{stat="max"}') > 0);
  assert.ok(!/internal_errors_total\{/.test(m));
  for (const secret of [token, 'coach0', key, 'Atlético', '/v1/']) assert.ok(!m.includes(secret), secret);
  for (const l of m.split('\n').filter((l2) => l2 && !l2.startsWith('#'))) assert.match(l, /^[a-z_0-9]+(\{([a-z]+="[^"]*",?)+\})? [-0-9.e+]+$/);
  assert.equal((await db.query('SELECT server FROM matches.live')).rows[0].server, 'servidor-a');
  const outside = Object.values(networkInterfaces()).flat().find((i) => i && !i.internal && i.family === 'IPv4');
  if (outside) await assert.rejects(fetch(`http://${outside.address}:18476/healthz`)); // só a própria máquina
  assert.equal((await fetch('http://127.0.0.1:18475/metrics')).status, 404);           // e nunca pela API pública
  const end = once(child, 'exit');
  child.kill('SIGTERM');
  assert.equal((await end)[0], 0);
});
