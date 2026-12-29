import test from 'node:test';
import assert from 'node:assert/strict';
import { foundUniverse } from '../src/app/world/found.ts';
import { regulations } from '../src/modules/competitions/contract.ts';
import { windowOf } from '../src/app/world/divisions.ts';
import { freshDb } from './support.ts';
import { fakeEngine, runTo } from './world-support.ts';

test('datas das divisões: no ano, em ordem, fora das datas FIFA na Série A, e no mesmo dia da semana em outro ano', () => {
  const divisions = [regulations.SERIE_A, regulations.SERIE_B, regulations.SERIE_C, regulations.SERIE_C_28, regulations.SERIE_D];
  for (const r of divisions) for (const y of [2027, 2028, 2033, 2040]) {
    const w = windowOf(r, String(y)), days = Object.values(w.stages!).flat();
    assert.ok(days.every((d) => d.startsWith(`${y}-`)), `${r.name} ${y}`);
    assert.deepEqual(Object.keys(w.stages!), r.stages.map((s) => s.key));
    const first = windowOf(r, '2027');
    assert.deepEqual(days.map((d) => new Date(d).getUTCDay()), Object.values(first.stages!).flat().map((d) => new Date(d).getUTCDay()));
    for (const list of Object.values(w.stages!)) for (const [i, d] of list.entries()) if (i) assert.ok(Date.parse(d) - Date.parse(list[i - 1]!) >= 3 * 86_400_000, `${r.name}: ${d}`);
  }
  const fifa = [['2027-03-22', '2027-03-30'], ['2027-06-07', '2027-06-15'], ['2027-09-20', '2027-10-05'], ['2027-11-08', '2027-11-16']] as const;
  for (const d of windowOf(regulations.SERIE_A, '2027').stages!['liga']!) assert.ok(!fifa.some(([a, b]) => d >= a && d <= b), d);
});

test('as quatro divisões do Brasil: um ano jogado, acesso e queda, e o ano seguinte com a Série C em 28 clubes', async (t) => {
  fakeEngine(t);
  const db = await freshDb(t), u = await foundUniverse(db, 'real', 7, { name: 'Brasil' });
  await runTo(db, u.universeId, '2028-01-05');
  const { rows: ends } = await db.query<{ tier: number; state: string; teams: number; up: number; down: number }>(
    `SELECT c.tier, e.state, count(s.*)::int teams, count(*) FILTER (WHERE s.outcome = 'promoted')::int up, count(*) FILTER (WHERE s.outcome = 'relegated')::int down
     FROM competitions.edition e JOIN competitions.competition c ON c.id = e.competition_id LEFT JOIN competitions.final_standing s ON s.edition_id = e.id
     WHERE c.category = 'men_first' AND c.tier IS NOT NULL AND e.season = '2027' GROUP BY 1, 2 ORDER BY 1`);
  assert.deepEqual(ends, [[1, 20, 0, 4], [2, 20, 4, 4], [3, 24, 4, 2], [4, 96, 6, 0]].map(([tier, teams, up, down]) => ({ tier, state: 'finished', teams, up, down })));
  const { rows: next } = await db.query<{ tier: number; name: string; n: number }>(
    `SELECT c.tier, r.version || '/' || e.entrants name, count(*)::int n FROM competitions.edition e JOIN competitions.competition c ON c.id = e.competition_id JOIN competitions.regulation r ON r.id = e.regulation_id
     JOIN competitions.entry x ON x.edition_id = e.id WHERE c.tier IS NOT NULL AND e.season = '2028' GROUP BY 1, 2 ORDER BY 1`);
  assert.deepEqual(next.map((r) => [r.tier, r.name, r.n]), [[1, '2027/20', 20], [2, '2027/20', 20], [3, '2028/28', 28], [4, '2027/96', 96]]);
  // Quem subiu ou caiu está mesmo na divisão vizinha, e ninguém está em duas.
  const { rows: wrong } = await db.query(`SELECT 1 FROM competitions.final_standing s JOIN competitions.edition e ON e.id = s.edition_id JOIN competitions.competition c ON c.id = e.competition_id
     LEFT JOIN (competitions.entry x JOIN competitions.edition f ON f.id = x.edition_id AND f.season = '2028' JOIN competitions.competition d ON d.id = f.competition_id AND d.tier IS NOT NULL AND d.category = 'men_first') ON x.team_id = s.team_id
     WHERE c.category = 'men_first' AND d.tier IS DISTINCT FROM c.tier + CASE s.outcome WHEN 'promoted' THEN -1 WHEN 'relegated' THEN 1 ELSE 0 END`);
  assert.equal(wrong.length, 0);
});
