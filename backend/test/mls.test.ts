import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MLS_STATE } from '../src/app/universe/real-world.ts';
import { windowOf } from '../src/app/world/divisions.ts';
import { recordResult, regulations, type GameResult } from '../src/modules/competitions/contract.ts';
import { finalTable, progress, type Entrant, type StageResult } from '../src/modules/competitions/tournament.ts';
import { hash64 } from '../src/modules/competitions/draw.ts';
import { inTx } from '../src/platform/db.ts';
import { openEuropeanSeasons } from '../src/app/world/europe-season.ts';
import { foundUniverse } from '../src/app/world/found.ts';
import { currentCatalog } from './mls-support.ts';
import { freshDb } from './support.ts';

const { MLS_FULL, MLS_SPRINT } = regulations;
const clubs = currentCatalog(), entrants: Entrant[] = clubs.all.map((id, i) => ({ teamId: id, pool: 'clubes', seed: i + 1, country: 'USA', region: MLS_STATE[id.slice(4)]! }));
/** Joga tudo com placares tirados da semente, até o campeão. */
function play(reg: regulations.Published, seed: bigint) {
  const results: StageResult[] = [];
  for (let i = 0; i < 40; i++) {
    const p = progress(reg, entrants, seed, results), done = new Set(results.map((r) => `${r.round}/${r.slot}/${r.leg}`)), open = p.games.filter((g) => !done.has(`${g.round}/${g.slot}/${g.leg}`));
    if (p.championTeamId) return { p, results };
    for (const s of p.shootouts) results.find((r) => r.round === s.round && r.slot === s.slot && r.leg === s.leg)!.penalties = hash64(seed, s.round, s.slot) % 2n ? [5, 4] : [3, 4];
    for (const g of open) results.push({ round: g.round, slot: g.slot, leg: g.leg, homeScore: Number(hash64(seed, 1, g.round, g.slot, g.leg) % 4n), awayScore: Number(hash64(seed, 2, g.round, g.slot, g.leg) % 3n) });
  }
  throw new Error('não acabou');
}
const tally = (games: { homeTeamId: string; awayTeamId: string }[]) => {
  const home = new Map<string, number>(), met = new Map<string, number>();
  for (const g of games) { home.set(g.homeTeamId, (home.get(g.homeTeamId) ?? 0) + 1); const k = [g.homeTeamId, g.awayTeamId].sort().join(); met.set(k, (met.get(k) ?? 0) + 1); }
  return { home, met };
};

test('temporada curta: as duas conferências reais, 14 jogos com sete em casa, e oito de cada no mata-mata até a final entre as campeãs', () => {
  for (const seed of [1n, 2n, 3n]) {
    const { p } = play(MLS_SPRINT, seed), [first, r16, r8, semi, final] = p.stages, groups = first!.groups.map((g) => g.map((r) => r.teamId).sort());
    assert.deepEqual(groups, [clubs.leste, clubs.oeste].map((l) => [...l].sort()));
    const { home, met } = tally(p.games.filter((g) => g.stage === 'conferencias'));
    assert.ok([...home.values()].every((n) => n === 7) && home.size === 30 && [...met.values()].every((n) => n === 1) && met.size === 210);
    // Chave de cada conferência: 1 x 8 cruza com 4 x 5, e 2 x 7 com 3 x 6.
    const place = new Map(first!.groups.flatMap((g) => g.map((r) => [r.teamId, r.position] as const)));
    assert.deepEqual(r16!.ties.map((t) => [place.get(t.homeTeamId), place.get(t.awayTeamId)]), [[1, 8], [4, 5], [2, 7], [3, 6], [1, 8], [4, 5], [2, 7], [3, 6]]);
    assert.deepEqual([r8!.ties.length, semi!.ties.length, final!.ties.length], [4, 2, 1]);
    const east = (t: string) => clubs.leste.includes(t);
    assert.ok(semi!.ties.every((t) => east(t.homeTeamId) === east(t.awayTeamId)) && east(final!.ties[0]!.homeTeamId) !== east(final!.ties[0]!.awayTeamId));
    assert.equal(finalTable(p, MLS_SPRINT).length, 30);
  }
});

