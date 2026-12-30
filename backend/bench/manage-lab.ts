/**
 * Quanto uma pessoa ganha ao cuidar do elenco, medido com o motor real numa temporada. Todo clube é de uma pessoa, em um de três grupos: parada (só o que o jogo faz
 * sozinho), cuidando (capitão, papéis e três conversas sensatas por semana) e cuidando com a comissão técnica completa. Cada semente vira três mundos iguais em que os
 * grupos trocam de clube: cada clube passa pelos três, e a força dele sai da conta.
 * Uso: WFE_MATCH_RUNNER=... node bench/manage-lab.ts [--seeds=2] [--seed=31] [--until=2027-12-01] [--promises=2]
 */
import type { TestContext } from 'node:test';
import { claimClub } from '../src/app/claims.ts';
import { clubCrew, hireMember } from '../src/app/crew.ts';
import { putCaptain, putRole, squadLife, talkTo, type SquadLife } from '../src/app/squad-life.ts';
import { defaultUniverse, smallUniverse, type UniverseConfig } from '../src/app/universe/generate.ts';
import { advanceDay } from '../src/app/world/clock.ts';
import { foundUniverse } from '../src/app/world/found.ts';
import { postTransaction } from '../src/modules/finance/contract.ts';
import { connect, inTx, migrate } from '../src/platform/db.ts';
import { cluster } from '../test/cluster.ts';

const opt = (k: string, d: string): string => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const seeds = Number(opt('seeds', '2')), seed = Number(opt('seed', '31')), until = opt('until', '2027-12-01'), promises = Number(opt('promises', '2'));
const config: UniverseConfig = { ...smallUniverse, countries: 1, confederations: 1, squads: defaultUniverse.squads, clubsPerDivision: 10 }, GROUPS = ['parada', 'cuidando', 'com comissão'] as const;
const cleanups: (() => unknown)[] = [], server = await cluster({ after: (f: () => unknown) => { cleanups.unshift(f); } } as unknown as TestContext), db = connect(server.url);

