import test from 'node:test';
import assert from 'node:assert/strict';
import { coinToss, cupFirstRound, cupRounds, doubleRoundRobin, hash64, shuffle } from '../src/modules/competitions/draw.ts';
import { rank, type Score, type Tiebreaker } from '../src/modules/competitions/standings.ts';
import { placeRounds, toDay, toIso } from '../src/modules/calendar/dates.ts';

const ids = (n: number) => Array.from({ length: n }, (_, i) => `t${i + 1}`);
const sizes = Array.from({ length: 23 }, (_, i) => i + 2);

test('turno e returno de 2 a 24 equipes: todos contra todos, mando equilibrado, no máximo 2 mandos seguidos', () => {
  for (const n of sizes) {
    const teams = ids(n), rounds = doubleRoundRobin(teams);
    assert.equal(rounds.length, 2 * (n % 2 ? n : n - 1));
    const seen = new Set<string>(), venues = new Map(teams.map((t) => [t, '']));
    for (const [r, games] of rounds.entries()) {
      const playing = games.flatMap((g) => [g.home, g.away]);
      assert.equal(playing.length, n - (n % 2), `${n} equipes, rodada ${r}`);
      assert.equal(new Set(playing).size, playing.length);
      for (const g of games) {
        seen.add(`${g.home}-${g.away}`);
        venues.set(g.home, `${venues.get(g.home)!}H`); venues.set(g.away, `${venues.get(g.away)!}A`);
      }
      if (r === rounds.length / 2 - 1) {
        assert.equal(new Set([...seen].map((k) => k.split('-').sort().join())).size, n * (n - 1) / 2, 'o turno já tem todos os confrontos');
        for (const v of venues.values()) assert.ok(Math.abs(2 * v.split('H').length - 2 - v.length) <= 1, `${n}: turno desequilibrado ${v}`);
      }
    }
    assert.equal(seen.size, n * (n - 1));
    for (const v of venues.values()) {
      assert.equal(v.split('H').length - 1, n - 1);
      assert.doesNotMatch(v, /HHH|AAA/, `${n} equipes: ${v}`);
    }
  }
});

test('chave de copa de 2 a 64: folga para os mais fortes, favoritos separados, mesma semente mesma chave', () => {
  for (let n = 2; n <= 64; n++) {
    const teams = ids(n), pairs = cupFirstRound(teams, 99n), size = 2 ** cupRounds(n), byes = size - n;
    assert.ok(size >= n && size / 2 < n);
    assert.equal(pairs.length, size / 2);
    assert.deepEqual(pairs.flatMap((p) => (p.away === null ? [p.home] : [p.home, p.away])).sort(), [...teams].sort());
    assert.deepEqual(pairs.filter((p) => p.away === null).map((p) => p.home).sort(), teams.slice(0, byes).sort());
    assert.deepEqual(cupFirstRound(teams, 99n), pairs);
    // Se o mais forte sempre vence, os 2^k primeiros são exatamente os que restam (até o número de cabeças de chave).
    const heads = Math.max(byes, Math.floor(size / 4), 1);
    let alive = pairs.map((p) => Math.min(...[p.home, p.away ?? p.home].map((t) => Number(t.slice(1)))));
    for (; alive.length > 1; alive = Array.from({ length: alive.length / 2 }, (_, i) => Math.min(alive[2 * i]!, alive[2 * i + 1]!)))
      if (alive.length <= heads) assert.deepEqual([...alive].sort((a, b) => a - b), Array.from({ length: alive.length }, (_, i) => i + 1), `${n}`);
  }
  const draws = new Set(Array.from({ length: 50 }, (_, i) => JSON.stringify(cupFirstRound(ids(16), BigInt(i)))));
  assert.ok(draws.size > 45, 'sementes diferentes sorteiam chaves diferentes');
});

