import assert from 'node:assert/strict';
import { test } from 'node:test';
import { continental } from '../src/app/universe/clubs/index.ts';
import { Rng } from '../src/app/universe/rng.ts';
import { drawConcacaf, openNextConcacaf } from '../src/app/world/concacaf.ts';
import { foundUniverse } from '../src/app/world/found.ts';
import { recordResult, regulations, type GameResult } from '../src/modules/competitions/contract.ts';
import { progress, stageSizes, type Entrant, type KnockoutStage, type Progress, type Regulation, type StageResult } from '../src/modules/competitions/tournament.ts';
import { inTx } from '../src/platform/db.ts';
import { freshDb } from './support.ts';

const { CONCACAF_CHAMPIONS } = regulations;
const real = continental('CONCACAF').competitions[0]!.entries as { fase1: string[]; oitavas: string[] };
const enter = (p: { fase1: readonly string[]; oitavas: readonly string[] }): Entrant[] => [...p.fase1.map((teamId) => ({ teamId, pool: 'fase1' })), ...p.oitavas.map((teamId) => ({ teamId, pool: 'oitavas' }))].map((e, i) => ({ ...e, seed: i + 1, country: e.teamId.slice(0, 3) }));
const of = (p: Progress, stage: string): string[][] => p.stages.find((s) => s.key === stage)!.ties.map((t) => [t.homeTeamId, t.awayTeamId]);
/** Joga fase a fase com o placar que `goals` der a cada clube. */
function play(entrants: Entrant[], goals: (team: string, stage: string, home: boolean) => number): Progress {
  let p = progress(CONCACAF_CHAMPIONS, entrants, 5n, []);
  for (let n = 0; !p.finished && n < 8; n++) p = progress(CONCACAF_CHAMPIONS, entrants, 5n, p.games.map((g): StageResult => ({ round: g.round, slot: g.slot, leg: g.leg, homeScore: goals(g.homeTeamId, g.stage, true), awayScore: goals(g.awayTeamId, g.stage, false), penalties: [5, 4] })));
  return p;
}

test('Concacaf de 2027: os confrontos publicados, da primeira fase às semifinais', () => {
  const all = enter(real);
  assert.equal(new Set(all.map((e) => e.teamId)).size, 27);
  // Quem joga a ida em casa vem primeiro. Todos os que recebem a volta passam: a chave fica à vista.
  const strong = new Set(real.fase1.filter((_, i) => i % 2 === 0)), p = play(all, (t) => (strong.has(t) || real.oitavas.includes(t) ? 2 : 0));
  assert.deepEqual(of(p, 'fase1'), [
    ['crc-cartagines', 'usa-inter-miami-cf'], ['hon-motagua', 'usa-st-louis-city-sc'], ['can-cavalry-fc', 'mex-tigres-uanl'], ['hon-olimpia', 'mex-leon'], ['can-forge-fc', 'mex-america'], ['jam-portmore-united', 'mex-pumas-unam'],
    ['usa-new-england-revolution', 'usa-nashville-sc'], ['can-atletico-ottawa', 'mex-monterrey'], ['crc-saprissa', 'mex-guadalajara'], ['hai-violette-ac', 'mex-pachuca'], ['hon-marathon', 'usa-fc-dallas']]);
  assert.deepEqual(of(p, 'oitavas'), [
    ['usa-inter-miami-cf', 'mex-cruz-azul'], ['usa-st-louis-city-sc', 'jam-mount-pleasant'], ['mex-leon', 'mex-tigres-uanl'], ['mex-america', 'crc-alajuelense'],
    ['mex-pumas-unam', 'mex-toluca'], ['mex-monterrey', 'usa-nashville-sc'], ['mex-pachuca', 'mex-guadalajara'], ['usa-fc-dallas', 'usa-vancouver-whitecaps-fc']]);
  assert.deepEqual([p.finished, p.games.length], [true, 2 * (11 + 8 + 4 + 2) + 1]);
});

