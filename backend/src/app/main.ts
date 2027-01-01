import type { AddressInfo } from 'node:net';
import { AI_REPLY } from '../modules/transfers/contract.ts';
import { answerDue } from './replies.ts';
import { fork, type ChildProcess } from 'node:child_process';
import { connect, LIVE_LIMITS, migrate, SERVER_LIMITS } from '../platform/db.ts';
import { oidcVerifier, purgeSessions } from '../modules/identity/contract.ts';
import { createApi } from '../api/server.ts';
import { LiveMatches, purgeReplays } from '../modules/matches/contract.ts';
import { purgeInvites } from '../modules/permissions/contract.ts';
import { runConsumers } from './consumers.ts';
import { pendingEvents } from '../platform/events.ts';
import { gauge, internalErrors, metricsServer, processMetrics, within } from '../platform/metrics.ts';
import { AlertLog, evaluate } from './alerts.ts';
import { deliverAlerts, recordAlerts, webhook } from './alert-delivery.ts';
import { watchIntegrity } from './integrity-watch.ts';
import { CONSUMERS, notReady, summary, worlds } from './ops.ts';
import { concludeUnwatched } from './unwatched.ts';
import { notifyAway } from './notify.ts';
import { upgradeAll } from './universe-version.ts';

const need = (k: string): string => {
  const v = process.env[k];
  if (!v) { console.error(`variável obrigatória ausente: ${k}`); process.exit(1); }
  return v;
};

// Endereço errado impede a partida do servidor, em vez de calar os alertas.
const alertTo = process.env['WFE_ALERT_WEBHOOK'] ? webhook(process.env['WFE_ALERT_WEBHOOK']) : null;
const db = connect(need('WFE_DATABASE_URL'), SERVER_LIMITS);
const defect = (where: string) => (e: unknown): void => { internalErrors.inc({ where }); console.error(where, e); };
db.on('error', (e) => { internalErrors.inc({ where: 'database' }); console.error('banco', e.message); });
// Conexões à parte: pedidos da API nunca deixam a simulação esperando.
const liveDb = connect(need('WFE_DATABASE_URL'), LIVE_LIMITS);
liveDb.on('error', (e) => { internalErrors.inc({ where: 'database' }); console.error('banco', e.message); });
const live = new LiveMatches(liveDb, { viewerDb: db, kickoffSeconds: 20, log: (m, e) => console.error(m, e ?? '') });
const api = createApi({
  db,
  verifyLogin: oidcVerifier({ issuer: need('WFE_OIDC_ISSUER'), audience: need('WFE_OIDC_AUDIENCE'), jwksUrl: need('WFE_OIDC_JWKS_URL') }),
  live,
  trustProxy: process.env['WFE_TRUST_PROXY'] === '1',
});
// Sobe antes das migrações: /readyz só responde 200 quando elas terminam.
const metricsPort = process.env['WFE_METRICS_PORT'];
const metrics = metricsPort ? metricsServer(() => within(2000, notReady(db).then((r) => r ?? (api.listening ? null : 'iniciando')))) : undefined;
if (metrics) {
  processMetrics();
  gauge('wfe_live_matches', 'Partidas simuladas por este processo.', () => live.running.size);
  gauge('wfe_live_watchers', 'Transmissões abertas neste processo.', () => live.watchers());
  gauge('wfe_simulation_lag_seconds', 'Maior atraso da simulação em relação ao relógio, entre as partidas deste processo.', () => live.lagSeconds());
  gauge('wfe_db_pool_connections', 'Conexões com o banco.', () => [[{ state: 'busy' }, db.totalCount - db.idleCount], [{ state: 'idle' }, db.idleCount]]);
  gauge('wfe_db_pool_waiting', 'Pedidos na fila por uma conexão.', () => db.waitingCount);
  // Coletas seguidas com o banco lento dividem a mesma consulta em vez de ocupar o pool.
  let query: Promise<[Record<string, string>, number][]> | undefined;
  gauge('wfe_events_pending', 'Eventos ainda não entregues, por consumidor. Some se o banco não responder.', () =>
    within(2000, query ??= pendingEvents(db, CONSUMERS).then((r) => r.map((p) => [{ consumer: p.consumer }, p.pending] as [Record<string, string>, number])).finally(() => { query = undefined; })));
  let late: Promise<[Record<string, string>, number][]> | undefined;
  gauge('wfe_world_late_seconds', 'Maior atraso de um universo com ritmo em relação à hora de andar. Some se o banco não responder.', () =>
    within(2000, late ??= worlds(db).then((r) => [[{}, r[0]?.lateSeconds ?? 0]] as [Record<string, string>, number][]).finally(() => { late = undefined; })));
  metrics.listen(Number(metricsPort), process.env['WFE_METRICS_HOST'] ?? '127.0.0.1');
}
const setup = connect(need('WFE_DATABASE_URL')); // sem limite de tempo
await migrate(setup);
// Universo com problema fica como estava, e os outros seguem.
for (const r of await upgradeAll(setup)) if ('error' in r) defect('universe_upgrade')(`universo ${r.universeId}: ${r.error}`);
await setup.end();
live.start();

