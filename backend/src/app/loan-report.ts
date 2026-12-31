import type { Tx } from '../platform/db.ts';
import { rating } from '../modules/academy/contract.ts';
import { ATTRIBUTES } from '../modules/players/contract.ts';
import type { Attributes } from './universe/generate.ts';

/** O aviso olha os últimos jogos do time que o recebeu (o calendário varia demais para contar dias): quantos, o mínimo para avisar e a fração de minutos abaixo da qual é pouco. */
export const WARNING = { last: 4, games: 3, little: 0.25 } as const;
const tenth = (n: number): number => Math.round(n * 10) / 10;

interface Row { loan: string; month: string; games: number; matches: number; starts: number; minutes: number; rating: number | null; before: Attributes; now: Attributes; lately: number; played: number }

/** Boletim dos emprestados: o que cada um fez no clube que o recebeu, mês a mês, e se anda sem jogar. */
export async function loanReports(tx: Tx, loanIds: string[], day: string) {
  const values = ATTRIBUTES.map((a) => `'${a}', x.${a}`).join(', ');
  // O nível é o do último registro até o fim do mês; "before", o de quando o empréstimo foi acertado.
  const level = (on: string): string => `(SELECT json_build_object(${values}) FROM players.attribute_history x WHERE x.player_id = l.player_id AND x.effective_on <= ${on} ORDER BY x.effective_on DESC LIMIT 1)`;
  const { rows } = loanIds.length ? await tx.query<Row>(
    `WITH game AS (
       SELECT l.id loan, f.world_day, s.minutes, s.starter, s.rating
       FROM transfers.loan l JOIN clubs.team t ON t.club_id = l.host_club_id AND t.category = l.host_category
       JOIN calendar.fixture f ON (f.home_team_id = t.id OR f.away_team_id = t.id) AND f.world_day >= l.starts_on AND f.world_day < coalesce(l.recalled_on, l.ends_on) AND f.world_day <= $2::date
       JOIN matches.match m ON m.fixture_id = f.id AND m.status = 'completed'
       LEFT JOIN matches.player_stats s ON s.match_id = m.id AND s.player_id = l.player_id
       WHERE l.id = ANY($1))
     SELECT l.id loan, to_char(d, 'YYYY-MM') "month", count(g.world_day)::int games, count(*) FILTER (WHERE g.minutes > 0)::int matches, count(*) FILTER (WHERE g.starter)::int starts,
       coalesce(sum(g.minutes), 0)::int minutes, avg(g.rating)::float8 rating, ${level('l.agreed_on')} "before",
       ${level("least((d + interval '1 month - 1 day')::date, $2::date, coalesce(l.recalled_on, l.ends_on))")} "now",
       (SELECT count(*)::int FROM (SELECT 1 FROM game r WHERE r.loan = l.id ORDER BY r.world_day DESC LIMIT ${WARNING.last}) r) lately,
       (SELECT coalesce(sum(r.minutes), 0)::int FROM (SELECT r.minutes FROM game r WHERE r.loan = l.id ORDER BY r.world_day DESC LIMIT ${WARNING.last}) r) played
     FROM transfers.loan l
     CROSS JOIN LATERAL generate_series(date_trunc('month', l.starts_on), least($2::date, coalesce(l.recalled_on, l.ends_on) - 1), interval '1 month') d
     LEFT JOIN game g ON g.loan = l.id AND date_trunc('month', g.world_day) = d
     WHERE l.id = ANY($1) AND l.starts_on <= $2::date GROUP BY l.id, d ORDER BY l.id, d`, [loanIds, day]) : { rows: [] as Row[] };
  const of = (loan: string): Row[] => rows.filter((r) => r.loan === loan);
  return {
    months: (loan: string, keeper: boolean) => {
      let last: number | null = null;
      return of(loan).map((r) => {
        const now = rating(r.now, keeper), growth: number = now - (last ?? rating(r.before, keeper));
        last = now;
        return { month: r.month, games: r.games, matches: r.matches, starts: r.starts, minutes: r.minutes, rating: r.rating === null ? null : tenth(r.rating), level: tenth(now), growth: tenth(growth) };
      });
    },
    warning: (loan: string): 'not_playing' | 'playing_little' | null => {
      const r = of(loan)[0];
      if (!r || r.lately < WARNING.games) return null;
      return r.played === 0 ? 'not_playing' : r.played < 90 * r.lately * WARNING.little ? 'playing_little' : null;
    },
  };
}
