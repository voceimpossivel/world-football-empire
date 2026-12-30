/**
 * Muitos anos de mundo jogado, com placares do motor de mentira dos testes: o nível dos profissionais sobe, cai ou fica? Uma linha por ano.
 * Uso: node bench/career-lab.ts [--years=12] [--worlds=2] [--seed=51]
 */
import type { TestContext } from 'node:test';
import { smallUniverse } from '../src/app/universe/generate.ts';
import { advanceDay } from '../src/app/world/clock.ts';
import { foundUniverse } from '../src/app/world/found.ts';
import { connect, migrate } from '../src/platform/db.ts';
import { cluster } from '../test/cluster.ts';

const opt = (k: string, d: number): number => Number(process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d);
process.env['WFE_MATCH_RUNNER'] = new URL('../test/fake-engine.mjs', import.meta.url).pathname;
const cleanups: (() => unknown)[] = [], server = await cluster({ after: (f: () => unknown) => { cleanups.unshift(f); } } as unknown as TestContext), db = connect(server.url);
const LEVEL = `CASE WHEN p.position = 'GK' THEN .5 * goalkeeping + .2 * positioning + .15 * composure + .05 * (strength + acceleration + passing) ELSE (pace + acceleration + stamina + strength + passing + dribbling + finishing + tackling + positioning + composure) / 10.0 END`;
try {
  await migrate(db);
  await db.query('ALTER SYSTEM SET synchronous_commit = off');
  await db.query('SELECT pg_reload_conf()');
  await Promise.all(Array.from({ length: opt('worlds', 2) }, async (_, w) => {
    const { universeId: u } = await foundUniverse(db, { ...smallUniverse, countries: 1, confederations: 1 }, opt('seed', 51) + w);
    for (let year = 2027, end = year + opt('years', 12); year < end; year++) {
      const { rows: [r] } = await db.query(`SELECT count(*)::int n, round(avg(age)::numeric, 1)::float8 idade, round(avg(v)::numeric, 1)::float8 "média", round(avg(v) FILTER (WHERE age >= 24)::numeric, 1)::float8 "24 ou mais",
          round(avg(v) FILTER (WHERE k <= 5)::numeric, 1)::float8 "cinco melhores", round(avg(v) FILTER (WHERE k <= 20)::numeric, 1)::float8 "vinte melhores"
        FROM (SELECT a.v, extract(year FROM age(w.current_day, p.birth_date))::int age, row_number() OVER (ORDER BY a.v DESC) k FROM world.universe w JOIN clubs.team t ON t.universe_id = w.id AND t.category = 'men_first'
          JOIN academy.squad_member s ON s.team_id = t.id AND s.period @> w.current_day JOIN players.player p ON p.id = s.player_id
          CROSS JOIN LATERAL (SELECT ${LEVEL} v FROM players.attribute_history h WHERE h.player_id = p.id ORDER BY effective_on DESC LIMIT 1) a WHERE w.id = $1) x`, [u]);
      console.log(JSON.stringify({ mundo: w, ano: year, ...r }));
      while ((await advanceDay(db, u, { parallel: 1 })).closedDay !== `${year}-12-31`);
    }
  }));
} finally { await db.end(); for (const c of cleanups) await c(); }
