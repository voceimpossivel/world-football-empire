import assert from 'node:assert/strict';
import { test } from 'node:test';
import { continental } from '../src/app/universe/clubs/index.ts';
import { openEuropeanSeasons } from '../src/app/world/europe-season.ts';
import { foundUniverse } from '../src/app/world/found.ts';
import { recordResult, regulations, type GameResult } from '../src/modules/competitions/contract.ts';
import { progress, stageSizes, type Entrant, type GroupStage, type Progress, type Regulation, type StageResult } from '../src/modules/competitions/tournament.ts';
import { inTx } from '../src/platform/db.ts';
import { freshDb } from './support.ts';

const { CAF_2027, CAF_CHAMPIONS, CAF_CUP, CAF_CUP_2027 } = regulations;
const [real, cup] = [CAF_2027, CAF_CUP].map((r) => (continental('CAF').competitions.find((c) => c.competition === r.name)!.entries as { grupos: string[] }).grupos) as [string[], string[]];
const enter = (l: readonly string[]): Entrant[] => l.map((teamId, i) => ({ teamId, pool: 'grupos', seed: i + 1, country: teamId.slice(0, 3), region: null }));
const stage = (p: Progress, key: string) => p.stages.find((s) => s.key === key)!;
function play(reg: Regulation, real: readonly string[], seed: bigint, goals: (team: string, rival: string) => number): Progress {
  let p = progress(reg, enter(real), seed, []);
  for (let n = 0; !p.finished && n < 6; n++) p = progress(reg, enter(real), seed, p.games.map((g): StageResult => ({ round: g.round, slot: g.slot, leg: g.leg, homeScore: goals(g.homeTeamId, g.awayTeamId), awayScore: goals(g.awayTeamId, g.homeTeamId), penalties: [4, 3] })));
  return p;
}

// Pontos e saldo de cada um na tabela publicada depois de três rodadas.
const TABLES = [
  [CAF_2027, real, [[[9, 6], [4, 0], [3, -3], [1, -3]], [[9, 4], [6, 1], [3, -1], [0, -4]], [[7, 4], [5, 1], [2, -1], [1, -4]], [[7, 5], [4, 2], [3, 0], [1, -7]]]],
  [CAF_CUP_2027, cup, [[[9, 8], [6, -2], [1, -3], [1, -3]], [[9, 8], [6, 1], [3, -1], [0, -8]], [[6, 2], [4, 2], [4, -3], [3, -1]], [[7, 4], [7, 2], [3, 0], [0, -6]]]],
] as const;
for (const [reg, real, table] of TABLES) test(`${reg.name} de 2026–27: os quatro grupos na metade, com a tabela publicada e as três rodadas que faltam`, () => {
  const p = progress(reg, enter(real), 1n, []), groups = stage(p, 'grupos').groups;
  assert.deepEqual(groups.map((g) => g.map((r) => r.teamId)), [0, 4, 8, 12].map((i) => real.slice(i, i + 4)));
  assert.deepEqual(groups.map((g) => g.map((r) => [r.points, r.goalsFor - r.goalsAgainst])), table);
  assert.ok(groups.flat().every((r) => r.played === 3));
  assert.deepEqual([p.games.length, new Set(p.games.map((g) => `${g.round}/${g.slot}`)).size], [24, 24]);
  // Com o que já foi jogado, cada um recebe e visita uma vez os três do grupo.
  const all = [...(reg.stages[0] as GroupStage).played!.map(([h, a]) => `${real[h - 1]}/${real[a - 1]}`), ...p.games.map((g) => `${g.homeTeamId}/${g.awayTeamId}`)];
  assert.equal(new Set(all).size, 48);
  for (const [i, t] of real.entries()) { const mates = real.slice(Math.floor(i / 4) * 4, Math.floor(i / 4) * 4 + 4).filter((x) => x !== t); for (const m of mates) assert.ok(all.includes(`${t}/${m}`), `${t}/${m}`); }
});

test('quartas: primeiro contra segundo de outro grupo, com a volta na casa do primeiro; depois, sorteio até a final em dois jogos', () => {
  for (const [reg, list] of [[CAF_2027, real], [CAF_CHAMPIONS, real], [CAF_CUP_2027, cup], [CAF_CUP, cup]] as const) for (let s = 1n; s <= 25n; s++) {
    const p = play(reg, list, s, (t, r) => (list.indexOf(t) % 4 < list.indexOf(r) % 4 ? 2 : 1)), at = new Map(stage(p, 'grupos').groups.flatMap((g, i) => g.map((r) => [r.teamId, [i, r.position]] as const)));
    for (const t of stage(p, 'quartas').ties) { const [h, a] = [at.get(t.homeTeamId)!, at.get(t.awayTeamId)!]; assert.deepEqual([h[1], a[1], h[0] !== a[0]], [2, 1, true]); }
    assert.deepEqual([p.finished, p.games.length], [true, (reg.version === 2027 ? 24 : 48) + 8 + 4 + 2]);
    if (reg.version === 2028) for (const g of stage(p, 'grupos').groups) assert.equal(new Set(g.map((r) => r.teamId.slice(0, 3))).size, 4, 'país repetido no grupo');
  }
});

