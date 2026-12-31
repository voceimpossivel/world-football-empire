import assert from 'node:assert/strict';
import { test } from 'node:test';
import { foundUniverse } from '../src/app/world/found.ts';
import { openCupSeason, windowOf } from '../src/app/world/divisions.ts';
import { openEuropeanSeasons } from '../src/app/world/europe-season.ts';
import { entrants } from '../src/app/universe/clubs/index.ts';
import { resultsOf } from '../src/app/universe/real-europe.ts';
import { editionHeads, recordResult, stagedProgress, regulations, type GameResult } from '../src/modules/competitions/contract.ts';
import { Rng } from '../src/app/universe/rng.ts';
import { inTx } from '../src/platform/db.ts';
import { freshDb } from './support.ts';

const LOWER = regulations.AUTUMN_SINGLE.flatMap((x) => (x.second ? [{ code: x.code, first: x.first, second: x.second, playoffs: x.playoffs ?? [] }] : [])), DAY = 86_400_000;
const size = (r: regulations.Published): number => Object.values(r.pools).reduce((a, b) => a + b, 0);
/** Quantos sobem direto e quantos lugares se decidem em mata-mata entre as duas divisões. */
const PLACES: Readonly<Record<string, readonly [number, number]>> = { BEL: [2, 0], TUR: [3, 0], SCO: [1, 1], AUT: [1, 0], SUI: [1, 1], POL: [3, 0], JPN: [3, 0], SRB: [2, 0], UKR: [2, 2], ROU: [2, 2], RUS: [2, 2], BUL: [1, 2], TUN: [3, 0], THA: [3, 0], IND: [1, 0] };

test('segundas divisões que atravessam o ano: placares reais só de clubes da divisão, sem jogo a mais', () => {
  assert.deepEqual(LOWER.map((x) => x.code).sort(), Object.keys(PLACES).sort());
  for (const l of LOWER) {
    const ids = entrants(l.code, l.second.list, 2027).map((c) => c.id), c = resultsOf(l.code).competitions.find((x) => x.competition === l.second.list && x.season === 2027)!, met = new Map<string, number>();
    assert.equal(ids.length, size(l.second.league), l.code);
    assert.ok(c.results.length, l.code);
    for (const [h, a, x, y] of c.results) {
      assert.ok(h !== a && ids.includes(h) && ids.includes(a) && x >= 0 && x < 12 && y >= 0 && y < 12, `${l.code}: ${h} x ${a}`);
      const k = [h, a].sort().join('/');
      met.set(k, (met.get(k) ?? 0) + 1);
    }
    assert.ok([...met.values()].every((n) => n <= (l.second.league.stages[0] as { legs: number }).legs), l.code);
  }
});

test('datas dessas divisões: três dias entre jogos, e o mata-mata depois da fase que o alimenta e antes de a temporada virar', () => {
  for (const l of LOWER) for (const year of ['2027', '2028', '2033']) {
    const [first, second, ...deciders] = [l.first, l.second.league, ...l.playoffs.map((p) => p.regulation)].map((r) => windowOf(r, year));
    for (const w of [first!, second!, ...deciders]) {
      const days = [...new Set(Object.values(w.stages!).flat())].sort();
      for (const [i, d] of days.entries()) if (i) assert.ok(Date.parse(d) - Date.parse(days[i - 1]!) >= 3 * DAY, `${l.code} ${year}: ${d}`);
      assert.ok(w.to < `${year}-06-21`, `${l.code} ${year}: ${w.to}`);
    }
    // Cada vaga no mata-mata sai quando acaba a fase que a dá: na Romênia, os jogos pela vaga europeia ainda seguem.
    for (const [i, { from }] of l.playoffs.entries()) for (const [r, w, award] of [[l.first, first!, from.primeira], [l.second.league, second!, from.segunda]] as const) for (const { stage } of r.awards![award]! as readonly { stage: string }[])
      assert.ok(deciders[i]!.from >= w.stages![stage]!.at(-1)! && Date.parse(deciders[i]!.from) - Date.parse(w.stages![stage]!.at(-1)!) >= 3 * DAY, `${l.code} ${year}: ${deciders[i]!.from}`);
  }
});

