// Um servidor de partidas do laboratório de carga. Recebe ordens do orquestrador por IPC.
import { randomUUID } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { monitorEventLoopDelay } from 'node:perf_hooks';
import { connect } from '../src/platform/db.ts';
import { LiveMatches } from '../src/modules/matches/contract.ts';
import { createApi } from '../src/api/server.ts';
import { RateLimiter } from '../src/platform/rate-limit.ts';

const { url, capacity, user, orderEveryMs, attendEveryMs, serve } = JSON.parse(process.argv[2]!) as { url: string; capacity: number; user: string; orderEveryMs: number; attendEveryMs: number; serve?: boolean };
const failures: string[] = [];
let resumed = 0;
const db = connect(url);
const live = new LiveMatches(db, { capacity, log: (m, e) => { if (/retomada/.test(m)) resumed++; else failures.push(`${m} ${e instanceof Error ? e.message : ''}`); } });
let lags: number[] = [], orders: number[] = [], refused = 0;
const loop = monitorEventLoopDelay({ resolution: 10 });
loop.enable();
live.start(500);
setInterval(() => { for (const l of live.lags()) lags.push(l * 1000); }, 200);

/** Espalha uma ação por partida ao longo do período, em vez de rajadas. */
function spread(everyMs: number, act: (id: string) => Promise<unknown>): void {
  if (!everyMs) return;
  const due = new Map<string, number>();
  setInterval(() => {
    const now = performance.now();
    for (const id of live.running.keys()) {
      const at = due.get(id) ?? now + Math.random() * everyMs;
      if (at <= now) { due.set(id, at + everyMs); act(id).catch(() => { refused++; }); } else due.set(id, at);
    }
  }, 20);
}
let n = 0;
spread(orderEveryMs, async (matchId) => {
  const t0 = performance.now();
  // Mistura de linha, largura, intensidade e, a cada dez, uma troca (que o motor pode recusar).
  const k = n++, sub = k % 10 === 9;
  await live.submit({ matchId, userId: user, side: 0, clientKey: randomUUID(), type: sub ? 4 : 1 + (k % 3), a: sub ? k % 11 : k % 101, b: sub ? 11 + (k % 5) : 0 });
  orders.push(performance.now() - t0);
});
spread(attendEveryMs, (id) => live.attend(id, user, 0));

// Com espectadores, a API de verdade atende por HTTP. Os tetos por pessoa sobem porque o laboratório usa uma conta só.
if (serve) {
  const free = new RateLimiter(1e9, 1e9);
  const api = createApi({ db, live, verifyLogin: async () => ({ issuer: 'lab', subject: 'lab' }), loginLimit: free, userLimit: free, strangerLimit: free, maxStreams: 1e6, maxStreamsPerUser: 1e6 });
  api.listen(0, '127.0.0.1', () => process.send!({ port: (api.address() as AddressInfo).port }));
}

process.on('message', (m) => {
  if (m === 'matches') { process.send!([...live.running.keys()]); return; }
  if (m === 'reset') { lags = []; orders = []; refused = 0; failures.length = 0; loop.reset(); return; }
  process.send!({ running: live.running.size, resumed, lags, orders, refused, failures: failures.slice(0, 5), failed: failures.length, loopP99: loop.percentile(99) / 1e6 });
});
