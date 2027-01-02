/**
 * Temporadas de verdade: relógio do mundo, mercado e motor de futebol real, do primeiro dia em diante.
 * Mede o equilíbrio de cada ano. Um processo por universo, cada um com o próprio PostgreSQL.
 * --real usa o mundo de clubes verdadeiros, que é o que o jogo cria por padrão.
 * Uso: WFE_MATCH_RUNNER=... node bench/seasons.ts --seed=1 --seasons=25 --out=arquivo.json
 *      --clubs-csv=arquivo.csv grava as contas de cada clube no fim de cada mês, em milhares: o banco é apagado no fim e a causa se perde sem isso.
 *      --countries=1 --clubs=10 troca o tamanho das divisões (o padrão é o universo de teste, com 4 clubes em cada).
 */
import { appendFileSync, writeFileSync } from 'node:fs';
import type { TestContext } from 'node:test';
import { report } from '../src/app/balance.ts';
import { defaultUniverse, smallUniverse, type UniverseConfig } from '../src/app/universe/generate.ts';
import { advanceDay } from '../src/app/world/clock.ts';
import { foundUniverse } from '../src/app/world/found.ts';
import { financialHealth } from '../src/app/world/finance.ts';
import { connect, inTx, migrate } from '../src/platform/db.ts';
import { cluster } from '../test/cluster.ts';

const opt = (k: string, d: string): string => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const seed = Number(opt('seed', '1')), seasons = Number(opt('seasons', '5')), out = opt('out', '/tmp/seasons.json');
const countries = Number(opt('countries', String(smallUniverse.countries)));
const config: UniverseConfig = {
  ...smallUniverse, countries, confederations: Math.min(countries, smallUniverse.confederations),
  // Elenco inicial de 24, como no universo padrão, em vez dos 18 do universo de teste.
  squads: process.argv.includes('--full-squads') ? defaultUniverse.squads : smallUniverse.squads,
  clubsPerDivision: Number(opt('clubs', String(smallUniverse.clubsPerDivision))),
};

const cleanups: (() => unknown)[] = [];
const server = await cluster({ after: (f: () => unknown) => { cleanups.unshift(f); } } as unknown as TestContext);
const db = connect(server.url);
await migrate(db);
// Só acelera a gravação deste banco descartável; não muda nenhum resultado.
await db.query('ALTER SYSTEM SET synchronous_commit = off');
await db.query('SELECT pg_reload_conf()');
const u = (await foundUniverse(db, process.argv.includes('--real') ? 'real' : config, seed)).universeId;
const first = Number((await db.query<{ y: string }>('SELECT left(current_day::text, 4) y FROM world.universe WHERE id = $1', [u])).rows[0]!.y);

const clock: { year: number; seconds: number }[] = [];
const prime: Record<string, number>[] = [];
let error: string | null = null;

/** Contas de todos os clubes no dia seguinte ao fechamento do mês, para achar quando e por que um clube entra no vermelho. */
const monthly = opt('clubs-csv', '');
if (monthly) writeFileSync(monthly, 'mes;clube;pais;divisao;reputacao;perfil;caixa;emprestimo;atraso;acordo;folha;sugerida;receita12;projetada\n');
async function books(month: string): Promise<void> {
  await inTx(db, async (tx) => {
    const clubs = (await tx.query<{ id: string; name: string; code: string; tier: number | null; reputation: number; profile: string }>(
      `SELECT c.id, c.name, k.code, c.reputation::float8 reputation, c.profile, (SELECT min(m.tier) FROM competitions.entry n JOIN competitions.edition e ON e.id = n.edition_id JOIN competitions.competition m ON m.id = e.competition_id
         JOIN clubs.team t ON t.id = n.team_id WHERE t.club_id = c.id AND t.category = 'men_first' AND e.season = $2) tier
       FROM clubs.club c JOIN world.country k ON k.id = c.country_id WHERE c.universe_id = $1 ORDER BY c.id`, [u, month.slice(0, 4)])).rows;
    const health = await financialHealth(tx, clubs.map((c) => c.id)), k = (x: bigint): number => Math.round(Number(x) / 1e5);
    if (monthly) {
      const pub = (await tx.query<{ id: string; n: number; avg: number; cap: number }>(`SELECT t.club_id id, count(*)::int n, avg(a.spectators)::float8 avg, avg(a.capacity)::float8 cap
        FROM matches.attendance a JOIN matches.match m ON m.id = a.match_id JOIN calendar.fixture f ON f.id = m.fixture_id JOIN clubs.team t ON t.id = f.home_team_id
        WHERE f.universe_id = $1 AND to_char(f.world_day, 'YYYY-MM') = $2 AND t.category = 'men_first' GROUP BY t.club_id`, [u, month])).rows;
      appendFileSync(monthly.replace(/\.csv$/, '-publico.csv'), pub.map((r) => `${month};${r.id};${r.n};${Math.round(r.avg)};${Math.round(r.cap)}\n`).join(''));
    }
    appendFileSync(monthly, clubs.map((c) => { const h = health.get(c.id)!; return [month, c.name, c.code, c.tier ?? '', c.reputation.toFixed(1), c.profile, ...[h.cashCents, h.loansCents, h.payablesCents, h.settlementCents, h.payrollCents, h.suggestedPayrollCents, h.revenue12mCents, h.projectedRevenueCents].map(k)].join(';'); }).join('\n') + '\n');
  });
}

