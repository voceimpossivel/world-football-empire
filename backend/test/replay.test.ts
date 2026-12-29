import test from 'node:test';
import assert from 'node:assert/strict';
import { protocol } from '../src/modules/engine/runner.ts';
import { randomUUID } from 'node:crypto';
import { copyFileSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { inTx, type Db } from '../src/platform/db.ts';
import { completeMatch, getReplay, KEYFRAME_TICKS, MAX_WINDOW, purgeReplays, ReplayPlayer, submitCommand, verifyReplay } from '../src/modules/matches/contract.ts';
import { engineInput, lockMatch } from '../src/modules/matches/service.ts';
import { decodeFrame, EngineSession } from '../src/modules/engine/contract.ts';
import { compareMoments, decodeFrames, follow } from '../src/app/replay.ts';
import { start } from './api-support.ts';
import { freshDb, seed } from './support.ts';

const HALF = 150; // 5 minutos e os acréscimos
type Seed = Awaited<ReturnType<typeof seed>>;
const tamper = (db: Db, sql: string) => inTx(db, async (tx) => { await tx.query('SET LOCAL session_replication_role = replica'); await tx.query(sql); });
async function played(db: Db, s: Seed): Promise<number> {
  await tamper(db, `UPDATE matches.match SET half_seconds = ${HALF}`); // a semente faz partidas de 2 minutos
  const order = (side: 0 | 1, type: number, a: number, b: number, tick: number) => submitCommand(db, { matchId: s.match, userId: s.users[side]!, side, clientKey: randomUUID(), type, a, b }, tick);
  await order(0, 1, 90, 0, 400);
  await order(1, 2, 20, 0, 2996);   // perto do primeiro quadro-chave
  await order(1, 4, 0, 99, 5000);   // recusada
  await order(0, 4, 9, 12, 6001);   // troca
  await completeMatch(db, s.match);
  return Number((await db.query('SELECT final_tick FROM matches.match WHERE id = $1', [s.match])).rows[0].final_tick);
}
/** Os mesmos quadros sem atalho nenhum: do tick 0, com todas as ordens. */
async function direct(db: Db, id: string): Promise<string[]> {
  const input = await inTx(db, async (tx) => engineInput(tx, await lockMatch(tx, id)));
  const e = await EngineSession.open(input);
  for (const c of input.commands) e.send(c);
  const r = await e.play(1e6);
  await e.close();
  return r.frames;
}

test('qualquer trecho pelo quadro-chave é igual ao da partida refeita do começo', async (t) => {
  const db = await freshDb(t), s = await seed(db);
  const TOTAL = await played(db, s);
  assert.ok(TOTAL >= HALF * 100);
  const truth = await direct(db, s.match), p = new ReplayPlayer(db), user = s.users[0]!;
  assert.equal(truth.length, TOTAL / 2 + 1);
  for (const [from, to] of [[0, 0], [0, 500], [2990, 3010], [3000, 3000], [3001, 4207], [5990, 6050], [TOTAL - MAX_WINDOW, TOTAL], [TOTAL, TOTAL]] as const) {
    const f = await p.frames(s.match, user, from, to);
    const got = Buffer.from(f.frames, 'base64').toString('hex');
    assert.equal(f.fromTick, Math.floor(from / 10) * 10);
    assert.equal(got, truth.slice(f.fromTick / 2, f.fromTick / 2 + f.count).join(''), `${from}-${to}`);
    assert.ok(decodeFrames(f).at(-1)!.tick >= to);
  }
  const { rows } = await db.query('SELECT tick, length(state) n FROM matches.replay_keyframe ORDER BY tick');
  assert.deepEqual(rows.map((r) => r.tick), Array.from({ length: Math.ceil(TOTAL / KEYFRAME_TICKS) - 1 }, (_, i) => (i + 1) * KEYFRAME_TICKS));
  for (const [a, b] of [[10, 5], [0, MAX_WINDOW + 1], [TOTAL, TOTAL + 10]] as const) await assert.rejects(p.frames(s.match, user, a, b), /invalid_request/);

  // Seguir um jogador e comparar momentos saem dos mesmos quadros.
  const at = Number((await db.query(`SELECT tick FROM matches.match_event WHERE type = 'substitution'`)).rows[0].tick); // só com a bola parada
  assert.ok(at > 6001);
  const run = await follow(p, s.match, user, 'home', 9, at - 200, at + 200);
  assert.deepEqual([...new Set(run.points.map((q) => q.roster))], [9, 12], 'a troca aparece no percurso');
  const two = await compareMoments(p, s.match, user, 100, 12000);
  assert.deepEqual(two.ticks, [100, 12000]);
  assert.deepEqual(two.players[3]!.to, (({ x, y }) => [x, y])(decodeFrame(Buffer.from(truth[6000]!, 'hex')).players[3]!));

  // Estragar o cache não estraga o replay; limpar por falta de uso também não.
  await db.query('UPDATE matches.replay_keyframe SET state = set_byte(state, 40, get_byte(state, 40) # 1)');
  assert.equal(Buffer.from((await p.frames(s.match, user, 3000, 3100)).frames, 'base64').toString('hex'), truth.slice(1500, 1551).join(''));
  assert.equal(await purgeReplays(db), 0);
  await db.query('UPDATE matches.replay_cache SET last_used_on = current_date - 31');
  assert.equal(await purgeReplays(db), 1);
  assert.equal((await db.query('SELECT 1 FROM matches.replay_keyframe')).rowCount, 0);
  assert.equal((await p.frames(s.match, user, 3000, 3100)).count, 51);
});

test('registro adulterado não vira replay, e partida de motor antigo só abre com o motor dela', async (t) => {
  const db = await freshDb(t), s = await seed(db);
  await played(db, s);
  const p = new ReplayPlayer(db), user = s.users[0]!;
  await tamper(db, 'UPDATE matches.command SET a = 10 WHERE side = 0 AND seq = 1');
  await assert.rejects(p.frames(s.match, user, 0, 10), /official result is/);
  assert.equal((await db.query('SELECT 1 FROM matches.replay_cache')).rowCount, 0);
  await tamper(db, 'UPDATE matches.command SET a = 90 WHERE side = 0 AND seq = 1');
  await p.frames(s.match, user, 0, 10);

  const { engine_rules_version: r, state_format: f } = (await db.query('SELECT engine_rules_version, state_format FROM matches.match')).rows[0];
  const dir = mkdtempSync(join(tmpdir(), 'wfe-eng-'));
  t.after(() => { delete process.env['WFE_ENGINE_ARCHIVE']; rmSync(dir, { recursive: true, force: true }); });
  process.env['WFE_ENGINE_ARCHIVE'] = dir;
  const file = join(dir, `wfe_match_runner-r${r}-s${f}`);
  copyFileSync(process.env['WFE_MATCH_RUNNER']!, file);
  assert.equal((await verifyReplay(db, s.match)).ok, true);
  assert.equal((await p.frames(s.match, user, 0, 10)).count, 6);
  writeFileSync(file, '#!/bin/sh\nexit 9\n'); // é mesmo o arquivado que roda
  await assert.rejects(verifyReplay(db, s.match), /failed \(9\)/);
  await tamper(db, 'UPDATE matches.match SET engine_rules_version = 99');
  await assert.rejects(p.frames(s.match, user, 0, 10), /replay_unavailable/);
});

test('quem pode ver: competição é pública depois do fim, amistoso é dos dois clubes, prancheta é de cada um', async (t) => {
  const x = await start(t), { db, s } = x;
  await db.query(`INSERT INTO identity.app_user (handle) VALUES ('curioso')`);
  await db.query(`INSERT INTO identity.external_identity (issuer, subject, user_id) SELECT 'test', 'curioso', id FROM identity.app_user WHERE handle = 'curioso'`);
  const [home, away, other] = [await x.login('coach0'), await x.login('coach1'), await x.login('curioso')];
  const get = async (token: string, tail = '') => { const r = await x.call('GET', `/v1/matches/${s.match}/replay${tail}`, { token }); return [r.status, r.body['code'] ?? r.body] as [number, any]; };
  assert.deepEqual(await get(home), [409, 'match_not_completed']);
  assert.deepEqual(await get(other), [404, 'match_not_found']);
  await played(db, s);

  const [st, r] = await get(home);
  assert.equal(st, 200);
  assert.deepEqual(r.orders.map((o: any) => [o.side, o.type, o.a, o.tick]), [['home', 'set_line', 90, 400], ['home', 'substitute', 9, 6001]]);
  assert.ok(r.events.every((e: any) => !e.type.startsWith('command_') || e.side === 'home'));
  assert.deepEqual((await get(away))[1].events.filter((e: any) => e.type === 'command_rejected').map((e: any) => e.side), ['away']);
  const half = r.events.find((e: any) => e.type === 'half_time');
  assert.deepEqual(half.clip, { fromTick: half.tick - 400, toTick: half.tick + 200 });
  const [ok, clip] = await get(home, `/${half.clip.fromTick}/${half.clip.toTick}`);
  assert.deepEqual([ok, clip.count, Buffer.from(clip.frames, 'base64').length], [200, 301, 301 * clip.frameBytes]);
  assert.deepEqual(await get(home, '/0/9999'), [400, 'invalid_request']);
  assert.deepEqual(await get(home, '/0/-1'), [400, 'invalid_request']);
  for (const tail of ['', '/0/10']) assert.deepEqual(await get(other, tail), [404, 'match_not_found']);

  // A mesma partida, em uma competição.
  const one = async (sql: string, a: unknown[]) => (await db.query(sql, a)).rows[0].id;
  const rules = await one(`INSERT INTO competitions.rule_set (name, version, half_seconds, max_substitutions, pitch_length_m, pitch_width_m) VALUES ('liga',1,2700,5,105,68) RETURNING id`, []);
  const comp = await one(`INSERT INTO competitions.competition (universe_id, name, category) VALUES ($1,'Liga','men_first') RETURNING id`, [s.universe]);
  const ed = await one(`INSERT INTO competitions.edition (universe_id, competition_id, category, season, rule_set_id) VALUES ($1,$2,'men_first','2027',$3) RETURNING id`, [s.universe, comp, rules]);
  await tamper(db, `UPDATE calendar.fixture SET edition_id = ${ed}, category = 'men_first', phase = 'league', round = 1, slot = 1, attempt = 1`);
  const [pub, seen] = await get(other);
  const types: string[] = seen.events.map((e: any) => e.type);
  assert.deepEqual([pub, seen.orders, types.filter((k) => k.startsWith('command_'))], [200, [], []]); // o jogo é público; as ordens, não
  assert.ok(['match_started', 'half_time', 'full_time'].every((k) => types.includes(k)));
  assert.equal((await get(other, '/0/10'))[0], 200);
});

test('replay tem vagas limitadas, e a primeira visita simultânea refaz a partida uma vez', async (t) => {
  const db = await freshDb(t), s = await seed(db);
  const total = await played(db, s);
  const p = new ReplayPlayer(db, 3), user = s.users[0]!;
  const r = await Promise.allSettled(Array.from({ length: 6 }, () => p.frames(s.match, user, 100, 200)));
  assert.equal(r.filter((x) => x.status === 'fulfilled').length, 3);
  for (const x of r) if (x.status === 'rejected') assert.equal(x.reason.code, 'replay_busy');
  assert.equal((await db.query('SELECT 1 FROM matches.replay_keyframe')).rowCount, Math.ceil(total / KEYFRAME_TICKS) - 1);
  assert.equal((await p.frames(s.match, user, 100, 200)).count, 51, 'as vagas voltam');
});

test('partida de regras 1 fala o protocolo do motor daquela época', () => {
  const input = { seed: '1', pitchLength: 105, pitchWidth: 68, halfSeconds: 60, maxSubs: 5, surface: 'dry_grass', rosters: [[], []] as [[], []], commands: [] };
  const first = (rules: number): string => protocol({ ...input, rules }).split('\n')[0]!;
  // Sem o campo final, o motor arquivado recusa a linha e uma partida legítima parece adulterada.
  assert.equal(first(1), 'MATCH 1 105 68 60 5 dry_grass 1');
  assert.equal(first(2), 'MATCH 1 105 68 60 5 dry_grass');
});
