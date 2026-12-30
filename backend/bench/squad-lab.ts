/**
 * O dia a dia do elenco profissional medido com o motor real: minutos, rodízio, condição ao entrar em campo, lesões, moral e garotos que sobem.
 * Uso: WFE_MATCH_RUNNER=... node bench/squad-lab.ts [--worlds=3] [--seasons=2] [--seed=11] [--out=arquivo.json]
 * Mede só as temporadas depois da primeira virada, quando os elencos já passaram por promoções e contratos do próprio mundo.
 */
import { writeFileSync } from 'node:fs';
import type { TestContext } from 'node:test';
import { defaultUniverse, smallUniverse, type UniverseConfig } from '../src/app/universe/generate.ts';
import { advanceDay } from '../src/app/world/clock.ts';
import { injuryReport } from '../src/app/world/injury-lab.ts';
import { foundUniverse } from '../src/app/world/found.ts';
import { connect, migrate, type Db } from '../src/platform/db.ts';
import { cluster } from '../test/cluster.ts';

const opt = (k: string, d: string): string => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const worlds = Number(opt('worlds', '3')), seasons = Number(opt('seasons', '2')), seed = Number(opt('seed', '11')), out = opt('out', '');
const config: UniverseConfig = { ...smallUniverse, countries: 1, confederations: 1, squads: defaultUniverse.squads, clubsPerDivision: 10 };
const cleanups: (() => unknown)[] = [];
const server = await cluster({ after: (f: () => unknown) => { cleanups.unshift(f); } } as unknown as TestContext);
const db = connect(server.url);
const one = async (db: Db, sql: string, args: unknown[]) => (await db.query<Record<string, number>>(sql, args)).rows[0]!;
try {
  await migrate(db);
  await db.query('ALTER SYSTEM SET synchronous_commit = off');
  await db.query('SELECT pg_reload_conf()');
  const began = performance.now();
  const ids = await Promise.all(Array.from({ length: worlds }, async (_, w) => {
    const u = (await foundUniverse(db, config, seed + w)).universeId, first = Number((await db.query<{ y: string }>('SELECT left(current_day::text, 4) y FROM world.universe WHERE id = $1', [u])).rows[0]!.y);
    while ((await advanceDay(db, u, { parallel: 1 })).closedDay !== `${first + seasons - 1}-12-31`);
    return { u, first };
  }));
  const from = `${ids[0]!.first + (seasons > 1 ? 1 : 0)}-01-01`, to = `${ids[0]!.first + seasons - 1}-12-31`, us = ids.map((x) => x.u), args = [us, from, to];
  const adult = `FROM matches.lineup l JOIN matches.match m ON m.id = l.match_id JOIN calendar.fixture f ON f.id = m.fixture_id JOIN clubs.team t ON t.id = CASE l.side WHEN 0 THEN f.home_team_id ELSE f.away_team_id END
    WHERE t.universe_id = ANY($1) AND t.category = 'men_first' AND f.world_day BETWEEN $2 AND $3`;
  const result = {
    seconds: Math.round((performance.now() - began) / 1000), from, to,
    escalados: await one(db, `SELECT count(*)::int n, round(avg(condition)::numeric, 3)::float8 "condição", round(avg((condition < .75)::int)::numeric, 3)::float8 "abaixo de 75%", round(avg(morale)::numeric, 3)::float8 moral, round(stddev(morale)::numeric, 3)::float8 desvio,
      round(min(morale)::numeric, 2)::float8 "mín", round(max(morale)::numeric, 2)::float8 "máx" ${adult} AND l.roster_index < 11`, args),
    "minutos do titular mais usado e rodízio": await one(db, `WITH x AS (SELECT t.id, l.player_id, sum(n.minutes) s, count(*) FILTER (WHERE n.minutes > 0) g ${adult.replace('WHERE', 'JOIN academy.match_minutes n ON n.match_id = m.id AND n.player_id = l.player_id WHERE')} GROUP BY 1, 2),
      y AS (SELECT id, max(s) top, sum(s) total, count(*) FILTER (WHERE s > 0) used, count(*) FILTER (WHERE s >= 900) often FROM x GROUP BY 1) SELECT round(avg(top))::int "mais usado", round(avg(total / 990))::int jogos, round(avg(used), 1)::float8 usados, round(avg(often), 1)::float8 "com 900 min" FROM y`, args),
    "lesões por mil horas": await one(db, `SELECT round((SELECT count(*) FROM medical.injury WHERE universe_id = ANY($1) AND injured_on BETWEEN $2 AND $3 AND origin = 'match') * 60000.0 / (SELECT sum(minutes) FROM academy.match_minutes WHERE universe_id = ANY($1) AND world_day BETWEEN $2 AND $3), 1)::float8 jogo,
      (SELECT count(*) FROM medical.injury WHERE universe_id = ANY($1) AND injured_on BETWEEN $2 AND $3 AND origin = 'training')::int treino, (SELECT count(*) FROM medical.injury WHERE universe_id = ANY($1) AND injured_on BETWEEN $2 AND $3 AND recurrence)::int recaidas`, args),
    // Desde a fundação, em todas as categorias; a referência de estudos reais está em docs/GESTAO_DO_ELENCO.md.
    "lesões por mundo": await Promise.all(us.map((u) => injuryReport(db, u))),
    "garotos que subiram": await one(db, `SELECT count(*)::int n, round(avg(coalesce(s, 0)))::int minutos, round(avg((coalesce(s, 0) >= 450)::int)::numeric, 3)::float8 "com 450 min" FROM academy.squad_member q JOIN clubs.team t ON t.id = q.team_id AND t.category = 'men_first'
      JOIN academy.squad_member b ON b.player_id = q.player_id AND upper(b.period) = lower(q.period) JOIN clubs.team bt ON bt.id = b.team_id AND bt.club_id = t.club_id AND bt.id <> t.id
      LEFT JOIN LATERAL (SELECT sum(minutes) s FROM academy.match_minutes n WHERE n.player_id = q.player_id AND n.world_day BETWEEN $2 AND $3 AND n.world_day >= lower(q.period)) z ON true
      WHERE t.universe_id = ANY($1) AND lower(q.period) BETWEEN $2 AND $3`, args),
    evolução: await one(db, `SELECT round(avg(b.v - a.v)::numeric, 3)::float8 "pontos por atleta até 23 anos", round(avg(b.v - a.v) FILTER (WHERE $3::date - p.birth_date > 30 * 365)::numeric, 3)::float8 "acima de 30" FROM players.player p
      CROSS JOIN LATERAL (SELECT (pace + acceleration + stamina + strength + passing + dribbling + finishing + tackling + positioning + composure) / 10.0 v FROM players.attribute_history h WHERE h.player_id = p.id AND effective_on <= $2 ORDER BY effective_on DESC LIMIT 1) a
      CROSS JOIN LATERAL (SELECT (pace + acceleration + stamina + strength + passing + dribbling + finishing + tackling + positioning + composure) / 10.0 v FROM players.attribute_history h WHERE h.player_id = p.id AND effective_on <= $3 ORDER BY effective_on DESC LIMIT 1) b
      WHERE p.universe_id = ANY($1) AND p.retired_on IS NULL AND ($3::date - p.birth_date < 23 * 365 OR $3::date - p.birth_date > 30 * 365)`, args),
    // Um ano de cada idade: quanto o nível muda, o maior salto e quantos acabam acima do topo da faixa de potencial que o próprio clube dava no começo.
    "evolução por idade": (await db.query(`SELECT least(36, greatest(16, age)) idade, count(*)::int n, round(avg(d)::numeric, 2)::float8 "média", round(stddev(d)::numeric, 2)::float8 desvio, round((percentile_cont(.95) WITHIN GROUP (ORDER BY d))::numeric, 1)::float8 "5% que mais sobem",
        round(max(d)::numeric, 1)::float8 "máx", round(min(d)::numeric, 1)::float8 "mín", count(high)::int "com estimativa", round(avg((v1 > high)::int)::numeric, 3)::float8 "passam do potencial", count(*) FILTER (WHERE NOT club)::int "sem clube", round((avg(d) FILTER (WHERE club))::numeric, 2)::float8 "média com clube", round((avg(d) FILTER (WHERE NOT club))::numeric, 2)::float8 "média sem clube"
      FROM (SELECT extract(year FROM age($2::date, p.birth_date))::int age, a.v v0, b.v v1, b.v - a.v d, e.high, EXISTS (SELECT 1 FROM academy.squad_member m WHERE m.player_id = p.id AND m.period @> $3::date) club FROM players.player p
        CROSS JOIN LATERAL (SELECT CASE WHEN p.position = 'GK' THEN .5 * goalkeeping + .2 * positioning + .15 * composure + .05 * (strength + acceleration + passing) ELSE (pace + acceleration + stamina + strength + passing + dribbling + finishing + tackling + positioning + composure) / 10.0 END v FROM players.attribute_history h WHERE h.player_id = p.id AND effective_on <= $2 ORDER BY effective_on DESC LIMIT 1) a
        CROSS JOIN LATERAL (SELECT CASE WHEN p.position = 'GK' THEN .5 * goalkeeping + .2 * positioning + .15 * composure + .05 * (strength + acceleration + passing) ELSE (pace + acceleration + stamina + strength + passing + dribbling + finishing + tackling + positioning + composure) / 10.0 END v FROM players.attribute_history h WHERE h.player_id = p.id AND effective_on <= $3 ORDER BY effective_on DESC LIMIT 1) b
        LEFT JOIN LATERAL (SELECT high FROM academy.potential_estimate e WHERE e.player_id = p.id AND estimated_on <= $2 ORDER BY estimated_on DESC LIMIT 1) e ON true
        WHERE p.universe_id = ANY($1) AND p.retired_on IS NULL) x GROUP BY 1 ORDER BY 1`, args)).rows,
    placares: await one(db, `SELECT round(avg(m.home_score + m.away_score)::numeric, 2)::float8 gols, round(avg((abs(m.home_score - m.away_score) >= 5)::int)::numeric, 3)::float8 goleadas, round(avg((m.home_score > m.away_score)::int)::numeric, 3)::float8 mandante
      FROM matches.match m JOIN calendar.fixture f ON f.id = m.fixture_id WHERE f.universe_id = ANY($1) AND f.category = 'men_first' AND f.world_day BETWEEN $2 AND $3`, args),
  };
  console.log(JSON.stringify(result, null, 1));
  if (out) writeFileSync(out, JSON.stringify(result, null, 1));
} finally { await db.end(); for (const c of cleanups) await c(); }
