import assert from 'node:assert/strict';
import { test } from 'node:test';
import { continental } from '../src/app/universe/clubs/index.ts';
import { openEuropeanSeasons } from '../src/app/world/europe-season.ts';
import { foundUniverse } from '../src/app/world/found.ts';
import { recordResult, regulations, type GameResult } from '../src/modules/competitions/contract.ts';
import { progress, stageSizes, type Entrant, type GroupStage, type Progress, type Regulation, type StageResult } from '../src/modules/competitions/tournament.ts';
import { inTx } from '../src/platform/db.ts';
import { freshDb } from './support.ts';

const { AFC_CHAMPIONS, AFC_TWO, AFC_TWO_2027 } = regulations, SIDES = ['oeste', 'leste'] as const;
const real = continental('AFC').competitions.find((c) => c.competition === AFC_TWO.name)!.entries as { oeste: string[]; leste: string[] };
const enter: Entrant[] = SIDES.flatMap((pool) => real[pool].map((teamId) => ({ teamId, pool }))).map((e, i) => ({ ...e, seed: i + 1, country: e.teamId.slice(0, 3), region: null }));
const stage = (p: Progress, key: string) => p.stages.find((s) => s.key === key)!;
function play(reg: Regulation, seed: bigint, goals: (team: string, rival: string) => number): Progress {
  let p = progress(reg, enter, seed, []);
  for (let n = 0; !p.finished && n < 9; n++) p = progress(reg, enter, seed, p.games.map((g): StageResult => ({ round: g.round, slot: g.slot, leg: g.leg, homeScore: goals(g.homeTeamId, g.awayTeamId), awayScore: goals(g.awayTeamId, g.homeTeamId), penalties: [4, 3] })));
  return p;
}

test('Segunda da Ásia de 2026–27: os oito grupos encerrados somam a tabela final publicada, e as oitavas são as do sorteio', () => {
  const p = progress(AFC_TWO_2027, enter, 1n, []);
  // Pontos, gols feitos e sofridos de cada um na tabela publicada.
  const table = {
    oeste: [[15, 12, 8], [7, 9, 9], [7, 6, 7], [5, 4, 7], [16, 12, 4], [10, 8, 6], [4, 6, 12], [3, 0, 4], [14, 11, 4], [12, 13, 9], [5, 5, 11], [3, 8, 13], [13, 11, 5], [8, 8, 7], [7, 4, 6], [5, 5, 10]],
    leste: [[18, 10, 2], [7, 11, 9], [6, 7, 7], [2, 1, 11], [16, 15, 1], [10, 11, 8], [9, 13, 11], [0, 2, 21], [15, 8, 4], [10, 11, 5], [10, 9, 4], [0, 4, 19], [10, 7, 6], [9, 7, 9], [8, 7, 7], [7, 7, 6]],
  };
  for (const k of SIDES) {
    const rows = stage(p, k).groups.flat();
    assert.deepEqual(rows.map((r) => r.teamId), real[k]);
    assert.deepEqual(rows.map((r) => [r.points, r.goalsFor, r.goalsAgainst]), table[k]);
    assert.ok(rows.every((r) => r.played === 6));
  }
  // Mandante da ida contra mandante da volta, como na lista do sorteio.
  const first = (k: string) => p.games.filter((g) => g.stage === k && g.leg === 1).map((g) => `${g.homeTeamId} ${g.awayTeamId}`).sort();
  assert.deepEqual(first('oitavas_oeste'), ['jor-al-hussein uae-al-wahda', 'kuw-kuwait irq-al-shorta', 'qat-al-rayyan uae-al-jazira', 'tkm-arkadag ksa-al-taawoun']);
  assert.deepEqual(first('oitavas_leste'), ['cam-phnom-penh-crown jpn-machida-zelvia', 'chn-shanghai-shenhua sgp-lion-city-sailors', 'kor-fc-seoul kor-gangwon-fc', 'tha-bg-pathum-united idn-persib']);
  assert.equal(p.games.length, 16);
});

test('quartas e semifinais na chave publicada: a ida é do vencedor do confronto ímpar, e a final junta as duas regiões num jogo só', () => {
  for (let s = 1n; s <= 10n; s++) {
    // Passa sempre quem recebe a volta.
    const p = play(AFC_TWO_2027, s, (t, r) => (enter.findIndex((e) => e.teamId === t) % 4 < enter.findIndex((e) => e.teamId === r) % 4 ? 2 : 1));
    const first = (k: string) => p.games.filter((g) => g.stage === k && g.leg === 1).map((g) => `${g.homeTeamId} ${g.awayTeamId}`).sort();
    // R1 x R2 e R3 x R4 no Oeste; R5 x R6 e R7 x R8 no Leste.
    assert.deepEqual(first('quartas_oeste'), ['irq-al-shorta uae-al-jazira', 'ksa-al-taawoun uae-al-wahda']);
    assert.deepEqual(first('quartas_leste'), ['idn-persib jpn-machida-zelvia', 'sgp-lion-city-sailors kor-gangwon-fc']);
    assert.deepEqual([p.finished, p.games.length, p.games.filter((g) => g.stage === 'final').length], [true, 16 + 8 + 4 + 1, 1]);
    const [f] = p.games.filter((g) => g.stage === 'final');
    assert.notEqual(real.oeste.includes(f!.homeTeamId), real.oeste.includes(f!.awayTeamId));
  }
});

