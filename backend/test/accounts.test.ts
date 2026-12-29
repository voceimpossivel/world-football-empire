import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { exportJWK, generateKeyPair, SignJWT, type JWTPayload } from 'jose';
import { oidcVerifier } from '../src/modules/identity/contract.ts';
import { RateLimiter } from '../src/platform/rate-limit.ts';
import { runConsumers } from '../src/app/consumers.ts';
import { start } from './api-support.ts';
import { freshDb } from './support.ts';

/** Provedor OpenID de verdade em miniatura: chaves reais, assinatura real, JWKS por HTTP. */
async function provider(t: TestContext) {
  const good = await generateKeyPair('ES256'), evil = await generateKeyPair('ES256');
  const jwk = { ...(await exportJWK(good.publicKey)), kid: 'k1', alg: 'ES256' };
  const http = createServer((_, res) => res.setHeader('content-type', 'application/json').end(JSON.stringify({ keys: [jwk] })));
  await new Promise<void>((ok) => http.listen(0, '127.0.0.1', ok));
  t.after(() => { http.closeAllConnections(); http.close(); });
  const jwksUrl = `http://127.0.0.1:${(http.address() as AddressInfo).port}/jwks`;
  const now = () => Math.floor(Date.now() / 1000);
  const sign = (claims: JWTPayload = {}, forged = false) =>
    new SignJWT({ iss: 'https://login.test', aud: 'wfe', sub: 'ana', iat: now(), exp: now() + 300, jti: randomUUID(), ...claims })
      .setProtectedHeader({ alg: 'ES256', kid: 'k1' }).sign(forged ? evil.privateKey : good.privateKey);
  return { jwksUrl, sign, now, verifier: oidcVerifier({ issuer: 'https://login.test', audience: 'wfe', jwksUrl }) };
}

test('login: assinatura, emissor, público, validade e uso único', async (t) => {
  const p = await provider(t);
  const { call, db } = await start(t, { verifyLogin: p.verifier });
  const login = (loginToken: string) => call('POST', '/v1/sessions', { body: { loginToken, device: 'Celular' } });
  const jwt = await p.sign();
  const first = await login(jwt);
  assert.equal(first.status, 201);
  assert.equal(first.body['created'], true);
  assert.equal((await login(jwt)).body['code'], 'login_token_used');
  const again = await login(await p.sign());
  assert.deepEqual([again.body['created'], again.body['userId']], [false, first.body['userId']]);

  const [head, , sig] = jwt.split('.');
  const none = `${Buffer.from('{"alg":"none"}').toString('base64url')}.${jwt.split('.')[1]}.`;
  const bad: Record<string, string> = {
    'outra chave': await p.sign({}, true), 'outro emissor': await p.sign({ iss: 'https://x' }), 'outro público': await p.sign({ aud: 'outro-app' }),
    vencido: await p.sign({ iat: p.now() - 900, exp: p.now() - 600 }), antigo: await p.sign({ iat: p.now() - 3600, exp: p.now() + 3600 }),
    adulterado: `${head}.${Buffer.from('{"sub":"beto"}').toString('base64url')}.${sig}`, 'sem assinatura': none, lixo: 'abc',
  };
  for (const [name, token] of Object.entries(bad)) {
    const r = await login(token);
    assert.deepEqual([r.status, r.body['code']], [401, 'login_token_invalid'], name);
  }
  // O banco guarda só o hash do token de sessão.
  const { rows } = await db.query<{ r: string }>('SELECT row_to_json(s)::text r FROM identity.session s');
  assert.ok(rows.length === 2 && rows.every((x) => !x.r.includes(first.body['token'])));
});