test('gerador tem valores fixos e sorteios equilibrados', () => {
  // SplitMix64 publicado: primeiro valor da semente 0.
  assert.equal(hash64(0n), 0xe220a8397b1dcdafn);
  assert.deepEqual(shuffle([1, 2, 3, 4, 5, 6, 7, 8], 7n), shuffle([1, 2, 3, 4, 5, 6, 7, 8], 7n));
  const first = [0, 0, 0, 0], N = 4000;
  let heads = 0;
  for (let i = 0; i < N; i++) { first[shuffle([0, 1, 2, 3], BigInt(i))[0]!]!++; if (coinToss('a', 'b', BigInt(i), 1, 1) === 'a') heads++; }
  for (const c of [...first.map((x) => x * 4), heads * 2]) assert.ok(Math.abs(c - N) < N * 0.12, `${c}`);
});

test('datas: dentro da janela, descanso respeitado também contra outras competições, ordem das rodadas mantida', () => {
  assert.equal(toIso(toDay('2028-02-29') + 1), '2028-03-01');
  for (const n of sizes) for (const rest of [1, 3, 5]) {
    const teams = ids(n), rounds = doubleRoundRobin(teams).map((g) => g.map((x) => [x.home, x.away] as const));
    const first = 1000, last = first + rounds.length * (2 * rest + 1);
    const busy = new Map(teams.map((t, i) => [t, [first + 7 + (i % 3), last - 4]] as const));
    const targets = rounds.map((_, r) => first + Math.floor(r * (last - first) / Math.max(rounds.length - 1, 1)));
    const days = placeRounds({ rounds, busy, first, last, targets, rest });
    assert.ok(days, `${n} equipes, descanso ${rest}`);
    const agenda = new Map(teams.map((t) => [t, [] as number[]]));
    for (const [r, games] of rounds.entries()) for (const [g, pair] of games.entries()) for (const t of pair) agenda.get(t)!.push(days[r]![g]!);
    for (const [t, own] of agenda) {
      assert.deepEqual(own, [...own].sort((a, b) => a - b), 'rodadas em ordem');
      assert.ok(own.every((d) => d >= first && d <= last));
      for (const [i, d] of own.entries()) assert.ok([...own.slice(i + 1), ...busy.get(t)!].every((o) => Math.abs(o - d) >= rest), `${n}/${rest} ${t}: ${own}`);
    }
  }
});

test('datas: limite exato da janela, jogos separados quando a rodada não cabe em um dia, e recusa honesta', () => {
  const rounds = doubleRoundRobin(ids(4)).map((g) => g.map((x) => [x.home, x.away] as const));
  const slate = { rounds, busy: new Map<string, number[]>(), first: 0, targets: [0, 0, 0, 0, 0, 0], rest: 3 };
  assert.deepEqual(placeRounds({ ...slate, last: 15 })!.map((d) => d[0]), [0, 3, 6, 9, 12, 15]);
  assert.equal(placeRounds({ ...slate, last: 14 }), null);
  // a e b só podem no dia 0; c e d, só no dia 1.
  const split = placeRounds({ rounds: [[['a', 'b'], ['c', 'd']]], busy: new Map([['a', [1]], ['c', [0]]]), first: 0, last: 1, targets: [0], rest: 1 });
  assert.deepEqual(split, [[0, 1]]);
});

test('datas: um clube ocupado só tira o próprio jogo da data-base, e as rodadas seguintes ficam', () => {
  const rounds = doubleRoundRobin(ids(4)).map((g) => g.map((x) => [x.home, x.away] as const)), targets = [0, 4, 8, 12, 16, 20];
  const slate = { rounds, busy: new Map([['t1', [4, 8]]]), first: 0, last: 30, targets, rest: 3, drift: 1, postpone: true };
  const days = placeRounds(slate)!, moved = days.flatMap((r, i) => r.flatMap((d, k) => (d === targets[i] ? [] : [{ teams: rounds[i]![k]!, d }])));
  assert.equal(moved.length, 2);
  assert.ok(moved.every((m) => m.teams.includes('t1') && m.d > 20));
  // Sem lugar depois, o jogo é antecipado; sem lugar nenhum, a recusa é do conjunto.
  const one = { rounds: [[['a', 'b'] as const]], first: 0, targets: [6], rest: 3, drift: 1, postpone: true };
  assert.deepEqual(placeRounds({ ...one, last: 9, busy: new Map([['a', [7]]]) }), [[4]]);
  assert.equal(placeRounds({ ...one, last: 8, first: 5, busy: new Map([['a', [7]]]) }), null);
});

