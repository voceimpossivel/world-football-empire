import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PlayerStats, TeamStats } from '../src/api/v1.ts';
import { smallUniverse } from '../src/app/universe/generate.ts';
import { foundUniverse } from '../src/app/world/found.ts';
import { clubTotals, completeMatch, minutesPlayed, rate, type Performance } from '../src/modules/matches/contract.ts';
import { inTx } from '../src/platform/db.ts';
import { start } from './api-support.ts';
import { freshDb, seed } from './support.ts';
import { fakeEngine, runTo, today } from './world-support.ts';

test('nota: gol, assistência e jogo sem sofrer sobem; expulsão, gol contra e derrota descem', () => {
  const stats = { goals: 0, assists: 0, shots: 0, onTarget: 0, passes: 30, completed: 21, tackles: 6, tacklesWon: 2, interceptions: 6, fouls: 1, saves: 0, touches: 100, distance: 8000 };
  const plain: Performance = { position: 'CB', minutes: 90, ownGoals: 0, yellow: false, red: false, conceded: 1, result: 0, stats }, base = rate(plain)!;
  const with_ = (p: Partial<Performance>, s: Partial<Performance['stats']> = {}): number => rate({ ...plain, ...p, stats: { ...stats, ...s } })!;
  assert.ok(base > 6 && base < 7, String(base));
  const goal = { goals: 1, shots: 1, onTarget: 1 };
  assert.ok(with_({}, goal) > base + .8 && with_({}, { assists: 1 }) > base && with_({ conceded: 0 }) > base && with_({ result: 1 }) > with_({ result: -1 }));
  assert.ok(with_({ red: true }) < base - 1 && with_({ ownGoals: 1 }) < base && with_({ conceded: 4 }) < base && with_({ yellow: true }) < base);
  assert.ok(with_({ position: 'GK' }, { saves: 6 }) > with_({ position: 'GK' }, { saves: 1 }));
  assert.equal(with_({}, { goals: 9, shots: 9, onTarget: 9 }), 10);
  assert.equal(with_({ red: true, ownGoals: 5, conceded: 9 }), 0);
  assert.equal(rate({ ...plain, minutes: 9 }), null);
});

test('motor real: o que fica gravado por atleta bate com o placar, e a migração refaz o mesmo pela súmula', async (t) => {
  const db = await freshDb(t), s = await seed(db, 'men_first', { half: 2700, l: 105, w: 68 });
  const quiet = (sql: string) => inTx(db, async (tx) => { await tx.query('SET LOCAL session_replication_role = replica'); await tx.query(sql); });
  await quiet('UPDATE matches.lineup SET strength = .6, passing = .6, dribbling = .6, finishing = .9, tackling = .6, positioning = .6, goalkeeping = .3, composure = .6, height_m = 1.8');
  await completeMatch(db, s.match);
  const { rows: [m] } = await db.query<{ goals: number; assists: number; home: number; away: number; n: number; rated: number; passes: number }>(
    `SELECT sum(s.goals + s.own_goals)::int goals, sum(s.assists)::int assists, min(m.home_score) home, min(m.away_score) away, count(*)::int n, count(s.rating)::int rated, min(s.passes)::int passes FROM matches.player_stats s JOIN matches.match m ON m.id = s.match_id`);
  assert.ok(m!.home + m!.away > 0 && m!.goals === m!.home + m!.away, JSON.stringify(m));
  assert.ok(m!.n >= 22 && m!.rated >= 22 && m!.passes !== null);
  await assert.rejects(db.query('UPDATE matches.player_stats SET goals = 9'));

  // Como se a partida fosse de antes da tabela.
  const facts = async () => (await db.query('SELECT player_id, side, starter, minutes, goals, own_goals, assists, yellow, red FROM matches.player_stats ORDER BY 1')).rows, now = await facts();
  await inTx(db, async (tx) => {
    for (const p of (await minutesPlayed(tx, [s.match])).get(s.match)!)
      await tx.query(`INSERT INTO academy.match_minutes (match_id, player_id, universe_id, world_day, counts_on, minutes) VALUES ($1,$2,$3,'2027-01-10','2027-01-10',$4)`, [s.match, p.playerId, s.universe, p.minutes]);
  });
  await quiet('DELETE FROM matches.player_stats');
  const sql = readFileSync(new URL('../migrations/0092_player_stats.sql', import.meta.url), 'utf8');
  await db.query(sql.slice(sql.indexOf('WITH note'), sql.indexOf('CREATE TRIGGER')));
  assert.deepEqual(await facts(), now);
  assert.equal((await db.query('SELECT 1 FROM matches.player_stats WHERE num_nonnulls(rating, passes, conceded) > 0')).rowCount, 0, 'o que não foi medido fica nulo');
});

test('no mundo: temporada do atleta e tabela da equipe contam os mesmos jogos', async (t) => {
  fakeEngine(t);
  const x = await start(t), { db } = x, { universeId: u } = await foundUniverse(db, { ...smallUniverse, countries: 1, confederations: 1 }, 9);
  await runTo(db, u, '2027-06-10');
  const token = await x.login('curioso'), day = await today(db, u);
  const team = (await db.query<{ id: string }>(`SELECT id FROM clubs.team WHERE universe_id = $1 AND category = 'men_first' ORDER BY id LIMIT 1`, [u])).rows[0]!.id;
  const table = TeamStats.parse((await x.call('GET', `/v1/teams/${team}/stats`, { token })).body);
  assert.deepEqual([table.currentDay, table.year], [day, 2027]);
  const top = [...table.players].sort((a, b) => b.minutes - a.minutes)[0]!, idle = table.players.find((p) => !p.matches);
  assert.ok(top.matches > 1 && top.starts > 0, JSON.stringify(top));
  if (idle) assert.deepEqual([idle.minutes, idle.goals, idle.passes, idle.rating], [0, 0, null, null]);
  const one = PlayerStats.parse((await x.call('GET', `/v1/players/${top.playerId}/stats`, { token })).body), season = one.seasons[0]!;
  assert.equal(season.year, 2027);
  for (const k of ['matches', 'minutes', 'goals', 'yellows'] as const) assert.equal(season.lines.reduce((n, l) => n + l[k], 0), season.total[k]);
  assert.equal(season.lines.filter((l) => l.team.teamId === team).reduce((n, l) => n + l.minutes, 0), top.minutes);
  assert.ok(one.matches.length === Math.min(10, season.total.matches) && one.matches.every((m, i) => m.opponent.teamId !== m.team.teamId && (!i || m.day <= one.matches[i - 1]!.day)));
  // O resumo que a lista do mercado mostra é o total do ano; quem não jogou não aparece nele.
  const sums = await clubTotals(db, [top.playerId, ...(idle ? [idle.playerId] : [])], '2027-01-01', day), { matches, goals, assists } = season.total;
  assert.deepEqual(sums.get(top.playerId), { matches, goals, assists });
  const kept = (await db.query<{ m: number }>('SELECT sum(minutes)::int m FROM academy.match_minutes WHERE player_id = $1', [top.playerId])).rows[0]!.m;
  assert.equal(season.total.minutes, kept, 'os minutos são os mesmos que cansam e fazem evoluir');
});
