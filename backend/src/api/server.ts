import { createServer, type IncomingMessage, type Server } from 'node:http';
import { randomUUID } from 'node:crypto';
import type { z } from 'zod';
import type { Db } from '../platform/db.ts';
import { AppError, toProblem } from '../platform/errors.ts';
import { RateLimiter } from '../platform/rate-limit.ts';
import * as identity from '../modules/identity/contract.ts';
import { rolesOf } from '../modules/permissions/contract.ts';
import { beat } from '../modules/multiplayer/contract.ts';
import { submitCommand } from '../modules/matches/contract.ts';
import * as reads from '../app/reads.ts';
import * as management from '../app/management.ts';
import { claimClub, releaseClub } from '../app/claims.ts';
import { routes, toEngine, type Routes } from './v1.ts';

export interface Deps {
  db: Db;
  verifyLogin: identity.LoginVerifier;
  /** Relógio do servidor de partida (etapa 28). null quando não há partida ao vivo em execução. */
  currentTick: (matchId: string) => Promise<number | null>;
  /** Ligue somente atrás de um proxy próprio que acrescente X-Forwarded-For. */
  trustProxy?: boolean;
  loginLimit?: RateLimiter;
  userLimit?: RateLimiter;
  logError?: (requestId: string, e: unknown) => void;
}
type Out<T> = T extends z.ZodType ? z.infer<T> : void;
type Handlers = { [K in keyof Routes]: (c: { params: z.infer<Routes[K]['params']>; query: z.infer<Routes[K]['query']>; body: Out<Routes[K]['body']>; auth: identity.Session }) => Promise<Out<Routes[K]['response']>> };

const MAX_BODY = 16 * 1024;

async function readJson(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const c of req as AsyncIterable<Buffer>) {
    if ((size += c.length) > MAX_BODY) throw new AppError('payload_too_large');
    chunks.push(c);
  }
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { throw new AppError('invalid_request'); }
}

function readQuery(url: string): Record<string, string> {
  const q = [...new URLSearchParams(url.split('?').slice(1).join('?'))];
  const names = q.map(([k]) => k);
  const twice = names.filter((k, i) => names.indexOf(k) !== i);
  if (twice.length) throw new AppError('invalid_request', [...new Set(twice)]);
  return Object.fromEntries(q);
}

function parse(schema: z.ZodType, v: unknown): unknown {
  const r = schema.safeParse(v);
  if (r.success) return r.data;
  throw new AppError('invalid_request', [...new Set(r.error.issues.map((i) => i.path.join('.')).filter(Boolean))]);
}

const table = Object.entries(routes).map(([name, r]) => ({
  name: name as keyof Routes, r,
  match: new RegExp(`^${r.path.replace(/\{(\w+)\}/g, '(?<$1>[^/]+)')}$`),
}));