test('token no formato do Supabase Auth é aceito com a configuração de .env.example', async (t) => {
  const p = await provider(t);
  const conf = Object.fromEntries(readFileSync(new URL('../.env.example', import.meta.url), 'utf8').split('\n').filter((l) => /^WFE_/.test(l)).map((l) => l.split(/=(.*)/s).slice(0, 2)));
  const verify = oidcVerifier({ issuer: conf['WFE_OIDC_ISSUER'], audience: conf['WFE_OIDC_AUDIENCE'], jwksUrl: p.jwksUrl });
  const sub = randomUUID();
  const claims = { iss: conf['WFE_OIDC_ISSUER'], aud: 'authenticated', sub, role: 'authenticated', aal: 'aal1', session_id: randomUUID(), email: 'a@example.com', is_anonymous: false };
  assert.deepEqual(await verify(await p.sign(claims)), { issuer: conf['WFE_OIDC_ISSUER'], subject: sub });
  // Chave simétrica (modelo antigo do Supabase) nunca é aceita.
  const hs = await new SignJWT(claims).setProtectedHeader({ alg: 'HS256', kid: 'k1' }).setIssuedAt().setExpirationTime('5m').sign(new TextEncoder().encode('x'.repeat(32)));
  await assert.rejects(verify(hs), /login_token_invalid/);
});

test('provedor fora do ar pede nova tentativa, sem culpar o token', async (t) => {
  const p = await provider(t);
  const { call } = await start(t, { verifyLogin: oidcVerifier({ issuer: 'https://login.test', audience: 'wfe', jwksUrl: 'http://127.0.0.1:1/jwks' }) });
  const r = await call('POST', '/v1/sessions', { body: { loginToken: await p.sign(), device: 'x' } });
  assert.deepEqual([r.status, r.body['code'], r.body['retry']], [503, 'login_unavailable', true]);
});

test('primeiro acesso simultâneo cria uma só conta', async (t) => {
  const { db, login } = await start(t);
  await Promise.all(Array.from({ length: 8 }, () => login('novo')));
  const { rows } = await db.query(`SELECT count(DISTINCT user_id)::int users, (SELECT count(*)::int FROM platform.event WHERE type = 'identity.user_created') events, count(*)::int sessions
    FROM identity.session`);
  assert.deepEqual(rows[0], { users: 1, events: 1, sessions: 8 });
});

test('sessões: listar, revogar na hora, expirar e não tocar nas alheias', async (t) => {
  const { db, call, login } = await start(t);
  const a = await login('coach0', 'Celular'), b = await login('coach0', 'PC'), other = await login('coach1');
  const list = await call('GET', '/v1/sessions', { token: a });
  assert.deepEqual(list.body['sessions'].map((s: { device: string }) => s.device).sort(), ['Celular', 'PC']);
  const idB = (await call('GET', '/v1/sessions', { token: b })).body['currentId'];
  assert.equal((await call('DELETE', `/v1/sessions/${idB}`, { token: other })).body['code'], 'session_not_found');
  assert.equal((await call('GET', '/v1/me', { token: b })).status, 200);
  assert.equal((await call('DELETE', `/v1/sessions/${idB}`, { token: a })).status, 204);
  assert.equal((await call('GET', '/v1/me', { token: b })).status, 401);

  await db.query(`UPDATE identity.session SET last_seen_at = now() - interval '31 days'`);
  assert.equal((await call('GET', '/v1/me', { token: a })).status, 401);
  const c = await login('coach0');
  await db.query('UPDATE identity.session SET expires_at = now()');
  assert.equal((await call('GET', '/v1/me', { token: c })).status, 401);
});

test('usar a sessão atualiza a última atividade', async (t) => {
  const { db, call, login } = await start(t);
  const a = await login('coach0');
  await db.query(`UPDATE identity.session SET last_seen_at = now() - interval '1 day'`);
  await call('GET', '/v1/me', { token: a });
  const { rows } = await db.query(`SELECT last_seen_at > now() - interval '1 minute' fresh FROM identity.session`);
  assert.deepEqual(rows, [{ fresh: true }]);
});

