import type { Db, Tx } from '../../platform/db.ts';
import type { Negotiation } from './service.ts';

export interface OpenWindow { code: string; opensOn: string; closesOn: string; open: boolean }
interface Span { code: string; opens: string; closes: string }
/** A janela em curso ou, fora delas, a próxima, para quem compra pelo clube: a do país dele, se ele tem a sua. Nulo: o universo não tem mercado. */
export async function currentWindow(db: Db | Tx, universeId: string, day: string, clubId: string | null = null): Promise<OpenWindow | null> {
  const own = clubId === null ? [] : (await db.query<Span>(
    'SELECT w.code, w.opens, w.closes FROM transfers.country_window w JOIN clubs.club c ON c.country_id = w.country_id WHERE w.universe_id = $1 AND c.id = $2 ORDER BY w.opens, w.code', [universeId, clubId])).rows;
  return windowOn(own.length ? own : (await db.query<Span>('SELECT code, opens, closes FROM transfers.season_window WHERE universe_id = $1 ORDER BY opens, code', [universeId])).rows, day);
}
/**
 * Último dia da última janela que já fechou para quem compra pelo clube. Quem já estava sem contrato nesse dia pode
 * assinar fora da janela (Fifa, RSTP art. 6.3.b). Nulo: o universo não tem mercado.
 */
export async function lastClose(db: Db | Tx, universeId: string, day: string, clubId: string | null = null): Promise<string | null> {
  const own = clubId === null ? [] : (await db.query<{ closes: string }>(
    'SELECT w.closes FROM transfers.country_window w JOIN clubs.club c ON c.country_id = w.country_id WHERE w.universe_id = $1 AND c.id = $2', [universeId, clubId])).rows;
  const rows = own.length ? own : (await db.query<{ closes: string }>('SELECT closes FROM transfers.season_window WHERE universe_id = $1', [universeId])).rows;
  if (!rows.length) return null;
  const year = Number(day.slice(0, 4)), md = day.slice(5);
  return rows.map((w) => `${w.closes < md ? year : year - 1}-${w.closes}`).sort().at(-1)!;
}
/** O atleta livre pode assinar fora da janela? freeSince: primeiro dia sem contrato; nulo, nunca teve um. */
export const freeByClose = (freeSince: string | null, closed: string): boolean => freeSince === null || Date.parse(freeSince) <= Date.parse(closed) + 86_400_000;
/** A janela de cada país que tem a sua, em curso ou a próxima. */
export async function countryWindows(db: Db | Tx, universeId: string, day: string): Promise<Map<string, OpenWindow>> {
  const spans = new Map<string, Span[]>();
  for (const { country, ...w } of (await db.query<Span & { country: string }>('SELECT country_id country, code, opens, closes FROM transfers.country_window WHERE universe_id = $1 ORDER BY country_id, opens, code', [universeId])).rows) spans.set(country, [...(spans.get(country) ?? []), w]);
  return new Map([...spans].map(([k, l]) => [k, windowOn(l, day)!]));
}
/** rows: em ordem de abertura. */
function windowOn(rows: readonly Span[], day: string): OpenWindow | null {
  if (!rows.length) return null;
  const year = Number(day.slice(0, 4)), md = day.slice(5), w = rows.find((x) => x.closes >= md) ?? rows[0]!;
  const y = w.closes >= md ? year : year + 1;
  return { code: w.code, opensOn: `${y}-${w.opens}`, closesOn: `${y}-${w.closes}`, open: y === year && w.opens <= md };
}

const COLUMNS = `id, universe_id "universeId", player_id "playerId", seller_club_id "sellerClubId", buyer_club_id "buyerClubId", window_code "windowCode", opened_on::text "openedOn",
  expires_on::text "expiresOn", (SELECT p.reply_at FROM transfers.pending_reply p WHERE p.negotiation_id = negotiation.id AND p.version = negotiation.version) "replyAt", EXISTS (SELECT 1 FROM transfers.pending_reply p WHERE p.negotiation_id = negotiation.id AND p.version < negotiation.version) "answeredLater", to_category "toCategory", fee_cents::text "feeCents", wage_cents_month::text "wageCentsMonth", contract_until::text "contractUntil", sell_on_pct "sellOnPct", sell_on_profit "sellOnProfit",
  state, awaiting, version, closed_on::text "closedOn", close_reason "closeReason"`;
type Row = Omit<Negotiation, 'feeCents' | 'wageCentsMonth'> & { feeCents: string; wageCentsMonth: string };
const parse = (r: Row): Negotiation => ({ ...r, feeCents: BigInt(r.feeCents), wageCentsMonth: BigInt(r.wageCentsMonth) });