/** O mundo anda em outro processo, para fechar um dia não atrasar as partidas daqui. Se ele cair, outro continua de onde parou. */
let world: ChildProcess | undefined, stopping = false;
const startWorld = (): void => {
  if (stopping) return;
  world = fork(new URL('./world/worker.ts', import.meta.url));
  world.on('message', () => internalErrors.inc({ where: 'world' }));
  world.on('error', defect('world_process'));
  world.once('exit', (code, signal) => { if (!stopping) { defect('world_process')(`o processo do mundo parou (${signal ?? code})`); setTimeout(startWorld, 1000).unref(); } });
};
startWorld();

let running: Promise<unknown> = Promise.resolve();
const timer = setInterval(() => { running = running.then(() => runConsumers(db)).catch(defect('consumers')); }, 1000);
let notifying: Promise<unknown> = Promise.resolve();
const notifyTimer = setInterval(() => { notifying = notifying.then(() => notifyAway(db)).catch(defect('notify')); }, 30_000);
let skipping: Promise<unknown> = Promise.resolve();
const watched = new Set<string>();
const skipTimer = setInterval(() => { skipping = skipping.then(() => concludeUnwatched(db, live, watched)).catch(defect('unwatched')); }, 10_000);
// Resposta do clube do computador: em até cinco minutos depois da proposta.
AI_REPLY.seconds = Number(process.env['WFE_REPLY_SECONDS'] ?? 300);
let replying: Promise<unknown> = Promise.resolve();
const replyTimer = setInterval(() => { replying = replying.then(() => answerDue(db)).catch(defect('replies')); }, 5000);
const alerts = new AlertLog((l) => console.log(l));
let checking: Promise<unknown> = Promise.resolve();
const alertTimer = setInterval(() => { checking = checking.then(async () => {
  const active = evaluate(await summary(db));
  alerts.update(active);
  await recordAlerts(db, active);
  if (alertTo) await deliverAlerts(db, alertTo);
}).catch(defect('alerts')); }, 60_000);
// A cada 10 minutos pergunta se já é hora; a conferência em si é diária, e um servidor só a faz.
let verifying = false;
const integrityTimer = setInterval(() => {
  if (verifying) return;
  verifying = true;
  void watchIntegrity(need('WFE_DATABASE_URL')).catch(defect('integrity')).finally(() => { verifying = false; });
}, 600_000);
const purge = () => { void purgeReplays(db).catch(defect('replay_purge')); void purgeSessions(db).catch(defect('session_purge')); void purgeInvites(db).catch(defect('invite_purge')); };
purge();
const purgeTimer = setInterval(purge, 86_400_000);
const port = Number(process.env['PORT'] ?? 8080);
api.listen(port, process.env['HOST'] ?? '127.0.0.1', () => console.log(`api na porta ${(api.address() as AddressInfo).port}`));

for (const sig of ['SIGTERM', 'SIGINT'] as const) process.once(sig, () => {
  stopping = true;
  world?.kill();
  clearInterval(timer);
  clearInterval(alertTimer);
  clearInterval(replyTimer);
  clearInterval(notifyTimer);
  clearInterval(skipTimer);
  clearInterval(integrityTimer);
  clearInterval(purgeTimer);
  metrics?.close();
  metrics?.closeAllConnections();
  const released = live.stop();
  api.close(() => void Promise.all([running, checking, notifying, skipping, replying, released]).then(() => Promise.all([db.end(), liveDb.end()])));
  api.closeIdleConnections();
  setTimeout(() => api.closeAllConnections(), 5000).unref(); // conexão muda ou pedido pela metade não segura a parada
});