test('Concacaf: das quartas em diante decide em casa quem somou mais, sem contar a primeira fase', () => {
  // América vence tudo por pouco; Alajuelense, por muito. A primeira fase do América, com sete gols por jogo, não conta.
  const p = play(enter(real), (t, stage, home) => (t === 'mex-america' ? (stage === 'fase1' ? 7 : 2) : t === 'mex-tigres-uanl' ? (stage === 'oitavas' ? 4 : 3) : t === 'usa-vancouver-whitecaps-fc' ? 1 + Number(home) : 0));
  const last = (stage: string): string[] => of(p, stage).map(([, second]) => second!);
  assert.ok(last('quartas').includes('mex-tigres-uanl'), 'mais saldo nas oitavas');
  assert.deepEqual(of(p, 'final')[0]![0], 'mex-tigres-uanl', 'a final é na casa da melhor campanha');
  assert.equal(p.championTeamId, 'mex-tigres-uanl');
});

test('chave numerada e mando pela campanha: regulamento que não fecha é recusado', () => {
  const swap = (key: string, more: Partial<KnockoutStage>): Regulation => ({ ...CONCACAF_CHAMPIONS, stages: CONCACAF_CHAMPIONS.stages.map((s) => (s.key === key ? { ...s, ...more } as KnockoutStage : s)) });
  assert.equal(stageSizes(CONCACAF_CHAMPIONS).get('oitavas'), 16);
  const seats = (CONCACAF_CHAMPIONS.stages[1] as KnockoutStage).seats!;
  for (const bad of [seats.slice(1), [...seats.slice(1), [1, 1]], [...seats.slice(1), [17, 1]]] as (readonly (readonly [number, number])[])[]) assert.throws(() => stageSizes(swap('oitavas', { seats: bad })), /chave inválida/);
  assert.throws(() => stageSizes(swap('quartas', { seats })), /chave inválida/);
  for (const record of [[], ['quartas'], ['grupos']]) assert.throws(() => stageSizes(swap('quartas', { host: { record } })), /mando inválido/);
});

test('sorteio das temporadas seguintes: os mais fortes decidem em casa, os três primeiros nos lugares de cabeça, e sem jogo do mesmo país se der', () => {
  const teams = [...real.fase1.filter((_, i) => i % 2 === 0), ...real.oitavas, ...real.fase1.filter((_, i) => i % 2 === 1)].map((id) => ({ id, country: id.slice(0, 3) }));
  const strong = teams.filter((t) => !real.oitavas.includes(t.id)).slice(0, 11).map((t) => t.id), seen = new Set<string>();
  for (let n = 0; n < 40; n++) {
    const rng = new Rng(`concacaf/${n}`), p = drawConcacaf(teams, real.oitavas, (l) => rng.shuffle(l)), hosts = p.fase1.filter((_, i) => i % 2 === 0), guests = p.fase1.filter((_, i) => i % 2 === 1);
    assert.deepEqual([[...hosts].sort(), new Set(p.fase1).size, [...p.oitavas].sort()], [[...strong].sort(), 22, [...real.oitavas].sort()]);
    assert.deepEqual([3, 7, 9].map((i) => hosts[i - 1]!).sort(), strong.slice(0, 3).sort());
    assert.ok(hosts.every((h, i) => h.slice(0, 3) !== guests[i]!.slice(0, 3)));
    seen.add(p.fase1.join());
  }
  assert.ok(seen.size > 35);
});

