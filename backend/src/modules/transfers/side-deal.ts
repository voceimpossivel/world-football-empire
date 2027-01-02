import type { Tx } from '../../platform/db.ts';
import { AppError } from '../../platform/errors.ts';
import { postMany } from '../finance/contract.ts';
import { createHash } from 'node:crypto';

/** Propina de fora numa contratação difícil. Números são escolha de Claude, a ajustar. */
export const SIDE_DEAL = {
  offerShare: 0.08,
  /** Comissão por fora, em fração do salário do primeiro ano que o atleta pediu. */
  share: 0.15,
  /** Proposta aberta expira sem decisão depois de tantos meses. */
  expireMonths: 3,
  /** Meses depois de aceitar até a checagem de exposição (no dia 1). */
  exposureMonths: 6,
  /** Fração das aceitas que são expostas (decidido por semente, igual em qualquer máquina). */
  exposureShare: 0.5,
  /** Multa quando exposta, em vezes a comissão. */
  fineTimes: 2,
  /** Clube exposto fica sem assinar por propina por tantos meses. */
  banMonths: 6,
  /** Denunciar fecha a porta com o empresário para esse clube e atleta por tantos meses. */
  reportDoorMonths: 12,
  /** Pontos de torcida ao denunciar. */
  reportFansGain: 10,
} as const;

/** Número em [0, 1) para uma chave: a mesma semente dá o mesmo resultado em qualquer máquina. */
const unitOf = (key: string): number => createHash('sha256').update(key).digest().readUInt32BE(0) / 0x1_0000_0000;

/** Só uma parte das recusas de contratação tem um empresário disposto a oferecer comissão por fora. Sorteio fixo por universo, clube, atleta e dia. */
export const sideDealOffered = (universeId: string, clubId: string, playerId: string, day: string): boolean => unitOf(`side-deal|offer|${universeId}|${clubId}|${playerId}|${day}`) < SIDE_DEAL.offerShare;

const centsOf = (reais: number): bigint => BigInt(Math.round(reais * 100));
const cashOf = async (tx: Tx, clubId: string): Promise<bigint> =>
  BigInt((await tx.query<{ cents: string }>(`SELECT balance_cents::text cents FROM finance.account WHERE club_id = $1 AND code = 'cash'`, [clubId])).rows[0]?.cents ?? '0');
