import type { Tx } from './db.ts';

/** Guarda só o número do usuário: apagar a conta não exige reescrever a auditoria. Nulo: comando feito na máquina do servidor. */
export async function audit(tx: Tx, actorUserId: string | null, action: string, target: string, detail: Record<string, unknown> = {}): Promise<void> {
  await tx.query('INSERT INTO platform.audit (actor_user_id, action, target, detail) VALUES ($1,$2,$3,$4)', [actorUserId, action, target, detail]);
}
