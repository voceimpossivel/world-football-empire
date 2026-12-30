import type { Db, Tx } from '../../platform/db.ts';
import { LIFE, mentorsOf } from '../../modules/squad/contract.ts';

/** Quem sobe da base leva até este tempo para render tudo no profissional; jogando, menos: os dois se somam. */
export const SETTLING = { days: 180, minutes: 1350, maxAge: 21 } as const;
export const settled = (days: number, minutes: number): number => Math.round(100 * Math.min(1, Math.max(0, days) / SETTLING.days + minutes / SETTLING.minutes)) / 100;

export interface Settling { since: string; /** De 0 a 1. */ progress: number }
/**
 * Garotos ainda em adaptação em cada equipe principal, por "equipe:atleta". Conta de quando deixou outra equipe do mesmo clube; quem veio de fora,
 * voltou de empréstimo ou já nasceu no profissional não aparece, nem quem já terminou.
 */
export async function settlingOn(db: Db | Tx, teamIds: readonly string[], day: string): Promise<Map<string, Settling>> {
  const { rows } = await db.query<{ team: string; player: string; since: string; days: number; minutes: number }>(
    `SELECT s.team_id team, s.player_id player, lower(s.period)::text since, $2::date - lower(s.period) days, coalesce((SELECT sum(least(n.minutes, 90)) FROM academy.match_minutes n JOIN matches.match m ON m.id = n.match_id
         JOIN calendar.fixture f ON f.id = m.fixture_id AND s.team_id IN (f.home_team_id, f.away_team_id) WHERE n.player_id = s.player_id AND n.world_day >= lower(s.period) AND n.world_day < $2::date), 0)::int minutes
     FROM academy.squad_member s JOIN clubs.team t ON t.id = s.team_id AND t.category = 'men_first' JOIN players.player p ON p.id = s.player_id
     WHERE s.team_id = ANY($1::bigint[]) AND s.period @> $2::date AND lower(s.period) > $2::date - $3::int AND extract(year FROM $2::date) - extract(year FROM p.birth_date) <= $4
       AND EXISTS (SELECT 1 FROM academy.squad_member b JOIN clubs.team o ON o.id = b.team_id AND o.club_id = t.club_id AND o.id <> t.id WHERE b.player_id = s.player_id AND upper(b.period) = lower(s.period))
     ORDER BY s.team_id, s.player_id`, [teamIds, day, SETTLING.days, SETTLING.maxAge]);
  const mentored = new Map(rows.length ? (await mentorsOf(db, teamIds, day)).map((m) => [`${m.teamId}:${m.playerId}`, m.days]) : []);
  return new Map(rows.flatMap((r) => { const progress = settled(r.days + LIFE.mentor.settling * Math.min(r.days, mentored.get(`${r.team}:${r.player}`) ?? 0), r.minutes); return progress < 1 ? [[`${r.team}:${r.player}`, { since: r.since, progress }] as const] : []; }));
}
