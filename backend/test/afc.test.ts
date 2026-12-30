import assert from 'node:assert/strict';
import { test } from 'node:test';
import { continental } from '../src/app/universe/clubs/index.ts';
import { Rng } from '../src/app/universe/rng.ts';
import { drawAfc } from '../src/app/world/afc.ts';
import { windowOf } from '../src/app/world/divisions.ts';
import { openEuropeanSeasons } from '../src/app/world/europe-season.ts';
import { foundUniverse } from '../src/app/world/found.ts';
import { recordResult, regulations, type GameResult } from '../src/modules/competitions/contract.ts';
import { progress, stageSizes, type Entrant, type KnockoutStage, type Progress, type Regulation, type StageResult } from '../src/modules/competitions/tournament.ts';
import { inTx } from '../src/platform/db.ts';
import { freshDb } from './support.ts';

const { AFC_2027, AFC_CHAMPIONS, AFC_COLUMNS } = regulations;
const real = continental('AFC').competitions[0]!.entries as { oeste: string[]; leste: string[] };
const enter = (p: { oeste: readonly string[]; leste: readonly string[] }): Entrant[] => [...p.oeste.map((teamId) => ({ teamId, pool: 'oeste' })), ...p.leste.map((teamId) => ({ teamId, pool: 'leste' }))].map((e, i) => ({ ...e, seed: i + 1, country: e.teamId.slice(0, 3), region: null }));
const stage = (p: Progress, key: string) => p.stages.find((s) => s.key === key)!;
function play(reg: Regulation, entrants: Entrant[], seed: bigint, goals: (team: string, rival: string) => number): Progress {
  let p = progress(reg, entrants, seed, []);
  for (let n = 0; !p.finished && n < 9; n++) p = progress(reg, entrants, seed, p.games.map((g): StageResult => ({ round: g.round, slot: g.slot, leg: g.leg, homeScore: goals(g.homeTeamId, g.awayTeamId), awayScore: goals(g.awayTeamId, g.homeTeamId), penalties: [4, 3] })));
  return p;
}

test('Ásia de 2026–27: a tabela depois de seis rodadas é a publicada, e faltam as duas rodadas reais', () => {
  const p = progress(AFC_2027, enter(real), 1n, []), table = (k: string) => stage(p, k).groups[0]!.map((r) => [r.teamId, r.points, r.played]);
  // Com pontos iguais, vale o saldo: a mesma ordem da tabela publicada.
  assert.deepEqual(table('oeste'), real.oeste.map((t, i) => [t, [14, 13, 13, 12, 12, 11, 11, 9, 8, 7, 6, 6, 5, 5, 2, 0][i], 6]));
  assert.deepEqual(table('leste'), real.leste.map((t, i) => [t, [15, 14, 13, 11, 11, 10, 10, 10, 7, 7, 7, 6, 5, 4, 4, 0][i], 6]));
  assert.deepEqual([p.games.length, new Set(p.games.map((g) => g.stage))], [32, new Set(['oeste', 'leste'])]);
  assert.ok(p.games.some((g) => g.homeTeamId === 'uae-al-ain' && g.awayTeamId === 'ksa-al-qadsiah') && p.games.some((g) => g.homeTeamId === 'tha-buriram-united' && g.awayTeamId === 'jpn-vissel-kobe'));
  for (const side of ['oeste', 'leste']) for (const t of real[side as 'oeste' | 'leste']) assert.equal(p.games.filter((g) => g.homeTeamId === t || g.awayTeamId === t).length, 2, t);
});

