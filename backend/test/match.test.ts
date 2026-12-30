import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { submitCommand, completeMatch, verifyReplay } from '../src/modules/matches/contract.ts';
import { freshDb, seed } from './support.ts';

test('comando, simulação C++, persistência e replay idêntico', async (t) => {
  const db = await freshDb(t);
  const s = await seed(db);
  const key = randomUUID();
  const base = { matchId: s.match, userId: s.users[0]!, side: 0 as const };
  assert.deepEqual(await submitCommand(db, { ...base, clientKey: key, type: 0, a: 1 }, 120), { seq: 1, replayed: false });
  assert.deepEqual(await submitCommand(db, { ...base, clientKey: key, type: 0, a: 1 }, 130), { seq: 1, replayed: true });
  await assert.rejects(submitCommand(db, { ...base, side: 1, clientKey: randomUUID(), type: 1, a: 0 }, 120), /forbidden/);
  await assert.rejects(submitCommand(db, { ...base, clientKey: randomUUID(), type: 1, a: 0 }, 6000), /match_over/);

  // Dois treinadores ao mesmo tempo, dez comandos cada.
  await Promise.all([0, 1].flatMap((side) => Array.from({ length: 10 }, (_, i) =>
    submitCommand(db, { matchId: s.match, userId: s.users[side]!, side: side as 0 | 1, clientKey: randomUUID(), type: 1 + (i % 3), a: i * 11 }, 1000 + i))));
  const seqs = await db.query<{ side: number; seqs: number[] }>('SELECT side, array_agg(seq ORDER BY seq) seqs FROM matches.command GROUP BY side ORDER BY side');
  assert.deepEqual(seqs.rows.map((r) => r.seqs.length), [11, 10]);
  assert.deepEqual(seqs.rows[1]!.seqs, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);

  const results = await Promise.all([completeMatch(db, s.match), completeMatch(db, s.match)]);
  assert.equal(results[0]!.hash, results[1]!.hash);
  assert.equal(results.filter((r) => !r.replayed).length, 1);
  const n = await db.query<{ n: number }>(`SELECT count(*)::int n FROM platform.event WHERE type = 'matches.match_completed'`);
  assert.equal(n.rows[0]!.n, 1);
  const applied = await db.query<{ n: number }>(`SELECT count(*)::int n FROM matches.match_event WHERE type = 'command_applied'`);
  assert.equal(applied.rows[0]!.n, 21);

  assert.equal((await verifyReplay(db, s.match)).ok, true);
  await assert.rejects(submitCommand(db, { ...base, clientKey: randomUUID(), type: 1, a: 0 }, 10), /match_not_live/);

  // Adulteração por quem tem acesso total ao banco: os gatilhos barram, e o replay denuncia.
  await assert.rejects(db.query('UPDATE matches.command SET a = 99'), /append-only/);
  await db.query('ALTER TABLE matches.lineup DISABLE TRIGGER append_only');
  await db.query('UPDATE matches.lineup SET max_speed = 12 WHERE match_id = $1 AND side = 0 AND roster_index = 9', [s.match]);
  assert.equal((await verifyReplay(db, s.match)).ok, false);
});

test('partida sub-17 usa o mesmo motor com campo e duração próprios', async (t) => {
  const db = await freshDb(t);
  const s = await seed(db, 'men_u17', { half: 90, l: 100, w: 64 });
  await completeMatch(db, s.match);
  const m = await db.query<{ final_tick: string }>('SELECT final_tick FROM matches.match');
  // Dois tempos de 90 s; o que se perde com gol, cartão, troca ou lesão volta em acréscimos de menos de um minuto por lance.
  const over = Number(m.rows[0]!.final_tick) - 90 * 2 * 50, lost = await db.query("SELECT 1 FROM matches.match_event WHERE type IN ('goal', 'injury', 'penalty', 'red_card', 'yellow_card', 'substitution')");
  assert.ok(over >= 0 && over <= 60 * 50 * lost.rowCount!, `${over} tiques a mais com ${lost.rowCount} paradas`);
  assert.equal((await verifyReplay(db, s.match)).ok, true);
});

test('motor indisponível não deixa partida pela metade', async (t) => {
  const db = await freshDb(t);
  const s = await seed(db);
  await db.query('ALTER TABLE matches.match DISABLE TRIGGER protect_match; UPDATE matches.match SET engine_rules_version = 999; ALTER TABLE matches.match ENABLE TRIGGER protect_match');
  await assert.rejects(completeMatch(db, s.match), /engine rules/);
  const r = await db.query('SELECT (SELECT status FROM matches.match) status, (SELECT count(*)::int FROM matches.match_event) events, (SELECT count(*)::int FROM platform.event) published');
  assert.deepEqual(r.rows[0], { status: 'live', events: 0, published: 0 });
});
