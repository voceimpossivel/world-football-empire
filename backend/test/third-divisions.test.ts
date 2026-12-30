import assert from 'node:assert/strict';
import { test } from 'node:test';
import { foundUniverse } from '../src/app/world/found.ts';
import { windowOf } from '../src/app/world/divisions.ts';
import { openEuropeanSeasons } from '../src/app/world/europe-season.ts';
import { entrants } from '../src/app/universe/clubs/index.ts';
import { EUROPE, resultsOf } from '../src/app/universe/real-europe.ts';
import { recordResult, type GameResult } from '../src/modules/competitions/contract.ts';
import { inTx } from '../src/platform/db.ts';
import { freshDb } from './support.ts';

const DEEP = EUROPE.flatMap((e) => (e.lower ? [{ ...e, lower: e.lower }] : [])), DAY = 86_400_000;

test('divisões abaixo da segunda: placares só de clubes da divisão, sem jogo repetido', () => {
  assert.deepEqual(DEEP.map((e) => e.code), ['ENG']);
  for (const e of DEEP) for (const r of e.lower.leagues) {
    const ids = entrants(e.code, r.name, 2027).map((c) => c.id), c = resultsOf(e.code).competitions.find((x) => x.competition === r.name && x.season === 2027)!, met = new Set<string>();
    assert.equal(ids.length, r.pools['clubes'], r.name);
    assert.ok(c.results.length, r.name);
    for (const [h, a, x, y] of c.results) {
      assert.ok(h !== a && ids.includes(h) && ids.includes(a) && x >= 0 && x < 12 && y >= 0 && y < 12 && !met.has(`${h}/${a}`), `${r.name}: ${h} x ${a}`);
      met.add(`${h}/${a}`);
    }
  }
});

test('datas dessas divisões: três dias entre jogos, e tudo antes de a temporada virar', () => {
  for (const e of DEEP) for (const r of e.lower.leagues) for (const year of ['2027', '2028', '2033']) {
    const w = windowOf(r, year), days = [...new Set(Object.values(w.stages!).flat())].sort();
    for (const [i, d] of days.entries()) if (i) assert.ok(Date.parse(d) - Date.parse(days[i - 1]!) >= 3 * DAY, `${r.name} ${year}: ${d}`);
    assert.ok(w.to < `${year}-06-21`, `${r.name} ${year}: ${w.to}`);
  }
});

test('Inglaterra com quatro divisões: começa no meio da temporada e, por três anos, troca clubes entre todas elas', async (t) => {
  const db = await freshDb(t), u = await foundUniverse(db, 'real', 7, { name: 'Mundo', leagues: ['ENG'] }), eng = DEEP.find((e) => e.code === 'ENG')!;
  const names = eng.titles, members = async (name: string, season: number): Promise<string[]> => (await db.query<{ id: string }>(
    `SELECT n.team_id::text id FROM competitions.entry n JOIN competitions.edition e ON e.id = n.edition_id JOIN competitions.competition c ON c.id = e.competition_id WHERE c.name = $1 AND e.season = $2 ORDER BY n.seed`, [name, String(season)])).rows.map((r) => r.id);
  const outcome = async (name: string, season: number, what: string): Promise<string[]> => (await db.query<{ t: string }>(
    `SELECT s.team_id::text t FROM competitions.final_standing s JOIN competitions.edition e ON e.id = s.edition_id JOIN competitions.competition c ON c.id = e.competition_id WHERE c.name = $1 AND e.season = $2 AND s.outcome = $3`, [name, String(season), what])).rows.map((r) => r.t);
  assert.deepEqual((await Promise.all(names.map((n) => members(n, 2027)))).map((m) => m.length), [20, 24, 24, 24]);
  // Quanto falta jogar de cada divisão no primeiro dia: o campeonato inteiro menos o que já aconteceu de verdade.
  for (const r of eng.lower.leagues) {
    const played = resultsOf('ENG').competitions.find((x) => x.competition === r.name)!.results.length;
    assert.equal((await db.query(`SELECT 1 FROM calendar.fixture f JOIN competitions.edition e ON e.id = f.edition_id JOIN competitions.competition c ON c.id = e.competition_id WHERE c.name = $1`, [r.name])).rowCount, 24 * 23 - played, r.name);
  }
  for (const season of [2027, 2028, 2029]) {
    await inTx(db, async (tx) => {
      const queue = (await tx.query<Omit<GameResult, 'homeScore' | 'awayScore'>>(
        `SELECT f.edition_id "editionId", f.round, f.slot, f.attempt, f.home_team_id "homeTeamId", f.away_team_id "awayTeamId" FROM calendar.fixture f JOIN competitions.edition e ON e.id = f.edition_id
         JOIN competitions.competition c ON c.id = e.competition_id JOIN world.country k ON k.id = c.country_id WHERE k.code = 'ENG' AND e.season = $1 ORDER BY f.world_day, f.id`, [String(season)])).rows;
      for (const [i, g] of queue.entries()) for (const o of await recordResult(tx, { ...g, homeScore: (i + season) * 7919 % 4, awayScore: ((i + season) * 7919 >> 3) % 3 }))
        queue.push(...o.games.map((x) => ({ editionId: o.editionId, round: x.round, slot: x.slot, attempt: x.attempt, homeTeamId: x.homeTeamId, awayTeamId: x.awayTeamId })));
    });
    const was = await Promise.all(names.map((n) => members(n, season)));
    assert.ok(await inTx(db, (tx) => openEuropeanSeasons(tx, { id: u.universeId, seed: '7', day: `${season}-06-21` })) >= 4);
    const now = await Promise.all(names.map((n) => members(n, season + 1)));
    assert.deepEqual(now.flat().sort(), was.flat().sort(), 'os mesmos clubes');
    for (const [i, moved] of [3, 3, 4].entries()) {
      const down = await outcome(names[i]!, season, 'relegated'), up = await outcome(names[i + 1]!, season, 'promoted');
      assert.deepEqual([down.length, up.length], [moved, moved], `${names[i]} ${season}`);
      assert.ok(down.every((x) => now[i + 1]!.includes(x)) && up.every((x) => now[i]!.includes(x)), `${names[i]} ${season}`);
    }
    assert.deepEqual(await outcome(names[3]!, season, 'relegated'), []);
  }
});