test('oitavas dentro da região, do 1º contra o 8º, com a volta na casa do melhor; nas quartas, Oeste contra Leste, e os dois líderes só se cruzam na final', () => {
  const rank = new Map([...real.oeste, ...real.leste].map((t, i) => [t, i % 16])), side = (t: string): string => (real.oeste.includes(t) ? 'O' : 'L'), draws = new Set<string>();
  for (let s = 1n; s <= 30n; s++) {
    const p = play(AFC_2027, enter(real), s, (t, r) => (rank.get(t)! < rank.get(r)! ? 2 : 1));
    for (const k of ['oitavas_oeste', 'oitavas_leste'] as const) {
      const table = stage(p, k.slice(8)).groups[0]!.map((r) => r.teamId);
      assert.deepEqual(stage(p, k).ties.map((t) => [t.awayTeamId, t.homeTeamId]), [0, 1, 2, 3].map((i) => [table[i], table[7 - i]]));
    }
    const q = stage(p, 'quartas').ties.map((t) => [t.homeTeamId, t.awayTeamId]), at = (t: string): number => q.findIndex((x) => x.includes(t));
    assert.ok(q.every(([a, b]) => side(a!) !== side(b!)));
    const best = ['oeste', 'leste'].map((k) => stage(p, k).groups[0]![0]!.teamId);
    assert.deepEqual(best.map((t) => Math.floor(at(t) / 2)).sort(), [0, 1], 'líderes em metades opostas');
    assert.deepEqual([p.finished, p.games.length, p.games.filter((g) => ['quartas', 'semifinal', 'final'].includes(g.stage)).length], [true, 32 + 16 + 7, 7]);
    draws.add(q.map((x) => [...x].sort().join('/')).sort().join());
  }
  assert.ok(draws.size > 3, 'as quartas são sorteadas');
});

test('tabela das temporadas seguintes: oito rivais diferentes, quatro em casa e quatro fora, uma vez por rodada', () => {
  const p = play(AFC_CHAMPIONS, enter(real), 3n, (t) => t.length % 3);
  for (const t of [...real.oeste, ...real.leste]) {
    const mine = p.games.filter((g) => ['oeste', 'leste'].includes(g.stage) && [g.homeTeamId, g.awayTeamId].includes(t));
    assert.deepEqual([mine.length, new Set(mine.map((g) => g.round)).size, mine.filter((g) => g.homeTeamId === t).length, new Set(mine.flatMap((g) => [g.homeTeamId, g.awayTeamId])).size], [8, 8, 4, 9], t);
  }
  assert.deepEqual(AFC_COLUMNS.map((r) => r.length), Array(8).fill(8));
});

test('sorteio: um clube de cada pote por coluna e nenhum jogo do mesmo país quando há como evitar', () => {
  const power = (l: readonly string[]) => l.map((id) => ({ id, country: id.slice(0, 3) })), seen = new Set<string>();
  for (const list of [real.oeste, real.leste]) for (let n = 0; n < 15; n++) {
    const rng = new Rng(`afc/${n}`), out = drawAfc(power(list), (l) => rng.shuffle(l));
    assert.deepEqual([...out].sort(), [...list].sort());
    for (const r of AFC_COLUMNS) for (const [h, a] of r) assert.notEqual(out[h - 1]!.slice(0, 3), out[a - 1]!.slice(0, 3), `${out[h - 1]} x ${out[a - 1]}`);
    seen.add(out.join());
  }
  assert.equal(seen.size, 30);
});

test('sorteio das quartas por lados: regulamento que não junta dois lados iguais é recusado', () => {
  const odd = { ...AFC_2027, stages: AFC_2027.stages.map((s) => (s.key === 'semifinal' ? { ...s, pairing: 'zones' } as KnockoutStage : s)) };
  assert.equal(stageSizes(AFC_2027).get('quartas'), 8);
  // Os quatro das semifinais só por acaso são dois de cada lado.
  const all = real.oeste, run = () => play(odd, enter(real), 1n, (t) => (all.includes(t) ? 2 : 0));
  assert.throws(run, /não junta dois lados iguais/);
});

test('datas da temporada seguinte: as mesmas semanas, de setembro a maio', () => {
  const w = windowOf(AFC_CHAMPIONS, '2028');
  assert.deepEqual([w.from, w.to, w.stages!['oeste']!.length, w.stages!['leste']!.length], ['2027-09-14', '2028-04-29', 8, 8]);
  assert.deepEqual(windowOf(AFC_2027, '2027').stages!['oeste'], ['2027-02-09', '2027-02-15']);
});

