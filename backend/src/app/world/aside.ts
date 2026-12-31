// Depois de falhas seguidas, um dia não fica preso por causa de uma decisão da inteligência artificial: a que falha é desfeita e registrada,
// e as outras seguem. Antes disso nada muda: a falha derruba o fechamento, e a nova tentativa pode dar certo.
import type { Tx } from '../../platform/db.ts';
import { audit } from '../../platform/audit.ts';
import { markAside } from '../../modules/world/contract.ts';

/** Tentativas que falham antes de o dia passar a fechar sem o que falhou. É também quando o alerta world_failing dispara. */
export const ASIDE_AFTER = 3;

export interface Decisions {
  (name: string, work: () => Promise<unknown>): Promise<void>;
}

export function decisions(tx: Tx, u: { id: string; day: string }, o: { aside?: boolean | undefined; inject?: ((name: string) => void) | undefined }): Decisions {
  return async (name, work) => {
    const run = async () => { await work(); o.inject?.(name); };
    if (!o.aside) return run();
    // O que as restrições adiadas devem das fases anteriores é cobrado agora, e não na conta desta decisão.
    await tx.query('SET CONSTRAINTS ALL IMMEDIATE');
    await tx.query('SET CONSTRAINTS ALL DEFERRED');
    await tx.query('SAVEPOINT decision');
    try {
      await run();
      await tx.query('SET CONSTRAINTS ALL IMMEDIATE'); // a proposta que o banco só recusaria no commit é recusada aqui
      await tx.query('SET CONSTRAINTS ALL DEFERRED');
      await tx.query('RELEASE SAVEPOINT decision');
    } catch (e) {
      const code = (e as { code?: unknown } | null)?.code;
      if (code === '40P01' || code === '40001') throw e; // disputa com outra escrita: o fechamento inteiro tenta de novo
      await tx.query('ROLLBACK TO SAVEPOINT decision');
      const message = (e instanceof Error ? e.message : String(e)).slice(0, 500);
      console.error(`universo ${u.id}, ${u.day}: o dia fecha sem "${name}"`, e);
      await audit(tx, null, 'world.decision_skipped', `universe:${u.id}`, { day: u.day, decision: name, error: message });
      await markAside(tx, u.id, u.day);
    }
  };
}