test('2027–28: cinco divisões, 34 jogos com 17 em casa, e os cinco campeões mais os onze melhores do resto', () => {
  for (const seed of [1n, 2n, 3n]) {
    const { p, results } = play(MLS_FULL, seed), last = p.stages.find((s) => s.key === 'divisoes_final')!, league = p.games.filter((g) => ['divisoes', 'geral', 'divisoes_final'].includes(g.stage)), { home, met } = tally(league);
    const div = new Map(last.groups.flatMap((g, i) => g.map((r) => [r.teamId, i] as const)));
    assert.deepEqual(last.groups.map((g) => g.map((r) => r.teamId.slice(4)).sort()).slice(0, 2), [['cf-montreal', 'new-england-revolution', 'new-york-city-fc', 'new-york-red-bulls', 'philadelphia-union', 'toronto-fc'],
      ['atlanta-united-fc', 'charlotte-fc', 'd-c-united', 'inter-miami-cf', 'nashville-sc', 'orlando-city-sc']]);
    assert.ok(last.groups.some((g) => ['san-jose-earthquakes', 'vancouver-whitecaps-fc', 'colorado-rapids'].every((c) => g.some((r) => r.teamId === `usa-${c}`))));
    assert.ok(last.groups.every((g) => g.every((r) => r.played === 10)), 'a tabela da divisão soma os dois trechos');
    assert.ok([...home.values()].every((n) => n === 17), JSON.stringify([...home.values()]));
    assert.equal(met.size, 435);
    for (const [k, n] of met) { const [a, b] = k.split(','); assert.equal(n, div.get(a!) === div.get(b!) ? 2 : 1, k); }
    const annual = p.annual!;
    assert.ok(annual.length === 30 && annual.every((r) => r.played === 34));
    const goals = results.filter((r) => r.round <= 34).reduce((n, r) => n + r.homeScore + r.awayScore, 0);
    assert.equal(annual.reduce((n, r) => n + r.goalsFor, 0), goals);
    const winners = last.groups.map((g) => g[0]!.teamId), rest = annual.map((r) => r.teamId).filter((t) => !winners.includes(t)).slice(0, 11), r16 = p.stages.find((s) => s.key === 'oitavas')!;
    assert.deepEqual(r16.ties.flatMap((t) => [t.homeTeamId, t.awayTeamId]).sort(), [...winners, ...rest].sort());
    // Chave fixa, com a volta na casa do melhor.
    const seedOf = new Map(annual.map((r) => r.teamId).filter((t) => winners.includes(t) || rest.includes(t)).map((t, i) => [t, i + 1]));
    assert.deepEqual(r16.ties.map((t) => [seedOf.get(t.awayTeamId), seedOf.get(t.homeTeamId)]), [[1, 16], [8, 9], [4, 13], [5, 12], [2, 15], [7, 10], [3, 14], [6, 11]]);
    assert.equal(finalTable(p, MLS_FULL).length, 30);
  }
});

test('as datas: de fevereiro a 30 de maio de 2027, e de julho de 2027 a maio de 2028 sem jogo em janeiro', () => {
  const a = windowOf(MLS_SPRINT, '2027').stages!, b = windowOf(MLS_FULL, '2028').stages!, all = Object.values(b).flat().sort();
  assert.deepEqual([a['conferencias']!.length, a['conferencias']![0], a['final']], [15, '2027-02-20', ['2027-05-30']]);
  assert.deepEqual([b['divisoes']!.length, b['geral']!.length, b['divisoes_final']!.length], [5, 24, 5]);
  assert.ok(all[0]! >= '2027-07-01' && all[0]! < '2027-08-01' && all.at(-1)! < '2028-06-01' && !all.some((d) => d >= '2027-12-15' && d < '2028-02-01'), all.join());
  for (const l of [Object.values(a).flat().sort(), all]) for (let i = 1; i < l.length; i++) assert.ok(Date.parse(l[i]!) - Date.parse(l[i - 1]!) >= 3 * 86_400_000, `${l[i - 1]} ${l[i]}`);
});

test('no mundo: a temporada curta acaba, a vaga de 2028 abre em junho com o formato novo, e abrir de novo não cria nada', async (t) => {
  const db = await freshDb(t), u = await foundUniverse(db, 'real', 7, { name: 'MLS' });
  const edition = async (season: string) => (await db.query<{ id: string; state: string; version: number; clubs: number; champion: string | null }>(
    `SELECT e.id, e.state, r.version, (SELECT count(*)::int FROM competitions.entry n WHERE n.edition_id = e.id) clubs, e.champion_team_id champion FROM competitions.edition e
     JOIN competitions.regulation r ON r.id = e.regulation_id WHERE r.name = 'Major League Soccer' AND e.season = $1`, [season])).rows;
  const [first] = await edition('2027');
  await inTx(db, async (tx) => {
    const queue = (await tx.query<Omit<GameResult, 'homeScore' | 'awayScore'>>(
      `SELECT edition_id "editionId", round, slot, attempt, home_team_id "homeTeamId", away_team_id "awayTeamId" FROM calendar.fixture WHERE edition_id = $1 ORDER BY world_day, id`, [first!.id])).rows;
    for (const [i, g] of queue.entries()) for (const o of await recordResult(tx, { ...g, homeScore: (i + 1) * 7919 % 4, awayScore: ((i + 1) * 7919 >> 3) % 3 }))
      queue.push(...o.games.map((x) => ({ editionId: o.editionId, round: x.round, slot: x.slot, attempt: x.attempt, homeTeamId: x.homeTeamId, awayTeamId: x.awayTeamId })));
    assert.equal(queue.length, 210 + 8 + 4 + 2 + 1);
  });
  const [done] = await edition('2027');
  assert.ok(done!.state === 'finished' && done!.champion && done!.version === 2027);
  const day = { id: u.universeId, seed: '7', day: '2027-06-21' };
  await inTx(db, (tx) => openEuropeanSeasons(tx, day)); await inTx(db, (tx) => openEuropeanSeasons(tx, day));
  const next = await edition('2028');
  assert.deepEqual(next.map((e) => [e.version, e.clubs]), [[2028, 30]]);
  const { rows: [span] } = await db.query<{ a: string; games: number }>(`SELECT min(world_day)::text a, count(*)::int games FROM calendar.fixture WHERE edition_id = $1`, [next[0]!.id]);
  assert.ok(span!.a >= '2027-07-01' && span!.a < '2027-08-01' && span!.games >= 75, JSON.stringify(span));
});
