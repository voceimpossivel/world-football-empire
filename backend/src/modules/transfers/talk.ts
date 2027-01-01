import type { Db, Tx } from '../../platform/db.ts';

/** A conversa com o atleta depois do acerto entre os clubes. floorWageCents não é mostrado a ninguém. */
export interface Talk { negotiationId: string; round: number; askWageCents: string; askSeasons: number; askSigningCents: string; floorWageCents: string; signingCents: string | null; agentCents: string | null }
const COLUMNS = `negotiation_id "negotiationId", round, ask_wage_cents::text "askWageCents", ask_seasons "askSeasons", ask_signing_cents::text "askSigningCents",
  floor_wage_cents::text "floorWageCents", signing_cents::text "signingCents", agent_cents::text "agentCents"`;
export async function talksOf(db: Db | Tx, negotiationIds: readonly string[]): Promise<Map<string, Talk>> {
  if (!negotiationIds.length) return new Map();
  return new Map((await db.query<Talk>(`SELECT ${COLUMNS} FROM transfers.talk WHERE negotiation_id = ANY($1::bigint[])`, [negotiationIds])).rows.map((t) => [t.negotiationId, t]));
}
export interface Ask { wageCents: number; seasons: number; signingCents: number }
export async function openTalk(tx: Tx, universeId: string, negotiationId: string, ask: Ask, floorWageCents: number): Promise<void> {
  await tx.query('INSERT INTO transfers.talk (negotiation_id, universe_id, round, ask_wage_cents, ask_seasons, ask_signing_cents, floor_wage_cents) VALUES ($1,$2,1,$3,$4,$5,$6)',
    [negotiationId, universeId, ask.wageCents, ask.seasons, ask.signingCents, floorWageCents]);
}
export async function nextRound(tx: Tx, negotiationId: string, ask: Ask): Promise<void> {
  await tx.query('UPDATE transfers.talk SET round = round + 1, ask_wage_cents = $2, ask_seasons = $3, ask_signing_cents = $4 WHERE negotiation_id = $1', [negotiationId, ask.wageCents, ask.seasons, ask.signingCents]);
}
export async function signTalk(tx: Tx, negotiationId: string, signingCents: bigint, agentCents: bigint, transactionId: string | null): Promise<void> {
  await tx.query('UPDATE transfers.talk SET signing_cents = $2, agent_cents = $3, paid_transaction_id = $4 WHERE negotiation_id = $1', [negotiationId, signingCents, agentCents, transactionId]);
}