test('Tunísia: os dois grupos reais, cada um com a tabela dele, e o fim das duas no mesmo dia', async (t) => {
  const db = await freshDb(t);
  await foundUniverse(db, 'real', 7, { name: 'Grupos', leagues: ['TUN'] });
  const { rows: [e] } = await db.query<{ id: string }>(`SELECT e.id FROM competitions.edition e JOIN competitions.competition c ON c.id = e.competition_id WHERE c.name = 'Ligue 2 da Tunísia'`);
  const p = await inTx(db, (tx) => stagedProgress(tx, e!.id)), groups = p.stages[0]!.groups, games = resultsOf('TUN').competitions[1]!.results;
  assert.deepEqual(groups.map((g) => g.length), [14, 14]);
  const { rows } = await db.query<{ id: string; name: string }>(`SELECT t.id, c.name FROM clubs.team t JOIN clubs.club c ON c.id = t.club_id WHERE t.id = ANY($1)`, [groups.flat().map((r) => r.teamId)]);
  const listed = new Map(entrants('TUN', 'Ligue Professionnelle 2', 2027).map((c) => [c.name, c.id])), of = new Map(rows.map((r) => [r.id, listed.get(r.name)!]));
  // Ninguém enfrentou clube do outro grupo, e pontos e jogos são os dos placares reais.
  for (const g of groups) {
    const own = new Set(g.map((r) => of.get(r.teamId)!));
    assert.ok(own.size === 14 && games.every(([h, a]) => own.has(h) === own.has(a)));
    for (const r of g) {
      const id = of.get(r.teamId)!, mine = games.filter(([h, a]) => h === id || a === id);
      assert.deepEqual([r.played, r.points], [mine.length, mine.reduce((n, [h, , x, y]) => n + (x === y ? 1 : (h === id) === (x > y) ? 3 : 0), 0)], id);
    }
  }
  // 26 rodadas menos 13; um jogo adiado de um dos grupos pede uma rodada a mais.
  const last = p.games.filter((g) => g.round === 14).length;
  assert.deepEqual([p.stages[0]!.rounds, p.games.length, last], [14, 2 * 14 * 13 - games.length, 14]);
});

/** Quantas edições os quinze países abrem por temporada: duas divisões, mata-matas entre elas e copa. */
const editionsOf = LOWER.reduce((n, l) => n + 2 + l.playoffs.length + regulations.EUROPE_CUPS.filter((c) => c.code === l.code).length, 0);
test('quinze países: do meio da temporada real ao fim, quem sobe, quem cai e os mata-matas, por três temporadas', async (t) => {
  const db = await freshDb(t), u = await foundUniverse(db, 'real', 7, { name: 'Segundas', leagues: LOWER.map((l) => l.code) });
  const entries = async (code: string, season: string) => (await db.query<{ tier: number; team: string; pool: string }>(
    `SELECT c.tier, n.team_id team, n.pool FROM competitions.entry n JOIN competitions.edition e ON e.id = n.edition_id JOIN competitions.competition c ON c.id = e.competition_id JOIN world.country k ON k.id = c.country_id
     WHERE k.code = $1 AND e.season = $2 AND c.tier IS NOT NULL AND c.category = 'men_first' ORDER BY c.tier, n.seed`, [code, season])).rows;
  // As duas divisões, a repescagem e a copa são da temporada que começou em 2026.
  const { rows: heads } = await db.query<{ id: string }>(`SELECT e.id FROM competitions.edition e JOIN competitions.competition c ON c.id = e.competition_id JOIN world.country k ON k.id = c.country_id WHERE k.code = ANY($1) AND e.regulation_id IS NOT NULL`, [LOWER.map((l) => l.code)]);
  assert.deepEqual([heads.length, ...new Set((await editionHeads(db, heads.map((h) => h.id))).map((e) => e.seasonStartsYear))], [editionsOf, 2026]);
  let swaps = 0, holds = 0;
  for (const season of ['2027', '2028', '2029']) {
    const next = String(Number(season) + 1);
    await inTx(db, async (tx) => {
      const queue = (await tx.query<Omit<GameResult, 'homeScore' | 'awayScore'>>(
        `SELECT f.edition_id "editionId", f.round, f.slot, f.attempt, f.home_team_id "homeTeamId", f.away_team_id "awayTeamId" FROM calendar.fixture f JOIN competitions.edition e ON e.id = f.edition_id
         JOIN competitions.competition c ON c.id = e.competition_id JOIN world.country k ON k.id = c.country_id WHERE k.code = ANY($1) AND e.season = $2 AND e.regulation_id IS NOT NULL ORDER BY f.world_day, f.id`, [LOWER.map((l) => l.code), season])).rows;
      const r = new Rng(`placares/${season}`);
      for (const g of queue) for (const o of await recordResult(tx, { ...g, homeScore: r.int(0, 3), awayScore: r.int(0, 2) }))
        queue.push(...o.games.map((x) => ({ editionId: o.editionId, round: x.round, slot: x.slot, attempt: x.attempt, homeTeamId: x.homeTeamId, awayTeamId: x.awayTeamId })));
    });
    const open = (): Promise<number> => inTx(db, (tx) => openEuropeanSeasons(tx, { id: u.universeId, seed: '7', day: `${season}-06-21` }));
    // As duas divisões, os mata-matas e a copa de cada país; repetir não cria nada.
    assert.deepEqual([await open(), await open()], [editionsOf, 0], season);
    for (const l of LOWER) {
      const now = (await db.query<{ tier: number; team: string; outcome: string | null; pool: string }>(
        `SELECT c.tier, s.team_id team, s.outcome, n.pool FROM competitions.final_standing s JOIN competitions.entry n ON n.edition_id = s.edition_id AND n.team_id = s.team_id JOIN competitions.edition e ON e.id = s.edition_id
         JOIN competitions.competition c ON c.id = e.competition_id JOIN world.country k ON k.id = c.country_id WHERE k.code = $1 AND e.season = $2 AND c.tier IS NOT NULL AND c.category = 'men_first'`, [l.code, season])).rows;
      const deciders = (await db.query<{ state: string; winner: string; pool: string; holder: string }>(
        `SELECT e.state, e.champion_team_id winner, n.pool, (SELECT h.team_id FROM competitions.entry h WHERE h.edition_id = e.id AND h.pool = 'primeira') holder FROM competitions.edition e JOIN competitions.competition c ON c.id = e.competition_id
         JOIN world.country k ON k.id = c.country_id JOIN competitions.entry n ON n.edition_id = e.id AND n.team_id = e.champion_team_id WHERE k.code = $1 AND c.decider AND e.season = $2`, [l.code, season])).rows;
      const [direct, ties] = PLACES[l.code]!, won = deciders.filter((d) => d.pool === 'segunda');
      assert.deepEqual([deciders.length, deciders.every((d) => d.state === 'finished')], [ties, true], `${l.code} ${season}`);
      swaps += won.length; holds += deciders.length - won.length;
      const up = [...now.filter((x) => x.tier === 2 && x.outcome === 'promoted').map((x) => x.team), ...won.map((d) => d.winner)], down = [...now.filter((x) => x.tier === 1 && x.outcome === 'relegated').map((x) => x.team), ...won.map((d) => d.holder)];
      assert.deepEqual([up.length, down.length, new Set([...up, ...down]).size], [direct + won.length, direct + won.length, 2 * (direct + won.length)], `${l.code} ${season}`);
      const then = await entries(l.code, next), of = (tier: number): string[] => then.filter((x) => x.tier === tier).map((x) => x.team), first = now.filter((x) => x.tier === 1).map((x) => x.team);
      assert.deepEqual([of(1).length, of(2).length, then.map((x) => x.team).sort()], [size(l.first), size(l.second.league), now.map((x) => x.team).sort()], `${l.code} ${season}`);
      assert.deepEqual([...of(1)].sort(), [...first.filter((x) => !down.includes(x)), ...up].sort(), `${l.code} ${season}`);
      // Equipe B não sobe e continua no caminho dela.
      const reserves = (list: { team: string; pool: string }[]): string[] => list.filter((x) => x.pool === 'reservas').map((x) => x.team).sort();
      assert.deepEqual(reserves(then), reserves(now), l.code);
    }
  }
  assert.ok(swaps && holds, `mata-matas: ${swaps} trocas, ${holds} permanências`);
});

