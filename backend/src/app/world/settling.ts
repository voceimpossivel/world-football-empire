import type { Db, Tx } from '../../platform/db.ts';
import { planDays, PREPARATION } from '../../modules/academy/contract.ts';
import { LIFE, mentorsOf } from '../../modules/squad/contract.ts';

/**
 * Até quando alguém rende menos na equipe principal: dias e minutos se somam, e um dos dois basta. academy: subiu da base do clube. signing: veio de
 * outro clube ou estava livre, e só falta entrosamento, por isso começa mais perto do normal.
 */
export const SETTLING = { academy: { days: 180, minutes: 1350, from: 0 }, signing: { days: 90, minutes: 900, from: .5 }, maxAge: 21 } as const;
export type Newcomer = 'academy' | 'signing';
export const settled = (days: number, minutes: number, kind: Newcomer = 'academy'): number =>
  Math.round(100 * Math.min(1, Math.max(0, days) / SETTLING[kind].days + minutes / SETTLING[kind].minutes)) / 100;

/** progress: de 0 a 1, o que a pessoa vê. ready: de 0 a 1, o que vai a campo. */
export interface Settling { since: string; kind: Newcomer; progress: number; ready: number }
/**
 * Quem ainda se adapta em cada equipe principal, por "equipe:atleta". Quem voltou de empréstimo, já era do clube há menos de um ano ou nasceu com o mundo não aparece,
 * nem quem já terminou, nem quem subiu da base depois da idade.
 */
export async function settlingOn(db: Db | Tx, teamIds: readonly string[], day: string): Promise<Map<string, Settling>> {
  const { rows } = await db.query<{ team: string; player: string; since: string; kind: Newcomer; days: number; minutes: number }>(
    `SELECT x.team, x.player, x.since::text, x.kind, $2::date - x.since days, coalesce((SELECT sum(least(n.minutes, 90)) FROM academy.match_minutes n JOIN matches.match m ON m.id = n.match_id
         JOIN calendar.fixture f ON f.id = m.fixture_id AND x.team IN (f.home_team_id, f.away_team_id) WHERE n.player_id = x.player AND n.world_day >= x.since AND n.world_day < $2::date), 0)::int minutes
     FROM (SELECT s.team_id team, s.player_id player, lower(s.period) since, CASE
         WHEN EXISTS (SELECT 1 FROM academy.squad_member b JOIN clubs.team o ON o.id = b.team_id AND o.club_id = t.club_id AND o.id <> t.id WHERE b.player_id = s.player_id AND upper(b.period) = lower(s.period))
           THEN CASE WHEN extract(year FROM $2::date) - extract(year FROM p.birth_date) <= $4 THEN 'academy' END
         WHEN EXISTS (SELECT 1 FROM academy.squad_member b WHERE b.player_id = s.player_id AND upper(b.period) <= lower(s.period))
           AND NOT EXISTS (SELECT 1 FROM academy.squad_member b JOIN clubs.team o ON o.id = b.team_id AND o.club_id = t.club_id WHERE b.player_id = s.player_id AND upper(b.period) <= lower(s.period) AND upper(b.period) > lower(s.period) - 365)
           THEN 'signing' END kind
       FROM academy.squad_member s JOIN clubs.team t ON t.id = s.team_id AND t.category = 'men_first' JOIN players.player p ON p.id = s.player_id
       WHERE s.team_id = ANY($1::bigint[]) AND s.period @> $2::date AND lower(s.period) > $2::date - $3::int) x
     WHERE x.kind IS NOT NULL ORDER BY x.team, x.player`, [teamIds, day, SETTLING.academy.days, SETTLING.maxAge]);
  const mentored = new Map(rows.length ? (await mentorsOf(db, teamIds, day)).map((m) => [`${m.teamId}:${m.playerId}`, m.days]) : []);
  // Semana de treino tático adianta o entrosamento de quem chegou.
  const plans = rows.length ? await planDays(db, teamIds, rows.reduce((min, r) => (r.since < min ? r.since : min), day), day) : new Map<string, never[]>();
  return new Map(rows.flatMap((r) => {
    const key = `${r.team}:${r.player}`, tactical = (plans.get(r.team) ?? []).filter((d) => d.day >= r.since && d.focus === 'tactical').length,
      progress = settled(r.days + PREPARATION.settle * tactical + LIFE.mentor.settling * Math.min(r.days, mentored.get(key) ?? 0), r.minutes, r.kind), { from } = SETTLING[r.kind];
    return progress < 1 ? [[key, { since: r.since, kind: r.kind, progress, ready: from + (1 - from) * progress }] as const] : [];
  }));
}
