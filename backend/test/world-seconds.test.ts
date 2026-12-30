import assert from 'node:assert/strict';
import { test } from 'node:test';
import { foundUniverse } from '../src/app/world/found.ts';
import { openNextDivisions, windowOf } from '../src/app/world/divisions.ts';
import { recordResult, regulations, type GameResult } from '../src/modules/competitions/contract.ts';
import { inTx } from '../src/platform/db.ts';
import { freshDb } from './support.ts';

const LADDERS = regulations.WORLD_CALENDAR.flatMap((x) => (x.second ? [{ code: x.code, first: x.league, second: x.second.league, playoffs: (x.playoffs ?? []).map((p) => p.regulation) }] : [])).concat(
  regulations.SOUTH_AMERICA.flatMap((x) => (x.second ? [{ code: x.code, first: x.league, second: x.second.league, playoffs: [] }] : [])));

test('segundas divisões: datas em ordem, três dias entre jogos e o mata-mata depois das duas ligas', () => {
  assert.deepEqual(LADDERS.map((x) => x.code), ['MEX', 'NOR', 'SWE', 'KOR', 'IRL', 'FIN', 'ISL', 'EST', 'GEO', 'FRO', 'ARG', 'URU', 'CHI', 'COL', 'ECU', 'PER', 'PAR']);
  for (const l of LADDERS) for (const year of ['2027', '2028', '2033']) {
    const spans = [l.first, l.second, ...l.playoffs].map((r) => windowOf(r, year));
    for (const w of spans) {
      const days = [...new Set(Object.values(w.stages!).flat())];
      for (const [i, d] of days.entries()) if (i) assert.ok(Date.parse(d) - Date.parse(days[i - 1]!) >= 3 * 86_400_000, `${l.code} ${year}: ${d}`);
    }
    for (const x of spans.slice(2)) assert.ok(x.from > spans[0]!.to && x.from > spans[1]!.to && x.to < `${year}-12-31`, `${l.code} ${year}`);
  }
});

test('México, Irlanda, Finlândia, Estônia, Islândia, Geórgia, Ilhas Faroé, Noruega, Suécia, Coreia e sete países da América do Sul: um ano de resultados, quem sobe, quem cai e o mata-mata entre as divisões', async (t) => {
  const db = await freshDb(t), u = await foundUniverse(db, 'real', 7, { name: 'Segundas', leagues: ['MEX', 'IRL', 'FIN', 'EST', 'ISL', 'GEO', 'FRO'] }), codes = LADDERS.map((l) => l.code);
  const table = async (code: string, season: string) => (await db.query<{ tier: number; team: string; outcome: string | null }>(
    `SELECT c.tier, s.team_id team, s.outcome FROM competitions.final_standing s JOIN competitions.edition e ON e.id = s.edition_id JOIN competitions.competition c ON c.id = e.competition_id JOIN world.country k ON k.id = c.country_id
     WHERE k.code = $1 AND e.season = $2 AND c.tier IS NOT NULL ORDER BY c.tier, s.position`, [code, season])).rows;
  const entries = async (code: string, season: string) => (await db.query<{ tier: number; team: string }>(
    `SELECT c.tier, n.team_id team FROM competitions.entry n JOIN competitions.edition e ON e.id = n.edition_id JOIN competitions.competition c ON c.id = e.competition_id JOIN world.country k ON k.id = c.country_id
     WHERE k.code = $1 AND e.season = $2 AND c.tier IS NOT NULL ORDER BY c.tier, n.seed`, [code, season])).rows;
  let swaps = 0, holds = 0;
  for (const season of ['2027', '2028', '2029']) {
    await inTx(db, async (tx) => {
      const queue = (await tx.query<Omit<GameResult, 'homeScore' | 'awayScore'>>(
        `SELECT f.edition_id "editionId", f.round, f.slot, f.attempt, f.home_team_id "homeTeamId", f.away_team_id "awayTeamId" FROM calendar.fixture f JOIN competitions.edition e ON e.id = f.edition_id
         JOIN competitions.competition c ON c.id = e.competition_id JOIN world.country k ON k.id = c.country_id WHERE k.code = ANY($1) AND e.season = $2 AND e.regulation_id IS NOT NULL ORDER BY f.world_day, f.id`, [codes, season])).rows;
      for (const [i, g] of queue.entries()) for (const o of await recordResult(tx, { ...g, homeScore: (i + 1) * 7919 % 4, awayScore: ((i + 1) * 7919 >> 3) % 3 }))
        queue.push(...o.games.map((x) => ({ editionId: o.editionId, round: x.round, slot: x.slot, attempt: x.attempt, homeTeamId: x.homeTeamId, awayTeamId: x.awayTeamId })));
    });
    const nextSeason = String(Number(season) + 1);
    for (const l of LADDERS) {
      const { rows: [k] } = await db.query<{ id: string }>('SELECT id FROM world.country WHERE code = $1', [l.code]), ask = { universeId: u.universeId, countryId: k!.id, code: l.code, season, nextSeason, seed: '7' };
      const { rows: played } = await db.query<{ state: string; winner: string; pool: string; holder: string }>(
        `SELECT e.state, e.champion_team_id winner, n.pool, (SELECT h.team_id FROM competitions.entry h WHERE h.edition_id = e.id AND h.pool = 'primeira') holder FROM competitions.edition e JOIN competitions.competition c ON c.id = e.competition_id
         JOIN competitions.entry n ON n.edition_id = e.id AND n.team_id = e.champion_team_id WHERE c.country_id = $1 AND c.decider AND e.season = $2 ORDER BY c.name`, [k!.id, season]);
      assert.deepEqual(played.map((d) => d.state), l.playoffs.map(() => 'finished'), `${l.code} ${season}`);
      const now = await table(l.code, season), // No México não há acesso nem queda.
        direct = l.code === 'MEX' ? 0 : ['KOR', 'GEO', 'IRL', 'FIN', 'EST'].includes(l.code) ? 1 : l.code === 'URU' ? 3 : 2, won = played.filter((d) => d.pool === 'segunda');
      const up = [...now.filter((x) => x.tier === 2 && x.outcome === 'promoted').map((x) => x.team), ...won.map((d) => d.winner)], down = [...now.filter((x) => x.tier === 1 && x.outcome === 'relegated').map((x) => x.team), ...won.map((d) => d.holder)];
      swaps += won.length; holds += played.length - won.length;
      assert.deepEqual([up.length, down.length], [direct + won.length, direct + won.length], `${l.code} ${season}`);
      // As duas divisões e o mata-mata; repetir não cria nada.
      assert.deepEqual([await inTx(db, (tx) => openNextDivisions(tx, ask)), await inTx(db, (tx) => openNextDivisions(tx, ask))], [2 + l.playoffs.length, 0], l.code);
      const then = await entries(l.code, nextSeason), of = (tier: number) => then.filter((x) => x.tier === tier).map((x) => x.team);
      assert.deepEqual([of(1).length, of(2).length, new Set(then.map((x) => x.team)).size], [l.first.pools['clubes'], Object.values(l.second.pools).reduce((a, b) => a + b, 0), now.length], l.code);
      assert.ok(up.every((x) => of(1).includes(x)) && down.every((x) => of(2).includes(x)), `${l.code} ${season}`);
    }
  }
  assert.ok(swaps && holds, `mata-mata: ${swaps} trocas, ${holds} permanências`);
});