test('perfil: apelido único, sem diferenciar maiúsculas, e validado', async (t) => {
  const { call, login } = await start(t);
  const a = await login('coach0'), b = await login('coach1');
  assert.equal((await call('PATCH', '/v1/me', { token: a, body: { handle: 'João_10', locale: 'es' } })).body['locale'], 'es');
  assert.equal((await call('PATCH', '/v1/me', { token: b, body: { handle: 'joão_10' } })).body['code'], 'handle_taken');
  for (const handle of ['ab', 'com espaço', '<b>oi</b>', 'apagado-1']) assert.equal((await call('PATCH', '/v1/me', { token: b, body: { handle } })).status, 400, handle);
  assert.equal((await call('PATCH', '/v1/me', { token: b, body: { id: '1' } })).status, 400);
});

test('presença: só colegas de clube veem, e ela expira', async (t) => {
  const { db, s, call, login } = await start(t);
  await db.query(`INSERT INTO permissions.club_role VALUES ($1,$2,'youth_coordinator')`, [s.users[1], s.clubs[0]]);
  const a = await login('coach0'), b = await login('coach1'), out = await login('estranho');
  const see = async (token: string) => {
    const r = await call('GET', `/v1/clubs/${s.clubs[0]}/presence`, { token });
    return r.status === 200 ? Object.fromEntries(r.body['members'].map((m: { userId: string; status: string }) => [m.userId, m.status])) : r.body['code'];
  };
  assert.equal((await call('PUT', '/v1/me/presence', { token: b, body: { status: 'in_match' } })).status, 204);
  assert.deepEqual(await see(a), { [s.users[0]!]: 'offline', [s.users[1]!]: 'in_match' });
  assert.equal(await see(out), 'forbidden');
  await db.query(`UPDATE multiplayer.presence SET seen_at = now() - interval '61 seconds'`);
  assert.equal((await see(a))[s.users[1]!], 'offline');
});

test('LGPD: exportar e apagar a conta preserva o histórico sem identificar', async (t) => {
  const { db, s, call, login } = await start(t);
  const a = await login('coach0', 'Celular da Ana');
  const other = await login('coach1');
  await call('PATCH', '/v1/me', { token: a, body: { handle: 'AnaTreina' } });
  await call('PUT', '/v1/me/presence', { token: a, body: { status: 'online' } });
  await call('POST', `/v1/matches/${s.match}/commands`, { token: a, body: { clientKey: randomUUID(), side: 'home', type: 'set_line', value: 60 } });
  const dump = await call('GET', '/v1/me/export', { token: a });
  assert.equal(dump.body['profile'].handle, 'AnaTreina');
  assert.deepEqual([dump.body['identities'].length, dump.body['roles'].length, dump.body['activity'].length], [1, 1, 1]);

  assert.equal((await call('DELETE', '/v1/me', { token: a })).status, 204);
  assert.equal((await call('GET', '/v1/me', { token: a })).status, 401);
  assert.equal(await runConsumers(db), 2);
  assert.equal(await runConsumers(db), 0);
  const { rows } = await db.query(`SELECT (SELECT count(*)::int FROM permissions.club_role WHERE user_id = $1) roles, (SELECT count(*)::int FROM multiplayer.presence WHERE user_id = $1) presence,
    (SELECT count(*)::int FROM matches.command WHERE user_id = $1) commands`, [s.users[0]]);
  assert.deepEqual(rows[0], { roles: 0, presence: 0, commands: 1 });
  // Nenhuma tabela ainda contém o apelido, o aparelho ou o vínculo externo.
  const tables = await db.query<{ t: string }>(`SELECT format('%I.%I', schemaname, tablename) t FROM pg_tables WHERE schemaname NOT IN ('pg_catalog','information_schema')`);
  for (const { t: name } of tables.rows) {
    const hit = await db.query(`SELECT 1 FROM ${name} x WHERE x::text ~ 'AnaTreina|Celular da Ana|coach0'`);
    assert.equal(hit.rowCount, 0, name);
  }
  assert.equal((await call('GET', '/v1/me', { token: other })).status, 200);
  assert.notEqual((await call('GET', '/v1/me', { token: await login('coach0') })).body['id'], s.users[0]); // volta como conta nova
});

