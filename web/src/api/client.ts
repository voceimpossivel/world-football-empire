import { routes, type ErrorCode, type Routes } from './v1.gen.ts';

/** Códigos do servidor mais os que só o cliente conhece. */
export type FailureCode = ErrorCode | 'offline' | 'bad_response';

/** Falhas do jogo, em que o número do pedido ajuda o suporte. O resto é recusa normal (valor alto, janela fechada), e o número só parece defeito. */
const FAULTS: readonly FailureCode[] = ['internal', 'bad_response', 'invalid_request', 'route_not_found', 'login_unavailable', 'match_server_unavailable'];
export const supportId = (e: unknown): string | null => (e instanceof ApiError && FAULTS.includes(e.code) ? e.requestId : null);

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

/** Corpo vazio é undefined; o que não é JSON é nulo. */
const parsed = (text: string): unknown => { try { return text ? JSON.parse(text) as unknown : undefined; } catch { return null; } };
function failureOf(res: Response, body: unknown): ApiError {
  const p = body as { code?: ErrorCode; requestId?: string; fields?: string[] } | null | undefined;
  // Proxy no ar e API fora: o corpo não é o nosso formato de erro.
  if (res.ok || !p?.code) return new ApiError(res.status >= 502 && res.status <= 504 ? 'offline' : 'bad_response', { requestId: res.headers.get('x-request-id') });
  return new ApiError(p.code, { requestId: p.requestId ?? null, fields: p.fields ?? [], retryAfter: Number(res.headers.get('retry-after')) || null });
}

type LiveStream = Routes['watchMatch']['stream'];
export type LiveMessage = { [K in keyof LiveStream]: { event: K; data: LiveStream[K] } }[keyof LiveStream];

/** Separa mensagens de Server-Sent Events. Devolve as completas e guarda o resto. */
export function sseParser(): (chunk: string) => { id: string | null; event: string; data: string }[] {
  let rest = '';
  return (chunk) => {
    const parts = (rest + chunk).split('\n\n');
    rest = parts.pop()!;
    return parts.flatMap((part) => {
      const f = new Map(part.split('\n').map((l) => { const at = l.indexOf(':'); return [l.slice(0, at), l.slice(at + 1).replace(/^ /, '')] as const; }));
      const event = f.get('event'), data = f.get('data');
      return event && data !== undefined ? [{ id: f.get('id') ?? null, event, data }] : [];
    });
  };
}

/** O túnel sorteado do Cloudflare segura a resposta de um GET até o fim; a de um POST ele repassa na hora. site.ts desfaz a troca. */
export const liveMethod = (host: string | undefined): 'GET' | 'POST' => (host?.endsWith('.trycloudflare.com') ? 'POST' : 'GET');

/** Sem nada por este tempo, a conexão morreu calada. A partida manda dez mensagens por segundo. */
const SILENCE = 10_000;
/** Uma conexão da transmissão, do começo ao fim. Termina sem erro quando a conexão acaba, com ou sem `end`. */
export async function watchMatch(o: { matchId: string; token: string | null; since: string | null; signal: AbortSignal; onMessage: (m: LiveMessage, id: string | null) => void; onUnauthenticated: (token: string) => void; fetch?: typeof fetch }): Promise<void> {
  const quiet = new AbortController();
  let timer = setTimeout(() => quiet.abort(), TIMEOUT);
  const signal = AbortSignal.any([o.signal, quiet.signal]);
  try {
    const res = await (o.fetch ?? fetch)(routes.watchMatch.path.replace('{matchId}', encodeURIComponent(o.matchId)), {
      method: liveMethod(globalThis.location?.hostname), signal, credentials: 'omit', headers: { ...(o.token ? { authorization: `Bearer ${o.token}` } : {}), ...(o.since ? { 'last-event-id': o.since } : {}) },
    });
    if (!res.ok || !res.body) {
      const e = failureOf(res, parsed(await res.text()));
      if (e.code === 'unauthenticated' && o.token) o.onUnauthenticated(o.token);
      throw e;
    }
    const parse = sseParser(), text = new TextDecoder(), reader = res.body.getReader();
    for (;;) {
      clearTimeout(timer);
      timer = setTimeout(() => quiet.abort(), SILENCE);
      const { done, value } = await reader.read();
      if (done) return;
      for (const m of parse(text.decode(value, { stream: true }))) o.onMessage({ event: m.event, data: JSON.parse(m.data) } as LiveMessage, m.id);
    }
  } catch (e) {
    if (e instanceof ApiError || o.signal.aborted) throw e;
    throw new ApiError('offline');
  } finally { clearTimeout(timer); }
}

/** O servidor desfez ou nem começou: repetir é seguro e quase sempre resolve. Espera longa volta para a pessoa decidir. */
const RETRIES = 2, LONGEST_WAIT = 2;
const againIn = (e: ApiError): number | null => (e.code === 'conflict' ? 150 + Math.random() * 350 : e.code === 'rate_limited' && (e.retryAfter ?? 1) <= LONGEST_WAIT ? (e.retryAfter ?? 1) * 1000 : null);

export function createClient(o: { token: () => string | null; onUnauthenticated: (token: string) => void; fetch?: typeof fetch; base?: string }): Call {
  const send = o.fetch ?? ((...a: Parameters<typeof fetch>) => fetch(...a));
  const once: Call = async (name, args) => {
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
    const out = parsed(text);
    if (res.ok && out !== null) return out as never;
    const e = failureOf(res, out);
    if (e.code === 'unauthenticated' && token) o.onUnauthenticated(token);
    throw e;
  };
  return async (name, args) => {
    for (let left = RETRIES; ; left--) {
      try { return await once(name, args); }
      catch (e) {
        const wait = left && e instanceof ApiError ? againIn(e) : null;
        if (wait === null) throw e;
        await new Promise((ok) => setTimeout(ok, wait));
        if (args.signal?.aborted) throw e;
      }
    }
  };
}