export function createApi(deps: Deps): Server {
  const { db } = deps;
  const logError = deps.logError ?? ((id, e) => console.error(id, e));
  const loginLimit = deps.loginLimit ?? new RateLimiter(10, 10 / 60);
  const userLimit = deps.userLimit ?? new RateLimiter(60, 10);

  const handlers: Handlers = {
    createSession: ({ body }) => identity.login(db, deps.verifyLogin, body.loginToken, body.device),
    listSessions: async ({ auth }) => ({ currentId: auth.sessionId, sessions: await identity.listSessions(db, auth.userId) }),
    deleteSession: ({ auth, params }) => identity.logout(db, auth.userId, params.sessionId),
    getMe: ({ auth }) => identity.getProfile(db, auth.userId),
    updateMe: ({ auth, body }) => identity.updateProfile(db, auth.userId, body),
    deleteMe: ({ auth }) => identity.deleteAccount(db, auth.userId),
    exportMe: async ({ auth }) => ({ ...(await identity.exportAccount(db, auth.userId)), roles: await rolesOf(db, auth.userId) }),
    setPresence: ({ auth, body }) => beat(db, auth.userId, body.status),
    getClubPresence: async ({ auth, params }) => await reads.presence(db, auth.userId, params.clubId) as Out<Routes['getClubPresence']['response']>,
    getMyClubs: ({ auth }) => reads.myClubs(db, auth.userId),
    getClub: async ({ params }) => await reads.club(db, params.clubId) as Out<Routes['getClub']['response']>,
    getSquad: async ({ auth, params }) => await reads.squad(db, auth.userId, params.teamId) as Out<Routes['getSquad']['response']>,
    getClubFixtures: ({ params, query: { cursor, ...q } }) => {
      const [day, id] = cursor?.split('_') ?? [];
      return reads.fixtures(db, params.clubId, { ...q, after: day && id ? { day, id } : undefined });
    },
    getClubFinance: async ({ auth, params, query }) => await reads.finance(db, auth.userId, params.clubId, query.cursor, query.limit) as Out<Routes['getClubFinance']['response']>,
    getLineup: ({ auth, params }) => management.getLineup(db, auth.userId, params.teamId),
    putLineup: ({ auth, params, body }) => management.putLineup(db, auth.userId, params.teamId, body),
    getTraining: ({ auth, params }) => management.getTraining(db, auth.userId, params.teamId),
    putTraining: ({ auth, params, body }) => management.putTraining(db, auth.userId, params.teamId, body),
    getClubCompetitions: ({ params }) => reads.clubCompetitions(db, params.clubId),
    getStandings: ({ params }) => reads.editionStandings(db, params.editionId),
    getPlayer: async ({ auth, params }) => await reads.player(db, auth.userId, params.playerId) as Out<Routes['getPlayer']['response']>,
    claimClub: ({ auth, params }) => claimClub(db, auth.userId, params.clubId),
    releaseClub: ({ auth, params }) => releaseClub(db, auth.userId, params.clubId),
    getUniverses: () => reads.universes(db),
    getUniverseClubs: ({ params, query }) => reads.universeClubs(db, params.universeId, query),
    getMatch: ({ auth, params }) => reads.match(db, auth.userId, params.matchId),
    submitCommand: async ({ auth, params, body }) => {
      const tick = await deps.currentTick(params.matchId);
      if (tick === null) throw new AppError('match_server_unavailable');
      return submitCommand(db, { matchId: params.matchId, userId: auth.userId, side: body.side === 'home' ? 0 : 1, clientKey: body.clientKey, ...toEngine(body) }, tick);
    },
  };

  const clientIp = (req: IncomingMessage): string =>
    (deps.trustProxy ? req.headers['x-forwarded-for']?.toString().split(',').at(-1)?.trim() : undefined) ?? req.socket.remoteAddress ?? '?';
  const limit = (l: RateLimiter, key: string): void => {
    const wait = l.take(key);
    if (wait) throw Object.assign(new AppError('rate_limited'), { retryAfter: wait });
  };

  const handle = async (req: IncomingMessage): Promise<{ status: number; body: unknown }> => {
    const path = (req.url ?? '').split('?')[0]!;
    for (const { name, r, match } of table) {
      const m = r.method === req.method && match.exec(path);
      if (!m) continue;
      let auth: identity.Session = { userId: '', sessionId: '' };
      if (r.auth) {
        const token = /^Bearer (\S+)$/.exec(req.headers.authorization ?? '')?.[1];
        const s = token ? await identity.authenticate(db, token) : null;
        if (!s) throw new AppError('unauthenticated');
        auth = s;
        limit(userLimit, s.userId);
      } else limit(loginLimit, clientIp(req));
      const params = parse(r.params, { ...m.groups });
      const query = parse(r.query, readQuery(req.url ?? ''));
      const body = r.body ? parse(r.body, await readJson(req)) : undefined;
      // Os tipos de cada rota são conferidos em Handlers; aqui o nome é dinâmico.
      const out = await (handlers[name] as (c: unknown) => Promise<unknown>)({ params, query, body, auth });
      return { status: r.status, body: r.response ? r.response.parse(out) : undefined };
    }
    throw new AppError('route_not_found');
  };

  return createServer((req, res) => {
    const requestId = randomUUID();
    const send = (status: number, type: string, b: unknown) => {
      if (!req.complete) res.setHeader('connection', 'close');
      res.setHeader('x-request-id', requestId).setHeader('cache-control', 'no-store').setHeader('x-content-type-options', 'nosniff');
      if (b === undefined) res.writeHead(status).end();
      else res.writeHead(status, { 'content-type': type }).end(JSON.stringify(b));
    };
    handle(req).then((r) => send(r.status, 'application/json', r.body), (e: unknown) => {
      const p = toProblem(e, requestId);
      if (p.code === 'internal') logError(requestId, e);
      const wait = (e as { retryAfter?: number } | null)?.retryAfter;
      if (wait) res.setHeader('retry-after', String(wait));
      send(p.status, 'application/problem+json', p);
    });
  });
}
