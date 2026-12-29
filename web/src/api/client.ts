import { routes, type ErrorCode, type Routes } from './v1.gen.ts';

/** Códigos do servidor mais os que só o cliente conhece. */
export type FailureCode = ErrorCode | 'offline' | 'bad_response';

export class ApiError extends Error {
  readonly code: FailureCode;
  readonly requestId: string | null;
  readonly fields: string[];
  readonly retryAfter: number | null;
  constructor(code: FailureCode, o: { requestId?: string | null; fields?: string[]; retryAfter?: number | null } = {}) {
    super(code);
    this.code = code;
    this.requestId = o.requestId ?? null;
    this.fields = o.fields ?? [];
    this.retryAfter = o.retryAfter ?? null;
  }
}

type Part<N extends string, T> = Record<string, never> extends T ? { [k in N]?: T } : { [k in N]: T };
/** O que identifica uma leitura: os parâmetros do endereço e os da consulta. */
export type Reading<K extends keyof Routes> = Part<'params', Routes[K]['params']> & Part<'query', Routes[K]['query']>;
type Args<K extends keyof Routes> = { signal?: AbortSignal } & Reading<K> & (Routes[K]['body'] extends undefined ? { body?: undefined } : { body: Routes[K]['body'] });

export type Call = <K extends keyof Routes>(name: K, args: Args<K>) => Promise<Routes[K]['response']>;

const TIMEOUT = 15_000;

export function createClient(o: { token: () => string | null; onUnauthenticated: (token: string) => void; fetch?: typeof fetch; base?: string }): Call {
  const send = o.fetch ?? ((...a: Parameters<typeof fetch>) => fetch(...a));
  return async (name, args) => {
    const r = routes[name];
    const params = (args.params ?? {}) as Record<string, string>;
    const path = r.path.replace(/\{(\w+)\}/g, (_, k: string) => encodeURIComponent(params[k]!));
    const query = new URLSearchParams(Object.entries((args.query ?? {}) as Record<string, string | undefined>).filter((e): e is [string, string] => e[1] !== undefined));
    const token = r.auth ? o.token() : null;
    const timeout = AbortSignal.timeout(TIMEOUT);
    let res: Response, text: string;
    try {
      res = await send(`${o.base ?? ''}${path}${query.size ? `?${query}` : ''}`, {
        method: r.method, signal: args.signal ? AbortSignal.any([args.signal, timeout]) : timeout, credentials: 'omit',
        headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...(args.body === undefined ? {} : { 'content-type': 'application/json' }) },
        ...(args.body === undefined ? {} : { body: JSON.stringify(args.body) }),
      });
      text = await res.text();
    } catch (e) {
      if (args.signal?.aborted) throw e;
      throw new ApiError('offline');
    }
    let json: unknown;
    try { json = text ? JSON.parse(text) : undefined; } catch { json = null; }
    if (res.ok && json !== null) return json as never;
    const p = json as { code?: ErrorCode; requestId?: string; fields?: string[] } | null | undefined;
    if (res.ok || !p?.code) {
      // Proxy no ar e API fora: o corpo não é o nosso formato de erro.
      throw new ApiError(res.status >= 502 && res.status <= 504 ? 'offline' : 'bad_response', { requestId: res.headers.get('x-request-id') });
    }
    if (p.code === 'unauthenticated' && token) o.onUnauthenticated(token);
    throw new ApiError(p.code, { requestId: p.requestId ?? null, fields: p.fields ?? [], retryAfter: Number(res.headers.get('retry-after')) || null });
  };
}
