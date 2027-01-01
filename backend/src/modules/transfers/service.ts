import type { Tx } from '../../platform/db.ts';
import { AppError } from '../../platform/errors.ts';
import { publish } from '../../platform/events.ts';
import { clubNegotiations, negotiation } from './read.ts';

/** Só compra e venda definitivas, à vista. Empréstimo fica em loan.ts; cláusula, agente e parcela não existem. */
export type Side = 'buyer' | 'seller' | 'player' | 'system';
export type Control = 'human' | 'ai';
export interface Terms { feeCents: bigint; wageCentsMonth: bigint; /** Fim, exclusivo. */ contractUntil: string; /** Parte da próxima venda que fica com quem vende agora, de 0 a 50. Ausente: nada. */ sellOnPct?: number; /** O percentual é só sobre o lucro da revenda. */ sellOnProfit?: boolean }
export interface Negotiation extends Terms {
  id: string; universeId: string; playerId: string; sellerClubId: string; buyerClubId: string;
  windowCode: string; openedOn: string; expiresOn: string; toCategory: string;
  /** Hora do último passo de uma pessoa, quando há uma de cada lado. */
  /** Quando o clube do computador responde, se ainda não respondeu. */
  replyAt?: Date | string | null;
  /** A resposta do computador saiu depois, quando a pessoa já podia ter ido embora. */
  answeredLater?: boolean;
  state: 'open' | 'completed' | 'rejected' | 'withdrawn' | 'expired' | 'cancelled';
  awaiting: 'buyer' | 'seller' | null; version: number; closedOn: string | null; closeReason: string | null;
}
/** Por que acabou. Cada motivo é um código estável, traduzido por quem mostra. */
export const TERMS_REASONS = ['fee_too_low', 'fee_too_high', 'key_player', 'squad_minimum', 'squad_full', 'no_need', 'no_cash', 'payroll_limit', 'no_interest',
  'wage', 'club_level', 'synthetic_pitch', 'ambition', 'insulting_offer', 'deadline', 'window_closed', 'player_gone', 'human_decision', 'manager_left'] as const;
export type Reason = (typeof TERMS_REASONS)[number];
export type Move =
  | { kind: 'counter'; side: 'buyer' | 'seller'; control: Control; actor?: string; terms: Terms }
  /** O que o atleta e o empresário pedem: a vez volta para quem compra. */
  | { kind: 'counter'; side: 'player'; terms: Terms }
  | { kind: 'accept'; side: 'buyer' | 'seller'; control: Control; actor?: string }
  | { kind: 'reject'; side: 'buyer' | 'seller'; control: Control; actor?: string; reason: Reason }
  | { kind: 'withdraw'; side: 'buyer'; control: Control; actor?: string }
  /** O aceite do atleta conclui, com wageCentsMonth quando o comprador subiu o salário até o que ele pedia; na recusa, é o que ele aceitaria. */
  | { kind: 'accept'; side: 'player'; wageCentsMonth?: bigint; contractUntil?: string }
  | { kind: 'reject'; side: 'player'; reason: Reason; wageCentsMonth: bigint }
  | { kind: 'expire' | 'cancel'; side: 'system'; reason: Reason };
export type NewNegotiation = Terms & Pick<Negotiation, 'universeId' | 'playerId' | 'sellerClubId' | 'buyerClubId' | 'windowCode' | 'openedOn' | 'expiresOn' | 'toCategory'> & { control: Control; /** A pessoa que propôs; ausente na IA. */ actor?: string };

/** Janelas que se repetem todo ano, no formato MM-DD. Universo sem janelas não tem mercado. Repetir não tem efeito. */
export async function openWindows(tx: Tx, universeId: string, windows: readonly { code: string; opens: string; closes: string }[], byCountry: ReadonlyMap<string, readonly { code: string; opens: string; closes: string }[]> = new Map()): Promise<void> {
  for (const w of windows) await tx.query('INSERT INTO transfers.season_window VALUES ($1,$2,$3,$4) ON CONFLICT DO NOTHING', [universeId, w.code, w.opens, w.closes]);
  for (const [country, own] of byCountry) for (const w of own) await tx.query('INSERT INTO transfers.country_window VALUES ($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING', [universeId, country, w.code, w.opens, w.closes]);
}

const writeMove = (tx: Tx, id: string, seq: number, day: string, m: { side: Side; kind: string; control?: Control; reason?: Reason; actor?: string }, t: Terms) =>
  tx.query('INSERT INTO transfers.move (negotiation_id, seq, made_on, side, control, kind, fee_cents, wage_cents_month, contract_until, reason, actor_user_id, sell_on_pct, sell_on_profit) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)',
    [id, seq, day, m.side, m.control ?? null, m.kind, t.feeCents, t.wageCentsMonth, t.contractUntil, m.reason ?? null, m.actor ?? null, t.sellOnPct ?? 0, !!t.sellOnPct && !!t.sellOnProfit]);

