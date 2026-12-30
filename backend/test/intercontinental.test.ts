import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openEuropeanSeasons } from '../src/app/world/europe-season.ts';
import { foundUniverse } from '../src/app/world/found.ts';
import { onMatchCompleted } from '../src/modules/calendar/contract.ts';
import { regulations } from '../src/modules/competitions/contract.ts';
import { progress, type StageResult } from '../src/modules/competitions/tournament.ts';
import type { StoredEvent } from '../src/platform/events.ts';
import { inTx } from '../src/platform/db.ts';
import { freshDb } from './support.ts';

const { intercontinentalOf } = regulations, NAME = intercontinentalOf('2027').name;

test('Copa Intercontinental: seis campeões, cinco jogos, e Ásia e África se revezam em casa', () => {
  const pools = ['uefa', 'conmebol', 'concacaf', 'ofc', 'afc', 'caf'], enter = pools.map((pool, i) => ({ teamId: pool, pool, seed: i + 1, country: pool, region: null }));
  for (const [season, start, wait] of [['2026', 'afc', 'caf'], ['2027', 'caf', 'afc'], ['2028', 'afc', 'caf']] as const) {
    const reg = intercontinentalOf(season);
    let p = progress(reg, enter, 3n, []);
    for (let n = 0; !p.finished && n < 6; n++) p = progress(reg, enter, 3n, p.games.map((g): StageResult => ({ round: g.round, slot: g.slot, leg: g.leg, homeScore: 1, awayScore: 0 })));
    assert.deepEqual(p.stages.flatMap((s) => s.ties.map((t) => [s.key, t.homeTeamId, t.awayTeamId])), [
      ['pacifico_previa', start, 'ofc'], ['pacifico', wait, start], ['derbi', 'conmebol', 'concacaf'], ['challenger', 'conmebol', wait], ['final', 'uefa', 'conmebol'],
    ], season);
    assert.equal(p.finished, true);
  }
});

test('no mundo com todos os continentes: abre em junho sem o campeão da América do Sul, que entra em dezembro; sem um deles, não abre', async (t) => {
  const db = await freshDb(t), u = await foundUniverse(db, 'real', 7, { name: 'Fifa', leagues: ['CAF', 'AFC', 'CONCACAF'] });
  const all = async <T extends object>(sql: string, args: unknown[] = []): Promise<T[]> => (await db.query<T>(sql, args)).rows;
  // Pelo calendário, como numa partida de verdade: só assim a fase seguinte ganha data. Um jogo por vez, até não sobrar nenhum.
  const run = (names: string[]): Promise<void> => inTx(db, async (tx) => {
    for (let n = 1; ;) {
      const { rows } = await tx.query<{ id: string }>(
        `SELECT f.id FROM calendar.fixture f JOIN competitions.edition e ON e.id = f.edition_id JOIN competitions.competition c ON c.id = e.competition_id WHERE c.country_id IS NULL AND e.season = '2027' AND c.name = ANY($1)
           AND NOT EXISTS (SELECT 1 FROM competitions.result r WHERE (r.edition_id, r.round, r.slot, r.attempt) = (f.edition_id, f.round, f.slot, f.attempt)) ORDER BY f.world_day, f.id`, [names]);
      if (!rows.length) return;
      for (const { id } of rows) { n++; await onMatchCompleted(tx, { data: { fixtureId: id, score: [n * 7919 % 4, (n * 7919 >> 3) % 3] } } as unknown as StoredEvent); }
    }
  });
  const open = () => inTx(db, (tx) => openEuropeanSeasons(tx, { id: u.universeId, seed: '7', day: '2027-06-25' }));
  const games = () => all<{ stage: string; d: string; home: string; away: string }>(
    `SELECT f.stage, f.world_day::text d, h.name home, a.name away FROM calendar.fixture f JOIN competitions.edition e ON e.id = f.edition_id JOIN competitions.competition c ON c.id = e.competition_id
     JOIN clubs.team ht ON ht.id = f.home_team_id JOIN clubs.club h ON h.id = ht.club_id JOIN clubs.team at ON at.id = f.away_team_id JOIN clubs.club a ON a.id = at.club_id WHERE c.name = $1 ORDER BY f.world_day`, [NAME]);
  const champion = async (name: string): Promise<string> => (await all<{ n: string }>(
    `SELECT k.name n FROM competitions.edition e JOIN competitions.competition c ON c.id = e.competition_id JOIN clubs.team t ON t.id = e.champion_team_id JOIN clubs.club k ON k.id = t.club_id WHERE c.name = $1 AND e.season = '2027'`, [name]))[0]!.n;
  const [asia, africa, north, europe] = [regulations.AFC_CHAMPIONS.name, regulations.CAF_CHAMPIONS.name, regulations.CONCACAF_CHAMPIONS.name, regulations.UEFA[0]!.name];
  await run([asia, africa, north]);
  await open();
  assert.deepEqual(await games(), [], 'falta o campeão da Europa');
  await run([europe]);
  await open(); await open();
  const [a, f, n, e] = [await champion(asia), await champion(africa), await champion(north), await champion(europe)];
  assert.deepEqual(await games(), [{ stage: 'pacifico_previa', d: '2027-08-25', home: f, away: 'Auckland FC' }]);
  await run([NAME]);
  const second = (await games())[1]!;
  assert.deepEqual([second.stage, second.d, second.home], ['pacifico', '2027-09-18', a]);
  assert.ok([f, 'Auckland FC'].includes(second.away));
  assert.equal((await games()).length, 2, 'o dérbi espera a Libertadores');
  await run([regulations.LIBERTADORES.name]);
  const derby = (await games())[2]!;
  assert.deepEqual(derby, { stage: 'derbi', d: '2027-12-08', home: await champion(regulations.LIBERTADORES.name), away: n });
  await run([NAME]);
  const last = await games();
  assert.deepEqual(last.slice(3).map((g) => [g.stage, g.d]), [['challenger', '2027-12-11'], ['final', '2027-12-15']]);
  assert.equal(last[4]!.home, e);
  assert.ok([e, last[4]!.away].includes(await champion(NAME)));
});
