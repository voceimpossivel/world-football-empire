import type { Db, Tx } from '../../platform/db.ts';

export interface ContractOn { playerId: string; endsOn: string; wageCentsMonth: string }

/** Contratos com ESTE clube no dia; vínculo com outro clube não é informação dele. endsOn é o último dia de vigência. */
export async function contractsOn(db: Db | Tx, clubId: string, playerIds: string[], day: string): Promise<ContractOn[]> {
  const { rows } = await db.query<ContractOn>(
    `SELECT player_id "playerId", (upper(period) - 1)::text "endsOn", wage_cents_month::text "wageCentsMonth"
     FROM contracts.contract WHERE club_id = $1 AND player_id = ANY($2) AND period @> $3::date ORDER BY player_id`, [clubId, playerIds, day]);
  return rows;
}
