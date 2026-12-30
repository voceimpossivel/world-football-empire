import test from 'node:test';
import assert from 'node:assert/strict';
import { decodeFrame, EngineSession, runMatch, type EngineInput, type EnginePlayer } from '../src/modules/engine/contract.ts';
import { completeMatch } from '../src/modules/matches/contract.ts';
import { engineInput, lockMatch } from '../src/modules/matches/service.ts';
import { inTx } from '../src/platform/db.ts';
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
    const added = r.events.filter((e) => e.type === 'stoppage_time').reduce((n, e) => n + 50 * Number(/seconds=(\d+)/.exec(e.detail)![1]), 0);
    assert.ok(added > 0 && r.ticks >= 270_000 + added && r.ticks < 270_000 + added + 12_000, `${r.ticks} ticks, ${added} anunciados`);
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
    let end = await s.advance(270_000);
    while (!end.finished) end = await s.advance(s.totalTicks);
    assert.equal(end.tick, even.ticks);
    const f = decodeFrame(Buffer.from(end.snapshot, 'hex'));
    assert.equal(end.hash, even.hash);
    assert.deepEqual(f.score, even.score);
    assert.equal(f.players.length, 22 - even.events.filter((e) => e.type === 'red_card').length);
    // Regras 6: o quadro diz de quem é a bola. No fim do jogo ela pode ou não ter dono.
    assert.ok(f.owner === null || (f.owner! >= 0 && f.owner! < 22));
    assert.equal(decodeFrame(Buffer.from(end.snapshot, 'hex').subarray(0, -3)).owner, undefined); // motor antigo, sem o campo
  } finally { await s.close(); }
});

test('moral, fôlego e torcida gravados na partida chegam ao motor', async (t) => {
  const db = await freshDb(t), s = await seed(db, 'men_first', { half: 60, l: 105, w: 68 });
  const set = (sql: string) => inTx(db, async (tx) => { await tx.query('SET LOCAL session_replication_role = replica'); await tx.query(sql); }); // a escalação só se grava uma vez
  await set(`UPDATE matches.lineup SET strength = .6, passing = .6, dribbling = .6, finishing = .6, tackling = .6, positioning = .6, goalkeeping = .6, composure = .6, height_m = 1.8`);
  const read = () => inTx(db, async (tx) => engineInput(tx, await lockMatch(tx, s.match)));
  const plain = await read();
  assert.equal(plain.crowd, 0);
  await set('UPDATE matches.lineup SET morale = -.5, condition = .7 WHERE side = 1');
  await set('UPDATE matches.match SET crowd = 1');
  const told = await read();
  assert.deepEqual([told.crowd, told.rosters[0][0]!.morale, told.rosters[1][0]!.morale, told.rosters[1][0]!.condition], [1, undefined, -.5, .7]);
  const [a, b, neutral] = await Promise.all([runMatch(plain), runMatch(told), runMatch({ ...plain, crowd: 0, rosters: plain.rosters.map((r) => r.map((p) => ({ ...p, morale: 0, condition: 1 }))) as EngineInput['rosters'] })]);
  assert.notEqual(a.hash, b.hash);
  assert.equal(a.hash, neutral.hash, 'sem informação vale o neutro');
  await assert.rejects(set('UPDATE matches.lineup SET morale = 1.5'), /check/);
  await set('UPDATE matches.match SET var = true');
  await assert.rejects(db.query('UPDATE matches.match SET var = false'), /immutable/);
  await assert.rejects(db.query('UPDATE matches.match SET crowd = 0'), /immutable/);
  const video = await read();
  assert.equal(video.var, true);
  assert.notEqual((await runMatch(video)).hash, b.hash);
});

test('com VAR, toda revisão tem decisão e o gol só entra na súmula depois dela', async () => {
  const played = await Promise.all(Array.from({ length: 12 }, (_, i) => runMatch({ ...input(i + 1, 0.6, 0.6), var: true })));
  const events = played.flatMap((r) => r.events), count = (type: string) => events.filter((e) => e.type === type).length;
  assert.ok(count('var_check') > 0);
  assert.equal(count('var_check'), count('var_decision'));
  assert.equal(count('goal'), played.reduce((n, r) => n + r.score![0] + r.score![1], 0));
  for (const e of events.filter((x) => x.type === 'var_decision')) assert.match(e.detail, /^reason=(goal|penalty|red_card) of=\d+ player=\d+ result=(confirmed|overturned)( x=-?\d+ y=-?\d+)?$/);
});

test('a súmula do jogo é gravada no banco', async (t) => {
  const db = await freshDb(t);
  const s = await seed(db, 'men_first', { half: 600, l: 105, w: 68 });
  await completeMatch(db, s.match);
  const { rows } = await db.query<{ type: string }>('SELECT DISTINCT type FROM matches.match_event');
  const types = rows.map((r) => r.type);
  for (const k of ['match_started', 'throw_in', 'shot', 'half_time', 'full_time']) assert.ok(types.includes(k), k);
});

test('mata-mata: prorrogação e pênaltis saem do motor, e o banco separa os três placares', async (t) => {
  const db = await freshDb(t), s = await seed(db, 'men_first', { half: 300, l: 105, w: 68 });
  const set = (sql: string) => inTx(db, async (tx) => { await tx.query('SET LOCAL session_replication_role = replica'); await tx.query(sql); });
  await set('UPDATE matches.match SET extra_time = true, shootout = true, aggregate_home = 1, aggregate_away = 1');
  // A primeira semente que chega aos pênaltis.
  const base = await inTx(db, async (tx) => engineInput(tx, await lockMatch(tx, s.match)));
  assert.deepEqual([base.extraTime, base.shootout, base.aggregate], [true, true, [1, 1]]);
  const tried = await Promise.all(Array.from({ length: 24 }, (_, i) => runMatch({ ...base, seed: String(i + 1) }))), i = tried.findIndex((r) => r.penalties);
  assert.ok(i >= 0, 'alguma partida foi aos pênaltis');
  assert.ok(tried.every((r) => !r.penalties || r.penalties[0] !== r.penalties[1]));
  await set(`UPDATE matches.match SET seed = ${i + 1}`);
  await completeMatch(db, s.match);
  const r = tried[i]!, m = (await db.query('SELECT * FROM matches.match')).rows[0];
  assert.equal(m.final_hash, r.hash);
  assert.deepEqual([m.home_score, m.away_score, m.home_regular_score, m.away_regular_score, m.home_penalties, m.away_penalties], [...r.score!, ...r.regularScore!, ...r.penalties!]);
  assert.equal(m.home_score, m.away_score, 'a disputa não entra no placar');
  assert.equal(r.events.filter((e) => e.type === 'goal').length, r.score![0] + r.score![1]);
  assert.equal(r.events.at(-1)!.detail, `penalties=${r.penalties!.join('-')}`);
  assert.deepEqual((await db.query(`SELECT data -> 'penalties' p FROM platform.event WHERE type = 'matches.match_completed'`)).rows[0].p, r.penalties);
  // Ao vivo e refeita do começo dão o mesmo hash: o relógio que cresce não muda a partida.
  const live = await EngineSession.open({ ...base, seed: String(i + 1) });
  try {
    const known = live.totalTicks;
    let end = await live.advance(known);
    while (!end.finished) end = await live.advance(live.totalTicks);
    assert.ok(live.totalTicks > known);
    assert.deepEqual([end.hash, end.tick], [r.hash, r.ticks]);
  } finally { await live.close(); }
  await assert.rejects(db.query('UPDATE matches.match SET shootout = false'), /closed|immutable/);
});
