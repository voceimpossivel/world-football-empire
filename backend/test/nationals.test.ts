import assert from 'node:assert/strict';
import { test } from 'node:test';
import { smallUniverse } from '../src/app/universe/generate.ts';
import { foundUniverse } from '../src/app/world/found.ts';
import { callUp, createNationalTeams, friendlies, nextWindow, windowCalledOn } from '../src/app/world/nationals.ts';
import type { Candidate } from '../src/app/world/lineup.ts';
import { inTx } from '../src/platform/db.ts';
import { freshDb } from './support.ts';
import { fakeEngine, runTo } from './world-support.ts';
import { ClubCallUps, NationalTeam, NationalTeams, PlayerStats } from '../src/api/v1.ts';
import { playerStats } from '../src/app/reads.ts';
import { clubCallUps, nationalTeam, nationalTeams } from '../src/app/national-reads.ts';

test('datas FIFA: a lista sai sete dias antes, nas mesmas semanas em qualquer ano', () => {
  assert.deepEqual(windowCalledOn('2027-03-15'), { from: '2027-03-22', games: ['2027-03-26', '2027-03-30'] });
  assert.deepEqual(windowCalledOn('2027-09-13')!.games, ['2027-09-24', '2027-09-28', '2027-10-01', '2027-10-05']);
  assert.equal(windowCalledOn('2027-03-16'), null);
  for (const y of [2028, 2033, 2040]) {
    const days = Array.from({ length: 366 }, (_, i) => new Date(Date.UTC(y, 0, 1 + i)).toISOString().slice(0, 10)).flatMap((d) => windowCalledOn(d) ?? []);
    assert.equal(days.length, 4, String(y));
    assert.ok(days.every((w) => new Date(w.from).getUTCDay() === 1));
  }
});

test('amistosos: cada seleção joga uma vez por rodada, sem repetir rival enquanto der, e só uma descansa quando o número é ímpar', () => {
  for (const n of [0, 1, 2, 4, 6, 7, 8, 9, 14, 15, 43]) {
    const teams = Array.from({ length: n }, (_, i) => String(i)), rounds = friendlies(teams, 4), seen = new Set<string>();
    for (const r of rounds) { assert.equal(r.length, Math.floor(n / 2)); assert.equal(new Set(r.flat()).size, r.length * 2); }
    if (n >= 6) for (const g of rounds.flat()) { const k = [...g].sort().join(); assert.ok(!seen.has(k), `${n}: ${k}`); seen.add(k); }
  }
});

test('convocação: três goleiros e 26 ao todo, os melhores de cada setor', () => {
  const c = (i: number, position: string, v: number): Candidate => ({ playerId: String(i), position, secondary: [], heightCm: 180, foreign: false, condition: .5,
    skills: Object.fromEntries(['pace', 'acceleration', 'stamina', 'strength', 'passing', 'dribbling', 'finishing', 'tackling', 'positioning', 'goalkeeping', 'composure'].map((k) => [k, v])) as Candidate['skills'] });
  const pool = Array.from({ length: 80 }, (_, i) => c(i + 1, ['GK', 'CB', 'LB', 'CM', 'DM', 'RW', 'ST', 'AM'][i % 8]!, 20 + i)), squad = callUp(pool)!;
  assert.equal(squad.length, 26);
  assert.deepEqual(squad.filter((x) => x.position === 'GK').map((x) => x.playerId), ['73', '65', '57']);
  // Zagueiros todos melhores do que os laterais: ainda vão dois laterais de cada lado, e quatro zagueiros mais o que sobra do setor.
  const uneven = [...Array.from({ length: 12 }, (_, i) => c(i + 1, 'CB', 90 - i)), ...Array.from({ length: 48 }, (_, i) => c(i + 13, ['GK', 'RB', 'LB', 'CM', 'DM', 'RW', 'ST', 'AM'][i % 8]!, 40 + i % 5))], count = (p: string) => callUp(uneven)!.filter((x) => x.position === p).length;
  assert.deepEqual(['GK', 'RB', 'CB', 'LB'].map(count), [3, 2, 5, 2]);
  assert.ok(count('RW') >= 1 && count('ST') >= 2 && count('DM') >= 2);
  assert.equal(callUp(pool.filter((x) => x.position !== 'GK' || Number(x.playerId) < 10)), null);
});

