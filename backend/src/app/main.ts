import { connect, migrate } from '../platform/db.ts';
import { oidcVerifier } from '../modules/identity/contract.ts';
import { createApi } from '../api/server.ts';
import { LiveMatches } from '../modules/matches/contract.ts';
import { runConsumers } from './consumers.ts';

const need = (k: string): string => {
  const v = process.env[k];
  if (!v) { console.error(`variável obrigatória ausente: ${k}`); process.exit(1); }
  return v;
};

const db = connect(need('WFE_DATABASE_URL'));
db.on('error', (e) => console.error('banco', e.message));
const live = new LiveMatches(db, { log: (m, e) => console.error(m, e ?? '') });
const api = createApi({
  db,
  verifyLogin: oidcVerifier({ issuer: need('WFE_OIDC_ISSUER'), audience: need('WFE_OIDC_AUDIENCE'), jwksUrl: need('WFE_OIDC_JWKS_URL') }),
  live,
  trustProxy: process.env['WFE_TRUST_PROXY'] === '1',
});
await migrate(db);
live.start();

let running: Promise<unknown> = Promise.resolve();
const timer = setInterval(() => { running = running.then(() => runConsumers(db)).catch((e: unknown) => console.error('consumidores', e)); }, 1000);
const port = Number(process.env['PORT'] ?? 8080);
api.listen(port, process.env['HOST'] ?? '127.0.0.1', () => console.log(`api na porta ${port}`));

for (const sig of ['SIGTERM', 'SIGINT'] as const) process.once(sig, () => {
  clearInterval(timer);
  const released = live.stop();
  api.close(() => void Promise.all([running, released]).then(() => db.end()));
  api.closeIdleConnections();
});
