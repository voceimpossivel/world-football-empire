import type { Db, Tx } from '../../platform/db.ts';
import { replyDelay } from './hold.ts';
import type { Negotiation } from './service.ts';

/** Marca a hora de relógio em que o clube do computador responde a este passo. Falso quando a resposta é na hora. */
export async function scheduleReply(tx: Tx, n: Negotiation): Promise<boolean> {
  const seconds = replyDelay(n.id, n.version);
  if (seconds) {
    await tx.query(`INSERT INTO transfers.pending_reply (negotiation_id, universe_id, version, reply_at) VALUES ($1,$2,$3, now() + make_interval(secs => $4))
      ON CONFLICT (negotiation_id) DO UPDATE SET version = EXCLUDED.version, reply_at = EXCLUDED.reply_at`, [n.id, n.universeId, n.version, seconds]);
  }
  return seconds > 0;
}
const LIVE = `FROM transfers.pending_reply p JOIN transfers.negotiation n ON n.id = p.negotiation_id AND n.version = p.version AND n.state = 'open'`;
/** Conversas abertas cuja hora de resposta já chegou. */
export async function dueReplies(db: Db | Tx): Promise<{ id: string; universeId: string }[]> {
  return (await db.query<{ id: string; universeId: string }>(`SELECT n.id, n.universe_id "universeId" ${LIVE} WHERE p.reply_at <= now() ORDER BY n.universe_id, p.reply_at, n.id LIMIT 200`)).rows;
}