test('no mundo: convoca, tira os convocados dos clubes, joga os amistosos e devolve todos', async (t) => {
  fakeEngine(t);
  const db = await freshDb(t), { universeId: u } = await foundUniverse(db, { ...smallUniverse, countries: 4, confederations: 1 }, 5);
  assert.equal(await inTx(db, (tx) => createNationalTeams(tx, u)), 4);
  await runTo(db, u, '2027-03-16');
  const called = (await db.query<{ team: string; player: string; same: boolean; p: string }>(
    `SELECT c.team_id team, c.player_id player, p.country_id = t.country_id same, c.period::text p FROM academy.call_up c JOIN clubs.team t ON t.id = c.team_id JOIN players.player p ON p.id = c.player_id`)).rows;
  assert.equal(called.length, 4 * 26);
  assert.ok(called.every((c) => c.same && c.p === '[2027-03-22,2027-03-31)'));
  // Na API, já convocados e ainda sem jogar: a lista, os jogos marcados e quem o clube vai perder.
  const me = (await db.query<{ id: string }>(`INSERT INTO identity.app_user (handle) VALUES ('torcida') RETURNING id`)).rows[0]!.id;
  const { teams } = NationalTeams.parse(await nationalTeams(db, me, u)), before = NationalTeam.parse(await nationalTeam(db, me, teams[0]!.teamId));
  assert.equal(teams.length, 4);
  assert.deepEqual([before.callUp!.from, before.callUp!.to, before.callUp!.players.length, before.callUp!.players[0]!.position], ['2027-03-22', '2027-03-30', 26, 'GK']);
  assert.deepEqual(before.nextWindow, { calledOn: '2027-05-31', from: '2027-06-07', to: '2027-06-15' });
  assert.deepEqual([nextWindow('2027-01-10', null).calledOn, nextWindow('2027-03-15', null).calledOn, nextWindow('2027-03-15', '2027-03-22').calledOn, nextWindow('2027-12-01', '2027-11-08').from.slice(0, 7)], ['2027-03-15', '2027-03-15', '2027-05-31', '2028-03']);
  assert.deepEqual(before.fixtures.map((f) => [f.day, f.status, f.score]), [['2027-03-30', null, null], ['2027-03-26', null, null]]);
  const first = before.callUp!.players[0]!, lost = ClubCallUps.parse(await clubCallUps(db, me, first.club!.id)).callUps;
  assert.ok(lost.some((c) => c.playerId === first.playerId && c.teamId === before.teamId && c.from === '2027-03-22'));
  await assert.rejects(nationalTeam(db, me, (await db.query<{ id: string }>('SELECT min(id) id FROM clubs.team WHERE club_id IS NOT NULL')).rows[0]!.id), /team_not_found/);
  await runTo(db, u, '2027-04-02');
  assert.ok(NationalTeam.parse(await nationalTeam(db, me, before.teamId)).fixtures.every((f) => f.status === 'completed' && f.score));
  assert.deepEqual((await clubCallUps(db, me, first.club!.id)).callUps, []);
  const games = (await db.query<{ day: string; status: string; goals: number | null; n: number }>(
    `SELECT f.world_day::text "day", m.status, m.home_score + m.away_score goals, (SELECT count(*)::int FROM matches.lineup l WHERE l.match_id = m.id) n
     FROM calendar.fixture f JOIN clubs.team t ON t.id = f.home_team_id AND t.country_id IS NOT NULL LEFT JOIN matches.match m ON m.fixture_id = f.id ORDER BY 1, f.id`)).rows;
  assert.deepEqual(games.map((g) => [g.day, g.status]), [['2027-03-26', 'completed'], ['2027-03-26', 'completed'], ['2027-03-30', 'completed'], ['2027-03-30', 'completed']]);
  assert.ok(games.every((g) => g.goals !== null && g.n >= 30));
  // Ninguém jogou pelo clube enquanto estava com a seleção, e só convocado jogou por ela.
  const { rows: [wrong] } = await db.query<{ club: number; outsider: number }>(
    `SELECT count(*) FILTER (WHERE t.club_id IS NOT NULL AND c.team_id IS NOT NULL)::int club, count(*) FILTER (WHERE t.country_id IS NOT NULL AND c.team_id IS DISTINCT FROM t.id)::int outsider
     FROM matches.lineup l JOIN matches.match m ON m.id = l.match_id JOIN calendar.fixture f ON f.id = m.fixture_id JOIN clubs.team t ON t.id = CASE l.side WHEN 0 THEN f.home_team_id ELSE f.away_team_id END
     LEFT JOIN academy.call_up c ON c.player_id = l.player_id AND c.period @> f.world_day`);
  assert.deepEqual(wrong, { club: 0, outsider: 0 });
  // As estatísticas de quem jogou pela seleção abrem, só com os jogos pelo clube.
  const { rows: [capped] } = await db.query<{ player: string; caps: number; all: number }>(
    `SELECT s.player_id player, count(*) FILTER (WHERE t.club_id IS NULL)::int caps, count(*)::int "all" FROM matches.player_stats s JOIN matches.match m ON m.id = s.match_id JOIN calendar.fixture f ON f.id = m.fixture_id
     JOIN clubs.team t ON t.id = CASE s.side WHEN 0 THEN f.home_team_id ELSE f.away_team_id END GROUP BY 1 ORDER BY caps DESC, "all" DESC, 1 LIMIT 1`);
  const shown = PlayerStats.parse(await playerStats(db, me, capped!.player));
  assert.ok(capped!.caps > 0);
  assert.equal(shown.seasons.reduce((n, x) => n + x.total.matches, 0), capped!.all - capped!.caps);
  // Os minutos pela seleção contam para o cansaço e a evolução, como os do clube.
  assert.ok((await db.query(`SELECT 1 FROM academy.match_minutes n JOIN matches.match m ON m.id = n.match_id JOIN calendar.fixture f ON f.id = m.fixture_id JOIN clubs.team t ON t.id = f.home_team_id WHERE t.country_id IS NOT NULL AND n.minutes > 0`)).rowCount! >= 88);
});

