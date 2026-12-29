import type { TestContext } from 'node:test';
import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { exportJWK, generateKeyPair, SignJWT, type JWTPayload } from 'jose';
import { createApi, type Deps } from '../src/api/server.ts';
import { RateLimiter } from '../src/platform/rate-limit.ts';
import { AppError } from '../src/platform/errors.ts';
import { oidcVerifier } from '../src/modules/identity/contract.ts';
import { submitCommand } from '../src/modules/matches/contract.ts';
import { freshDb, seed } from './support.ts';

export interface Reply { status: number; type: string | null; headers: Headers; body: Record<string, any> }

export const idle = { running: { size: 0 }, watchers: () => 0, lagSeconds: () => 0 };
const gone = async (): Promise<never> => { throw new AppError('match_server_unavailable'); };
/** Sobe a API real em uma porta livre. O verificador de login é falso salvo quando o teste passa outro. */
export async function start(t: TestContext, over: Partial<Deps> = {}) {
  const db = await freshDb(t);
  const s = await seed(db);
  const logged: unknown[] = [];
  for (const [i, u] of s.users.entries()) await db.query('INSERT INTO identity.external_identity (issuer, subject, user_id) VALUES ($1,$2,$3)', ['test', `coach${i}`, u]);
  const api = createApi({
    db, logError: (_, e) => logged.push(e),
    live: { submit: (c) => submitCommand(db, c, 200), attend: gone, watch: gone, mayWatch: gone, ...idle },
    verifyLogin: async (token) => ({ issuer: 'test', subject: token.split('.')[0]! }),
    loginLimit: new RateLimiter(1000, 1000), userLimit: new RateLimiter(1000, 1000), ...over,
  });
  await new Promise<void>((ok) => api.listen(0, '127.0.0.1', ok));
  t.after(() => { api.closeAllConnections(); api.close(); });
  const url = `http://127.0.0.1:${(api.address() as AddressInfo).port}`;
  const call = async (method: string, path: string, o: { token?: string | null; body?: unknown; raw?: string; headers?: Record<string, string> } = {}): Promise<Reply> => {
    const payload = o.raw ?? (o.body === undefined ? undefined : JSON.stringify(o.body));
    const r = await fetch(url + path, { method, headers: { ...(o.token ? { authorization: `Bearer ${o.token}` } : {}), ...o.headers }, ...(payload === undefined ? {} : { body: payload }) });
    const text = await r.text();
    return { status: r.status, type: r.headers.get('content-type'), headers: r.headers, body: text ? JSON.parse(text) : {} };
  };
  const login = async (subject: string, device = 'teste'): Promise<string> => {
    const r = await call('POST', '/v1/sessions', { body: { loginToken: `${subject}.${randomUUID()}`, device } });
    if (r.status !== 201) throw new Error(`login: ${r.status} ${JSON.stringify(r.body)}`);
    return r.body['token'];
  };
  return { db, s, call, login, logged };
}

/** Provedor OpenID de verdade em miniatura: chaves reais, assinatura real, JWKS por HTTP. */
export async function provider(t: TestContext) {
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
