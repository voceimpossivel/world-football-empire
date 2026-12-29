import { createServer, type IncomingMessage, type Server } from 'node:http';
import { randomUUID } from 'node:crypto';
import type { z } from 'zod';
import type { Db } from '../platform/db.ts';
import { AppError, toProblem } from '../platform/errors.ts';
import { submitCommand } from '../modules/matches/contract.ts';
import { Command, CommandAck, MatchParams, toEngine } from './v1.ts';

export interface Deps {
  db: Db;
  /** Etapa 02 fornece a implementação real. Devolve o usuário ou null. */
  authenticate: (req: IncomingMessage) => Promise<string | null>;
  /** Relógio do servidor de partida (etapa 28). null quando não há partida ao vivo em execução. */
  currentTick: (matchId: string) => Promise<number | null>;
  logError?: (requestId: string, e: unknown) => void;
}
const MAX_BODY = 16 * 1024;

async function body(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const c of req as AsyncIterable<Buffer>) {
    if ((size += c.length) > MAX_BODY) throw new AppError('payload_too_large');
    chunks.push(c);
  }
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { throw new AppError('invalid_request'); }
}

function parse<T>(schema: z.ZodType<T>, v: unknown): T {
  const r = schema.safeParse(v);
  if (r.success) return r.data;
  throw new AppError('invalid_request', [...new Set(r.error.issues.map((i) => i.path.join('.')).filter(Boolean))]);
}

export function createApi(deps: Deps): Server {
  const logError = deps.logError ?? ((id, e) => console.error(id, e));
  const handle = async (req: IncomingMessage): Promise<{ status: number; body: unknown }> => {
    const path = (req.url ?? '').split('?')[0]!;
    const m = /^\/v1\/matches\/([^/]+)\/commands$/.exec(path);
    if (!m || req.method !== 'POST') throw new AppError('route_not_found');
    const userId = await deps.authenticate(req);
    if (!userId) throw new AppError('unauthenticated');
    const { matchId } = parse(MatchParams, { matchId: m[1] });
    const cmd = parse(Command, await body(req));
    const tick = await deps.currentTick(matchId);
    if (tick === null) throw new AppError('match_server_unavailable');
    const ack = await submitCommand(deps.db, { matchId, userId, side: cmd.side === 'home' ? 0 : 1, clientKey: cmd.clientKey, ...toEngine(cmd) }, tick);
    return { status: 202, body: CommandAck.parse(ack) };
  };
  return createServer((req, res) => {
    const requestId = randomUUID();
    const send = (status: number, type: string, b: unknown) => {
      if (!req.complete) res.setHeader('connection', 'close');
      res.writeHead(status, { 'content-type': type, 'x-request-id': requestId, 'cache-control': 'no-store' }).end(JSON.stringify(b));
    };
    handle(req).then((r) => send(r.status, 'application/json', r.body), (e: unknown) => {
      const p = toProblem(e, requestId);
      if (p.code === 'internal') logError(requestId, e);
      send(p.status, 'application/problem+json', p);
    });
  });
}
