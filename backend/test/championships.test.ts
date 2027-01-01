import test from 'node:test';
import assert from 'node:assert/strict';
import { smallUniverse } from '../src/app/universe/generate.ts';
import { foundUniverse } from '../src/app/world/found.ts';
import { AUTHOR } from '../src/app/world/press.ts';
import { inTx } from '../src/platform/db.ts';
import { roundsBefore } from '../src/modules/competitions/contract.ts';
import { start } from './api-support.ts';
import { freshDb } from './support.ts';
import { fakeEngine, runTo } from './world-support.ts';

test('campeonatos do universo, rodada da vez e artilharia conferem com as súmulas', async (t) => {
  fakeEngine(t, { cards: true });
  process.env['WFE_FAKE_SCORERS'] = '1';
  t.after(() => { delete process.env['WFE_FAKE_SCORERS']; });
  const { db, s, call, login } = await start(t);
  const { universeId: u } = await foundUniverse(db, { ...smallUniverse, countries: 1, confederations: 1 }, 11);
  const token = await login('coach0'), stranger = await login('visitante');
  const get = async (path: string, who = token) => call('GET', path, { token: who });
  const club = (await db.query<{ c: string }>('SELECT min(id) c FROM clubs.club WHERE universe_id = $1', [u])).rows[0]!.c;
  await db.query(`INSERT INTO permissions.club_role (user_id, club_id, role) VALUES ($1,$2,'coach')`, [s.users[0], club]);

  const list = async () => { const r = await get(`/v1/universes/${u}/competitions`); assert.equal(r.status, 200, JSON.stringify(r.body)); return r.body['competitions'] as any[]; };
  const before = await list();
  const expected = (await db.query<{ n: number }>('SELECT count(DISTINCT c.id)::int n FROM competitions.competition c JOIN competitions.edition e ON e.competition_id = c.id WHERE c.universe_id = $1', [u])).rows[0]!.n;
  assert.equal(before.length, expected);
  assert.ok(before.every((c) => c.lastChampion === null), 'ninguém foi campeão ainda');
  const league = before.find((c) => c.format === 'league' && c.category === 'men_first'), e = league.edition.id as string;
  const rounds = async (q = '') => { const r = await get(`/v1/editions/${e}/fixtures${q}`); assert.equal(r.status, 200, JSON.stringify(r.body)); return r.body as any; };

  const first = await rounds();
  assert.equal(first.round, first.rounds[0].round, 'antes do começo, a primeira');
  assert.equal(first.roundsBefore, 0);
  assert.ok(first.fixtures.length > 0 && first.fixtures.every((f: any) => f.match === null));
  const empty = await get(`/v1/editions/${e}/leaders`);
  assert.deepEqual(empty.body, { matches: 0, goals: 0, goalsWithoutAuthor: 0, scorers: [], cards: [], cleanSheets: [] });

  // No meio da temporada: a rodada da vez é a do primeiro jogo de hoje em diante.
  const third = first.rounds[2];
  await runTo(db, u, third.from);
  const now = await rounds();
  assert.equal(now.round, third.round);
  const past = await rounds(`?round=${first.round}`);
  assert.equal(past.round, first.round);
  assert.ok(past.fixtures.every((f: any) => f.match.status === 'completed' && Number.isInteger(f.match.score.home)));
  assert.deepEqual((await rounds('?round=9999')).fixtures, []);
  for (const bad of ['0', '-1', 'x', '1.5']) assert.equal((await get(`/v1/editions/${e}/fixtures?round=${bad}`)).status, 400, bad);

  // A artilharia, refeita aqui gol a gol.
  await runTo(db, u, first.rounds.at(-1).to.slice(0, 5) + '12-28');
  const goals = (await db.query<{ m: string; side: number; detail: string }>(
    `SELECT v.match_id m, v.side, v.detail FROM matches.match_event v JOIN matches.match m ON m.id = v.match_id JOIN calendar.fixture f ON f.id = m.fixture_id WHERE f.edition_id = $1 AND v.type = 'goal' AND m.status = 'completed'`, [e])).rows;
  const line = new Map((await db.query<{ k: string; p: string }>(`SELECT match_id || '/' || side || '/' || roster_index k, player_id::text p FROM matches.lineup`)).rows.map((r) => [r.k, r.p]));
  const tally = new Map<string, number>();
  for (const g of goals) {
    const n = new RegExp(AUTHOR).exec(g.detail)?.[1], own = /(^| )own=1( |$)/.test(g.detail), p = n === undefined || own ? undefined : line.get(`${g.m}/${g.side}/${n}`);
    if (p) tally.set(p, (tally.get(p) ?? 0) + 1);
  }
  assert.ok(tally.size > 0, 'nenhum gol com autor para conferir');
  const lead = (await get(`/v1/editions/${e}/leaders`)).body as any;
  assert.ok(lead.scorers.length <= 20);
  for (const r of lead.scorers) assert.equal(r.goals, tally.get(r.playerId), r.name);
  assert.deepEqual(lead.scorers.map((r: any) => r.goals), [...tally.values()].sort((a, b) => b - a).slice(0, 20));

  const played = (await db.query<{ home: string; away: string; h: number; a: number }>(
    `SELECT f.home_team_id::text home, f.away_team_id::text away, m.home_score h, m.away_score a FROM matches.match m JOIN calendar.fixture f ON f.id = m.fixture_id WHERE f.edition_id = $1 AND m.status = 'completed'`, [e])).rows;
  assert.equal(lead.matches, played.length);
  assert.equal(lead.goals, played.reduce((n, g) => n + g.h + g.a, 0));
  for (const c of lead.cleanSheets) {
    const mine = played.filter((g) => [g.home, g.away].includes(c.team.teamId));
    assert.deepEqual([c.matches, c.cleanSheets], [mine.length, mine.filter((g) => (g.home === c.team.teamId ? g.a : g.h) === 0).length], c.team.name);
  }
  const booked = new Map((await db.query<{ p: string; y: number; r: number }>('SELECT player_id::text p, sum(yellow::int)::int y, sum(red::int)::int r FROM discipline.booking WHERE edition_id = $1 GROUP BY 1', [e])).rows.map((r) => [r.p, [r.y, r.r]]));
  assert.ok(lead.cards.length > 0, 'nenhum cartão para conferir');
  for (const c of lead.cards) assert.deepEqual([c.yellows, c.reds], booked.get(c.playerId), c.name);

  const done = (await list()).find((c) => c.id === league.id);
  const champion = (await db.query<{ t: string }>('SELECT champion_team_id::text t FROM competitions.edition WHERE id = $1', [e])).rows[0]!.t;
  assert.equal(done.lastChampion.team.teamId, champion);

  // Universo particular: quem não participa não vê nem que ele existe.
  await db.query(`UPDATE world.universe SET kind = 'custom' WHERE id = $1`, [u]);
  for (const path of [`/v1/universes/${u}/competitions`, `/v1/editions/${e}/fixtures`, `/v1/editions/${e}/leaders`]) {
    assert.equal((await get(path, stranger)).status, 404, path);
    assert.equal((await call('GET', path)).status, 401, path);
  }
  assert.equal((await get('/v1/editions/999999999/leaders')).status, 404);
});

