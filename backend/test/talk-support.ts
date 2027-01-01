import assert from 'node:assert/strict';
import { answerTransfer, listNegotiations } from '../src/app/transfers.ts';
import type { Db } from '../src/platform/db.ts';

/** Com os clubes acertados, quem compra aceita o que o empresário pede. */
export async function seal(db: Db, userId: string, clubId: string, negotiationId: string) {
  const n = (await listNegotiations(db, userId, clubId, { limit: 100 })).negotiations.find((x) => x.id === negotiationId)!;
  assert.ok(n.state === 'open' && n.talk?.ask, `sem conversa com o atleta: ${n.state} ${n.closeReason}`);
  return answerTransfer(db, userId, clubId, n.id, { version: n.version, action: 'terms', wageCentsMonth: n.talk.ask.wageCentsMonth, seasons: n.talk.ask.seasons, signingCents: n.talk.ask.signingCents });
}
