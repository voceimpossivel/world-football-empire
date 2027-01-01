import type { Tx } from '../../platform/db.ts';
import { balance, lockAccounts, openAccounts, postMany } from '../../modules/finance/contract.ts';
import { dueOwed, markPaid } from '../../modules/transfers/contract.ts';

/** Paga as parcelas e os bônus que venceram. Sem caixa, fica devendo: tenta de novo no dia seguinte, e o clube não compra enquanto isso. */
export async function payDay(tx: Tx, universeId: string, day: string): Promise<void> {
  const list = await dueOwed(tx, universeId, day);
  if (!list.length) return;
  const ids = [...new Set(list.flatMap((o) => [o.payerClubId, o.receiverClubId]))].sort((a, b) => Number(a) - Number(b));
  await openAccounts(tx, ids);
  await lockAccounts(tx, ids);
  const clubs = new Map((await tx.query<{ id: string; name: string }>('SELECT id, name FROM clubs.club WHERE id = ANY($1)', [ids])).rows.map((r) => [r.id, r.name]));
  const players = new Map((await tx.query<{ id: string; name: string }>('SELECT id, full_name name FROM players.player WHERE id = ANY($1)', [list.map((o) => o.playerId)])).rows.map((r) => [r.id, r.name]));
  for (const o of list) {
    const cents = BigInt(o.amountCents);
    if ((await balance(tx, o.payerClubId, 'cash')) < cents) continue;
    const what = o.games === null ? 'Parcela' : `Bônus de ${o.games} jogos`, idempotencyKey = `installment:${o.id}`;
    const [paid, received] = await postMany(tx, [
      { clubId: o.payerClubId, worldDay: day, description: `${what}: ${players.get(o.playerId)}, ao ${clubs.get(o.receiverClubId)}`, idempotencyKey, entries: [{ account: 'player_purchases', cents }, { account: 'cash', cents: -cents }] },
      { clubId: o.receiverClubId, worldDay: day, description: `${what}: ${players.get(o.playerId)}, do ${clubs.get(o.payerClubId)}`, idempotencyKey, entries: [{ account: 'cash', cents }, { account: 'player_sales', cents: -cents }] },
    ]);
    await markPaid(tx, o.id, day, paid!.id, received!.id);
  }
}
