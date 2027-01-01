import type { Db, Tx } from '../platform/db.ts';
import { inShortTx } from '../platform/db.ts';
import { audit } from '../platform/audit.ts';
import { AppError } from '../platform/errors.ts';
import { clubHeads } from '../modules/clubs/contract.ts';
import { lockClubRoles, permissionsOf } from '../modules/permissions/contract.ts';
import { lockUniverse } from '../modules/world/contract.ts';
import { postMany } from '../modules/finance/contract.ts';
import { BRIBE, unitOf } from '../modules/executives/rules.ts';
import { mustSee, snapshot } from './reads.ts';

const centsOf = (reais: number): bigint => BigInt(Math.round(reais * 100));
const cashOf = async (tx: Tx, clubId: string): Promise<bigint> =>
  BigInt((await tx.query<{ cents: string }>(`SELECT balance_cents::text cents FROM finance.account WHERE club_id = $1 AND code = 'cash'`, [clubId])).rows[0]?.cents ?? '0');
const addMonths = (day: string, n: number): string => {
  const [y, m, d] = day.split('-').map(Number) as [number, number, number];
  const k = m - 1 + n;
  return `${y + Math.floor(k / 12)}-${String((k % 12) + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
};

/** Depois de uma contratação: às vezes o empresário do dirigente oferece comissão por fora. Só para honestidade baixa. */
export async function offerAfterHire(tx: Tx, universeId: string, clubId: string, executiveId: string, day: string, salaryThousands: number): Promise<void> {
  const honesty = (await tx.query<{ honesty: number }>(`SELECT honesty FROM executives.executive WHERE id = $1`, [executiveId])).rows[0]!.honesty;
  if (honesty >= BRIBE.honestyBelow) return;
  const amount = centsOf(salaryThousands * 1000 * BRIBE.share);
  await tx.query(
    `INSERT INTO executives.offer (universe_id, club_id, executive_id, state, offered_on, amount_cents) VALUES ($1, $2, $3, 'open', $4, $5)`,
    [universeId, clubId, executiveId, day, amount]);
}

/** Sanção por aceitar: clube fica sem contratar dirigentes por um período. Bloqueia a contratação. */
export async function assertNotBanned(tx: Tx, clubId: string, day: string): Promise<void> {
  const banned = await tx.query(`SELECT 1 FROM executives.offer WHERE club_id = $1 AND state = 'sanctioned' AND ban_until > $2::date LIMIT 1`, [clubId, day]);
  if (banned.rowCount) throw new AppError('invalid_request');
}

/** Passo mensal (dia 1): propostas velhas expiram; aceitas têm a checagem de exposição seis meses depois. */
export async function offersMonth(tx: Tx, universeId: string, day: string): Promise<void> {
  if (day.slice(8) !== '01') return;
  await tx.query(
    `UPDATE executives.offer SET state = 'expired', decided_on = $2 WHERE universe_id = $1 AND state = 'open' AND offered_on <= ($2::date - make_interval(months => $3))`,
    [universeId, day, BRIBE.expireMonths]);
  const due = await tx.query<{ id: string; clubId: string; amount: string; decidedOn: string }>(
    `SELECT id::text, club_id::text "clubId", amount_cents::text amount, decided_on::text "decidedOn" FROM executives.offer
     WHERE universe_id = $1 AND state = 'accepted' AND decided_on <= ($2::date - make_interval(months => $3))`, [universeId, day, BRIBE.exposureMonths]);
  for (const d of due.rows) {
    // A semente decide se foi exposta: o mesmo resultado em qualquer máquina.
    if (unitOf(`offer|${d.id}|exposure`) >= BRIBE.exposureShare) { await tx.query(`UPDATE executives.offer SET state = 'closed' WHERE id = $1`, [d.id]); continue; }
    const fine = BigInt(d.amount) * BigInt(BRIBE.fineTimes);
    const from: 'cash' | 'payables' = (await cashOf(tx, d.clubId)) >= fine ? 'cash' : 'payables';
    await postMany(tx, [{ clubId: d.clubId, worldDay: day, description: 'Multa por propina de fora', idempotencyKey: `offer:fine:${d.id}`,
      entries: [{ account: 'operations', cents: fine }, { account: from, cents: -fine }] }]);
    await tx.query(`UPDATE executives.offer SET state = 'sanctioned', ban_until = $2::date WHERE id = $1`, [d.id, addMonths(day, BRIBE.banMonths)]);
  }
}

/** Tela de finanças: as propostas em aberto, com o nome de quem oferece (o empresário). Sem proposta, lista vazia. */
export const offersOf = (db: Db, userId: string, clubId: string) => snapshot(db, async (tx) => {
  const c = (await clubHeads(tx, [clubId]))[0];
  if (!c) throw new AppError('club_not_found');
  await mustSee(tx, userId, c.universeId, 'club_not_found');
  if (!(await permissionsOf(tx, userId, clubId)).includes('finance.view')) throw new AppError('forbidden');
  const rows = await tx.query<{ id: string; name: string; amount: string; offeredOn: string }>(
    `SELECT o.id::text id, e.name, o.amount_cents::text amount, o.offered_on::text "offeredOn"
     FROM executives.offer o JOIN executives.executive e ON e.id = o.executive_id WHERE o.club_id = $1 AND o.state = 'open' ORDER BY o.id`, [clubId]);
  return { clubId, offers: rows.rows.map((r) => ({ id: r.id, executive: r.name, amountThousands: Math.round(Number(r.amount) / 100_000), offeredOn: r.offeredOn })) };
});

/** Três saídas: aceitar (paga a comissão, arrisca a checagem), recusar (nada), denunciar (nada, e a proposta some). */
export const decideOffer = (db: Db, userId: string, clubId: string, offerId: string, decision: 'accept' | 'refuse' | 'report') => inShortTx(db, async (tx) => {
  await lockClubRoles(tx, clubId, 'use');
  const c = (await clubHeads(tx, [clubId]))[0];
  if (!c) throw new AppError('club_not_found');
  await mustSee(tx, userId, c.universeId, 'club_not_found');
  if (!(await permissionsOf(tx, userId, clubId)).includes('finance.post')) throw new AppError('forbidden');
  const day = (await lockUniverse(tx, c.universeId)).day;
  const offer = (await tx.query<{ amount: string }>(`SELECT amount_cents::text amount FROM executives.offer WHERE id = $1 AND club_id = $2 AND state = 'open' FOR UPDATE`, [offerId, clubId])).rows[0];
  if (!offer) throw new AppError('invalid_request');
  if (decision === 'accept') {
    const amount = BigInt(offer.amount);
    if ((await cashOf(tx, clubId)) < amount) throw new AppError('invalid_request');
    await postMany(tx, [{ clubId, worldDay: day, description: 'Comissão por fora', idempotencyKey: `offer:paid:${offerId}`,
      entries: [{ account: 'operations', cents: amount }, { account: 'cash', cents: -amount }] }]);
    await tx.query(`UPDATE executives.offer SET state = 'accepted', decided_on = $2 WHERE id = $1`, [offerId, day]);
  } else {
    await tx.query(`UPDATE executives.offer SET state = $2, decided_on = $3 WHERE id = $1`, [offerId, decision === 'refuse' ? 'refused' : 'reported', day]);
  }
  await audit(tx, userId, `offer.${decision}`, `club:${clubId}`, { offerId });
  return { clubId, decided: decision };
});
