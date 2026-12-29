// Uso: WFE_DATABASE_URL=... node src/app/world/injury-lab.ts --universe ID
// Mede as lesões de um universo que já viveu alguns meses. É com isto que as taxas de medical/risk.ts foram calibradas.
import { parseArgs } from 'node:util';
import { connect, type Db } from '../../platform/db.ts';
import { TRAINING_HOURS } from '../../modules/medical/risk.ts';

export interface InjuryReport {
  days: number; injuries: number;
  /** Lesões por 1000 horas de exposição. */
  perThousandHours: { match: number; training: number };
  perPlayerYear: number;
  /** Percentual de cada gravidade e tipo. */
  severity: Record<string, number>; type: Record<string, number>;
  recurrences: number; meanDaysOut: number;
  /** Das lesões encerradas, quantas voltaram dentro, antes e depois da previsão (%). */
  forecast: { inside: number; early: number; late: number };
  /** Lesionados por equipe em um dia, na média do período, em percentual do elenco, e o pior dia de uma equipe. */
  outPerTeam: { mean: number; percent: number; worst: number };
}
const round = (n: number, d = 1): number => Math.round(n * 10 ** d) / 10 ** d;

export async function injuryReport(db: Db, universeId: string): Promise<InjuryReport> {
  const u = [universeId];
  const { rows: [x] } = await db.query<Record<string, number>>(
    `WITH span AS (SELECT min(g.starts_on) f, max(u.current_day) t FROM world.universe u JOIN academy.growth_profile g ON g.universe_id = u.id WHERE u.id = $1),
     squad AS (SELECT coalesce(sum(least(coalesce(upper(period), t), t) - greatest(lower(period), f)), 0)::float8 n FROM academy.squad_member, span WHERE universe_id = $1 AND lower(period) < t),
     played AS (SELECT coalesce(sum(minutes), 0)::float8 / 60 hours, count(DISTINCT (player_id, counts_on))::float8 n FROM academy.match_minutes WHERE universe_id = $1 AND minutes > 0),
     hurt AS (SELECT count(*)::float8 n, count(*) FILTER (WHERE origin = 'match')::float8 m, count(*) FILTER (WHERE recurrence)::float8 again, avg(heals_on - injured_on - 1)::float8 mean,
         sum(least(coalesce(returned_on, t), t) - injured_on - 1)::float8 lost, count(returned_on)::float8 closed,
         count(*) FILTER (WHERE returned_on < expected_from)::float8 early, count(*) FILTER (WHERE returned_on > expected_to)::float8 late
       FROM medical.injury, span WHERE universe_id = $1)
     SELECT t - f days, squad.n athlete_days, played.hours, played.n played, hurt.n, m, again, mean, lost, closed, early, late FROM span, squad, played, hurt`, u);
  const share = async (column: 'severity' | 'type') => Object.fromEntries((await db.query<{ k: string; n: number }>(
    `SELECT ${column} k, (100.0 * count(*) / sum(count(*)) OVER ())::float8 n FROM medical.injury WHERE universe_id = $1 GROUP BY 1 ORDER BY 2 DESC, 1`, u)).rows.map((r) => [r.k, round(r.n)]));
  const worst = (await db.query<{ n: number }>(
    `SELECT coalesce(max(n), 0) n FROM (SELECT count(*)::int n FROM medical.injury i JOIN world.universe u ON u.id = i.universe_id
       CROSS JOIN LATERAL generate_series(injured_on + 1, coalesce(returned_on, current_day) - 1, interval '1 day') d
       JOIN academy.squad_member s ON s.player_id = i.player_id AND s.period @> d::date WHERE i.universe_id = $1 GROUP BY s.team_id, d) x`, u)).rows[0]!.n;
  const teams = (await db.query('SELECT DISTINCT team_id FROM academy.squad_member WHERE universe_id = $1', u)).rowCount!;
  const r = x!, training = (r['athlete_days']! - r['played']! - r['lost']!) * TRAINING_HOURS;
  return {
    days: r['days']!, injuries: r['n']!, perThousandHours: { match: round(1000 * r['m']! / r['hours']!), training: round(1000 * (r['n']! - r['m']!) / training, 2) },
    perPlayerYear: round(r['n']! / r['athlete_days']! * 365, 2), severity: await share('severity'), type: await share('type'),
    recurrences: round(100 * r['again']! / r['n']!), meanDaysOut: round(r['mean']!),
    forecast: { inside: round(100 * (1 - (r['early']! + r['late']!) / r['closed']!)), early: round(100 * r['early']! / r['closed']!), late: round(100 * r['late']! / r['closed']!) },
    outPerTeam: { mean: round(r['lost']! / r['days']! / teams, 2), percent: round(100 * r['lost']! / r['athlete_days']!), worst },
  };
}

if (import.meta.main) {
  const { values: v } = parseArgs({ options: { universe: { type: 'string' } } });
  const url = process.env['WFE_DATABASE_URL'];
  if (!url || !v.universe) throw new Error('uso: --universe ID');
  const db = connect(url);
  try { console.log(JSON.stringify(await injuryReport(db, v.universe), null, 2)); } finally { await db.end(); }
}
