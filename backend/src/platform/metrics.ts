import { createServer, type Server } from 'node:http';
import { hostname } from 'node:os';
import { monitorEventLoopDelay } from 'node:perf_hooks';

/** Nome deste servidor nos registros. Não vai em rótulo: quem coleta já sabe de onde leu. */
export const SERVER_NAME = (process.env['WFE_SERVER_NAME'] || hostname()).slice(0, 100);

/**
 * Métricas do processo no formato de texto do Prometheus. Rótulo só com valor de lista fechada: rota, código,
 * resultado. Nunca id de partida, usuário ou token. O teto por métrica é uma segunda barreira contra engano.
 */
const MAX_SERIES = 200;
type Labels = Record<string, string>;
const collectors = new Map<string, () => string[] | Promise<string[]>>();

const escape = (v: string): string => v.replace(/[\\\n"]/g, (c) => (c === '\n' ? '\\n' : `\\${c}`));
const text = (l: Labels): string => Object.entries(l).map(([k, v]) => `${k}="${escape(v)}"`).join(',');
const line = (name: string, labels: string, v: number): string => `${name}${labels && `{${labels}}`} ${Number.isFinite(v) ? v : 'NaN'}`;

function register(name: string, help: string, type: string, lines: () => string[] | Promise<string[]>): void {
  if (collectors.has(name)) throw new Error(`metric ${name} registered twice`);
  collectors.set(name, async () => [`# HELP ${name} ${help}`, `# TYPE ${name} ${type}`, ...(await lines())]);
}
/** Série do rótulo; passado o teto, tudo cai em uma série "other". */
function series<T>(all: Map<string, T>, labels: Labels, make: () => T): T {
  let k = text(labels);
  if (!all.has(k) && all.size >= MAX_SERIES) k = text(Object.fromEntries(Object.keys(labels).map((n) => [n, 'other'])));
  let s = all.get(k);
  if (s === undefined) all.set(k, s = make());
  return s;
}

export function counter(name: string, help: string) {
  const all = new Map<string, { n: number }>();
  register(name, help, 'counter', () => [...all].map(([l, v]) => line(name, l, v.n)));
  return { inc: (labels: Labels = {}, by = 1): void => { series(all, labels, () => ({ n: 0 })).n += by; } };
}

export function histogram(name: string, help: string, buckets: readonly number[]) {
  const all = new Map<string, { counts: number[]; sum: number; n: number }>();
  register(name, help, 'histogram', () => [...all].flatMap(([l, s]) => {
    let total = 0;
    const le = (v: string, n: number): string => line(`${name}_bucket`, `${l && `${l},`}le="${v}"`, n);
    return [...buckets.map((b, i) => le(String(b), total += s.counts[i]!)), le('+Inf', s.n), line(`${name}_sum`, l, s.sum), line(`${name}_count`, l, s.n)];
  }));
  return {
    observe(seconds: number, labels: Labels = {}): void {
      const s = series(all, labels, () => ({ counts: buckets.map(() => 0), sum: 0, n: 0 }));
      const i = buckets.findIndex((b) => seconds <= b);
      if (i >= 0) s.counts[i]!++;
      s.sum += seconds; s.n++;
    },
  };
}

/** Valor lido na hora da coleta. */
export function gauge(name: string, help: string, read: () => number | [Labels, number][] | Promise<[Labels, number][]>): void {
  register(name, help, 'gauge', async () => {
    const v = await read();
    return typeof v === 'number' ? [line(name, '', v)] : v.map(([l, n]) => line(name, text(l), n));
  });
}

export const LATENCY = [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10] as const;
export const internalErrors = counter('wfe_internal_errors_total', 'Defeitos registrados, por origem.');

/** Memória e atraso do event loop. O atraso é o da janela desde a coleta anterior. */
export function processMetrics(): void {
  gauge('process_resident_memory_bytes', 'Memória residente.', () => process.memoryUsage.rss());
  gauge('nodejs_heap_used_bytes', 'Heap do V8 em uso.', () => process.memoryUsage().heapUsed);
  gauge('process_uptime_seconds', 'Tempo desde o início do processo.', () => process.uptime());
  const h = monitorEventLoopDelay({ resolution: 10 });
  h.enable();
  gauge('wfe_event_loop_delay_seconds', 'Intervalo entre voltas do event loop desde a coleta anterior; ocioso, fica perto de 0.01.', () => {
    const out: [Labels, number][] = h.count ? [[{ stat: 'p50' }, h.percentile(50) / 1e9], [{ stat: 'p99' }, h.percentile(99) / 1e9], [{ stat: 'max' }, h.max / 1e9]] : [];
    h.reset();
    return out;
  });
}

/** Coletor que falha some da resposta, sem derrubar os outros. */
export async function render(): Promise<string> {
  const parts = await Promise.all([...collectors.values()].map(async (c) => { try { return await c(); } catch { return []; } }));
  return `${parts.flat().join('\n')}\n`;
}

export const within = <T>(ms: number, p: Promise<T>): Promise<T> => {
  let timer: NodeJS.Timeout;
  return Promise.race([p, new Promise<never>((_, no) => { timer = setTimeout(() => no(new Error(`no answer in ${ms} ms`)), ms); })]).finally(() => clearTimeout(timer));
};

/** Servidor à parte, sem autenticação: não o exponha fora da máquina ou da rede interna. `notReady` devolve o que falta. */
export function metricsServer(notReady: () => Promise<string | null>): Server {
  return createServer({ requestTimeout: 5000, headersTimeout: 5000 }, async (req, res) => {
    const reply = (status: number, body: string): void => { res.writeHead(status, { 'content-type': 'text/plain; version=0.0.4; charset=utf-8', 'cache-control': 'no-store' }).end(body); };
    if (req.method !== 'GET') return reply(405, 'use GET\n');
    if (req.url === '/healthz') return reply(200, 'ok\n');
    if (req.url === '/metrics') return reply(200, await render());
    if (req.url !== '/readyz') return reply(404, 'rotas: /metrics /healthz /readyz\n');
    const missing = await notReady().catch(() => 'banco inalcançável');
    reply(missing ? 503 : 200, `${missing ?? 'ok'}\n`);
  });
}
