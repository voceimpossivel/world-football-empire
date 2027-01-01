import { currentWindow, dueReplies, negotiation } from '../modules/transfers/contract.ts';
import { lockUniverse } from '../modules/world/contract.ts';
import { inShortTx, type Db } from '../platform/db.ts';
import { openMarket, reply } from './world/market.ts';

/** Dá as respostas dos clubes do computador cuja hora chegou. Janela fechada: o fechamento do dia encerra a conversa. Devolve quantas saíram. */
export async function answerDue(db: Db): Promise<number> {
  let done = 0;
  for (const due of await dueReplies(db)) {
    done += await inShortTx(db, async (tx) => {
      const u = await lockUniverse(tx, due.universeId), n = await negotiation(tx, due.id);
      // Na espera, o dia pode ter fechado e já respondido.
      if (n?.state !== 'open' || !n.replyAt || new Date(n.replyAt).getTime() > Date.now()) return 0;
      const common = await currentWindow(tx, u.id, u.day);
      if (!common || !(await currentWindow(tx, u.id, u.day, n.buyerClubId))!.open) return 0;
      await reply(tx, await openMarket(tx, u, common), n);
      return 1;
    });
  }
  return done;
}