const addMonths = (day: string, n: number): string => {
  const [y, m, d] = day.split('-').map(Number) as [number, number, number];
  const k = m - 1 + n;
  return `${y + Math.floor(k / 12)}-${String((k % 12) + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
};

/**
 * Chamada pela negociação quando o atleta recusa por preço ou proposta de fora. Devolve o id da proposta, ou nulo
 * quando o clube não pode receber uma (já há uma aberta, ou o empresário está fechado para este clube).
 */
export async function proposeSideDeal(tx: Tx, universeId: string, clubId: string, playerId: string, day: string, wageYearCents: bigint): Promise<string | null> {
  const blocked = await tx.query(
    `SELECT 1 FROM transfers.side_deal WHERE club_id = $1 AND player_id = $2
       AND (state = 'open' OR (state = 'reported' AND decided_on > ($3::date - make_interval(months => $4)))) LIMIT 1`,
    [clubId, playerId, day, SIDE_DEAL.reportDoorMonths]);
  if (blocked.rowCount) return null;
  const amount = BigInt(Math.round(Number(wageYearCents) * SIDE_DEAL.share));
  if (amount <= 0n) return null;
  const row = await tx.query<{ id: string }>(
    `INSERT INTO transfers.side_deal (universe_id, club_id, player_id, state, offered_on, amount_cents) VALUES ($1, $2, $3, 'open', $4, $5) RETURNING id::text`,
    [universeId, clubId, playerId, day, amount]);
  return row.rows[0]!.id;
}

/** Contratação: clube sancionado por propina não assina por um período. Chame antes de fechar o contrato. */
export async function assertNoSideDealBan(tx: Tx, clubId: string, day: string): Promise<void> {
  const banned = await tx.query(`SELECT 1 FROM transfers.side_deal WHERE club_id = $1 AND state = 'sanctioned' AND ban_until > $2::date LIMIT 1`, [clubId, day]);
  if (banned.rowCount) throw new AppError('invalid_request');
}

/** Contratação: a proposta aceita libera o fechamento nos termos do clube. Nulo se não há aceite. */
export async function sideDealAccepted(tx: Tx, clubId: string, playerId: string): Promise<boolean> {
  return (await tx.query(`SELECT 1 FROM transfers.side_deal WHERE club_id = $1 AND player_id = $2 AND state = 'accepted' LIMIT 1`, [clubId, playerId])).rowCount! > 0;
}

/**
 * Decisão da pessoa. Aceitar paga a comissão no caixa (operações). Recusar não muda nada. Denunciar fecha a porta e sobe a torcida.
 */
export async function decideSideDeal(tx: Tx, clubId: string, offerId: string, day: string, decision: 'accept' | 'refuse' | 'report'): Promise<void> {
  const offer = (await tx.query<{ amount: string; state: string }>(
    `SELECT amount_cents::text amount, state FROM transfers.side_deal WHERE id = $1 AND club_id = $2 FOR UPDATE`, [offerId, clubId])).rows[0];
  if (!offer || offer.state !== 'open') throw new AppError('invalid_request');
  if (decision === 'accept') {
    const amount = BigInt(offer.amount);
    if ((await cashOf(tx, clubId)) < amount) throw new AppError('invalid_request');
    await postMany(tx, [{ clubId, worldDay: day, description: 'Comissão por fora', idempotencyKey: `side-deal:paid:${offerId}`,
      entries: [{ account: 'operations', cents: amount }, { account: 'cash', cents: -amount }] }]);
    await tx.query(`UPDATE transfers.side_deal SET state = 'accepted', decided_on = $2 WHERE id = $1`, [offerId, day]);
  } else if (decision === 'refuse') {
    await tx.query(`UPDATE transfers.side_deal SET state = 'refused', decided_on = $2 WHERE id = $1`, [offerId, day]);
  } else {
    await tx.query(`UPDATE transfers.side_deal SET state = 'reported', decided_on = $2, fans_gain = $3 WHERE id = $1`, [offerId, day, SIDE_DEAL.reportFansGain]);
  }
}

/** Passo mensal (dia 1): expira propostas velhas; aceitas passam pela checagem de exposição seis meses depois. */
export async function sideDealMonth(tx: Tx, universeId: string, day: string): Promise<void> {
  if (day.slice(8) !== '01') return;
  await tx.query(
    `UPDATE transfers.side_deal SET state = 'expired', decided_on = $2 WHERE universe_id = $1 AND state = 'open' AND offered_on <= ($2::date - make_interval(months => $3))`,
    [universeId, day, SIDE_DEAL.expireMonths]);
  const due = await tx.query<{ id: string; clubId: string; amount: string }>(
    `SELECT id::text, club_id::text "clubId", amount_cents::text amount FROM transfers.side_deal
     WHERE universe_id = $1 AND state = 'accepted' AND decided_on <= ($2::date - make_interval(months => $3))`, [universeId, day, SIDE_DEAL.exposureMonths]);
  for (const d of due.rows) {
    if (unitOf(`side-deal|${d.id}|exposure`) >= SIDE_DEAL.exposureShare) {
      await tx.query(`UPDATE transfers.side_deal SET state = 'closed' WHERE id = $1`, [d.id]);
      continue;
    }
    const fine = BigInt(d.amount) * BigInt(SIDE_DEAL.fineTimes);
    const from: 'cash' | 'payables' = (await cashOf(tx, d.clubId)) >= fine ? 'cash' : 'payables';
    await postMany(tx, [{ clubId: d.clubId, worldDay: day, description: 'Multa por propina de fora', idempotencyKey: `side-deal:fine:${d.id}`,
      entries: [{ account: 'operations', cents: fine }, { account: from, cents: -fine }] }]);
    await tx.query(`UPDATE transfers.side_deal SET state = 'sanctioned', ban_until = $2::date WHERE id = $1`, [d.id, addMonths(day, SIDE_DEAL.banMonths)]);
  }
}
