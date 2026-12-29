import test from 'node:test';
import assert from 'node:assert/strict';
import { decodeFrame, EngineSession, runMatch, type EngineInput, type EnginePlayer } from '../src/modules/engine/contract.ts';
import { completeMatch } from '../src/modules/matches/contract.ts';
import { freshDb, seed } from './support.ts';

const player = (level: number): EnginePlayer => ({
  maxSpeed: 8.3, accel: 4.6, stamina: level,
  skills: { strength: level, passing: level, dribbling: level, finishing: level, tackling: level, positioning: level, goalkeeping: level, composure: level, height: 1.82 },
});
const input = (n: number, home: number, away: number): EngineInput => ({
  seed: String(n), pitchLength: 105, pitchWidth: 68, halfSeconds: 2700, maxSubs: 5, surface: 'dry_grass',
  rosters: [Array.from({ length: 16 }, () => player(home)), Array.from({ length: 16 }, () => player(away))], commands: [],
});

test('90 minutos: placar, súmula e estatísticas dizem a mesma coisa', async () => {
  const played = await Promise.all([1, 2, 3, 4].map((n) => runMatch(input(n, 0.7, 0.6))));
  for (const r of played) {
    assert.equal(r.ticks, 270_000);
    for (const t of [0, 1] as const) {
      const goals = r.events.filter((e) => e.type === 'goal' && e.team === t);
      assert.equal(goals.length, r.score![t]);
      assert.equal(goals.filter((e) => !/ own=1/.test(e.detail)).length, r.players![t].reduce((n, p) => n + p.goals, 0));
      assert.equal(r.players![t].length, 16);
      assert.ok(r.possession![t] > 0);
    }
    for (const e of r.events.filter((x) => x.type === 'goal')) assert.match(e.detail, /^player=\d+ x=-?\d+ y=-?\d+/);
  }
  assert.ok(played.some((r) => r.score![0] + r.score![1] > 0));
});

test('atributos chegam ao motor, e o placar do quadro é o da partida', async () => {
  const [even, better] = await Promise.all([runMatch(input(9, 0.6, 0.6)), runMatch(input(9, 0.9, 0.6))]);
  assert.notEqual(even.hash, better.hash);
  const s = await EngineSession.open(input(9, 0.6, 0.6));
  try {
    const end = await s.advance(270_000);
    const f = decodeFrame(Buffer.from(end.snapshot, 'hex'));
    assert.equal(end.hash, even.hash);
    assert.deepEqual(f.score, even.score);
    assert.equal(f.players.length, 22 - even.events.filter((e) => e.type === 'red_card').length);
  } finally { await s.close(); }
});

test('a súmula do jogo é gravada no banco', async (t) => {
  const db = await freshDb(t);
  const s = await seed(db, 'men_first', { half: 600, l: 105, w: 68 });
  await completeMatch(db, s.match);
  const { rows } = await db.query<{ type: string }>('SELECT DISTINCT type FROM matches.match_event');
  const types = rows.map((r) => r.type);
  for (const k of ['match_started', 'throw_in', 'shot', 'half_time', 'full_time']) assert.ok(types.includes(k), k);
});
