// Depois de falhas seguidas, um dia não fica preso por causa de uma decisão da inteligência artificial: a que falha é desfeita e registrada,
// e as outras seguem. Antes disso nada muda: a falha derruba o fechamento, e a nova tentativa pode dar certo. O que é de pessoa nunca é
// recusado nem perdido por falha: ou fica para o dia seguinte, ou o dia não fecha.
import type { Tx } from '../../platform/db.ts';
import { audit } from '../../platform/audit.ts';
import { markAside } from '../../modules/world/contract.ts';

/** Tentativas que falham antes de o dia passar a fechar sem o que falhou. É também quando o alerta world_failing dispara. */
export const ASIDE_AFTER = 3;

/**
 * Roda uma decisão. Falso: ela falhou e foi desfeita; quem chamou não conta com nada do que ela fez, nem em memória.
 * skippable: falso quando desfazer faria uma pessoa perder alguma coisa. onSkip: o que deixa a decisão para o dia seguinte.
 */
export type Decide = (name: string, work: () => Promise<unknown>, o?: { skippable?: boolean; onSkip?: () => Promise<unknown> }) => Promise<boolean>;

/** Sem proteção: a falha derruba quem chamou. */
export const unguarded: Decide = async (_name, work) => { await work(); return true; };

export function decisions(tx: Tx, u: { id: string; day: string }, o: { aside?: boolean | undefined; inject?: ((name: string) => void) | undefined }): Decide {
  return async (name, work, { skippable = true, onSkip } = {}) => {
    const run = async () => { await work(); o.inject?.(name); };
    if (!o.aside || !skippable) { await run(); return true; }
    // O que as restrições adiadas devem das fases anteriores é cobrado agora, e não na conta desta decisão.
    await tx.query('SET CONSTRAINTS ALL IMMEDIATE');
    await tx.query('SET CONSTRAINTS ALL DEFERRED');
    await tx.query('SAVEPOINT decision');
    try {
      await run();
      await tx.query('SET CONSTRAINTS ALL IMMEDIATE'); // a proposta que o banco só recusaria no commit é recusada aqui
      await tx.query('SET CONSTRAINTS ALL DEFERRED');
      await tx.query('RELEASE SAVEPOINT decision');
      return true;
    } catch (e) {
      const code = (e as { code?: unknown } | null)?.code;
      if (code === '40P01' || code === '40001') throw e; // disputa com outra escrita: o fechamento inteiro tenta de novo
      await tx.query('ROLLBACK TO SAVEPOINT decision');
      await tx.query('RELEASE SAVEPOINT decision');
      const message = (e instanceof Error ? e.message : String(e)).slice(0, 500);
      console.error(`universo ${u.id}, ${u.day}: o dia fecha sem "${name}"`, e);
      await onSkip?.();
      await audit(tx, null, 'world.decision_skipped', `universe:${u.id}`, { day: u.day, decision: name, error: message });
      await markAside(tx, u.id, u.day);
      return false;
    }
  };
}

/** As partes do dia que nunca são puladas. O nome vai junto com a falha, para o aviso dizer em palavras o que travou. */
export type DayPart = 'games' | 'money' | 'unrest' | 'loans' | 'news';
export const partOf = (e: unknown): DayPart | null => (e as { dayPart?: DayPart } | null)?.dayPart ?? null;

export async function part(tx: Tx, name: DayPart, o: { aside?: boolean | undefined }, work: () => Promise<unknown>): Promise<void> {
  try {
    await work();
    // Depois de falhas seguidas, o que o banco só recusaria no commit é cobrado aqui, para se saber de quem é.
    if (o.aside) { await tx.query('SET CONSTRAINTS ALL IMMEDIATE'); await tx.query('SET CONSTRAINTS ALL DEFERRED'); }
  } catch (e) {
    if (e && typeof e === 'object') (e as { dayPart?: DayPart }).dayPart ??= name;
    throw e;
  }
}