/** O que alguém atento diria a cada um; nulo se não é hora de conversar. */
function topicFor(p: SquadLife['players'][number]): 'praise' | 'demand' | 'encourage' | 'explain' | null {
  const part = (c: string): number => p.reasons.find((r) => r.code === c)?.effect ?? 0, team = part('team') + part('captain'), plays = (p.role.playedShare ?? 0) >= .5;
  if (part('minutes') <= -.05) return 'explain';
  if (p.injured || (p.morale ?? 0) <= -.1) return plays && team < 0 && (p.morale ?? 0) > -.3 ? 'demand' : 'encourage';
  return plays && team >= 0 ? 'praise' : null;
}
async function manage(user: string, team: string): Promise<void> {
  const life = await squadLife(db, user, team), fit = life.players.filter((p) => p.leadership !== null);
  if (!life.captain?.chosen && !life.captain?.nextChangeOn) { const best = fit.sort((a, b) => b.leadership! - a.leadership! || a.playerId.localeCompare(b.playerId))[0]; if (best) await putCaptain(db, user, team, best.playerId); }
  // Só os dois que mais jogam viram peça-chave. Com --promises=11, promete a todos os titulares, para medir o preço de prometer demais.
  const keys = life.players.filter((p) => p.role.promised === 'key').length;
  for (const p of fit.filter((x) => x.role.promised === null && x.role.sees !== null && (x.role.playedShare ?? 0) >= .85).sort((a, b) => b.role.playedShare! - a.role.playedShare! || a.playerId.localeCompare(b.playerId)).slice(0, Math.max(0, promises - keys)))
    await putRole(db, user, team, p.playerId, 'key');
  let left = life.talks.left;
  for (const p of [...life.players].sort((a, b) => (b.role.playedShare ?? 0) - (a.role.playedShare ?? 0) || a.playerId.localeCompare(b.playerId))) {
    const topic = left > 0 && !p.talk.nextOn ? topicFor(p) : null;
    if (topic) { await talkTo(db, user, team, p.playerId, topic); left--; }
  }
}
try {
  await migrate(db);
  await db.query('ALTER SYSTEM SET synchronous_commit = off');
  await db.query('SELECT pg_reload_conf()');
  const began = performance.now();
  const rows = (await Promise.all(Array.from({ length: seeds * 3 }, async (_, w) => {
    const { universeId: u } = await foundUniverse(db, config, seed + Math.floor(w / 3)), start = (await db.query<{ d: string }>('SELECT current_day::text d FROM world.universe WHERE id = $1', [u])).rows[0]!.d;
    const clubs = (await db.query<{ id: string; name: string; team: string }>(`SELECT c.id, c.name, t.id team FROM clubs.club c JOIN clubs.team t ON t.club_id = c.id AND t.category = 'men_first' WHERE c.universe_id = $1 ORDER BY c.reputation DESC, c.name`, [u])).rows;
    const run = [];
    for (const [i, c] of clubs.entries()) {
      const user = (await db.query<{ id: string }>('INSERT INTO identity.app_user (handle) VALUES ($1) RETURNING id', [`p${w}x${i}`])).rows[0]!.id, group = (i + w) % 3;
      await claimClub(db, user, c.id);
      await inTx(db, (tx) => postTransaction(tx, { clubId: c.id, worldDay: start, description: 'aporte do laboratório', idempotencyKey: 'lab', entries: [{ account: 'cash', cents: 5_000_000_000n }, { account: 'equity', cents: -5_000_000_000n }] }));
      if (group === 2) for (const j of (await clubCrew(db, user, c.id)).jobs) { const best = j.candidates[0]; if (best) await hireMember(db, user, c.id, { job: j.job, name: best.name, wageCentsMonth: best.wageCentsMonth }); }
      run.push({ ...c, user, group, w });
    }
    for (let day = start; day < until;) {
      if (new Date(`${day}T00:00:00Z`).getUTCDay() === 3) for (const c of run) if (c.group) await manage(c.user, c.team);
      day = (await advanceDay(db, u, { parallel: 1 })).day;
    }
    return run;
  }))).flat();
  const stats = new Map((await db.query<{ team: string; points: number; diff: number; games: number; morale: number; condition: number; out: number; growth: number; wages: number }>(
    `SELECT t.id team, avg(CASE WHEN x.diff > 0 THEN 3 WHEN x.diff = 0 THEN 1 ELSE 0 END)::float8 points, avg(x.diff)::float8 diff, count(*)::int games, avg(l.morale)::float8 morale, avg(l.condition)::float8 "condition",
       (SELECT coalesce(sum(coalesce(i.returned_on, $1::date) - i.injured_on), 0) FROM medical.injury i JOIN academy.squad_member s ON s.player_id = i.player_id AND s.team_id = t.id AND s.period @> i.injured_on)::float8 "out",
       (SELECT avg(b.v - a.v) FROM academy.squad_member s CROSS JOIN LATERAL (SELECT (pace + acceleration + stamina + strength + passing + dribbling + finishing + tackling + positioning + composure) / 10.0 v FROM players.attribute_history h WHERE h.player_id = s.player_id ORDER BY effective_on LIMIT 1) a
          CROSS JOIN LATERAL (SELECT (pace + acceleration + stamina + strength + passing + dribbling + finishing + tackling + positioning + composure) / 10.0 v FROM players.attribute_history h WHERE h.player_id = s.player_id ORDER BY effective_on DESC LIMIT 1) b WHERE s.team_id = t.id AND upper(s.period) IS NULL)::float8 growth
     FROM clubs.team t JOIN calendar.fixture f ON t.id IN (f.home_team_id, f.away_team_id) JOIN matches.match m ON m.fixture_id = f.id AND m.home_score IS NOT NULL
     CROSS JOIN LATERAL (SELECT CASE f.home_team_id WHEN t.id THEN m.home_score - m.away_score ELSE m.away_score - m.home_score END diff) x
     CROSS JOIN LATERAL (SELECT avg(morale) morale, avg(condition) condition FROM matches.lineup l WHERE l.match_id = m.id AND l.side = CASE f.home_team_id WHEN t.id THEN 0 ELSE 1 END AND l.roster_index < 11) l
     WHERE t.category = 'men_first' AND f.edition_id IS NOT NULL GROUP BY t.id`, [until])).rows.map((r) => [r.team, r]));
  const mean = (l: number[]): number => l.reduce((a, b) => a + b, 0) / l.length, round = (n: number): number => Math.round(n * 1000) / 1000;
  const keys = ['points', 'diff', 'morale', 'condition', 'out', 'growth'] as const, of = (group: number, key: typeof keys[number]) => rows.filter((r) => r.group === group).map((r) => stats.get(r.team)![key]);
  const table = Object.fromEntries(GROUPS.map((g, i) => [g, { times: of(i, 'points').length, ...Object.fromEntries(keys.map((k) => [k, round(mean(of(i, k)))])) }]));
  // O mesmo clube nos dois grupos, um a um; erro padrão da diferença.
  const pairs = Object.fromEntries([1, 2].map((g) => [`${GROUPS[g]} - parada`, Object.fromEntries((['points', 'diff'] as const).map((k) => {
    const d = rows.filter((r) => r.group === g).map((r) => { const o = rows.find((x) => x.name === r.name && Math.floor(x.w / 3) === Math.floor(r.w / 3) && x.group === 0)!; return stats.get(r.team)![k] - stats.get(o.team)![k]; }), m = mean(d);
    return [k, { diferença: round(m), erro: round(Math.sqrt(d.reduce((n, x) => n + (x - m) ** 2, 0) / (d.length - 1) / d.length)) }];
  }))]));
  const talks = (await db.query('SELECT topic, reaction, count(*)::int n FROM squad.talk GROUP BY 1, 2 ORDER BY 1, 2')).rows;
  console.log(JSON.stringify({ seconds: Math.round((performance.now() - began) / 1000), jogos: rows.reduce((n, r) => n + stats.get(r.team)!.games, 0) / 2, table, pairs, talks }, null, 1));
} finally { await db.end(); for (const c of cleanups) await c(); }
