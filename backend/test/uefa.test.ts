import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { regulations } from '../src/modules/competitions/contract.ts';
import { drawPots, POTS } from '../src/modules/competitions/pots.ts';
import { progress, type Entrant, type Opening, type StageResult } from '../src/modules/competitions/tournament.ts';
import { continental } from '../src/app/universe/clubs/index.ts';
import { placesOf } from '../src/app/world/uefa.ts';

const { UEFA } = regulations;
interface File { competitions: { competition: string; results: [string, string, number, number][]; fixtures: [string, string][][] }[] }
const real = JSON.parse(readFileSync(new URL('../src/app/universe/clubs/results/uefa-2027.json', import.meta.url), 'utf8')) as File;
const idsOf = (name: string): string[] => continental('UEFA').competitions.find((c) => c.competition === name)!.entries['fase_liga']!;
const entrantsOf = (name: string): Entrant[] => idsOf(name).map((teamId, i) => ({ teamId, pool: 'clubes', seed: i + 1, country: teamId.slice(0, 3) }));
/** Joga tudo com placares tirados de uma conta simples; o mandante do último jogo ganha a disputa. */
function play(r: regulations.Published, entrants: Entrant[], seed: bigint, opening: Opening | null = null) {
  const results: StageResult[] = [];
  for (;;) {
    const p = progress(r, entrants, seed, results, opening), done = new Set(results.map((x) => `${x.round}/${x.slot}/${x.leg}`)), left = p.games.filter((g) => !done.has(`${g.round}/${g.slot}/${g.leg}`));
    if (p.championTeamId) return p;
    assert.ok(left.length, 'o torneio parou');
    for (const g of left) { const n = Number(seed) + g.round * 7 + g.slot * 13 + g.leg * 5; results.push({ round: g.round, slot: g.slot, leg: g.leg, homeScore: n % 4, awayScore: (n >> 2) % 3, penalties: [5, 4] }); }
  }
}

test('Uefa: as tabelas dos potes dão a cada clube um jogo por rodada e os rivais certos', () => {
  for (const [key, each] of [['4x9', 2], ['6x6', 1]] as const) {
    const [pots, size] = key.split('x').map(Number) as [number, number], rounds = POTS[key]!, met = Array.from({ length: 36 }, () => [] as { rival: number; home: boolean }[]);
    assert.equal(rounds.length, pots * each);
    for (const r of rounds) {
      assert.equal(new Set(r.flat()).size, 36);
      for (const [h, a] of r) { met[h]!.push({ rival: a, home: true }); met[a]!.push({ rival: h, home: false }); }
    }
    for (const games of met) {
      assert.equal(new Set(games.map((g) => g.rival)).size, games.length);
      assert.equal(games.filter((g) => g.home).length, games.length / 2);
      for (let p = 0; p < pots; p++) {
        const own = games.filter((g) => Math.floor(g.rival / size) === p);
        assert.equal(own.length, each);
        if (each === 2) assert.equal(own.filter((g) => g.home).length, 1);
      }
    }
  }
});

test('Uefa: no sorteio ninguém enfrenta clube do próprio país nem mais de dois de outro', () => {
  for (const r of UEFA) for (let seed = 1n; seed <= 25n; seed++) {
    const e = entrantsOf(r.name), country = new Map(e.map((x) => [x.teamId, x.country])), pots = r.pools['clubes']! / 36 && (r.stages[0] as { groups: number }).groups;
    const met = new Map<string, string[]>();
    for (const g of drawPots(POTS[`${pots}x${36 / pots}`]!, e.map((x) => x.teamId), pots, (t) => country.get(t)!, seed).flat()) for (const [a, b] of [[g.home, g.away], [g.away, g.home]] as const) met.set(a, [...(met.get(a) ?? []), country.get(b)!]);
    for (const [t, l] of met) {
      assert.ok(!l.includes(country.get(t)!), `${r.name} ${seed}: ${t}`);
      for (const c of l) assert.ok(l.filter((x) => x === c).length <= 2, `${r.name} ${seed}: ${t} contra ${c}`);
    }
  }
});

