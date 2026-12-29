// A moral do mundo pesa quanto, e em favor de quem? Precisa de WFE_MATCH_RUNNER e WFE_TEST_DATABASE_URL: node bench/morale-lab.ts [--worlds=4] [--days=150] [--seed=7]
// Vive o campeonato com o motor real e olha as escalações gravadas do futebol adulto.
import type { TestContext } from 'node:test';
import { freshDb } from '../test/support.ts';
import { smallUniverse } from '../src/app/universe/generate.ts';
import { foundUniverse } from '../src/app/world/found.ts';
import { advanceDay } from '../src/app/world/clock.ts';

const opt = (k: string, d: number): number => Number(process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d);
const worlds = opt('worlds', 4), days = opt('days', 150), seed = opt('seed', 7);
const cleanups: (() => unknown)[] = [], ctx = { after: (f: () => unknown) => { cleanups.unshift(f); } } as unknown as TestContext;
try {
  const db = await freshDb(ctx);
  await Promise.all(Array.from({ length: worlds }, async (_, w) => {
    const u = (await foundUniverse(db, { ...smallUniverse, countries: 1, confederations: 1 }, seed + w)).universeId;
    for (let i = 0; i < days; i++) await advanceDay(db, u, { parallel: 2 });
  }));
  const side = `WITH side AS (SELECT m.id, l.side, c.reputation, avg(l.morale) FILTER (WHERE l.roster_index < 11) morale, bool_or(m.var) var,
      CASE l.side WHEN 0 THEN m.home_score - m.away_score ELSE m.away_score - m.home_score END diff
    FROM matches.match m JOIN calendar.fixture f ON f.id = m.fixture_id AND f.edition_id IS NOT NULL JOIN matches.lineup l ON l.match_id = m.id
    JOIN clubs.team t ON t.id = CASE l.side WHEN 0 THEN f.home_team_id ELSE f.away_team_id END AND t.category = 'men_first' JOIN clubs.club c ON c.id = t.club_id GROUP BY m.id, l.side, c.reputation)`;
  console.log('== moral média dos onze');
  console.table((await db.query(`${side} SELECT count(*)::int equipes, round(avg(morale)::numeric, 3)::float8 "média", round(stddev(morale)::numeric, 3)::float8 desvio, round(min(morale)::numeric, 2)::float8 "mín", round(max(morale)::numeric, 2)::float8 "máx",
    round(corr(morale, reputation)::numeric, 2)::float8 "correlação com reputação" FROM side`)).rows);
  console.log('== o de menor reputação, por diferença de reputação');
  console.table((await db.query(`${side} SELECT CASE WHEN b.reputation - a.reputation < 5 THEN '1 a 4' WHEN b.reputation - a.reputation < 10 THEN '5 a 9' WHEN b.reputation - a.reputation < 20 THEN '10 a 19' ELSE '20 ou mais' END "diferença",
      count(*)::int jogos, round(100.0 * avg((a.diff > 0)::int))::int "vence %", round(100.0 * avg((a.diff = 0)::int))::int "empata %", round(avg(a.morale - b.morale)::numeric, 3)::float8 "moral a mais"
    FROM side a JOIN side b ON b.id = a.id AND b.side <> a.side AND a.reputation < b.reputation GROUP BY 1 ORDER BY min(b.reputation - a.reputation)`)).rows);
  console.log('== revisões do árbitro de vídeo');
  console.table((await db.query(`SELECT m.var, count(DISTINCT m.id)::int jogos, count(e.*)::int eventos FROM matches.match m LEFT JOIN matches.match_event e ON e.match_id = m.id AND e.type LIKE 'var%' GROUP BY 1`)).rows);
} finally { for (const c of cleanups) await c(); }