test('temporada seguinte: grupos sem dois do mesmo país, e nas oitavas primeiro contra segundo de outro grupo da região', () => {
  for (let s = 1n; s <= 25n; s++) {
    const p = play(AFC_TWO, s, (t, r) => (enter.findIndex((e) => e.teamId === t) < enter.findIndex((e) => e.teamId === r) ? 2 : 1));
    for (const k of SIDES) {
      const at = new Map(stage(p, k).groups.flatMap((g, i) => g.map((r) => [r.teamId, [i, r.position]] as const)));
      for (const g of stage(p, k).groups) assert.equal(new Set(g.map((r) => r.teamId.slice(0, 3))).size, 4);
      for (const t of stage(p, `oitavas_${k}`).ties) { const [h, a] = [at.get(t.homeTeamId)!, at.get(t.awayTeamId)!]; assert.deepEqual([h[1], a[1], h[0] !== a[0]], [2, 1, true]); }
    }
    assert.deepEqual([p.finished, p.games.length], [true, 96 + 16 + 8 + 4 + 1]);
  }
});

test('fase sem jogos a marcar só vale com os placares dela', () => {
  const [first, ...rest] = AFC_TWO_2027.stages as [GroupStage, ...Regulation['stages']], { played: _, ...bare } = first;
  assert.throws(() => stageSizes({ ...AFC_TWO_2027, stages: [bare, ...rest] }), /tabela inválida/);
});

test('no mundo real: as oitavas marcadas, e a edição seguinte com quem não está na principal', async (t) => {
  const db = await freshDb(t), u = await foundUniverse(db, 'real', 7, { name: 'Ásia', leagues: ['AFC'] }), from = 'competitions.edition e JOIN competitions.competition c ON c.id = e.competition_id';
  const all = async <T extends object>(sql: string, args: unknown[] = []): Promise<T[]> => (await db.query<T>(sql, args)).rows, on = (x: string): string => from.replace('e JOIN', `e ON e.id = ${x}.edition_id JOIN`);
  assert.deepEqual(await all(`SELECT f.stage, f.world_day::text d, count(*)::int n FROM calendar.fixture f JOIN ${on('f')} WHERE c.name = $1 GROUP BY 1, 2 ORDER BY 2`, [AFC_TWO.name]), [
    { stage: 'oitavas_oeste', d: '2027-02-10', n: 4 }, { stage: 'oitavas_leste', d: '2027-02-11', n: 4 }, { stage: 'oitavas_oeste', d: '2027-02-17', n: 4 }, { stage: 'oitavas_leste', d: '2027-02-18', n: 4 }]);
  assert.deepEqual(await all(`SELECT 1 FROM (SELECT world_day - lag(world_day) OVER (PARTITION BY team_id ORDER BY world_day) gap FROM calendar.team_day) g WHERE gap < 3`), []);
  const run = (where: string): Promise<void> => inTx(db, async (tx) => {
    const queue = (await tx.query<Omit<GameResult, 'homeScore' | 'awayScore'>>(
      `SELECT f.edition_id "editionId", f.round, f.slot, f.attempt, f.home_team_id "homeTeamId", f.away_team_id "awayTeamId" FROM calendar.fixture f JOIN ${on('f')} LEFT JOIN world.country k ON k.id = c.country_id WHERE ${where} ORDER BY f.world_day, f.id`)).rows;
    for (const [i, g] of queue.entries()) for (const o of await recordResult(tx, { ...g, homeScore: (i + 1) * 7919 % 4, awayScore: ((i + 1) * 7919 >> 3) % 3 }))
      queue.push(...o.games.map((x) => ({ editionId: o.editionId, round: x.round, slot: x.slot, attempt: x.attempt, homeTeamId: x.homeTeamId, awayTeamId: x.awayTeamId })));
  });
  const entered = (name: string, season: string) => all<{ team: string; code: string; pool: string }>(`SELECT x.team_id::text team, x.country code, x.pool FROM competitions.entry x JOIN ${on('x')} WHERE c.name = $1 AND e.season = $2 ORDER BY x.seed`, [name, season]);
  const open = () => inTx(db, (tx) => openEuropeanSeasons(tx, { id: u.universeId, seed: '7', day: '2027-06-25' }));
  await run(`c.name = '${AFC_TWO.name}'`);
  await run(`c.category = 'men_first' AND k.code IN ('KSA', 'QAT', 'UAE', 'AUS', 'JPN')`);
  await open();
  assert.deepEqual(await entered(AFC_TWO.name, '2028'), [], 'a principal ainda não acabou');
  await run(`c.name = '${AFC_CHAMPIONS.name}'`);
  await open(); await open();
  const [before, after, elite] = [await entered(AFC_TWO.name, '2027'), await entered(AFC_TWO.name, '2028'), await entered(AFC_CHAMPIONS.name, '2028')], count = (l: { code: string; pool: string }[]): string[] => l.map((x) => `${x.pool} ${x.code}`).sort();
  assert.deepEqual([after.length, new Set([...after, ...elite].map((x) => x.team)).size, count(after)], [32, 64, count(before)]);
});