test('seleção com jogo e poucos atletas no país: completa a convocação com inventados, e o dia não para', async (t) => {
  fakeEngine(t);
  const db = await freshDb(t), { universeId: u } = await foundUniverse(db, { ...smallUniverse, countries: 4, confederations: 1 }, 5);
  assert.equal(await inTx(db, (tx) => createNationalTeams(tx, u)), 4);
  // Um país fica com cinco atletas só: menos do que a convocação pede.
  const short = (await db.query<{ country: string }>(`SELECT country_id country FROM clubs.team WHERE universe_id = $1 AND category = 'men_first' AND country_id IS NOT NULL ORDER BY id LIMIT 1`, [u])).rows[0]!.country;
  await inTx(db, async (tx) => {
    await tx.query('SET LOCAL session_replication_role = replica');
    await tx.query(`DELETE FROM players.player WHERE universe_id = $1 AND country_id = $2 AND id NOT IN (SELECT id FROM players.player WHERE universe_id = $1 AND country_id = $2 ORDER BY id LIMIT 5)`, [u, short]);
    await tx.query('SET LOCAL session_replication_role = origin');
  });
  // Tem jogo na data FIFA de março: sem jogo oficial, a seleção nem é convocada.
  await inTx(db, async (tx) => {
    const other = (await tx.query<{ id: string }>(`SELECT id::text id FROM clubs.team WHERE universe_id = $1 AND category = 'men_first' AND club_id IS NULL AND country_id <> $2 ORDER BY id LIMIT 1`, [u, short])).rows[0]!.id;
    const mine = (await tx.query<{ id: string }>(`SELECT id::text id FROM clubs.team WHERE universe_id = $1 AND category = 'men_first' AND club_id IS NULL AND country_id = $2 ORDER BY id LIMIT 1`, [u, short])).rows[0]!.id;
    await tx.query(`INSERT INTO calendar.fixture (universe_id, home_team_id, away_team_id, world_day) VALUES ($1, $2, $3, '2027-03-26')`, [u, mine, other]);
  });
  await runTo(db, u, '2027-03-16');
  const called = (await db.query<{ n: number }>(`SELECT count(*)::int n FROM academy.call_up c JOIN clubs.team t ON t.id = c.team_id WHERE t.country_id = $1`, [short])).rows[0]!.n;
  assert.equal(called, 26);
  assert.equal((await db.query<{ n: number }>(`SELECT count(*)::int n FROM academy.call_up`)).rows[0]!.n, 4 * 26);
  // Os inventados são maiores de 18 e não têm clube.
  const fake = (await db.query<{ n: number }>(`SELECT count(*)::int n FROM players.player p WHERE p.universe_id = $1 AND p.country_id = $2 AND p.outside AND p.birth_date > '2027-03-16'::date - interval '18 years'`, [u, short])).rows[0]!.n;
  assert.equal(fake, 0);
});

