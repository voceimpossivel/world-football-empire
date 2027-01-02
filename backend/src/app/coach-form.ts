import type { Tx } from '../platform/db.ts';

/** Forma recente do clube na liga: pontos e jogos dos cinco últimos com placar. Sem vitória em cinco jogos: menos de 3 pontos (uma vitória vale 3). */
export async function coachForm(tx: Tx, clubId: string, day: string): Promise<{ points: number; games: number; noWin: boolean }> {
  const { rows } = await tx.query<{ points: number; games: number }>(
    `SELECT coalesce(sum(g.p), 0)::int points, count(g.p)::int games FROM (
       SELECT CASE sign(CASE f.home_team_id WHEN d.team_id THEN m.home_score - m.away_score ELSE m.away_score - m.home_score END) WHEN 1 THEN 3 WHEN 0 THEN 1 ELSE 0 END p
       FROM clubs.team t JOIN calendar.team_day d ON d.team_id = t.id JOIN calendar.fixture f ON f.id = d.fixture_id
         JOIN matches.match m ON m.fixture_id = f.id AND m.status = 'completed' AND m.home_score IS NOT NULL
       WHERE t.club_id = $1 AND t.category = 'men_first' AND d.world_day < $2::date ORDER BY d.world_day DESC LIMIT 5) g`, [clubId, day]);
  const { points, games } = rows[0]!;
  return { points, games, noWin: games >= 5 && points < 3 };
}