test('limite de tentativas de login e de uso', async (t) => {
  const { call, login } = await start(t, { loginLimit: new RateLimiter(3, 0.01), userLimit: new RateLimiter(2, 0.01) });
  const a = await login('coach0');
  // Sem proxy confiável, trocar o cabeçalho não fura o limite.
  const tries = [1, 2, 3].map((i) => call('POST', '/v1/sessions', { body: {}, headers: { 'x-forwarded-for': `10.0.0.${i}` } }));
  assert.deepEqual((await Promise.all(tries)).map((r) => r.status).sort(), [400, 400, 429]);
  const uses = await Promise.all([1, 2, 3].map(() => call('GET', '/v1/me', { token: a })));
  assert.deepEqual(uses.map((r) => r.status).sort(), [200, 200, 429]);
  assert.ok(Number(uses.find((r) => r.status === 429)!.headers.get('retry-after')) > 0);
});

test('todas as rotas não públicas recusam quem não entrou', async (t) => {
  const { call } = await start(t, { strangerLimit: new RateLimiter(1000, 1000) }); // três tentativas por rota passam do limite normal
  const { routes } = await import('../src/api/v1.ts');
  let n = 0;
  for (const r of Object.values(routes)) {
    if (!r.auth) continue;
    n++;
    const path = r.path.replace(/\{\w+\}/g, '1');
    for (const token of [null, 'x', `wfe_s_${'A'.repeat(43)}`]) assert.equal((await call(r.method, path, { token })).status, 401, `${r.method} ${path}`);
  }
  assert.equal(n, 34);
});

test('processo real: entra, reinicia e a sessão continua valendo', async (t) => {
  const p = await provider(t);
  const db = await freshDb(t);
  const url = new URL(process.env['WFE_TEST_DATABASE_URL']!);
  url.pathname = `/${(await db.query<{ d: string }>('SELECT current_database() d')).rows[0]!.d}`;
  const main = new URL('../src/app/main.ts', import.meta.url).pathname;
  const env = { ...process.env, WFE_DATABASE_URL: url.href, WFE_OIDC_ISSUER: 'https://login.test', WFE_OIDC_AUDIENCE: 'wfe', WFE_OIDC_JWKS_URL: p.jwksUrl, PORT: '0' };
  let base = '';
  const boot = async () => {
    const child = spawn(process.execPath, [main], { env, stdio: ['ignore', 'pipe', 'inherit'] });
    t.after(() => child.kill('SIGKILL'));
    const [line] = await once(child.stdout.setEncoding('utf8'), 'data') as [string];
    base = `http://127.0.0.1:${/\d+/.exec(line)![0]}/v1`;
    return child;
  };
  const stop = async (c: Awaited<ReturnType<typeof boot>>) => { const end = once(c, 'exit'); c.kill('SIGTERM'); assert.equal((await end)[0], 0); };
  const a = await boot();
  const r = await fetch(`${base}/sessions`, { method: 'POST', body: JSON.stringify({ loginToken: await p.sign(), device: 'PC' }) });
  assert.equal(r.status, 201);
  const { token, userId } = await r.json() as { token: string; userId: string };
  await stop(a);
  const b = await boot();
  const me = await fetch(`${base}/me`, { headers: { authorization: `Bearer ${token}` } });
  assert.equal((await me.json() as { id: string }).id, userId);
  await stop(b);

  const { WFE_OIDC_ISSUER: _, ...missing } = env;
  const c = spawn(process.execPath, [main], { env: missing, stdio: 'ignore' });
  assert.equal((await once(c, 'exit'))[0], 1); // sem configuração de login, não sobe
});