test('tabela publicada de vários grupos: jogo entre grupos diferentes é recusado', () => {
  const first = CAF_2027.stages[0] as GroupStage, with_ = (more: Partial<GroupStage>): Regulation => ({ ...CAF_2027, stages: [{ ...first, ...more }, ...CAF_2027.stages.slice(1)] });
  assert.throws(() => stageSizes(with_({ fixtures: [[[1, 5]]] })), /tabela inválida/);
  assert.throws(() => stageSizes(with_({ played: [[4, 5, 1, 0]] })), /placares inválidos/);
});

test('no mundo real: a fase de grupos em andamento, e a edição seguinte com as vagas da liga', async (t) => {
  const db = await freshDb(t), u = await foundUniverse(db, 'real', 7, { name: 'África', leagues: ['CAF'] }), names = [CAF_2027.name, CAF_CUP.name] as const;
  const all = async <T extends object>(sql: string, args: unknown[] = []): Promise<T[]> => (await db.query<T>(sql, args)).rows;
  const by = (table: string): string => `${table} x JOIN competitions.edition e ON e.id = x.edition_id JOIN competitions.competition c ON c.id = e.competition_id`;
  assert.deepEqual(await all(`SELECT e.state, x.world_day::text d, count(*)::int n FROM ${by('calendar.fixture')} WHERE c.name = ANY($1) GROUP BY 1, 2, c.name ORDER BY c.name DESC, 2`, [names]), ['2027-01-10', '2027-01-16', '2027-01-23', '2027-01-10', '2027-01-17', '2027-01-24'].map((d) => ({ state: 'running', d, n: 8 })));
  assert.deepEqual(await all(`SELECT 1 FROM (SELECT world_day - lag(world_day) OVER (PARTITION BY team_id ORDER BY world_day) gap FROM calendar.team_day) g WHERE gap < 3`), []);
  const run = (where: string): Promise<void> => inTx(db, async (tx) => {
    const queue = (await tx.query<Omit<GameResult, 'homeScore' | 'awayScore'>>(
      `SELECT f.edition_id "editionId", f.round, f.slot, f.attempt, f.home_team_id "homeTeamId", f.away_team_id "awayTeamId" FROM calendar.fixture f JOIN competitions.edition e ON e.id = f.edition_id
       JOIN competitions.competition c ON c.id = e.competition_id LEFT JOIN world.country k ON k.id = c.country_id WHERE ${where} ORDER BY f.world_day, f.id`)).rows;
    for (const [i, g] of queue.entries()) for (const o of await recordResult(tx, { ...g, homeScore: (i + 1) * 7919 % 4, awayScore: ((i + 1) * 7919 >> 3) % 3 }))
      queue.push(...o.games.map((x) => ({ editionId: o.editionId, round: x.round, slot: x.slot, attempt: x.attempt, homeTeamId: x.homeTeamId, awayTeamId: x.awayTeamId })));
  });
  const entered = (season: string, name: string = names[0]) => all<{ team: string; code: string }>(`SELECT x.team_id::text team, x.country code FROM ${by('competitions.entry')} WHERE c.name = $1 AND e.season = $2 ORDER BY x.seed`, [name, season]);
  const open = () => inTx(db, (tx) => openEuropeanSeasons(tx, { id: u.universeId, seed: '7', day: '2027-06-25' }));
  for (const name of names) await run(`c.name = '${name}'`);
  await open();
  assert.deepEqual(await entered('2028'), [], 'as ligas da África ainda não acabaram');
  assert.deepEqual(await entered('2028', names[1]), []);
  await run(`c.category = 'men_first' AND c.tier = 1 AND k.code IN ('EGY', 'MAR', 'TUN', 'ALG', 'RSA')`);
  await open(); await open();
  const above = new Set<string>();
  for (const name of names) {
    const [before, after] = [await entered('2027', name), await entered('2028', name)], count = (l: { code: string }[]): string[] => l.map((x) => x.code).sort();
    assert.deepEqual([after.length, new Set(after.map((x) => x.team)).size, count(after)], [16, 16, count(before)]);
    const [{ c: champion }] = await all<{ c: string }>('SELECT e.champion_team_id::text c FROM competitions.edition e JOIN competitions.competition c ON c.id = e.competition_id WHERE c.name = $1 AND e.season = $2', [name, '2027']) as [{ c: string }];
    for (const code of ['EGY', 'MAR', 'TUN', 'ALG', 'RSA']) {
      const order = (await all<{ team: string }>(`SELECT x.team_id::text team FROM ${by('competitions.final_standing')} JOIN world.country k ON k.id = c.country_id WHERE k.code = $1 AND c.tier = 1 AND e.season = '2027' ORDER BY x.position`, [code])).map((x) => x.team);
      const holder = before.filter((x) => x.code === code && x.team === champion).map((x) => x.team), n = before.filter((x) => x.code === code).length;
      assert.deepEqual(after.filter((x) => x.code === code).map((x) => x.team).sort(), [...new Set([...holder, ...order])].filter((x) => !above.has(x)).slice(0, n).sort(), code);
    }
    for (const x of after) { assert.ok(!above.has(x.team), 'clube nos dois torneios'); above.add(x.team); }
  }
});
