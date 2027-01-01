import type { Db, Tx } from '../../platform/db.ts';

/** A conversa com o atleta depois do acerto entre os clubes. floorWageCents não sai do servidor. */
export interface Talk { negotiationId: string; round: number; askWageCents: string; askSeasons: number; askSigningCents: string; floorWageCents: string; currentWageCents: string | null; rivals: number; signingCents: string | null; agentCents: string | null; prevAskWageCents: string | null; prevAskUntil: string | null }
const COLUMNS = `negotiation_id "negotiationId", round, ask_wage_cents::text "askWageCents", ask_seasons "askSeasons", ask_signing_cents::text "askSigningCents",
  floor_wage_cents::text "floorWageCents", current_wage_cents::text "currentWageCents", rivals, signing_cents::text "signingCents", agent_cents::text "agentCents",
  prev_ask_wage_cents::text "prevAskWageCents", to_char(prev_ask_until, 'YYYY-MM-DD') "prevAskUntil"`;
export async function talksOf(db: Db | Tx, negotiationIds: readonly string[]): Promise<Map<string, Talk>> {
  if (!negotiationIds.length) return new Map();
  return new Map((await db.query<Talk>(`SELECT ${COLUMNS} FROM transfers.talk WHERE negotiation_id = ANY($1::bigint[])`, [negotiationIds])).rows.map((t) => [t.negotiationId, t]));
}
export interface Ask { wageCents: number; seasons: number; signingCents: number }
export async function openTalk(tx: Tx, universeId: string, negotiationId: string, ask: Ask, floorWageCents: number, currentWageCents: number, rivals: number): Promise<void> {
  await tx.query('INSERT INTO transfers.talk (negotiation_id, universe_id, round, ask_wage_cents, ask_seasons, ask_signing_cents, floor_wage_cents, current_wage_cents, rivals) VALUES ($1,$2,1,$3,$4,$5,$6,$7,$8)',
    [negotiationId, universeId, ask.wageCents, ask.seasons, ask.signingCents, floorWageCents, currentWageCents, rivals]);
}
/** Guarda o pedido que sai de cena (salário e fim do contrato) para a tela dizer o que mudou. */
export async function nextRound(tx: Tx, negotiationId: string, ask: Ask, previous: { wageCents: string; until: string }): Promise<void> {
  await tx.query('UPDATE transfers.talk SET round = round + 1, prev_ask_wage_cents = $5, prev_ask_until = $6, ask_wage_cents = $2, ask_seasons = $3, ask_signing_cents = $4 WHERE negotiation_id = $1', [negotiationId, ask.wageCents, ask.seasons, ask.signingCents, previous.wageCents, previous.until]);
}
/** Quantos outros clubes sentaram por este atleta desde o dia dado. */
export async function rivalsFor(tx: Tx, playerId: string, buyerClubId: string, since: string): Promise<number> {
  return Number((await tx.query<{ n: string }>('SELECT count(DISTINCT buyer_club_id)::text n FROM transfers.negotiation WHERE player_id = $1 AND buyer_club_id <> $2 AND opened_on >= $3', [playerId, buyerClubId, since])).rows[0]!.n);
}
/** Salários das conversas em que os clubes já acertaram e o atleta ainda não assinou: o que a folha pode ganhar a qualquer momento. */
export async function talkingWages(db: Db | Tx, buyerClubId: string): Promise<bigint> {
  return BigInt((await db.query<{ v: string }>(`SELECT coalesce(sum(n.wage_cents_month), 0)::text v FROM transfers.negotiation n JOIN transfers.talk k ON k.negotiation_id = n.id WHERE n.buyer_club_id = $1 AND n.state = 'open'`, [buyerClubId])).rows[0]!.v);
}
export async function signTalk(tx: Tx, negotiationId: string, signingCents: bigint, agentCents: bigint, transactionId: string | null): Promise<void> {
  await tx.query('UPDATE transfers.talk SET signing_cents = $2, agent_cents = $3, paid_transaction_id = $4 WHERE negotiation_id = $1', [negotiationId, signingCents, agentCents, transactionId]);
}