const g = (h: string, a: string, hs: number, as: number): Score => ({ homeTeamId: h, awayTeamId: a, homeScore: hs, awayScore: as });
const order = (teams: string[], scores: Score[], tiebreakers: Tiebreaker[], seed = 1n) =>
  rank(teams.map((teamId, i) => ({ teamId, seed: i + 1 })), scores, { pointsWin: 3, pointsDraw: 1, tiebreakers }, seed);
const names = (...a: Parameters<typeof order>) => order(...a).map((s) => s.teamId).join('');

test('cada critério de desempate decide sozinho, e na ordem do regulamento', () => {
  // A e B com 3 pontos: saldo A +2 (2-0), B +1 (5-4).
  const s1 = [g('A', 'C', 2, 0), g('B', 'D', 5, 4)];
  assert.match(names(['B', 'A', 'C', 'D'], s1, ['goal_difference']), /^AB/);
  assert.match(names(['A', 'B', 'C', 'D'], s1, ['goals_for']), /^BA/);
  assert.match(names(['A', 'B', 'C', 'D'], s1, ['goals_for', 'goal_difference']), /^BA/);
  // Saldo igual, gols pró diferentes.
  assert.match(names(['A', 'B', 'C', 'D'], [g('A', 'C', 1, 0), g('B', 'D', 3, 2)], ['goal_difference', 'goals_for']), /^BA/);
  // A: uma vitória e duas derrotas; B: três empates.
  const s2 = [g('A', 'C', 1, 0), g('A', 'D', 0, 1), g('E', 'A', 1, 0), g('B', 'C', 0, 0), g('B', 'D', 0, 0), g('E', 'B', 0, 0)];
  const w = order(['B', 'A', 'C', 'D', 'E'], s2, ['wins']);
  assert.ok(w.findIndex((x) => x.teamId === 'A') < w.findIndex((x) => x.teamId === 'B'));
  assert.equal(w.find((x) => x.teamId === 'A')!.points, w.find((x) => x.teamId === 'B')!.points);
});

test('confronto direto é mini-tabela entre todos os empatados, não duelo a duelo', () => {
  // Três com 6 pontos no total. Entre eles: A vence B e C por 1, C vence B por 3 e perde de A.
  const scores = [g('A', 'B', 1, 0), g('A', 'C', 1, 0), g('C', 'B', 3, 0), g('B', 'D', 1, 0), g('D', 'B', 0, 1), g('C', 'D', 1, 0), g('D', 'A', 9, 0)];
  const t = order(['B', 'C', 'A', 'D'], scores, ['head_to_head']);
  assert.deepEqual(t.slice(0, 3).map((s) => [s.teamId, s.points, s.byLot]), [['A', 6, false], ['C', 6, false], ['B', 6, false]]);
  // Com saldo primeiro, a goleada sofrida de D derruba A.
  assert.equal(names(['B', 'C', 'A', 'D'], scores, ['goal_difference', 'head_to_head']).slice(0, 3), 'CBA');
  // Ciclo perfeito: a mini-tabela não separa, sobra o sorteio.
  const cycle = order(['A', 'B', 'C'], [g('A', 'B', 1, 0), g('B', 'C', 1, 0), g('C', 'A', 1, 0)], ['head_to_head']);
  assert.ok(cycle.every((s) => s.byLot));
});

test('sorteio: depende só da semente e da inscrição, nunca da ordem de leitura; e muda com a semente', () => {
  const e = ids(5).map((teamId, i) => ({ teamId, seed: i + 1 }));
  const rule = { pointsWin: 3, pointsDraw: 1, tiebreakers: [] };
  const run = (seed: bigint, list = e) => rank(list, [], rule, seed).map((s) => s.teamId).join();
  assert.equal(run(5n), run(5n, [...e].reverse()));
  assert.ok(new Set(Array.from({ length: 20 }, (_, i) => run(BigInt(i)))).size > 10);
  const leaders = Array.from({ length: 2000 }, (_, i) => rank(e, [], rule, BigInt(i))[0]!.teamId);
  for (const { teamId } of e) assert.ok(Math.abs(leaders.filter((x) => x === teamId).length - 400) < 80);
});
