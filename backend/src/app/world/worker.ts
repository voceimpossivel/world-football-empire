// Processo que anda com o mundo, iniciado por main.ts. Fechar um dia ocupa o processador por muito tempo seguido, e no processo das partidas
// ao vivo isso as congelaria. Prioridade baixa, que os motores filhos herdam: jogos da IA cedem a vez aos jogos com gente.
import { availableParallelism, constants, setPriority } from 'node:os';
import { connect, SERVER_LIMITS } from '../../platform/db.ts';
import { Pacer } from './pacer.ts';

const url = process.env['WFE_DATABASE_URL'];
if (!url || !process.send) { console.error('este processo é iniciado por src/app/main.ts'); process.exit(2); }
setPriority(constants.priority.PRIORITY_LOW);
// Virar a temporada demora mais que qualquer pedido da API; ainda assim, conexão morta precisa virar erro.
const parallel = Math.max(1, availableParallelism() - 1);
const db = connect(url, { ...SERVER_LIMITS, max: 2 * parallel + 6, statement_timeout: 300_000, query_timeout: 310_000, idle_in_transaction_session_timeout: 600_000 });
new Pacer(db, {
  parallel,
  onError: (where, e) => { console.error(where, e); process.send?.({ failure: where }, () => {}); },
}).start();
// Sair no meio de um dia é seguro, e o servidor não pode esperar um fechamento inteiro para parar.
for (const s of ['SIGTERM', 'SIGINT', 'disconnect'] as const) process.once(s, () => process.exit(0));
