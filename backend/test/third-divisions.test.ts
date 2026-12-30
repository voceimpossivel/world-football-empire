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
  assert.deepEqual(DEEP.map((e) => e.code).sort(), ['ENG', 'ESP', 'FRA', 'GER', 'ITA', 'POR']);
  for (const e of DEEP) for (const r of e.lower.leagues) {
    const ids = entrants(e.code, r.name, 2027).map((c) => c.id), c = resultsOf(e.code).competitions.find((x) => x.competition === r.name && x.season === 2027)!, met = new Set<string>();
    assert.equal(ids.length, Object.values(r.pools).reduce((a, b) => a + b, 0), r.name);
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

/** Países com repescagem entre a segunda e a terceira. */
const DECIDER = DEEP.filter((e) => e.lower.playoff).map((e) => e.code);
/** Clubes de cada divisão e quantos trocam de lugar direto entre uma e a seguinte. */
for (const { code, sizes, direct } of [{ code: 'ENG', sizes: [20, 24, 24, 24], direct: [3, 3, 4] }, { code: 'GER', sizes: [18, 18, 20], direct: [2, 2] }, { code: 'FRA', sizes: [18, 18, 18], direct: [2, 2] },
  { code: 'ESP', sizes: [20, 22, 40], direct: [3, 4] }, { code: 'ITA', sizes: [20, 20, 60], direct: [3, 4] }, { code: 'POR', sizes: [18, 18, 20], direct: [2, 2] }])
test(`${code} com ${sizes.length} divisões: começa no meio da temporada e, ano após ano, troca clubes entre todas elas`, async (t) => {
  const db = await freshDb(t), u = await foundUniverse(db, 'real', 7, { name: 'Mundo', leagues: [code] }), eng = DEEP.find((e) => e.code === code)!;
  const names = eng.titles, members = async (name: string, season: number): Promise<string[]> => (await db.query<{ id: string }>(
    `SELECT n.team_id::text id FROM competitions.entry n JOIN competitions.edition e ON e.id = n.edition_id JOIN competitions.competition c ON c.id = e.competition_id WHERE c.name = $1 AND e.season = $2 ORDER BY n.seed`, [name, String(season)])).rows.map((r) => r.id);
  const outcome = async (name: string, season: number, what: string): Promise<string[]> => (await db.query<{ t: string }>(
    `SELECT s.team_id::text t FROM competitions.final_standing s JOIN competitions.edition e ON e.id = s.edition_id JOIN competitions.competition c ON c.id = e.competition_id WHERE c.name = $1 AND e.season = $2 AND s.outcome = $3`, [name, String(season), what])).rows.map((r) => r.t);
  assert.deepEqual((await Promise.all(names.map((n) => members(n, 2027)))).map((m) => m.length), sizes);
  // Quanto falta jogar de cada divisão no primeiro dia: o campeonato inteiro menos o que já aconteceu de verdade.
  for (const [i, r] of eng.lower.leagues.entries()) {
    const groups = (r.stages[0] as { groups: number }).groups, size = sizes[i + 2]! / groups;
    const played = resultsOf(code).competitions.find((x) => x.competition === r.name)!.results.length;
    assert.equal((await db.query(`SELECT 1 FROM calendar.fixture f JOIN competitions.edition e ON e.id = f.edition_id JOIN competitions.competition c ON c.id = e.competition_id WHERE c.name = $1`, [names[i + 2]])).rowCount, groups * size * (size - 1) - played, r.name);
  }
  let byDecider = 0;
  for (const season of DECIDER.includes(code) || code === 'ENG' ? [2027, 2028, 2029] : [2027, 2028]) {
    await inTx(db, async (tx) => {
      const queue = (await tx.query<Omit<GameResult, 'homeScore' | 'awayScore'>>(
        `SELECT f.edition_id "editionId", f.round, f.slot, f.attempt, f.home_team_id "homeTeamId", f.away_team_id "awayTeamId" FROM calendar.fixture f JOIN competitions.edition e ON e.id = f.edition_id
         JOIN competitions.competition c ON c.id = e.competition_id JOIN world.country k ON k.id = c.country_id WHERE k.code = $2 AND e.season = $1 ORDER BY f.world_day, f.id`, [String(season), code])).rows;
      for (const [i, g] of queue.entries()) for (const o of await recordResult(tx, { ...g, homeScore: (i + season) * 7919 % 4, awayScore: ((i + season) * 7919 >> 3) % 3 }))
        queue.push(...o.games.map((x) => ({ editionId: o.editionId, round: x.round, slot: x.slot, attempt: x.attempt, homeTeamId: x.homeTeamId, awayTeamId: x.awayTeamId })));
    });
    const was = await Promise.all(names.map((n) => members(n, season)));
    assert.ok(await inTx(db, (tx) => openEuropeanSeasons(tx, { id: u.universeId, seed: '7', day: `${season}-06-21` })) >= sizes.length);
    const now = await Promise.all(names.map((n) => members(n, season + 1)));
    assert.deepEqual(now.flat().sort(), was.flat().sort(), 'os mesmos clubes');
    for (const [i, moved] of direct.entries()) {
      const down = await outcome(names[i]!, season, 'relegated'), up = await outcome(names[i + 1]!, season, 'promoted');
      assert.deepEqual([down.length, up.length], [moved, moved], `${names[i]} ${season}`);
      const swapped = now[i]!.filter((x) => was[i + 1]!.includes(x)).length;
      assert.ok(swapped === moved || (DECIDER.includes(code) && swapped === moved + 1), `${names[i]} ${season}: ${swapped}`);
      byDecider += swapped - moved;
      assert.ok(down.every((x) => now[i + 1]!.includes(x)) && up.every((x) => now[i]!.includes(x)), `${names[i]} ${season}`);
    }
    assert.deepEqual(await outcome(names.at(-1)!, season, 'relegated'), []);
  }
  if (DECIDER.includes(code)) assert.ok(byDecider > 0, 'nenhum acesso pela repescagem');
});