export async function negotiation(db: Db | Tx, id: string): Promise<Negotiation | null> {
  const r = (await db.query<Row>(`SELECT ${COLUMNS} FROM transfers.negotiation WHERE id = $1`, [id])).rows[0];
  return r ? parse(r) : null;
}

/** Todas as abertas do universo, sem ordem que signifique algo: quem decide ordena pela chave natural. */
export async function openNegotiations(tx: Tx, universeId: string): Promise<Negotiation[]> {
  return (await tx.query<Row>(`SELECT ${COLUMNS} FROM transfers.negotiation WHERE universe_id = $1 AND state = 'open' ORDER BY id`, [universeId])).rows.map(parse);
}

/** Das mais novas para as mais antigas, como comprador ou vendedor. */
export async function clubNegotiations(db: Db | Tx, clubId: string, p: { open?: boolean | undefined; before?: string | undefined; limit: number }): Promise<Negotiation[]> {
  return (await db.query<Row>(
    `SELECT ${COLUMNS} FROM transfers.negotiation WHERE (seller_club_id = $1 OR buyer_club_id = $1) AND ($2::boolean IS NULL OR (state = 'open') = $2) AND ($3::bigint IS NULL OR id < $3) ORDER BY id DESC LIMIT $4`,
    [clubId, p.open ?? null, p.before ?? null, p.limit])).rows.map(parse);
}

export interface MoveRow { negotiationId: string; seq: number; madeOn: string; side: 'buyer' | 'seller' | 'player' | 'system'; kind: string; feeCents: string; wageCentsMonth: string; contractUntil: string; reason: string | null; sellOnPct: number; sellOnProfit: boolean }
export async function movesOf(db: Db | Tx, ids: readonly string[]): Promise<MoveRow[]> {
  return (await db.query<MoveRow>(
    `SELECT negotiation_id "negotiationId", seq, made_on::text "madeOn", side, kind, fee_cents::text "feeCents", wage_cents_month::text "wageCentsMonth", contract_until::text "contractUntil", reason, sell_on_pct "sellOnPct", sell_on_profit "sellOnProfit"
     FROM transfers.move WHERE negotiation_id = ANY($1) ORDER BY negotiation_id, seq`, [ids])).rows;
}

/** A pessoa já falou pelo outro lado desta negociação? */
export async function spokeFor(db: Db | Tx, negotiationId: string, userId: string, side: 'buyer' | 'seller'): Promise<boolean> {
  return (await db.query('SELECT 1 FROM transfers.move WHERE negotiation_id = $1 AND actor_user_id = $2 AND side = $3 LIMIT 1', [negotiationId, userId, side])).rowCount === 1;
}
/** Este clube já abriu e encerrou uma conversa por este atleta hoje? Uma por dia. */
export async function talkedOn(db: Db | Tx, playerId: string, buyerClubId: string, day: string): Promise<boolean> {
  return (await db.query(`SELECT 1 FROM transfers.negotiation WHERE player_id = $1 AND buyer_club_id = $2 AND opened_on = $3 AND state <> 'open'`, [playerId, buyerClubId, day])).rowCount === 1;
}
/** Negócios fechados entre os dois clubes nesta janela, em qualquer sentido. */
export async function dealsBetween(db: Db | Tx, a: string, b: string, season: number, windowCode: string): Promise<number> {
  return (await db.query<{ n: number }>(`SELECT count(*)::int n FROM transfers.transfer WHERE season = $3 AND window_code = $4 AND (from_club_id, to_club_id) IN (($1::bigint, $2::bigint), ($2::bigint, $1::bigint))
    AND universe_id = (SELECT universe_id FROM clubs.club WHERE id = $1)`, [a, b, season, windowCode])).rows[0]!.n;
}

/** Quem já mudou de clube nesta janela: um atleta só é transferido uma vez em cada uma. */
export async function movedInWindow(db: Db | Tx, universeId: string, season: number, windowCodes: readonly string[]): Promise<Set<string>> {
  return new Set((await db.query<{ p: string }>('SELECT player_id p FROM transfers.transfer WHERE universe_id = $1 AND season = $2 AND window_code = ANY($3) ORDER BY player_id', [universeId, season, windowCodes])).rows.map((r) => r.p));
}

/** Pares comprador/atleta que já conversaram desde o dia dado. */
export async function triedSince(tx: Tx, universeId: string, day: string): Promise<Set<string>> {
  return new Set((await tx.query<{ k: string }>(`SELECT buyer_club_id || '/' || player_id k FROM transfers.negotiation WHERE universe_id = $1 AND opened_on >= $2 ORDER BY id`, [universeId, day])).rows.map((r) => r.k));
}