/** Primeira proposta. Quem chama confere o que depende de outros módulos: elenco, caixa e situação do atleta. */
export async function propose(tx: Tx, n: NewNegotiation): Promise<Negotiation> {
  const { rows } = await tx.query<{ id: string }>(
    `INSERT INTO transfers.negotiation (universe_id, player_id, seller_club_id, buyer_club_id, window_code, opened_on, expires_on, to_category, fee_cents, wage_cents_month, contract_until, sell_on_pct, sell_on_profit, awaiting)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,'seller') ON CONFLICT DO NOTHING RETURNING id`,
    [n.universeId, n.playerId, n.sellerClubId, n.buyerClubId, n.windowCode, n.openedOn, n.expiresOn, n.toCategory, n.feeCents, n.wageCentsMonth, n.contractUntil, n.sellOnPct ?? 0, !!n.sellOnPct && !!n.sellOnProfit]);
  if (!rows[0]) throw new AppError('already_negotiating');
  await writeMove(tx, rows[0].id, 1, n.openedOn, { side: 'buyer', kind: 'offer', control: n.control, ...(n.actor ? { actor: n.actor } : {}) }, n);
  return (await negotiation(tx, rows[0].id))!;
}

/**
 * Um passo de quem tem a vez. O aceite de um clube só passa a palavra ao atleta: quem chama responde por ele na mesma transação.
 * A versão é a que a pessoa leu; se outro passo entrou antes, version_conflict e nada muda.
 */
export async function advance(tx: Tx, n: Negotiation, day: string, m: Move): Promise<Negotiation> {
  if (n.state !== 'open') throw new AppError('negotiation_closed');
  const withdrawing = m.kind === 'withdraw';
  if ((m.side === 'buyer' || m.side === 'seller') && !withdrawing && n.awaiting !== m.side) throw new AppError('not_your_turn');
  const terms: Terms = m.kind === 'counter' ? m.terms : m.kind === 'accept' && m.side === 'player' ? { ...n, wageCentsMonth: m.wageCentsMonth ?? n.wageCentsMonth, contractUntil: m.contractUntil ?? n.contractUntil } : n;
  const state = m.kind === 'counter' || (m.kind === 'accept' && m.side !== 'player') ? 'open'
    : m.kind === 'accept' ? 'completed' : ({ reject: 'rejected', withdraw: 'withdrawn', expire: 'expired', cancel: 'cancelled' } as const)[m.kind];
  const reason = 'reason' in m ? m.reason : null, open = state === 'open';
  const awaiting = !open ? null : m.kind === 'counter' ? (m.side === 'buyer' ? 'seller' : 'buyer') : n.awaiting;
  const r = await tx.query(
    `UPDATE transfers.negotiation SET version = version + 1, fee_cents = $3, wage_cents_month = $4, contract_until = $5, state = $6, awaiting = $7, closed_on = $8, close_reason = $9, sell_on_pct = $10, sell_on_profit = $11 WHERE id = $1 AND version = $2`,
    [n.id, n.version, terms.feeCents, terms.wageCentsMonth, terms.contractUntil, state, awaiting, open ? null : day, open ? null : reason ?? state, terms.sellOnPct ?? 0, !!terms.sellOnPct && !!terms.sellOnProfit]);
  if (!r.rowCount) throw new AppError('version_conflict');
  const shown = m.kind === 'reject' && m.side === 'player' ? { ...terms, wageCentsMonth: m.wageCentsMonth } : terms;
  await writeMove(tx, n.id, n.version + 1, day, { side: m.side, kind: m.kind, ...('control' in m ? { control: m.control } : {}), ...('actor' in m && m.actor ? { actor: m.actor } : {}), ...(reason ? { reason } : {}) }, shown);
  return { ...n, ...terms, replyAt: null, state, awaiting, version: n.version + 1, closedOn: open ? null : day, closeReason: open ? null : reason ?? state };
}

/** O clube ficou sem ninguém que decida: o que ele conversava acaba, em vez de esperar quem o assumir. Quem chama segura o universo. */
export async function dropNegotiations(tx: Tx, clubId: string, day: string): Promise<number> {
  const open = await clubNegotiations(tx, clubId, { open: true, limit: 1000 });
  for (const n of open) await advance(tx, n, day, { kind: 'cancel', side: 'system', reason: 'manager_left' });
  return open.length;
}

export interface NewTransfer { fromCategory: string; oldWageCentsMonth: string; oldUntil: string; saleTransactionId: string; purchaseTransactionId: string }

/** O fato consumado, depois de o contrato e o dinheiro já terem mudado de lado. O banco confere tudo no commit. */
export async function recordTransfer(tx: Tx, n: Negotiation, day: string, t: NewTransfer): Promise<void> {
  await tx.query(
    `INSERT INTO transfers.transfer (negotiation_id, universe_id, player_id, from_club_id, to_club_id, season, window_code, completed_on, fee_cents, from_category, to_category,
       old_wage_cents_month, new_wage_cents_month, old_contract_until, new_contract_until, sale_transaction_id, purchase_transaction_id)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17)`,
    [n.id, n.universeId, n.playerId, n.sellerClubId, n.buyerClubId, Number(day.slice(0, 4)), n.windowCode, day, n.feeCents, t.fromCategory, n.toCategory,
      t.oldWageCentsMonth, n.wageCentsMonth, t.oldUntil, n.contractUntil, t.saleTransactionId, t.purchaseTransactionId]);
  await publish(tx, {
    type: 'transfers.transfer_completed', version: 1, source: 'transfers', universeId: n.universeId, dedupeKey: `transfer-completed:${n.id}`,
    data: { negotiationId: n.id, playerId: n.playerId, fromClubId: n.sellerClubId, toClubId: n.buyerClubId, feeCents: String(n.feeCents), completedOn: day },
  });
}
