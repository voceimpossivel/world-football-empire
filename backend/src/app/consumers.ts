import type { Db } from '../platform/db.ts';
import { consume } from '../platform/events.ts';
import { onMatchCompleted } from '../modules/calendar/contract.ts';
import { forgetPresence } from '../modules/multiplayer/contract.ts';
import { forgetPush } from '../modules/notifications/contract.ts';
import { retireUser } from './claims.ts';

/**
 * Processa o que estiver pendente. Seguro para repetir e para rodar em paralelo.
 * Um consumidor com defeito para na fila daquele universo, em ordem, e o alerta events_stuck avisa; os outros seguem.
 */
export async function runConsumers(db: Db): Promise<number> {
  const deleted = ['identity.user_deleted'];
  const all = await Promise.allSettled([
    consume(db, 'permissions', deleted, (tx, e) => retireUser(tx, String(e.data['userId']))),
    consume(db, 'multiplayer', deleted, (tx, e) => forgetPresence(tx, String(e.data['userId']))),
    consume(db, 'notifications', deleted, (tx, e) => forgetPush(tx, String(e.data['userId']))),
    consume(db, 'calendar', ['matches.match_completed'], onMatchCompleted),
  ]);
  const errors = all.flatMap((r) => (r.status === 'rejected' ? [r.reason as unknown] : []));
  if (errors.length) throw new AggregateError(errors, errors.map(String).join('; '));
  return all.reduce((n, r) => n + (r.status === 'fulfilled' ? r.value : 0), 0);
}
