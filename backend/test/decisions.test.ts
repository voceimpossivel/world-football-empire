import test from 'node:test';
import assert from 'node:assert/strict';
import { inTx, type Db } from '../src/platform/db.ts';
import { completeMatch, ReplayPlayer } from '../src/modules/matches/contract.ts';
import type { Decision } from '../src/modules/engine/contract.ts';
import { explain, parseClock, read, summarize } from '../src/app/decisions.ts';
import { freshDb, seed } from './support.ts';

const tamper = (db: Db, sql: string) => inTx(db, async (tx) => { await tx.query('SET LOCAL session_replication_role = replica'); await tx.query(sql); });
const option = (kind: 'pass' | 'shot' | 'clear', o: object) => ({ kind, x: 10, y: 5, mate: kind === 'pass' ? 9 : -1, ok: 0.5, win: 0.1, lose: -0.02, value: 0.04, noise: 0, chosen: false, best: false, ...o });
const decision = (d: object): Decision => ({
  tick: 3000, team: 0, player: 4, restart: -1, ball: [0, 0, 0.1], pressure: 0, difficulty: 0, considered: 2, offside: [], options: [],
  done: 'pass', outcome: 'rival', outcomeTick: 3050, outcomePlayer: 2, ...d,
});

test('as decisões vêm da partida oficial, inteiras ou por trecho, e batem com ela', async (t) => {
  const db = await freshDb(t), s = await seed(db);
  await tamper(db, 'UPDATE matches.match SET half_seconds = 150');
  const p = new ReplayPlayer(db);
  await assert.rejects(p.decisions(s.match), /match_not_completed/);
  await completeMatch(db, s.match);
  const all = await p.decisions(s.match);
  const end = (await db.query('SELECT final_hash, final_tick::int FROM matches.match')).rows[0];
  assert.ok(end.final_tick >= 15000);
  assert.deepEqual([all.totalTicks, all.hash], [end.final_tick, end.final_hash]);
  assert.ok(all.decisions.length > 80, `${all.decisions.length} decisões`);
  for (const d of all.decisions) {
    assert.ok(d.outcome, `decisão sem consequência no tick ${d.tick}`);
    if (!d.options.length) continue;
    assert.equal(d.options.filter((o) => o.chosen).length, 1);
    assert.equal(d.options.filter((o) => o.best).length, 1);
    assert.ok(d.options[0]!.chosen, 'a de maior nota final é a escolhida');
    assert.ok(d.options.length <= 6 && d.considered >= d.options.length);
    assert.ok(all.names[d.team][d.player], 'quem decidiu está no elenco');
  }
  // Pelo quadro-chave do meio, o mesmo registro.
  const part = await p.decisions(s.match, 6100, 9000);
  assert.deepEqual(part.decisions, all.decisions.filter((d) => d.tick >= 6100 && d.tick <= 9000));
  assert.ok(part.decisions.length > 0);
  assert.equal(summarize(all.decisions).kinds.reduce((n, k) => n + k.count, 0), all.decisions.filter((d) => d.options.length).length);
  for (const [a, b] of [[-1, 5], [10, 5], [0, end.final_tick + 1]] as const) await assert.rejects(p.decisions(s.match, a, b), /invalid_request/);
  // Partida de antes de existir futebol não tem o que explicar.
  await tamper(db, 'UPDATE matches.match SET state_format = 2');
  await assert.rejects(p.decisions(s.match), /replay_unavailable/);
  // Registro adulterado não vira explicação.
  await tamper(db, "UPDATE matches.match SET state_format = 5, final_hash = '0000000000000000'");
  await db.query('DELETE FROM matches.replay_cache');
  await assert.rejects(p.decisions(s.match), /official result is/);
});

test('a leitura aponta o que é estranho e não julga o que não dá para saber', () => {
  const missed = read(decision({ options: [option('pass', { chosen: true, value: 0.01, noise: 0.06, ok: 0.2 }), option('shot', { best: true, value: 0.05, ok: 0.4 })] }));
  assert.deepEqual(missed.flags, ['misjudged', 'low_chance', 'passed_up_shot']);
  assert.ok(Math.abs(missed.regret - 0.04) < 1e-12);
  assert.equal(missed.worked, false);
  const clear = [option('clear', { chosen: true, best: true })];
  assert.deepEqual(read(decision({ options: clear, done: 'clear' })).flags, ['needless_clearance']);
  assert.deepEqual(read(decision({ options: clear, done: 'clear', pressure: 0.6 })).flags, []);
  assert.equal(read(decision({ options: clear })).worked, null);
  const pass = [option('pass', { chosen: true, best: true })];
  assert.equal(read(decision({ options: pass, outcome: 'teammate' })).worked, true);
  assert.equal(read(decision({ options: pass, outcome: 'end' })).worked, null);
  assert.equal(read(decision({ options: [], outcome: 'rival' })).worked, null);
  assert.deepEqual(summarize([]).strangest, []);
});

test('a explicação traz estado, alternativas, restrição, escolha e resultado', () => {
  const names: [string[], string[]] = [Array.from({ length: 11 }, (_, i) => `Casa ${i}`), Array.from({ length: 11 }, (_, i) => `Fora ${i}`)];
  const text = explain(decision({ offside: [10], restart: 5, options: [option('pass', { chosen: true, noise: 0.01 }), option('shot', { best: true, value: 0.045 })] }), names);
  for (const part of ['01:00 Casa 4 (mandante), falta', '→ passe para Casa 9 em (10, 5): 50% de dar certo, vale +0,100 se der e −0,020 se não; nota +0,040, erro de avaliação +0,010',
    'finalização em (10, 5)', '(a melhor pelos critérios)', 'não passou para Casa 10', 'o rival ficou com a bola (Fora 2), 1,0 s depois']) assert.ok(text.includes(part), `falta "${part}" em:\n${text}`);
  assert.equal(parseClock('10:30'), 31500);
  assert.throws(() => parseClock('10:61'), /tempo inválido/);
});
