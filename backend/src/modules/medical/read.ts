import type { Db, Tx } from '../../platform/db.ts';
import type { InjuryType, Origin, Severity } from './risk.ts';

/** Condição SQL, sobre medical.injury i: está fora no dia. No dia em que se machuca ainda jogou ou treinou. */
export const OUT = (day: string): string => `i.injured_on < ${day} AND (i.returned_on IS NULL OR i.returned_on > ${day})`;

/** O que o clube do atleta pode ver. A data em que ele de fato ficará bom não está aqui. */
export interface InjuryView {
  type: InjuryType; severity: Severity; origin: Origin; recurrence: boolean; injuredOn: string;
  expectedFrom: string; expectedTo: string;
}
export interface PastInjury extends InjuryView { matchId: string | null; returnedOn: string | null }
const VIEW = `i.type, i.severity, i.origin, i.recurrence, i.injured_on::text "injuredOn", i.expected_from::text "expectedFrom", i.expected_to::text "expectedTo"`;

/** Lesão que tira cada atleta do dia; quem está disponível não aparece. */
export async function injuriesOn(db: Db | Tx, playerIds: readonly string[], day: string): Promise<Map<string, InjuryView>> {
  const { rows } = await db.query<InjuryView & { player: string }>(
    `SELECT i.player_id player, ${VIEW} FROM medical.injury i WHERE i.player_id = ANY($1) AND ${OUT('$2::date')} ORDER BY i.player_id`, [playerIds, day]);
  return new Map(rows.map(({ player, ...i }) => [player, i]));
}

/** Da mais nova à mais antiga. returnedOn nulo: ainda fora no dia. */
export async function injuryHistory(db: Db | Tx, playerId: string, day: string, limit: number): Promise<PastInjury[]> {
  const { rows } = await db.query<PastInjury>(
    `SELECT ${VIEW}, i.match_id "matchId", CASE WHEN i.returned_on <= $2::date THEN i.returned_on::text END "returnedOn"
     FROM medical.injury i WHERE i.player_id = $1 AND i.injured_on < $2::date ORDER BY i.injured_on DESC LIMIT $3`, [playerId, day, limit]);
  return rows;
}
