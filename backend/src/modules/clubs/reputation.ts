import type { Tx } from '../../platform/db.ts';

/** Valores em centésimos de ponto; before + partes = after. */
export interface ReputationRow {
  clubId: string; before: number; after: number; tier: number | null; position: number | null; expected: number | null;
  performance: number; titles: number; division: number; finance: number; adjustment: number;
}
export interface ClubReputation { clubId: string; name: string; countryId: string; /** Valor exato de hoje e o de quando o histórico começou. */ exact: number; first: number }

export async function exactReputations(tx: Tx, universeId: string): Promise<ClubReputation[]> {
  return (await tx.query<ClubReputation>(
    `SELECT c.id "clubId", c.name, c.country_id "countryId",
       coalesce((SELECT after FROM clubs.reputation_change r WHERE r.club_id = c.id ORDER BY season DESC LIMIT 1), c.reputation * 100)::int exact,
       coalesce((SELECT before FROM clubs.reputation_change r WHERE r.club_id = c.id ORDER BY season LIMIT 1), c.reputation * 100)::int "first"
     FROM clubs.club c WHERE c.universe_id = $1 ORDER BY c.id`, [universeId])).rows;
}

/** Da temporada mais nova à mais antiga. */
export async function reputationHistory(tx: Tx, clubId: string): Promise<(ReputationRow & { season: number })[]> {
  return (await tx.query<ReputationRow & { season: number }>(
    `SELECT season, club_id "clubId", before, after, tier, position, expected, performance, titles, division, finance, adjustment FROM clubs.reputation_change WHERE club_id = $1 ORDER BY season DESC`, [clubId])).rows;
}

/** Grava a mudança da temporada e o valor que cada clube passa a mostrar. Uma vez por temporada: repetir é erro do banco. */
export async function changeReputations(tx: Tx, universeId: string, season: number, rows: readonly ReputationRow[]): Promise<void> {
  await tx.query(
    `WITH x AS (SELECT * FROM jsonb_to_recordset($3::jsonb) x("clubId" bigint, before int, after int, tier int, position int, expected int, performance int, titles int, division int, finance int, adjustment int))
     INSERT INTO clubs.reputation_change (universe_id, season, club_id, before, after, tier, position, expected, performance, titles, division, finance, adjustment)
     SELECT $1, $2, "clubId", before, after, tier, position, expected, performance, titles, division, finance, adjustment FROM x ORDER BY "clubId"`, [universeId, season, JSON.stringify(rows)]);
  await tx.query(`UPDATE clubs.club c SET reputation = (r.after + 50) / 100 FROM clubs.reputation_change r WHERE r.club_id = c.id AND r.season = $2 AND c.universe_id = $1 AND c.reputation <> (r.after + 50) / 100`, [universeId, season]);
}
