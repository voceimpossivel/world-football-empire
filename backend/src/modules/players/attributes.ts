import type { Tx } from '../../platform/db.ts';

export const ATTRIBUTES = ['pace', 'acceleration', 'stamina', 'strength', 'passing', 'dribbling', 'finishing', 'tackling', 'positioning', 'goalkeeping', 'composure'] as const;
export type Attribute = (typeof ATTRIBUTES)[number];
export type AttributeValues = Record<Attribute, number>;
export interface AttributeChange { playerId: string; values: AttributeValues }

const columns = ATTRIBUTES.join(', ');

/**
 * Grava em lote os atributos que passam a valer em effectiveOn e devolve quantas linhas entraram.
 * Quem não mudou desde a última linha não ganha outra: o histórico tem só mudanças reais.
 */
export async function recordAttributes(tx: Tx, effectiveOn: string, changes: readonly AttributeChange[]): Promise<number> {
  if (!changes.length) return 0;
  const { rowCount } = await tx.query(
    `INSERT INTO players.attribute_history (player_id, effective_on, ${columns})
     SELECT n.player_id, $1::date, ${ATTRIBUTES.map((a) => `n.${a}`).join(', ')}
     FROM unnest($2::bigint[], ${ATTRIBUTES.map((_, i) => `$${i + 3}::smallint[]`).join(', ')}) n (player_id, ${columns})
     LEFT JOIN LATERAL (SELECT ${columns} FROM players.attribute_history h
       WHERE h.player_id = n.player_id AND h.effective_on < $1::date ORDER BY h.effective_on DESC LIMIT 1) h ON true
     WHERE (${ATTRIBUTES.map((a) => `n.${a}`).join(', ')}) IS DISTINCT FROM (${ATTRIBUTES.map((a) => `h.${a}`).join(', ')})`,
    [effectiveOn, changes.map((c) => c.playerId), ...ATTRIBUTES.map((a) => changes.map((c) => c.values[a]))]);
  return rowCount ?? 0;
}
