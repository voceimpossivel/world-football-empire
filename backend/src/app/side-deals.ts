import type { Db } from '../platform/db.ts';
import { inShortTx } from '../platform/db.ts';
import { AppError } from '../platform/errors.ts';
import { clubHeads } from '../modules/clubs/contract.ts';
import { lockClubRoles, permissionsOf } from '../modules/permissions/contract.ts';
import { decideSideDeal } from '../modules/transfers/side-deal.ts';
import { lockUniverse } from '../modules/world/contract.ts';
import { mustSee, snapshot } from './reads.ts';

/** Propostas de comissão por fora em aberto para o clube, com o nome do atleta. Exige finanças. */
export const sideDealsOf = (db: Db, userId: string, clubId: string) => snapshot(db, async (tx) => {
  const c = (await clubHeads(tx, [clubId]))[0];
  if (!c) throw new AppError('club_not_found');
  await mustSee(tx, userId, c.universeId, 'club_not_found');
  if (!(await permissionsOf(tx, userId, clubId)).includes('finance.view')) throw new AppError('forbidden');
  const rows = await tx.query<{ id: string; player: string; amount: string; offeredOn: string }>(
    `SELECT s.id::text id, p.full_name player, s.amount_cents::text amount, s.offered_on::text "offeredOn"
     FROM transfers.side_deal s JOIN players.player p ON p.id = s.player_id AND p.universe_id = s.universe_id
     WHERE s.club_id = $1 AND s.state = 'open' ORDER BY s.id`, [clubId]);
  return { clubId, offers: rows.rows.map((r) => ({ id: r.id, player: r.player, amountThousands: Math.round(Number(r.amount) / 100_000), offeredOn: r.offeredOn })) };
});

/** Decisão sobre a proposta: aceitar, recusar ou denunciar. Exige finanças (lançar o pagamento). */
export const decideSideDealFor = (db: Db, userId: string, clubId: string, offerId: string, decision: 'accept' | 'refuse' | 'report') => inShortTx(db, async (tx) => {
  await lockClubRoles(tx, clubId, 'use');
  const c = (await clubHeads(tx, [clubId]))[0];
  if (!c) throw new AppError('club_not_found');
  await mustSee(tx, userId, c.universeId, 'club_not_found');
  if (!(await permissionsOf(tx, userId, clubId)).includes('finance.post')) throw new AppError('forbidden');
  const day = (await lockUniverse(tx, c.universeId)).day;
  await decideSideDeal(tx, clubId, offerId, day, decision);
  return { clubId, decided: decision };
});