test('seleção com mais de 60 atletas e só dois goleiros: a convocação completa o goleiro que falta, e o dia não para', async (t) => {
  fakeEngine(t);
  const db = await freshDb(t), { universeId: u } = await foundUniverse(db, { ...smallUniverse, countries: 4, confederations: 1 }, 5);
  assert.equal(await inTx(db, (tx) => createNationalTeams(tx, u)), 4);
  const big = (await db.query<{ country: string }>(`SELECT country_id country FROM players.player WHERE universe_id = $1 GROUP BY country_id HAVING count(*) >= 61 ORDER BY country_id LIMIT 1`, [u])).rows[0];
  assert.ok(big, 'o mundo de teste precisa de um país com mais de 60 atletas');
  const country = big.country;
  // Só dois goleiros: os outros viram defensores, e o elenco continua acima de 60.
  await inTx(db, async (tx) => {
    await tx.query('SET LOCAL session_replication_role = replica');
    await tx.query(`UPDATE players.player SET position = 'CB' WHERE universe_id = $1 AND country_id = $2 AND position = 'GK' AND id NOT IN (SELECT id FROM players.player WHERE universe_id = $1 AND country_id = $2 AND position = 'GK' ORDER BY id LIMIT 2)`, [u, country]);
    await tx.query('SET LOCAL session_replication_role = origin');
  });
  const team = (await db.query<{ id: string; other: string }>(`SELECT (SELECT id::text FROM clubs.team WHERE universe_id = $1 AND category = 'men_first' AND club_id IS NULL AND country_id = $2 LIMIT 1) id, (SELECT id::text FROM clubs.team WHERE universe_id = $1 AND category = 'men_first' AND club_id IS NULL AND country_id <> $2 LIMIT 1) other`, [u, country])).rows[0]!;
  await inTx(db, (tx) => tx.query(`INSERT INTO calendar.fixture (universe_id, home_team_id, away_team_id, world_day) VALUES ($1, $2, $3, '2027-03-26')`, [u, team.id, team.other]));
  await runTo(db, u, '2027-03-16');
  const called = (await db.query<{ n: number; gk: number }>(`SELECT count(*)::int n, count(*) FILTER (WHERE p.position = 'GK')::int gk FROM academy.call_up c JOIN players.player p ON p.id = c.player_id JOIN clubs.team t ON t.id = c.team_id WHERE t.id = $1`, [team.id])).rows[0]!;
  assert.equal(called.n, 26);
  assert.equal(called.gk, 3);
});

test('seleção que completa a convocação reaproveita os inventados na janela seguinte', async (t) => {
  fakeEngine(t);
  const db = await freshDb(t), { universeId: u } = await foundUniverse(db, { ...smallUniverse, countries: 4, confederations: 1 }, 5);
  assert.equal(await inTx(db, (tx) => createNationalTeams(tx, u)), 4);
  const country = (await db.query<{ country: string }>(`SELECT country_id country FROM players.player WHERE universe_id = $1 GROUP BY country_id HAVING count(*) >= 61 ORDER BY country_id LIMIT 1`, [u])).rows[0]!.country;
  await inTx(db, async (tx) => {
    await tx.query('SET LOCAL session_replication_role = replica');
    await tx.query(`UPDATE players.player SET position = 'CB' WHERE universe_id = $1 AND country_id = $2 AND position = 'GK' AND id NOT IN (SELECT id FROM players.player WHERE universe_id = $1 AND country_id = $2 AND position = 'GK' ORDER BY id LIMIT 2)`, [u, country]);
    await tx.query('SET LOCAL session_replication_role = origin');
  });
  const team = (await db.query<{ id: string; other: string }>(`SELECT (SELECT id::text FROM clubs.team WHERE universe_id = $1 AND category = 'men_first' AND club_id IS NULL AND country_id = $2 LIMIT 1) id, (SELECT id::text FROM clubs.team WHERE universe_id = $1 AND category = 'men_first' AND club_id IS NULL AND country_id <> $2 LIMIT 1) other`, [u, country])).rows[0]!;
  const outside = async () => (await db.query<{ n: number }>(`SELECT count(*)::int n FROM players.player WHERE universe_id = $1 AND country_id = $2 AND outside`, [u, country])).rows[0]!.n;
  await inTx(db, (tx) => tx.query(`INSERT INTO calendar.fixture (universe_id, home_team_id, away_team_id, world_day) VALUES ($1, $2, $3, '2027-03-26'), ($1, $2, $3, '2027-06-10')`, [u, team.id, team.other]));
  await runTo(db, u, '2027-03-16');
  const first = await outside();
  assert.ok(first > 0, 'a primeira convocação gera os goleiros que faltam');
  await runTo(db, u, '2027-06-01');
  assert.equal(await outside(), first, 'a segunda janela usa os mesmos inventados, sem gerar gente nova');
});
