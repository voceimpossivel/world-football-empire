import test from 'node:test';
import assert from 'node:assert/strict';
import { findDivergence, type EngineInput } from '../src/modules/engine/contract.ts';
import { completeMatch, submitCommand, verifyReplay } from '../src/modules/matches/contract.ts';
import { randomUUID } from 'node:crypto';
import { migrate } from '../src/platform/db.ts';
import { freshDb, seed } from './support.ts';

const player = { maxSpeed: 8, accel: 4, stamina: 0.6 };
const input = (commands: EngineInput['commands'] = [], maxSpeed = 8): EngineInput => ({
  seed: '18446744073709551615', pitchLength: 105, pitchWidth: 68, halfSeconds: 65, maxSubs: 5, surface: 'dry_grass',
  rosters: [Array.from({ length: 16 }, () => player), Array.from({ length: 16 }, (_, i) => (i === 3 ? { ...player, maxSpeed } : player))], commands,
});
const line = (tick: number, a: number) => ({ receivedTick: String(tick), team: 0, seq: 1, type: 1, a, b: 0 });

test('duas execuções iguais não divergem', async () => {
  assert.equal(await findDivergence({ input: input([line(100, 70)]) }, { input: input([line(100, 70)]) }), null);
});

test('motor desviado em 1 ulp é localizado no tick e no campo exatos', async () => {
  const drift = process.env['WFE_DRIFT_RUNNER'];
  assert.ok(drift, 'WFE_DRIFT_RUNNER não definido; use scripts/check.sh');
  const d = await findDivergence({ input: input() }, { input: input(), runner: drift });
  assert.equal(d?.tick, 1234);
  assert.equal(d.where, 'state');
  assert.deepEqual(d.fields.map((f) => f.field), ['player[1][6].pos.x']);
  assert.notEqual(d.fields[0]!.a, d.fields[0]!.b);
});

test('causa é apontada: elenco, ordem do treinador, recusa e último trecho', async () => {
  const setup = await findDivergence({ input: input() }, { input: input([], 8.000000000000002) });
  assert.deepEqual([setup?.where, setup?.fields.map((f) => f.field)], ['setup', ['roster[1][3].max_speed']]);
  // Recebido no tick 1003, vale no ponto seguro 1005 e aparece no estado seguinte.
  const order = await findDivergence({ input: input([line(1003, 70)]) }, { input: input([line(1003, 71)]) });
  assert.equal(order?.tick, 1006);
  assert.ok(order.fields.some((f) => f.field === 'tactics[0].line' && f.a === '70' && f.b === '71'));
  // Ordem recusada não muda o estado, mas é um fato da partida.
  const refused = await findDivergence({ input: input([line(1003, 999)]) }, { input: input() });
  assert.deepEqual([refused?.where, refused?.tick, refused?.fields[0]!.a], ['events', 1005, 'command_rejected 0 1 out_of_range']);
  // Recebido 10 ticks antes do fim: cai na última janela.
  const late = await findDivergence({ input: input([line(6490, 70)]) }, { input: input([line(6490, 71)]) });
  assert.equal(late?.tick, 6496);
});

test('verificação de replay: versões registradas, janela da adulteração e súmula', async (t) => {
  const db = await freshDb(t);
  const s = await seed(db);
  await submitCommand(db, { matchId: s.match, userId: s.users[0]!, side: 0, clientKey: randomUUID(), type: 1, a: 70 }, 2600);
  await completeMatch(db, s.match);
  const m = (await db.query('SELECT state_format, engine_version, engine_build, length(hashes) bytes, final_tick::int ticks FROM matches.match JOIN matches.state_track ON match_id = id')).rows[0];
  assert.deepEqual([m.state_format, m.bytes], [6, (Math.floor(m.ticks / 500) + 1) * 8]);
  assert.match(m.engine_version, /^\d+\.\d+\.\d+$/);
  assert.match(m.engine_build, /linux|windows|macos/);
  assert.equal((await verifyReplay(db, s.match)).ok, true);
  await assert.rejects(db.query('UPDATE matches.state_track SET period = 1'), /append-only/);

  const tamper = async (table: string, sql: string) => {
    await db.query(`ALTER TABLE matches.${table} DISABLE TRIGGER append_only`);
    await db.query(sql);
  };
  await tamper('match_event', `UPDATE matches.match_event SET detail = 'x' WHERE type = 'command_applied'`);
  const events = await verifyReplay(db, s.match);
  assert.equal(events.ok === false && events.reason, 'events_altered');
  await tamper('match_event', `UPDATE matches.match_event SET detail = '' WHERE type = 'command_applied'`);

  await tamper('command', 'UPDATE matches.command SET a = 71');
  const state = await verifyReplay(db, s.match);
  assert.ok(!state.ok);
  assert.equal(state.reason, 'state_diverged');
  assert.deepEqual(state.window, { afterTick: 2500, byTick: 3000 });

  // Atualizar o motor não pode acusar de fraude uma partida antiga.
  await db.query('ALTER TABLE matches.match DISABLE TRIGGER protect_match; UPDATE matches.match SET state_format = 1');
  const old = await verifyReplay(db, s.match);
  assert.equal(old.ok === false && old.reason, 'wrong_engine');
});

test('partida concluída antes da migração 0003 é preservada e não é acusada', async (t) => {
  const db = await freshDb(t);
  const s = await seed(db);
  // Volta o banco ao esquema anterior, com uma partida já concluída pelo motor 0.1.0.
  await db.query(`ALTER TABLE matches.match DISABLE TRIGGER protect_match; DROP TABLE matches.state_track; ALTER TABLE matches.match DROP COLUMN state_format, DROP COLUMN engine_version, DROP COLUMN engine_build;
    DELETE FROM public.schema_migration WHERE name = '0003_match_determinism.sql';
    UPDATE matches.match SET status = 'completed', final_hash = 'e494473f7e6b0c1', final_tick = 6000, completed_at = now()`);
  assert.deepEqual(await migrate(db), ['0003_match_determinism.sql']);
  const r = await verifyReplay(db, s.match);
  assert.equal(r.ok === false && r.reason, 'wrong_engine');
  assert.equal((await db.query('SELECT final_hash FROM matches.match')).rows[0].final_hash, 'e494473f7e6b0c1');
});
