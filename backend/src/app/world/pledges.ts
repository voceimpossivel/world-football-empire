import type { Db, Tx } from '../../platform/db.ts';
import type { PlayPromise } from '../../modules/squad/contract.ts';

/** games: jogos terminados desde a promessa em que ele podia jogar. played: aqueles em que entrou. left: os que faltam até o prazo. need: em quantos precisa entrar. */
export interface Pledge { until: string; games: number; played: number; left: number; need: number }
export const pledgeKey = (clubId: string, playerId: string): string => `${clubId}/${playerId}`;
/** A meta é uma parte dos jogos do período: os já feitos mais os marcados até o prazo, inclusive. */
export const goalOf = (share: number, games: number): number => Math.max(0, Math.ceil(share * games - 1e-9));

export async function pledgesProgress(db: Db | Tx, pledges: readonly PlayPromise[], day: string): Promise<Map<string, Pledge>> {
  if (!pledges.length) return new Map();
  // Jogo com o atleta lesionado não conta, nem contra nem a favor.
  const { rows } = await db.query<{ club: string; player: string; games: number; played: number; left: number }>(
    `SELECT x.club, x.player, count(m.id)::int games, count(m.id) FILTER (WHERE n.minutes > 0)::int played, count(d.fixture_id) FILTER (WHERE m.id IS NULL AND d.world_day >= $5::date)::int "left"
     FROM unnest($1::bigint[], $2::bigint[], $3::date[], $4::date[]) x (club, player, made, until)
     JOIN clubs.team t ON t.club_id = x.club AND t.category = 'men_first'
     LEFT JOIN calendar.team_day d ON d.team_id = t.id AND d.world_day >= x.made AND d.world_day <= x.until
       AND NOT EXISTS (SELECT 1 FROM medical.injury i WHERE i.player_id = x.player AND i.injured_on < d.world_day AND (i.returned_on IS NULL OR i.returned_on > d.world_day))
     LEFT JOIN matches.match m ON m.fixture_id = d.fixture_id AND m.status = 'completed'
     LEFT JOIN academy.match_minutes n ON n.match_id = m.id AND n.player_id = x.player
     GROUP BY x.club, x.player`, [pledges.map((p) => p.clubId), pledges.map((p) => p.playerId), pledges.map((p) => p.madeOn), pledges.map((p) => p.until), day]);
  const by = new Map(pledges.map((p) => [pledgeKey(p.clubId, p.playerId), p]));
  return new Map(rows.map((r) => {
    const key = pledgeKey(r.club, r.player), p = by.get(key)!;
    return [key, { until: p.until, games: r.games, played: r.played, left: r.left, need: goalOf(p.share, r.games + r.left) }];
  }));
}