test('no mundo real: a copa nas datas, um ano de resultados no México, na MLS e nela, e a edição seguinte com quem se classificou', async (t) => {
  const db = await freshDb(t), u = await foundUniverse(db, 'real', 7, { name: 'Concacaf', leagues: ['CONCACAF'] }), name = CONCACAF_CHAMPIONS.name;
  const all = async <T extends object>(sql: string, args: unknown[] = []): Promise<T[]> => (await db.query<T>(sql, args)).rows;
  const edition = (season: string) => all<{ team: string; club: string; code: string; pool: string; champion: boolean }>(
    `SELECT x.team_id::text team, k.name club, x.country code, x.pool, x.team_id = e.champion_team_id champion FROM competitions.entry x JOIN competitions.edition e ON e.id = x.edition_id JOIN competitions.competition c ON c.id = e.competition_id
     JOIN clubs.team m ON m.id = x.team_id JOIN clubs.club k ON k.id = m.club_id WHERE c.name = $1 AND e.season = $2 ORDER BY x.seed`, [name, season]);
  const ask = { universeId: u.universeId, season: '2027', nextSeason: '2028', seed: '7' };
  await inTx(db, async (tx) => {
    const queue = (await tx.query<Omit<GameResult, 'homeScore' | 'awayScore'>>(
      `SELECT f.edition_id "editionId", f.round, f.slot, f.attempt, f.home_team_id "homeTeamId", f.away_team_id "awayTeamId" FROM calendar.fixture f JOIN competitions.edition e ON e.id = f.edition_id
       JOIN competitions.competition c ON c.id = e.competition_id LEFT JOIN world.country k ON k.id = c.country_id WHERE c.name = $1 OR (c.tier = 1 AND k.code IN ('MEX', 'USA')) ORDER BY f.world_day, f.id`, [name])).rows;
    for (const [i, g] of queue.entries()) for (const o of await recordResult(tx, { ...g, homeScore: (i + 1) * 7919 % 4, awayScore: ((i + 1) * 7919 >> 3) % 3 }))
      queue.push(...o.games.map((x) => ({ editionId: o.editionId, round: x.round, slot: x.slot, attempt: x.attempt, homeTeamId: x.homeTeamId, awayTeamId: x.awayTeamId })));
  });
  const days = await all<{ stage: string; n: number; off: number }>(
    `SELECT f.stage, count(*)::int n, max((SELECT min(abs(f.world_day - x)) FROM unnest(d.days) x))::int off FROM calendar.fixture f JOIN calendar.stage_days d ON d.edition_id = f.edition_id AND d.stage = f.stage
     JOIN competitions.edition e ON e.id = f.edition_id JOIN competitions.competition c ON c.id = e.competition_id WHERE c.name = $1 GROUP BY 1 ORDER BY min(f.world_day)`, [name]);
  // As fases seguintes são marcadas pelo relógio do mundo, que aqui não anda: ver a data delas em windowOf.
  assert.deepEqual(days, [{ stage: 'fase1', n: 22, off: 0 }]);
  assert.deepEqual((await all<{ n: number }>(`SELECT count(*)::int n FROM competitions.result r JOIN competitions.edition e ON e.id = r.edition_id JOIN competitions.competition c ON c.id = e.competition_id WHERE c.name = $1 GROUP BY r.round ORDER BY r.round`, [name])).map((x) => x.n), [22, 16, 8, 4, 1]);
  assert.deepEqual(await all(`SELECT 1 FROM (SELECT world_day - lag(world_day) OVER (PARTITION BY team_id ORDER BY world_day) gap FROM calendar.team_day) g WHERE gap < 3`), []);
  assert.deepEqual([await inTx(db, (tx) => openNextConcacaf(tx, ask)), await inTx(db, (tx) => openNextConcacaf(tx, ask))], [1, 0]);
  const [before, after] = [await edition('2027'), await edition('2028')], count = (l: typeof before): Record<string, number> => l.reduce<Record<string, number>>((o, x) => ({ ...o, [x.code]: (o[x.code] ?? 0) + 1 }), {});
  assert.deepEqual([after.length, new Set(after.map((x) => x.team)).size, count(after)], [27, 27, count(before)]);
  const champion = before.find((x) => x.champion)!, direct = after.filter((x) => x.pool === 'oitavas');
  assert.ok(direct.some((x) => x.team === champion.team), 'o campeão volta nas oitavas');
  assert.equal(direct.length, 5);
  // México e Estados Unidos: os primeiros da liga, com a vaga do campeão dentro da conta. Países sem liga: os mesmos clubes.
  for (const code of ['MEX', 'USA']) {
    const order = (await all<{ team: string }>(`SELECT s.team_id::text team FROM competitions.final_standing s JOIN competitions.edition e ON e.id = s.edition_id JOIN competitions.competition c ON c.id = e.competition_id JOIN world.country k ON k.id = c.country_id
      WHERE k.code = $1 AND c.tier = 1 AND e.season = '2027' ORDER BY s.position`, [code])).map((x) => x.team), n = count(before)[code]!;
    assert.ok(order.length >= n, code);
    assert.deepEqual(after.filter((x) => x.code === code).map((x) => x.team).sort(), [...new Set([...(champion.code === code ? [champion.team] : []), ...order])].slice(0, n).sort(), code);
  }
  const same = (l: typeof before): string[] => l.filter((x) => !['MEX', 'USA'].includes(x.code)).map((x) => x.team).sort();
  assert.deepEqual(same(after), same(before));
});