test('mundo criado antes da segunda divisão: a copa seguinte da Rússia e da Bulgária abre com os clubes de antes, uma data por fase', async (t) => {
  const db = await freshDb(t), u = await foundUniverse(db, 'real', 7, { name: 'Antes', leagues: ['RUS', 'BUL'] }), cups = regulations.EUROPE_CUPS.filter((c) => c.before);
  assert.deepEqual(cups.map((c) => c.code), ['RUS', 'BUL']);
  for (const { code, before } of cups) {
    const size = Object.values(before!.pools).reduce((a, b) => a + b, 0), { rows } = await db.query<{ id: string; country: string }>(`SELECT n.team_id id, c.country_id country FROM competitions.entry n JOIN competitions.edition e ON e.id = n.edition_id
      JOIN competitions.competition c ON c.id = e.competition_id JOIN world.country k ON k.id = c.country_id WHERE k.code = $1 AND c.tier IS NOT NULL ORDER BY c.tier, n.seed LIMIT $2`, [code, size]);
    let from = 0;
    const pools = Object.fromEntries(Object.entries(before!.pools).map(([k, n]) => [k, rows.slice(from, from += n).map((r) => r.id)]));
    const made = await inTx(db, (tx) => openCupSeason(tx, { universeId: u.universeId, countryId: rows[0]!.country, name: before!.name, season: '2028', regulation: before!, pools, drawSeed: 7n }));
    assert.ok(made.created, code);
    assert.deepEqual((await db.query('SELECT stage, count(*)::int n FROM calendar.fixture WHERE edition_id = $1 GROUP BY 1', [made.editionId])).rows, [{ stage: 'preliminar', n: before!.pools['preliminar']! / 2 }], code);
  }
});
