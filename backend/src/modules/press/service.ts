import type { Tx } from '../../platform/db.ts';
import { PARAMS, type Code, type Params } from './catalog.ts';

/** club: de quem é a notícia; na transferência, o comprador. Falta o que o modelo não usa. */
export type NewNews = { [C in Code]: {
  code: C; importance: 1 | 2 | 3; category: string; clubId: string; params: Params<C>;
  otherClubId?: string; playerId?: string; editionId?: string; matchId?: string; negotiationId?: string; decisionSeason?: number; showId?: string; loanId?: string;
} }[Code];

/** Grava na ordem recebida, que passa a ser a do feed. O fato que já virou notícia é ignorado. Devolve quantas entraram. */
export async function recordNews(tx: Tx, universeId: string, day: string, list: readonly NewNews[]): Promise<number> {
  if (!list.length) return 0;
  for (const n of list) {
    const spec: Record<string, string> = PARAMS[n.code], given = Object.entries(n.params);
    if (given.length !== Object.keys(spec).length || given.some(([k, v]) => (spec[k] === 'number' ? !Number.isSafeInteger(v) : spec[k] !== 'text' || typeof v !== 'string' || !v)))
      throw new Error(`news ${n.code}: parameters do not match its template`);
  }
  const { rowCount } = await tx.query(
    `INSERT INTO press.news (universe_id, world_day, code, importance, category, club_id, other_club_id, player_id, edition_id, match_id, negotiation_id, decision_season, show_id, loan_id, params)
     SELECT $1, $2, code, importance, category, "clubId", "otherClubId", "playerId", "editionId", "matchId", "negotiationId", "decisionSeason", "showId", "loanId", params
     FROM ROWS FROM (jsonb_to_recordset($3::jsonb) AS (code text, importance smallint, category text, "clubId" bigint, "otherClubId" bigint, "playerId" bigint, "editionId" bigint,
       "matchId" bigint, "negotiationId" bigint, "decisionSeason" int, "showId" bigint, "loanId" bigint, params jsonb)) WITH ORDINALITY ORDER BY ordinality
     ON CONFLICT ON CONSTRAINT one_per_fact DO NOTHING`, [universeId, day, JSON.stringify(list)]);
  return rowCount!;
}
