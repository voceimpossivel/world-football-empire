import type { Db, Tx } from '../../platform/db.ts';

export interface ClubFixture {
  id: string; day: string; teamId: string; category: string; venue: 'home' | 'away';
  opponent: { clubId: string; name: string; shortName: string; colours: { main: string; second: string } };
  /** Nulo: amistoso. */
  competition: { id: string; name: string; season: string; editionId: string; format: 'league' | 'cup' | 'staged'; round: number; /** Jogo extra de copa, depois de um empate. */ replay: boolean; /** Só em torneio com fases: a fase e, no mata-mata de ida e volta, 2 no jogo de volta. */ stage: string | null; leg: 1 | 2 } | null;
}
/** Limites inclusivos. after é a posição do último jogo já entregue. */
export interface FixturePage { from?: string | undefined; to?: string | undefined; /** Só os jogos desta equipe, vistos por ela. */ teamId?: string | undefined; after?: { day: string; id: string } | undefined; limit: number }

/**
 * Jogos das equipes do clube em ordem de (dia, id). Jogo entre duas equipes do mesmo clube aparece uma vez, pelo lado mandante.
 * O corte por equipe e mando lê no máximo `limit` linhas de cada índice, qualquer que seja o tamanho do calendário.
 */
export async function clubFixtures(db: Db | Tx, clubId: string, p: FixturePage): Promise<ClubFixture[]> {
  const cut = (col: string) => `(SELECT f.id, f.world_day FROM calendar.fixture f WHERE f.${col} = t.id AND f.world_day BETWEEN $2::date AND $3::date
    AND (f.world_day, f.id) > ($4::date, $5::bigint) ORDER BY f.world_day, f.id LIMIT $6)`;
  const { rows } = await db.query<ClubFixture>(
    `WITH page AS (
       SELECT DISTINCT x.world_day, x.id FROM clubs.team t CROSS JOIN LATERAL (${cut('home_team_id')} UNION ALL ${cut('away_team_id')}) x
       WHERE t.club_id = $1 AND ($7::bigint IS NULL OR t.id = $7) ORDER BY x.world_day, x.id LIMIT $6)
     SELECT f.id, f.world_day::text "day", own.id "teamId", own.category, CASE WHEN own.id = h.id THEN 'home' ELSE 'away' END venue,
       json_build_object('clubId', o.id::text, 'name', o.name, 'shortName', o.short_name, 'colours', json_build_object('main', o.primary_color, 'second', o.secondary_color)) opponent,
       CASE WHEN c.id IS NOT NULL THEN json_build_object('id', c.id::text, 'name', c.name, 'season', e.season, 'editionId', e.id::text, 'format', c.format, 'round', f.round, 'replay', f.attempt = 2 AND f.stage IS NULL, 'stage', f.stage, 'leg', CASE WHEN f.stage IS NULL THEN 1 ELSE f.attempt END) END competition
     FROM page JOIN calendar.fixture f ON f.id = page.id
     JOIN clubs.team h ON h.id = f.home_team_id JOIN clubs.team a ON a.id = f.away_team_id
     JOIN clubs.team own ON own.id = CASE WHEN h.club_id = $1 AND ($7::bigint IS NULL OR h.id = $7) THEN h.id ELSE a.id END
     JOIN clubs.club o ON o.id = CASE WHEN own.id = h.id THEN a.club_id ELSE h.club_id END
     LEFT JOIN competitions.edition e ON e.id = f.edition_id LEFT JOIN competitions.competition c ON c.id = e.competition_id
     ORDER BY f.world_day, f.id`,
    [clubId, p.from ?? '-infinity', p.to ?? 'infinity', p.after?.day ?? '-infinity', p.after?.id ?? '0', p.limit, p.teamId ?? null]);
  return rows;
}

export interface CupGame { round: number; slot: number; attempt: 1 | 2; fixtureId: string; day: string; homeTeamId: string }
/** Total de fases e os jogos já marcados de uma copa, com o extra de cada confronto empatado. As fases seguintes ainda não têm jogos. */
export async function cupCalendar(tx: Tx, editionId: string): Promise<{ rounds: number | null; games: CupGame[] }> {
  const rounds = (await tx.query<{ n: number }>('SELECT rounds n FROM calendar.edition_window WHERE edition_id = $1', [editionId])).rows[0]?.n ?? null;
  const { rows } = await tx.query<CupGame>(
    `SELECT round, slot, attempt, id "fixtureId", world_day::text "day", home_team_id "homeTeamId" FROM calendar.fixture WHERE edition_id = $1 ORDER BY round, slot, attempt`, [editionId]);
  return { rounds, games: rows };
}

export interface RoundDays { round: number; stage: string | null; from: string; to: string; games: number }
/** As rodadas já marcadas de uma edição, na ordem, e a da vez: a do primeiro jogo de hoje em diante ou, passados todos, a última. */
export async function editionRounds(tx: Tx, editionId: string): Promise<{ rounds: RoundDays[]; current: number | null }> {
  const { rows } = await tx.query<RoundDays>(
    `SELECT round, min(stage) stage, min(world_day)::text "from", max(world_day)::text "to", count(*)::int games FROM calendar.fixture WHERE edition_id = $1 GROUP BY round ORDER BY round`, [editionId]);
  const next = (await tx.query<{ round: number }>(
    `SELECT f.round FROM calendar.fixture f JOIN world.universe u ON u.id = f.universe_id WHERE f.edition_id = $1 AND f.world_day >= u.current_day ORDER BY f.world_day, f.round LIMIT 1`, [editionId])).rows[0];
  return { rounds: rows, current: next?.round ?? rows.at(-1)?.round ?? null };
}
export interface EditionFixture { id: string; day: string; round: number; slot: number | null; leg: number; replay: boolean; stage: string | null; homeTeamId: string; awayTeamId: string }
export async function editionFixtures(tx: Tx, editionId: string, round: number): Promise<EditionFixture[]> {
  return (await tx.query<EditionFixture>(
    `SELECT id, world_day::text "day", round, slot, CASE WHEN stage IS NULL THEN 1 ELSE attempt END leg, attempt = 2 AND stage IS NULL replay, stage, home_team_id "homeTeamId", away_team_id "awayTeamId"
     FROM calendar.fixture WHERE edition_id = $1 AND round = $2 ORDER BY world_day, slot, id`, [editionId, round])).rows;
}