test('Uefa: a classificação real de dezembro de 2026 sai dos placares guardados, e o torneio segue até o campeão', () => {
  const top = { 'Liga dos Campeões da UEFA': ['esp-real-madrid', 'esp-barcelona', 'fra-paris-saint-germain'], 'Liga Europa da UEFA': ['ita-juventus', 'ger-bayer-leverkusen', 'por-benfica'], 'Liga Conferência da UEFA': ['fra-monaco', 'ger-sc-freiburg', 'ita-atalanta', 'sui-lugano'] } as Record<string, string[]>;
  for (const r of UEFA) {
    const c = real.competitions.find((x) => x.competition === r.name)!, e = entrantsOf(r.name), at = new Map(e.map((x) => [x.teamId, x.seed]));
    const opening: Opening = { played: c.results.map(([h, a, x, y]) => [at.get(h)!, at.get(a)!, x, y]), rounds: c.fixtures.map((f) => f.map(([h, a]) => [at.get(h)!, at.get(a)!])) };
    assert.equal(c.results.length, 108);
    const now = progress(r, e, 3n, [], opening);
    assert.deepEqual(now.stages[0]!.groups[0]!.slice(0, top[r.name]!.length).map((s) => s.teamId), top[r.name]);
    const end = play(r, e, 3n, opening);
    assert.equal(end.stages.length, 6);
    // Do 25º ao 36º, ninguém passa.
    const table = end.stages[0]!.groups[0]!.map((s) => s.teamId), alive = new Set(end.stages.slice(1).flatMap((s) => s.ties.flatMap((t) => [t.homeTeamId, t.awayTeamId])));
    assert.deepEqual([...alive].sort(), table.slice(0, 24).sort());
  }
});

test('Uefa: a repescagem e as oitavas cruzam as posições do regulamento, e os quatro primeiros ficam separados até as quartas', () => {
  const r = UEFA[0], e = entrantsOf(r.name);
  for (let seed = 1n; seed <= 12n; seed++) {
    const p = play(r, e, seed), place = new Map(p.stages[0]!.groups[0]!.map((s) => [s.teamId, s.position]));
    const of = (k: string): [number, number][] => p.stages.find((s) => s.key === k)!.ties.map((t) => [place.get(t.homeTeamId)!, place.get(t.awayTeamId)!].sort((a, b) => a - b) as [number, number]);
    const pair = (n: number): number => Math.floor((n - 1) / 2);
    // Pares 9-10, 11-12, 13-14, 15-16 contra 23-24, 21-22, 19-20, 17-18.
    for (const [a, b] of of('repescagem')) assert.equal(pair(a) + pair(b), 15);
    // 1º e 2º pegam quem saiu de 15-16 contra 17-18.
    for (const [a, b] of of('oitavas')) assert.equal(pair(a), 7 - (pair(b) > 7 ? 15 - pair(b) : pair(b)));
    // Volta na casa de quem fez melhor campanha.
    for (const t of p.stages.find((s) => s.key === 'oitavas')!.ties) assert.ok(place.get(t.homeTeamId)! > place.get(t.awayTeamId)!);
  }
});

test('Uefa: vagas de um país vão pela liga, pela copa e pelos títulos europeus, sem clube repetido', () => {
  const order = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
  assert.deepEqual(placesOf(order, [2, 1, 1], { top: [], second: [] }), [['a', 'b'], ['c'], ['d']]);
  assert.deepEqual(placesOf(order, [2, 1, 1], { top: [], second: ['z'] }), [['a', 'b'], ['z'], ['c']]);
  assert.deepEqual(placesOf(order, [2, 1, 1], { top: ['h'], second: ['a'] }), [['a', 'h'], ['b'], ['c']]);
  assert.deepEqual(placesOf(order, [2, 0, 1], { top: ['a'], second: ['g'] }), [['b', 'a'], [], ['g']]);
});
