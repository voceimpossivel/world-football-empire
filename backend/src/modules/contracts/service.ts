import type { Tx } from '../../platform/db.ts';

export interface Replaced { oldWageCentsMonth: string; oldUntil: string }

/** O contrato com `from` acaba na véspera de `on`, antes do prazo, e o novo, com `to`, começa em `on`. Nulo, sem mudar nada, se não há contrato com `from` nesse dia. */
export async function replaceContract(tx: Tx, p: { universeId: string; playerId: string; from: string; to: string; on: string; until: string; wageCentsMonth: string }): Promise<Replaced | null> {
  const old = (await tx.query<{ id: string; wage: string; until: string }>(
    `SELECT id, wage_cents_month::text wage, upper(period)::text "until" FROM contracts.contract
     WHERE player_id = $1 AND club_id = $2 AND period @> $3::date AND lower(period) < $3::date FOR UPDATE`, [p.playerId, p.from, p.on])).rows[0];
  if (!old) return null;
  await tx.query('UPDATE contracts.contract SET period = daterange(lower(period), $2::date) WHERE id = $1', [old.id, p.on]);
  await tx.query('INSERT INTO contracts.contract (universe_id, club_id, player_id, period, wage_cents_month) VALUES ($1,$2,$3,daterange($4::date, $5::date),$6)',
    [p.universeId, p.to, p.playerId, p.on, p.until, p.wageCentsMonth]);
  return { oldWageCentsMonth: old.wage, oldUntil: old.until };
}
