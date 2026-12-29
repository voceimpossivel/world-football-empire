import type { AddressInfo } from 'node:net';
import { connect, migrate } from '../platform/db.ts';
import { oidcVerifier } from '../modules/identity/contract.ts';
import { createApi } from '../api/server.ts';
import { runConsumers } from './consumers.ts';

const need = (k: string): string => {
  const v = process.env[k];
  if (!v) { console.error(`variável obrigatória ausente: ${k}`); process.exit(1); }
  return v;
};

const db = connect(need('WFE_DATABASE_URL'));
db.on('error', (e) => console.error('banco', e.message));
const api = createApi({
  db,
  verifyLogin: oidcVerifier({ issuer: need('WFE_OIDC_ISSUER'), audience: need('WFE_OIDC_AUDIENCE'), jwksUrl: need('WFE_OIDC_JWKS_URL') }),
  currentTick: async () => null, // servidor de partida ao vivo: etapa 28
  trustProxy: process.env['WFE_TRUST_PROXY'] === '1',
});
await migrate(db);

let running: Promise<unknown> = Promise.resolve();
const timer = setInterval(() => { running = running.then(() => runConsumers(db)).catch((e: unknown) => console.error('consumidores', e)); }, 1000);
const port = Number(process.env['PORT'] ?? 8080);
api.listen(port, process.env['HOST'] ?? '127.0.0.1', () => console.log(`api na porta ${(api.address() as AddressInfo).port}`));

for (const sig of ['SIGTERM', 'SIGINT'] as const) process.once(sig, () => {
  clearInterval(timer);
  api.close(() => void running.then(() => db.end()));
  api.closeIdleConnections();
});
