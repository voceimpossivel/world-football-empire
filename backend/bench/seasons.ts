/**
 * Temporadas de verdade: relógio do mundo, mercado e motor de futebol real, do primeiro dia em diante.
 * Mede o equilíbrio de cada ano. Um processo por universo, cada um com o próprio PostgreSQL.
 * Uso: WFE_MATCH_RUNNER=... node bench/seasons.ts --seed=1 --seasons=25 --out=arquivo.json
 *      --countries=1 --clubs=10 troca o tamanho das divisões (o padrão é o universo de teste, com 4 clubes em cada).
 */
import { writeFileSync } from 'node:fs';
import type { TestContext } from 'node:test';
import { report } from '../src/app/balance.ts';
import { smallUniverse, type UniverseConfig } from '../src/app/universe/generate.ts';
import { advanceDay } from '../src/app/world/clock.ts';
import { foundUniverse } from '../src/app/world/found.ts';
import { connect, migrate } from '../src/platform/db.ts';
import { cluster } from '../test/cluster.ts';

const opt = (k: string, d: string): string => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const seed = Number(opt('seed', '1')), seasons = Number(opt('seasons', '5')), out = opt('out', '/tmp/seasons.json');
const countries = Number(opt('countries', String(smallUniverse.countries)));
const config: UniverseConfig = {
  ...smallUniverse, countries, confederations: Math.min(countries, smallUniverse.confederations),
  clubsPerDivision: Number(opt('clubs', String(smallUniverse.clubsPerDivision))),
};
const first = Number(config.startDay.slice(0, 4));

const cleanups: (() => unknown)[] = [];
const server = await cluster({ after: (f: () => unknown) => { cleanups.unshift(f); } } as unknown as TestContext);
const db = connect(server.url);
await migrate(db);
// Só acelera a gravação deste banco descartável; não muda nenhum resultado.
await db.query('ALTER SYSTEM SET synchronous_commit = off');
await db.query('SELECT pg_reload_conf()');
const u = (await foundUniverse(db, config, seed)).universeId;

const clock: { year: number; seconds: number }[] = [];
let error: string | null = null;

async function save(last: number): Promise<void> {
  const champions = (await db.query(`SELECT e.season, c.tier, k.code country, b.name
    FROM competitions.edition e JOIN competitions.competition c ON c.id = e.competition_id JOIN clubs.team t ON t.id = e.champion_team_id
    JOIN clubs.club b ON b.id = t.club_id JOIN world.country k ON k.id = b.country_id
    WHERE e.universe_id = $1 AND t.category = 'men_first' ORDER BY k.code, c.tier NULLS LAST, e.season`, [u])).rows;
  const goals = (await db.query(`SELECT extract(year FROM f.world_day)::int y, count(*)::int n, avg(home_score + away_score)::float8 goals,
      avg((home_score > away_score)::int)::float8 home, avg((home_score = away_score)::int)::float8 draw
    FROM matches.match m JOIN calendar.fixture f ON f.id = m.fixture_id WHERE m.status = 'completed' GROUP BY 1 ORDER BY 1`)).rows;
  const size = (await db.query<{ n: string }>('SELECT pg_database_size(current_database()) n')).rows[0]!.n;
  writeFileSync(out, JSON.stringify({ seed, config, error, clock, goals, champions, report: await report(db, u, first, last), databaseMb: Math.round(Number(size) / 2 ** 20) }, null, 1));
}

try {
  for (let year = first; year < first + seasons; year++) {
    const t = performance.now();
    while ((await advanceDay(db, u, { parallel: Number(opt('parallel', '1')) })).closedDay !== `${year}-12-31`);
    clock.push({ year, seconds: Math.round((performance.now() - t) / 100) / 10 });
    console.log(seed, JSON.stringify(clock.at(-1)));
    await save(year);
  }
} catch (e) {
  const day = (await db.query<{ d: string }>('SELECT current_day::text d FROM world.universe WHERE id = $1', [u])).rows[0]!.d;
  error = `${day}: ${(e as Error).message}`;
  console.error(seed, 'PAROU', error);
  if (clock.length) await save(clock.at(-1)!.year);
  process.exitCode = 1;
}
await db.end();
for (const f of cleanups) await f();