async function save(last: number): Promise<void> {
  const champions = (await db.query(`SELECT e.season, c.tier, k.code country, b.name
    FROM competitions.edition e JOIN competitions.competition c ON c.id = e.competition_id JOIN clubs.team t ON t.id = e.champion_team_id
    JOIN clubs.club b ON b.id = t.club_id JOIN world.country k ON k.id = b.country_id
    WHERE e.universe_id = $1 AND t.category = 'men_first' ORDER BY k.code, c.tier NULLS LAST, e.season`, [u])).rows;
  const goals = (await db.query(`SELECT extract(year FROM f.world_day)::int y, count(*)::int n, avg(home_score + away_score)::float8 goals,
      avg((home_score > away_score)::int)::float8 home, avg((home_score = away_score)::int)::float8 draw
    FROM matches.match m JOIN calendar.fixture f ON f.id = m.fixture_id WHERE m.status = 'completed' GROUP BY 1 ORDER BY 1`)).rows;
  // Atletas no auge: a média do mundo esconde se ainda nascem craques.
  prime.push({ year: last, ...(await db.query(`SELECT count(*)::int players, avg(level) mean, stddev(level) deviation, count(*) FILTER (WHERE level >= 80)::int over80, count(*) FILTER (WHERE level >= 75)::int over75, count(*) FILTER (WHERE level >= 85)::int over85, count(*) FILTER (WHERE level >= 90)::int over90, count(*) FILTER (WHERE level >= 94)::int over94, avg(level) FILTER (WHERE age_years BETWEEN 25 AND 30) mean_25_30
    FROM players.player p CROSS JOIN LATERAL (SELECT greatest(goalkeeping, (pace + acceleration + stamina + strength + passing + dribbling + finishing + tackling + positioning + composure) / 10.0)::float8 level
      FROM players.attribute_history a WHERE a.player_id = p.id AND a.effective_on <= make_date($2, 12, 31) ORDER BY effective_on DESC LIMIT 1) h
    WHERE p.universe_id = $1 AND $2 - extract(year FROM p.birth_date) BETWEEN 23 AND 30 AND (p.retired_on IS NULL OR p.retired_on > make_date($2, 12, 31))`, [u, last])).rows[0] });
  const size = (await db.query<{ n: string }>('SELECT pg_database_size(current_database()) n')).rows[0]!.n;
  writeFileSync(out, JSON.stringify({ seed, config: process.argv.includes('--real') ? 'real' : config, error, clock, prime, goals, champions, works: (await db.query("SELECT w.kind, t.division, count(*)::int n, sum(w.cost_cents)::text cents FROM infrastructure.work w LEFT JOIN LATERAL (SELECT k.tier division FROM clubs.team x JOIN competitions.entry y ON y.team_id = x.id JOIN competitions.edition d ON d.id = y.edition_id JOIN competitions.competition k ON k.id = d.competition_id WHERE x.club_id = w.club_id AND x.category = 'men_first' AND k.tier IS NOT NULL ORDER BY d.id DESC LIMIT 1) t ON true WHERE w.universe_id = $1 GROUP BY 1, 2 ORDER BY 1, 2", [u])).rows, report: await report(db, u, first, last), databaseMb: Math.round(Number(size) / 2 ** 20) }, null, 1));
}

try {
  for (let year = first; year < first + seasons; year++) {
    const t = performance.now();
    for (let day = ''; day !== `${year}-12-31`;) {
      day = (await advanceDay(db, u, { parallel: Number(opt('parallel', '1')) })).closedDay;
      if (monthly && new Date(Date.parse(day) + 864e5).getUTCDate() === 1) await books(day.slice(0, 7));
    }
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
