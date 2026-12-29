import type { Tx } from '../../platform/db.ts';
import { AppError } from '../../platform/errors.ts';
import { publish } from '../../platform/events.ts';

export interface EditionRow {
  id: string; universe_id: string; competition_id: string; category: string; season: string; state: 'scheduled' | 'running' | 'finished';
  rule_set_id: string; table_rule_id: string | null; regulation_id: string | null; draw_seed: string | null; entrants: number | null; champion_team_id: string | null;
  country_id: string | null; tier: number | null; format: 'league' | 'cup' | 'staged';
}

/** Um universo por vez cria edições e marca jogos: dias livres e vagas entre divisões são lidos antes de gravar. */
export async function lockCalendar(tx: Tx, universeId: string): Promise<void> {
  await tx.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [`calendar:${universeId}`]);
}

export async function edition(tx: Tx, id: string, lock = false): Promise<EditionRow> {
  const { rows } = await tx.query<EditionRow>(
    `SELECT e.*, c.country_id, c.tier, c.format FROM competitions.edition e JOIN competitions.competition c ON c.id = e.competition_id
     WHERE e.id = $1 ${lock ? 'FOR UPDATE OF e' : ''}`, [id]);
  if (!rows[0]) throw new AppError('invalid_request', ['editionId']);
  return rows[0];
}

export const entries = async (tx: Tx, editionId: string): Promise<{ teamId: string; seed: number }[]> =>
  (await tx.query<{ teamId: string; seed: number }>('SELECT team_id "teamId", seed FROM competitions.entry WHERE edition_id = $1 ORDER BY seed', [editionId])).rows;

export async function finish(tx: Tx, e: EditionRow, champion: string): Promise<void> {
  await tx.query(`UPDATE competitions.edition SET state = 'finished', champion_team_id = $2 WHERE id = $1`, [e.id, champion]);
  await publish(tx, {
    type: 'competitions.title_won', version: 1, source: 'competitions', universeId: e.universe_id, dedupeKey: `title-won:${e.id}`,
    data: { editionId: e.id, competitionId: e.competition_id, season: e.season, teamId: champion, clubId: await clubOf(tx, champion) },
  });
}

export const clubOf = async (tx: Tx, teamId: string): Promise<string> => (await tx.query<{ c: string }>('SELECT club_id c FROM clubs.team WHERE id = $1', [teamId])).rows[0]!.c;
