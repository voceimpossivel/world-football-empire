import type { Tx } from '../../platform/db.ts';
import { AppError } from '../../platform/errors.ts';
import { publish } from '../../platform/events.ts';
import type { Standing } from './standings.ts';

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

export async function finish(tx: Tx, e: EditionRow, champion: string | null): Promise<void> {
  await tx.query(`UPDATE competitions.edition SET state = 'finished', champion_team_id = $2 WHERE id = $1`, [e.id, champion]);
  if (champion === null) return; // só distribuiu vagas
  await publish(tx, {
    type: 'competitions.title_won', version: 1, source: 'competitions', universeId: e.universe_id, dedupeKey: `title-won:${e.id}`,
    data: { editionId: e.id, competitionId: e.competition_id, season: e.season, teamId: champion, clubId: await clubOf(tx, champion) },
  });
}

/** Nulo: a equipe é uma seleção. */
export const clubOf = async (tx: Tx, teamId: string): Promise<string | null> => (await tx.query<{ c: string | null }>('SELECT club_id c FROM clubs.team WHERE id = $1', [teamId])).rows[0]!.c;

/** Divisões vizinhas da mesma temporada, país e categoria. As vagas só existem em liga de pontos corridos: em torneio em fases, estão no regulamento. */
export async function neighbours(tx: Tx, e: Pick<EditionRow, 'universe_id' | 'country_id' | 'category' | 'tier' | 'season'>) {
  if (e.tier === null) return {};
  const { rows } = await tx.query<{ tier: number; state: string; competition_id: string; promotion_slots: number | null; relegation_slots: number | null }>(
    `SELECT c.tier, x.state, x.competition_id, r.promotion_slots, r.relegation_slots FROM competitions.edition x
     JOIN competitions.competition c ON c.id = x.competition_id LEFT JOIN competitions.table_rule r ON r.id = x.table_rule_id
     WHERE c.universe_id = $1 AND c.country_id = $2 AND c.category = $3 AND x.season = $4 AND num_nonnulls(x.table_rule_id, x.regulation_id) = 1 AND c.tier IN ($5::int - 1, $5::int + 1)`,
    [e.universe_id, e.country_id, e.category, e.season, e.tier]);
  return { above: rows.find((r) => r.tier === e.tier! - 1), below: rows.find((r) => r.tier === e.tier! + 1) };
}

export interface FinalStanding extends Standing { outcome: 'promoted' | 'relegated' | null }
/** Congela a classificação de uma divisão e avisa quem sobe e quem desce. Sem divisão vizinha nesta temporada, a vaga não existe. */
export async function saveStandings(tx: Tx, e: EditionRow, table: readonly FinalStanding[]): Promise<void> {
  const { above, below } = await neighbours(tx, e);
  for (const s of table) {
    const to = s.outcome === 'promoted' ? above : s.outcome === 'relegated' ? below : undefined, outcome = to ? s.outcome! : null;
    await tx.query('INSERT INTO competitions.final_standing VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)',
      [e.id, s.position, s.teamId, s.played, s.won, s.drawn, s.lost, s.goalsFor, s.goalsAgainst, s.points, s.byLot, outcome]);
    if (to) await publish(tx, {
      type: `competitions.club_${outcome!}`, version: 1, source: 'competitions', universeId: e.universe_id, dedupeKey: `${outcome!}:${e.id}:${s.teamId}`,
      data: {
        editionId: e.id, season: e.season, teamId: s.teamId, clubId: await clubOf(tx, s.teamId),
        fromCompetitionId: e.competition_id, toCompetitionId: to.competition_id, fromTier: e.tier, toTier: to.tier,
      },
    });
  }
}