test('campeonato pego no meio: rodadas já passadas mais as que faltam dão a temporada inteira', async (t) => {
  const db = await freshDb(t), u = await foundUniverse(db, 'real', 7, { name: 'Rodadas' });
  const { rows } = await db.query<{ id: string; name: string; left: number }>(
    `SELECT e.id, c.name, (SELECT max(round)::int FROM calendar.fixture f WHERE f.edition_id = e.id) "left" FROM competitions.edition e JOIN competitions.competition c ON c.id = e.competition_id
     JOIN competitions.regulation r ON r.id = e.regulation_id WHERE c.universe_id = $1 AND r.name = ANY('{Premier League,Bundesliga,Brasileirão Série A}') ORDER BY r.name`, [u.universeId]);
  const total = async (x: { id: string; left: number }) => [await inTx(db, (tx) => roundsBefore(tx, x.id)), x.left] as const;
  const seen = new Map<string, readonly [number, number]>();
  for (const x of rows) seen.set(x.name, await total(x));
  const pl = seen.get('Premier League')!;
  assert.ok(pl[0] >= 15 && pl[0] + pl[1] === 38, JSON.stringify([...seen]));
});

test('premiação individual só sai com a edição encerrada, e bate com as súmulas', async (t) => {
  fakeEngine(t);
  process.env['WFE_FAKE_SCORERS'] = '1';
  t.after(() => { delete process.env['WFE_FAKE_SCORERS']; });
  const { db, call, login } = await start(t);
  const { universeId: u } = await foundUniverse(db, { ...smallUniverse, countries: 1, confederations: 1 }, 11);
  const token = await login('coach0');
  const e = (await db.query<{ id: string }>(`SELECT e.id FROM competitions.edition e JOIN competitions.competition c ON c.id = e.competition_id WHERE c.universe_id = $1 AND c.tier = 1 AND c.category = 'men_first' ORDER BY e.id LIMIT 1`, [u])).rows[0]!.id;
  const awards = async () => { const r = await call('GET', `/v1/editions/${e}/awards`, { token }); assert.equal(r.status, 200, JSON.stringify(r.body)); return r.body as any; };
  assert.deepEqual(await awards(), { finished: false, awards: [] });
  await runTo(db, u, '2027-12-31');
  const d = await awards();
  assert.equal(d.finished, true);
  const scorer = d.awards.find((a: any) => a.kind === 'scorer'), top = (await db.query<{ n: number }>(
    `SELECT max(g)::int n FROM (SELECT sum(s.goals) g FROM matches.player_stats s JOIN matches.match m ON m.id = s.match_id JOIN calendar.fixture f ON f.id = m.fixture_id WHERE f.edition_id = $1 GROUP BY s.player_id) x`, [e])).rows[0]!.n;
  assert.equal(scorer.value, top);
  for (const a of d.awards) assert.ok(a.name && a.team.name && a.matches > 0, JSON.stringify(a));
});
