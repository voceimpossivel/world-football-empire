import type { TestContext } from 'node:test';
import { randomUUID } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { createApi, type Deps } from '../src/api/server.ts';
import { RateLimiter } from '../src/platform/rate-limit.ts';
import { AppError } from '../src/platform/errors.ts';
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
