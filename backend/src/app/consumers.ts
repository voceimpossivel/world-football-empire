import type { Db } from '../platform/db.ts';
import { consume } from '../platform/events.ts';
import { removeUser } from '../modules/permissions/contract.ts';
import { onMatchCompleted } from '../modules/calendar/contract.ts';
import { forgetPresence } from '../modules/multiplayer/contract.ts';

/** Processa o que estiver pendente. Seguro para repetir e para rodar em paralelo. */
export async function runConsumers(db: Db): Promise<number> {
  const deleted = ['identity.user_deleted'];
  return (await consume(db, 'permissions', deleted, (tx, e) => removeUser(tx, String(e.data['userId']))))
    + (await consume(db, 'multiplayer', deleted, (tx, e) => forgetPresence(tx, String(e.data['userId']))))
    + (await consume(db, 'calendar', ['matches.match_completed'], onMatchCompleted));
}