test('no mundo real: o torneio em andamento, dois jogos por clube marcados e a edição seguinte só depois das ligas', async (t) => {
  const db = await freshDb(t), u = await foundUniverse(db, 'real', 7, { name: 'Ásia', leagues: ['AFC'] }), name = AFC_2027.name;
  const all = async <T extends object>(sql: string, args: unknown[] = []): Promise<T[]> => (await db.query<T>(sql, args)).rows;
  const from = 'competitions.edition e JOIN competitions.competition c ON c.id = e.competition_id';
  assert.deepEqual(await all(`SELECT e.state, (SELECT count(*)::int FROM competitions.entry x WHERE x.edition_id = e.id) clubs FROM ${from} WHERE c.name = $1`, [name]), [{ state: 'running', clubs: 32 }]);
  assert.deepEqual(await all(`SELECT f.stage, f.world_day::text d, count(*)::int n FROM calendar.fixture f JOIN ${from.replace('e JOIN', 'e ON e.id = f.edition_id JOIN')} WHERE c.name = $1 GROUP BY 1, 2 ORDER BY 2, 1`, [name]), [
    { stage: 'oeste', d: '2027-02-09', n: 8 }, { stage: 'leste', d: '2027-02-10', n: 8 }, { stage: 'oeste', d: '2027-02-15', n: 8 }, { stage: 'leste', d: '2027-02-16', n: 8 }]);
  assert.deepEqual(await all(`SELECT 1 FROM (SELECT world_day - lag(world_day) OVER (PARTITION BY team_id ORDER BY world_day) gap FROM calendar.team_day) g WHERE gap < 3`), []);
  const run = (where: string): Promise<void> => inTx(db, async (tx) => {
    const queue = (await tx.query<Omit<GameResult, 'homeScore' | 'awayScore'>>(
      `SELECT f.edition_id "editionId", f.round, f.slot, f.attempt, f.home_team_id "homeTeamId", f.away_team_id "awayTeamId" FROM calendar.fixture f JOIN competitions.edition e ON e.id = f.edition_id
       JOIN competitions.competition c ON c.id = e.competition_id LEFT JOIN world.country k ON k.id = c.country_id WHERE ${where} ORDER BY f.world_day, f.id`)).rows;
    for (const [i, g] of queue.entries()) for (const o of await recordResult(tx, { ...g, homeScore: (i + 1) * 7919 % 4, awayScore: ((i + 1) * 7919 >> 3) % 3 }))
      queue.push(...o.games.map((x) => ({ editionId: o.editionId, round: x.round, slot: x.slot, attempt: x.attempt, homeTeamId: x.homeTeamId, awayTeamId: x.awayTeamId })));
  });
  const next = () => all<{ team: string; code: string; pool: string }>(`SELECT x.team_id::text team, x.country code, x.pool FROM competitions.entry x JOIN ${from.replace('e JOIN', 'e ON e.id = x.edition_id JOIN')} WHERE c.name = $1 AND e.season = '2028' ORDER BY x.seed`, [name]);
  const open = () => inTx(db, (tx) => openEuropeanSeasons(tx, { id: u.universeId, seed: '7', day: '2027-06-25' }));
  await run(`c.name = '${name}'`);
  assert.equal((await all<{ c: string | null }>(`SELECT e.champion_team_id c FROM ${from} WHERE c.name = $1`, [name]))[0]!.c !== null, true);
  await open();
  assert.deepEqual(await next(), [], 'as ligas da Ásia ainda não acabaram');
  await run(`c.category = 'men_first' AND k.code IN ('KSA', 'QAT', 'UAE', 'AUS', 'JPN')`);
  await open(); await open();
  const after = await next(), count = (l: { code: string }[]): Record<string, number> => l.reduce<Record<string, number>>((o, x) => ({ ...o, [x.code]: (o[x.code] ?? 0) + 1 }), {});
  assert.deepEqual([after.length, new Set(after.map((x) => x.team)).size, count(after)], [32, 32, { KSA: 5, UAE: 3, QAT: 3, IRN: 2, UZB: 2, IRQ: 1, JPN: 5, KOR: 3, THA: 3, CHN: 2, AUS: 1, MAS: 1, VIE: 1 }]);
  // Vagas da liga: os primeiros da Arábia, com a do campeão da Ásia dentro da conta.
  const [{ c: champion }] = await all<{ c: string }>(`SELECT e.champion_team_id::text c FROM ${from} WHERE c.name = $1 AND e.season = '2027'`, [name]) as [{ c: string }];
  const order = (await all<{ team: string }>(`SELECT s.team_id::text team FROM competitions.final_standing s JOIN ${from.replace('e JOIN', 'e ON e.id = s.edition_id JOIN')} JOIN world.country k ON k.id = c.country_id WHERE k.code = 'KSA' AND c.tier = 1 AND e.season = '2027' ORDER BY s.position`)).map((x) => x.team);
  assert.deepEqual(after.filter((x) => x.code === 'KSA').map((x) => x.team).sort(), [...new Set([...order.filter((x) => x === champion), ...order])].slice(0, 5).sort());
});
