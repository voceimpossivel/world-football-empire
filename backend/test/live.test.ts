import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import type { Db } from '../src/platform/db.ts';
import { inTx } from '../src/platform/db.ts';
import { EngineSession, type EngineInput } from '../src/modules/engine/contract.ts';
import { completeMatch, concludeNow, setLiveSpeed, decide, kickOff, LiveMatch, LiveMatches, LostMatch, rollback, submitCommand, verifyReplay } from '../src/modules/matches/contract.ts';
import { engineInput, lockMatch, readyForRestart, timeOut } from '../src/modules/matches/service.ts';
import { AppError } from '../src/platform/errors.ts';
import { freshDb, seed } from './support.ts';
import { idle, start } from './api-support.ts';

type Seed = Awaited<ReturnType<typeof seed>>;
const order = (s: Seed, a: number, side: 0 | 1 = 0) => ({ matchId: s.match, userId: s.users[side]!, side, clientKey: randomUUID(), type: 1, a });
const code = (c: string) => (e: unknown) => e instanceof AppError && e.code === c;
const count = async (db: Db, table: string) => (await db.query<{ n: number }>(`SELECT count(*)::int n FROM matches.${table}`)).rows[0]!.n;

async function setup(t: TestContext, competitive = false) {
  const db = await freshDb(t);
  const s = await seed(db);
  if (competitive) {
    // Troca o amistoso por um jogo de campeonato entre dois clubes humanos.
    const one = async (sql: string, a: unknown[]) => (await db.query<{ id: string }>(sql, a)).rows[0]!.id;
    const r = await one(`INSERT INTO competitions.rule_set (name, version, half_seconds, max_substitutions, pitch_length_m, pitch_width_m) VALUES ('L',1,60,5,105,68) RETURNING id`, []);
    const c = await one(`INSERT INTO competitions.competition (universe_id, name, category) VALUES ($1,'Liga','men_first') RETURNING id`, [s.universe]);
    const e = await one(`INSERT INTO competitions.edition (competition_id, season, rule_set_id, universe_id, category) VALUES ($1,'2027',$2,$3,'men_first') RETURNING id`, [c, r, s.universe]);
    await inTx(db, async (tx) => { await tx.query('SET LOCAL session_replication_role = replica'); await tx.query(`UPDATE calendar.fixture SET edition_id = $1, category = 'men_first', phase = 'league', round = 1, slot = 1, attempt = 1`, [e]); });
    await db.query(`UPDATE clubs.club SET control = 'human'`);
  }
  await kickOff(db, s.match);
  return { db, s };
}

test('partida ao vivo dá o mesmo resultado que o registro refeito, e limpa o que era provisório', async (t) => {
  const { db, s } = await setup(t);
  await assert.rejects(completeMatch(db, s.match), code('conflict'));
  const live = await LiveMatch.open(db, s.match, { checkpointEvery: 500 });
  await live.advanceTo(1003);                       // para no ponto seguro 1000
  assert.equal(live.head, 1000);
  // Ordens dos dois lados enquanto a simulação anda; nenhuma se perde nem entra no passado.
  const acks = await Promise.all([...Array(20)].flatMap((_, i) => [live.submit(order(s, i)), live.submit(order(s, 100 - i, 1)), live.advanceTo(1100 + i * 40)]));
  assert.equal(acks.filter(Boolean).length, 40);
  const twice = order(s, 33);
  const first = await live.submit(twice);
  assert.deepEqual(await live.submit(twice), { seq: first.seq, replayed: true });
  await assert.rejects(live.submit({ ...order(s, 1), userId: s.users[1]! }), code('forbidden'));
  assert.equal(live.failed, undefined);             // recusa de regra não derruba a partida
  await live.advanceTo(1e9);
  await assert.rejects(live.submit(order(s, 1)), code('match_over'));
  // Os acréscimos dependem do instante em que cada ordem entrou: a conta sai da duração real, um a cada 500 ticks antes do fim.
  assert.ok(live.head >= 6000, String(live.head));
  assert.equal(await count(db, 'checkpoint'), Math.ceil(live.head / 500) - 1);
  const { hash } = await live.finish();
  await live.stop();
  assert.equal((await verifyReplay(db, s.match)).ok, true);
  const m = (await db.query('SELECT status, final_hash FROM matches.match')).rows[0];
  assert.deepEqual(m, { status: 'completed', final_hash: hash });
  assert.deepEqual([await count(db, 'checkpoint'), await count(db, 'live')], [0, 0]);
  const applied = await db.query(`SELECT 1 FROM matches.match_event WHERE type = 'command_applied'`);
  assert.equal(applied.rowCount, 41);
});

test('terminar agora no meio dá o mesmo placar e os mesmos lances de quem vê até o fim', async (t) => {
  const play = async (skip: boolean) => {
    const { db, s } = await setup(t);
    const live = await LiveMatch.open(db, s.match, { checkpointEvery: 500 });
    await live.advanceTo(1003);
    await live.submit(order(s, 70));
    await live.advanceTo(3000);
    await live.submit(order(s, 20, 1));
    await live.advanceTo(3700);
    if (skip) await concludeNow(db, s.match);
    else { await live.advanceTo(1e9); await live.finish(); }
    await live.stop();
    const match = (await db.query('SELECT status, final_hash, home_score, away_score FROM matches.match')).rows[0];
    const events = (await db.query('SELECT tick, type, side, detail FROM matches.match_event ORDER BY ordinal')).rows;
    assert.equal((await verifyReplay(db, s.match)).ok, true);
    return { match, events };
  };
  const seen = await play(false), skipped = await play(true);
  assert.equal(skipped.match.status, 'completed');
  assert.deepEqual(skipped, seen);
});

test('acelerar no meio da partida não muda o placar nem os lances', async (t) => {
  const play = async (times: 1 | 4) => {
    const { db, s } = await setup(t);
    await db.query(`INSERT INTO matches.kickoff (match_id, kickoff_at, speed, deadline_at) VALUES ($1, now(), 8, now() + interval '1 hour')`, [s.match]);
    const live = await LiveMatch.open(db, s.match, { checkpointEvery: 500 });
    await live.advanceTo(1003);
    await live.submit(order(s, 70));
    await live.advanceTo(2000);
    assert.equal(await setLiveSpeed(db, s.match, times), 8 * times);
    assert.equal(await live.syncSpeed(), times !== 1);
    assert.deepEqual([live.speed, live.times], [8 * times, times]);
    await live.advanceTo(4000);
    await live.submit(order(s, 20, 1));
    await live.advanceTo(1e9);
    await live.finish();
    await live.stop();
    await assert.rejects(setLiveSpeed(db, s.match, 2), code('match_not_live'));
    const match = (await db.query('SELECT status, final_hash, home_score, away_score FROM matches.match')).rows[0];
    const events = (await db.query('SELECT tick, type, side, detail FROM matches.match_event ORDER BY ordinal')).rows;
    assert.equal((await verifyReplay(db, s.match)).ok, true);
    return { match, events };
  };
  assert.deepEqual(await play(4), await play(1));
});

test('parar a partida segura o relógio e o prazo, e retomar segue de onde parou', async (t) => {
  const { db, s } = await setup(t);
  await db.query(`INSERT INTO matches.kickoff (match_id, kickoff_at, speed, deadline_at) VALUES ($1, now(), 1, now() + interval '1 hour')`, [s.match]);
  const lives = new LiveMatches(db);
  t.after(() => lives.stop());
  lives.start(20);
  const until = async (ok: () => boolean) => { for (const end = Date.now() + 15_000; !ok(); await new Promise((r) => setTimeout(r, 50))) assert.ok(Date.now() < end, 'demorou demais'); };
  const rest = (ms: number) => new Promise((r) => setTimeout(r, ms));
  const stoppedFor = async () => (await db.query('SELECT paused_seconds s FROM matches.live')).rows[0].s;
  await until(() => (lives.running.get(s.match)?.head ?? 0) > 0);
  const live = lives.running.get(s.match)!;
  assert.equal(await setLiveSpeed(db, s.match, 0), 1);
  await setLiveSpeed(db, s.match, 0); // pedir de novo não estende
  assert.equal(await stoppedFor(), 120);
  await until(() => live.paused);
  const head = live.head;
  await rest(7000); // mais que a posse de 5 s: a partida parada continua deste servidor
  assert.equal(live.head, head);
  assert.equal(lives.running.get(s.match), live);
  await setLiveSpeed(db, s.match, 1);
  await until(() => !live.paused);
  await rest(2000);
  assert.ok(live.head - head > 30 && live.head - head < 250, String(live.head - head));
  await setLiveSpeed(db, s.match, 0);
  await db.query('UPDATE matches.live SET paused_until = clock_timestamp()');
  await until(() => !live.paused);
  assert.equal(live.failed, undefined);
});

test('quem simula a partida percebe a velocidade nova e anda mais depressa sem pular o que já passou', async (t) => {
  const { db, s } = await setup(t);
  await db.query(`INSERT INTO matches.kickoff (match_id, kickoff_at, speed, deadline_at) VALUES ($1, now(), 1, now() + interval '1 hour')`, [s.match]);
  const lives = new LiveMatches(db);
  t.after(() => lives.stop());
  lives.start(20);
  const until = async (ok: () => boolean) => { for (const end = Date.now() + 15_000; !ok(); await new Promise((r) => setTimeout(r, 50))) assert.ok(Date.now() < end, 'demorou demais'); };
  await until(() => (lives.running.get(s.match)?.head ?? 0) > 0);
  const live = lives.running.get(s.match)!;
  await setLiveSpeed(db, s.match, 4);
  await until(() => live.speed === 4);
  const head = live.head, t0 = Date.now();
  await until(() => Date.now() - t0 >= 2000);
  // Um segundo real são 50 ticks na velocidade 1; em dois segundos a 4x, perto de 400.
  assert.ok(live.head - head > 200 && live.head - head < 800, String(live.head - head));
});

test('servidor morto com SIGKILL: retomada não perde ordem confirmada nem reescreve o que foi mostrado', async (t) => {
  const { db, s } = await setup(t);
  const url = (db.options as { connectionString: string }).connectionString;
  const shown = new Map<number, string>();
  const acked = new Set<number>();
  let resumed = 0;
  for (let round = 0; round < 3; round++) {
    const w = spawn(process.execPath, [new URL('./live-worker.ts', import.meta.url).pathname, s.users[0]!], { env: { ...process.env, WFE_DATABASE_URL: url }, stdio: ['ignore', 'pipe', 'inherit'] });
    let out = '';
    w.stdout.setEncoding('utf8').on('data', (d: string) => { out += d; });
    const closed = once(w, 'close');
    const until = (round + 1) * 1300;
    while (!out.split('\n').some((l) => l.startsWith('shown ') && Number(l.split(' ')[1]) > until)) { assert.equal(w.exitCode, null); await new Promise((r) => setTimeout(r, 5)); }
    w.kill('SIGKILL');
    await closed;
    for (const l of out.slice(0, out.lastIndexOf('\n')).split('\n')) {
      const [kind, a, b] = l.split(' ');
      if (kind === 'shown') { assert.ok(!shown.has(Number(a)) || shown.get(Number(a)) === b, `tick ${a} foi reescrito`); shown.set(Number(a), b!); }
      if (kind === 'ack') acked.add(Number(a));
      if (kind === 'log') { assert.match(l, /retomada do tick [1-9]\d* .* 0 checkpoints recusados/); resumed++; }
    }
  }
  assert.equal(resumed, 2);
  await new Promise((r) => setTimeout(r, 450));     // o prazo do processo morto precisa vencer
  const live = await LiveMatch.open(db, s.match);
  assert.ok(live.resumedFrom >= 3500 && live.head >= Math.max(...shown.keys()));
  await live.advanceTo(1e9);
  await live.finish();
  await live.stop();
  assert.equal((await verifyReplay(db, s.match)).ok, true);

  const saved = new Set((await db.query<{ seq: number }>('SELECT seq FROM matches.command WHERE side = 0')).rows.map((r) => r.seq));
  for (const seq of acked) assert.ok(saved.has(seq), `ordem confirmada e perdida: ${seq}`);
  // Refaz tudo do zero e confere cada quadro que os treinadores viram antes das quedas.
  const input: EngineInput = await inTx(db, async (tx) => engineInput(tx, await lockMatch(tx, s.match)));
  const e = await EngineSession.open(input);
  for (const c of input.commands) e.send(c);
  for (const [tick, hash] of [...shown].sort((a, b) => a[0] - b[0])) assert.equal((await e.advance(tick)).hash, hash, `quadro ${tick}`);
  await e.close();
  assert.ok(shown.size > 30 && acked.size > 30);
  t.diagnostic(`3 quedas, ${shown.size} quadros conferidos, ${acked.size} ordens confirmadas`);
});

test('checkpoint corrompido é recusado e a retomada usa o anterior, até o início', async (t) => {
  const { db, s } = await setup(t);
  let live = await LiveMatch.open(db, s.match);
  await live.submit(order(s, 80));
  await live.advanceTo(1700);
  const hash = live.last!.hash;
  await live.stop();
  await assert.rejects(live.submit(order(s, 1)), code('match_server_unavailable'));
  await db.query(`UPDATE matches.checkpoint SET state = set_byte(state, 700, get_byte(state, 700) # 1) WHERE tick = 1500`);
  live = await LiveMatch.open(db, s.match);
  assert.deepEqual([live.rejectedCheckpoints, live.resumedFrom, live.head], [1, 1000, 1700]);
  assert.equal(live.last!.hash, hash);
  await live.stop();
  await db.query(`UPDATE matches.checkpoint SET state = '\\x00', hash = 'x'`);
  live = await LiveMatch.open(db, s.match);
  assert.deepEqual([live.rejectedCheckpoints, live.resumedFrom, live.last!.hash], [3, 0, hash]);
  await live.stop();
});

test('uma partida tem um só dono; quem perdeu o prazo não escreve mais', async (t) => {
  const { db, s } = await setup(t);
  const a = await LiveMatch.open(db, s.match, { leaseMs: 150 });
  await assert.rejects(LiveMatch.open(db, s.match), code('conflict'));
  await a.advanceTo(100);
  await new Promise((r) => setTimeout(r, 200));     // processo travado além do prazo
  const b = await LiveMatch.open(db, s.match);
  await assert.rejects(a.submit(order(s, 10)), code('match_server_unavailable'));
  await assert.rejects(a.advanceTo(1000), LostMatch);
  await a.stop();                                   // parar o antigo não derruba o novo
  assert.equal(await count(db, 'command'), 0);
  await b.submit(order(s, 20));
  await b.advanceTo(1e9);
  await b.finish();
  await b.stop();
  assert.equal((await verifyReplay(db, s.match)).ok, true);
});

test('rollback: volta a um checkpoint, anula as ordens desfeitas e deixa rastro', async (t) => {
  const { db, s } = await setup(t, true);
  let live = await LiveMatch.open(db, s.match);
  await live.submit(order(s, 90));
  await live.advanceTo(1200);
  await live.submit(order(s, 5));
  await live.advanceTo(2000);
  const base = { matchId: s.match, toTick: 1100, note: 'falha de rede no servidor', actorUserId: s.users[0]! };
  await assert.rejects(rollback(db, { ...base, reason: 'agreement' }), code('forbidden')); // em competição, combinar não vale
  await assert.rejects(rollback(db, { ...base, reason: 'integrity', toTick: 5000 }), code('invalid_request'));
  assert.deepEqual(await rollback(db, { ...base, reason: 'infrastructure' }), { tick: 1000, voided: 1 });
  await assert.rejects(live.advanceTo(4000), LostMatch); // a versão desfeita não continua
  await live.stop();

  live = await LiveMatch.open(db, s.match, { halfTimeSeconds: 0 }); // aqui vai direto ao apito final
  assert.equal(live.head, 1000);
  await live.submit(order(s, 60));
  await live.advanceTo(1e9);
  await live.finish();
  await live.stop();
  assert.equal((await verifyReplay(db, s.match)).ok, true);
  const lines = await db.query(`SELECT command_seq FROM matches.match_event WHERE type = 'command_applied' ORDER BY ordinal`);
  assert.deepEqual(lines.rows.map((r) => r.command_seq), [1, 3]);
  assert.equal(await count(db, 'command'), 3);      // a ordem anulada continua no registro
  assert.equal((await db.query(`SELECT 1 FROM platform.audit WHERE action = 'match.rollback'`)).rowCount, 1);
  await assert.rejects(rollback(db, { ...base, reason: 'infrastructure' }), code('match_not_live'));
  await assert.rejects(db.query('DELETE FROM matches.command_void'), /append-only/);
});

test('política de ausência: competição nunca é encerrada por quem sai', () => {
  assert.deepEqual(decide('competitive', [0, 29_999]), { control: ['human', 'human'], void: false });
  assert.deepEqual(decide('competitive', [0, 30_000]), { control: ['human', 'autopilot'], void: false });
  assert.equal(decide('competitive', [1e9, 1e9]).void, false);
  assert.equal(decide('friendly', [1e9, 0]).void, false);      // um presente basta para continuar
  assert.equal(decide('friendly', [300_000, 400_000]).void, true);
  assert.equal(decide('friendly', [300_000, null]).void, true); // só havia um humano
  assert.equal(decide('friendly', [null, null]).void, false);   // IA contra IA não depende de ninguém
});

test('ausência ao vivo: passa ao automático, volta ao dar sinal, e o amistoso vazio é encerrado', async (t) => {
  const { db, s } = await setup(t);
  let now = 0;
  let live = await LiveMatch.open(db, s.match, { now: () => now });
  await live.advanceTo(500);
  assert.deepEqual(live.control, ['human', 'autopilot']); // o segundo clube é da IA
  now = 60_000;
  assert.equal(await live.checkAttendance(), false);
  assert.equal(live.control[0], 'autopilot');
  // Queda do servidor não devolve o comando a quem não voltou.
  await live.stop();
  live = await LiveMatch.open(db, s.match, { now: () => now });
  await live.checkAttendance();
  assert.equal(live.control[0], 'autopilot');
  await live.submit(order(s, 70));
  const back = await live.attend(s.users[0]!, 0);
  assert.deepEqual([back.tick, back.control, back.lastSeq, back.snapshot!.length], [500, 'human', 1, 454]);
  await assert.rejects(live.attend(s.users[1]!, 0), code('forbidden'));
  const log = await db.query('SELECT side, tick::int, control FROM matches.control_change ORDER BY id');
  assert.deepEqual(log.rows, [{ side: 0, tick: 500, control: 'autopilot' }, { side: 0, tick: 500, control: 'human' }]);
  now += 300_000;
  assert.equal(await live.checkAttendance(), true);
  await live.stop();
  assert.equal((await db.query('SELECT status FROM matches.match')).rows[0].status, 'void');
  await assert.rejects(submitCommand(db, order(s, 1), 10), code('match_not_live'));
});

test('relógio real: o supervisor abre, recebe ordens pela API e conclui sozinho', async (t) => {
  let live!: LiveMatches;
  const x = await start(t, { live: { submit: (c) => live.submit(c), attend: (...a) => live.attend(...a), watch: (...a) => live.watch(...a), mayWatch: (...a) => live.mayWatch(...a), ...idle } });
  live = new LiveMatches(x.db, { speed: 60, log: (m, e) => assert.fail(`${m} ${String(e)}`) });
  await kickOff(x.db, x.s.match);
  live.start(20);
  while (!live.running.size) await new Promise((r) => setTimeout(r, 5));
  const token = await x.login('coach0');
  const url = `/v1/matches/${x.s.match}`;
  const r = await x.call('POST', `${url}/commands`, { token, body: { clientKey: randomUUID(), side: 'home', type: 'set_line', value: 77 } });
  assert.deepEqual([r.status, r.body], [202, { seq: 1, replayed: false }]);
  const a = await x.call('PUT', `${url}/attendance`, { token, body: { side: 'home' } });
  assert.equal(a.status, 200);
  assert.deepEqual([a.body['control'], a.body['lastSeq']], ['human', 1]);
  assert.equal((await x.call('PUT', `${url}/attendance`, { token, body: { side: 'away' } })).status, 403);
  while (live.running.size) await new Promise((r2) => setTimeout(r2, 10));
  await live.stop();
  assert.equal((await verifyReplay(x.db, x.s.match)).ok, true);
  assert.equal((await x.call('PUT', `${url}/attendance`, { token, body: { side: 'home' } })).body['code'], 'match_server_unavailable');
});

test('intervalo entre duas pessoas segura o relógio, anda o prazo junto e não repete na retomada', async (t) => {
  const { db, s } = await setup(t, true);
  const stoppedFor = async () => (await db.query('SELECT paused_seconds s FROM matches.live')).rows[0].s;
  let live = await LiveMatch.open(db, s.match, { checkpointEvery: 500 });
  await live.advanceTo(3600); // tempos de 60 s: o primeiro acaba por volta do tick 3000
  assert.equal(live.paused, true);
  const head = live.head;
  assert.ok(head >= 3000 && head < 3600, String(head));
  assert.equal(await stoppedFor(), 30);
  await live.submit(order(s, 7));
  const { received_tick } = (await db.query<{ received_tick: string }>('SELECT received_tick FROM matches.command')).rows[0]!;
  assert.ok(Number(received_tick) <= head + 100, received_tick); // a troca feita na parada vale no reinício
  await live.syncSpeed();
  assert.equal(live.paused, true);
  assert.deepEqual(await readyForRestart(db, s.match, 0, s.users[0]!), { resumed: false });
  await live.syncSpeed();
  assert.equal(live.paused, true); // um só não basta
  await assert.rejects(readyForRestart(db, s.match, 1, s.users[0]!), code('forbidden'));
  assert.deepEqual(await readyForRestart(db, s.match, 1, s.users[1]!), { resumed: true });
  await live.syncSpeed();
  assert.equal(live.paused, false);
  const stopped = await stoppedFor();
  assert.ok(stopped < 30, String(stopped)); // o prazo devolve o que não foi usado
  await live.advanceTo(4500);
  assert.equal(live.head, 4500);
  await live.stop();
  live = await LiveMatch.open(db, s.match, { checkpointEvery: 500 });
  assert.equal(live.paused, false);
  assert.equal(await stoppedFor(), stopped);
  await live.stop();
});

test('intervalo contra a comissão não para o relógio', async (t) => {
  const { db, s } = await setup(t);
  const live = await LiveMatch.open(db, s.match, { checkpointEvery: 500 });
  await live.advanceTo(3600);
  assert.equal(live.paused, false);
  await live.stop();
});

test('antes do apito o relógio espera as telas avisarem, até o teto; o aviso adiantado vale', async (t) => {
  const { db, s } = await setup(t, true);
  const waiting = async () => (await db.query<{ w: boolean }>('SELECT coalesce(paused_until > clock_timestamp(), false) w FROM matches.live')).rows[0]!.w;
  // Avisou antes de o servidor assumir a partida: fica guardado.
  assert.deepEqual(await readyForRestart(db, s.match, 0, s.users[0]!), { resumed: false });
  const live = await LiveMatch.open(db, s.match, { kickoffSeconds: 20 });
  t.after(() => live.stop());
  assert.deepEqual([live.paused, await waiting()], [true, true]);
  assert.deepEqual(await readyForRestart(db, s.match, 1, s.users[1]!), { resumed: true });
  assert.equal(await waiting(), false);
  await live.syncSpeed();
  assert.equal(live.paused, false);
  assert.equal((await db.query<{ n: number }>('SELECT paused_seconds n FROM matches.live')).rows[0]!.n, 0, 'a espera antes do apito não mexe no prazo');
});

test('pausa pedida por um técnico: três de até 30 s por lado, só entre duas pessoas, e quem pediu encerra antes', async (t) => {
  const { db, s } = await setup(t, true);
  const live = await LiveMatch.open(db, s.match);
  t.after(() => live.stop());
  const sent: string[] = [];
  await live.advanceTo(0);
  await live.watch({ send: (b) => { sent.push(String(b)); }, close: () => {} }, [false, true], undefined, {});
  const row = async () => (await db.query<{ paused: number; on: boolean }>(
    'SELECT paused_seconds paused, coalesce(paused_until > clock_timestamp(), false) "on" FROM matches.live WHERE match_id = $1', [s.match])).rows[0]!;
  const ask = (side: 0 | 1, on = true) => timeOut(db, s.match, side, s.users[side]!, on);

  await assert.rejects(ask(0), code('conflict'), 'antes da bola rolar não há o que parar');
  await live.advanceTo(1000);
  await assert.rejects(timeOut(db, s.match, 0, s.users[1]!, true), code('forbidden'), 'ninguém para pelo banco do outro');
  assert.deepEqual(await ask(0), { left: 2, seconds: 30 });
  assert.equal(await live.syncSpeed(), true);
  assert.equal(live.paused, true);
  assert.match(sent.at(-1)!, /"timeOuts":\{"left":\[2,3\],"by":"home","seconds":(29|30)\}/, 'o outro lado é avisado sem esperar um lance');
  await assert.rejects(ask(1), code('conflict'), 'com o jogo parado o outro não gasta a dele');
  assert.equal((await ask(0)).left, 2, 'pedir de novo não gasta outra');
  await ask(1, false);
  assert.equal((await row()).on, true, 'só quem pediu devolve a bola');
  await ask(0, false);
  await live.syncSpeed();
  assert.equal(live.paused, false);
  assert.match(sent.at(-1)!, /"by":null/);
  assert.ok((await row()).paused <= 1, 'o prazo só anda o tempo que ficou parado');

  for (let i = 0; i < 2; i++) { await ask(0); await ask(0, false); }
  await assert.rejects(ask(0), code('order_limit'), 'a quarta não existe');
  assert.deepEqual(await ask(1), { left: 2, seconds: 30 }, 'a conta é de cada lado');
  await db.query('UPDATE matches.live SET paused_until = clock_timestamp() WHERE match_id = $1', [s.match]);
  await live.syncSpeed();
  assert.equal(live.paused, false);
  assert.match(sent.at(-1)!, /"left":\[0,2\],"by":null/, 'passados os 30 s o jogo segue sozinho');
});

test('contra a comissão não há pausa pedida', async (t) => {
  const { db, s } = await setup(t);
  const live = await LiveMatch.open(db, s.match);
  t.after(() => live.stop());
  await live.advanceTo(1000);
  await assert.rejects(timeOut(db, s.match, 0, s.users[0]!, true), code('conflict'));
});

test('comissão ao vivo: só assistindo as trocas saem; quem mexe assume o banco e nada mais é trocado por ela', async (t) => {
  const play = async (touch: boolean) => {
    const { db, s } = await setup(t);
    await db.query(`INSERT INTO matches.command (match_id, side, seq, client_key, received_tick, type, a, b, helper) VALUES
      ($1,0,1,gen_random_uuid(),900,4,9,11,true), ($1,0,2,gen_random_uuid(),3000,4,10,12,true)`, [s.match]);
    const live = await LiveMatch.open(db, s.match, { checkpointEvery: 500 });
    await live.advanceTo(1500);
    if (touch) await live.submit(order(s, 70));
    await live.advanceTo(1e9);
    await live.finish();
    await live.stop();
    assert.equal((await verifyReplay(db, s.match)).ok, true);
    return (await db.query<{ seq: number }>(`SELECT command_seq seq FROM matches.match_event WHERE type = 'command_applied' AND side = 0 ORDER BY ordinal`)).rows.map((r) => r.seq);
  };
  assert.deepEqual(await play(false), [1, 2]);
  assert.deepEqual(await play(true), [1, 3]); // a troca já feita fica; a segunda é cancelada pela ordem da pessoa (3)
});

test('campo alagado: o relógio para no minuto da chuva, uma vez só, e o jogo é o mesmo', async (t) => {
  const { db, s } = await setup(t);
  const st = (await db.query<{ id: string }>(`INSERT INTO infrastructure.stadium (universe_id, country_id, key, name, capacity, content_origin) VALUES ($1, $2, 'x', 'Campo', 1000, 'custom') RETURNING id`, [s.universe, s.country])).rows[0]!.id;
  await db.query(`INSERT INTO infrastructure.venue (fixture_id, stadium_id, reason, rent_permille, rain, pitch, stopped_at, stopped_minutes) VALUES ($1, $2, 'home', 0, 'storm', 'flooded', 1, 20)`, [s.fixture, st]);
  const live = await LiveMatch.open(db, s.match, { checkpointEvery: 500, floodSeconds: 60 });
  await live.advanceTo(5000);
  assert.deepEqual([live.head, live.paused], [3000, true], 'para no primeiro minuto');
  assert.equal((await db.query('SELECT 1 FROM matches.live WHERE paused_until > clock_timestamp() AND paused_seconds = 60')).rowCount, 1);
  await db.query('UPDATE matches.live SET paused_until = NULL');
  await live.syncSpeed();
  await live.advanceTo(5000);
  assert.deepEqual([live.head, live.paused], [5000, false], 'não para de novo');
  await live.advanceTo(1e9);
  await live.finish();
  await live.stop();
  assert.equal((await verifyReplay(db, s.match)).ok, true);
});

test('campo alagado no segundo tempo: o minuto conta depois dos acréscimos do primeiro', async (t) => {
  const { db, s } = await setup(t);
  const st = (await db.query<{ id: string }>(`INSERT INTO infrastructure.stadium (universe_id, country_id, key, name, capacity, content_origin) VALUES ($1, $2, 'x', 'Campo', 1000, 'custom') RETURNING id`, [s.universe, s.country])).rows[0]!.id;
  await db.query(`INSERT INTO infrastructure.venue (fixture_id, stadium_id, reason, rent_permille, rain, pitch, stopped_at, stopped_minutes) VALUES ($1, $2, 'home', 0, 'storm', 'flooded', 2, 20)`, [s.fixture, st]);
  const half = (await db.query<{ n: number }>('SELECT half_seconds n FROM matches.match WHERE id = $1', [s.match])).rows[0]!.n;
  const live = await LiveMatch.open(db, s.match, { checkpointEvery: 500, halfTimeSeconds: 0 });
  for (let to = 5000; !live.paused && !live.finished; to += 5000) await live.advanceTo(to);
  assert.equal(live.paused, true);
  const whistle = Number((await db.query<{ tick: string }>(`SELECT tick FROM matches.live_event WHERE match_id = $1 AND type = 'half_time'`, [s.match])).rows[0]!.tick);
  assert.ok(whistle >= half * 50);
  assert.equal(live.head, whistle + (2 * 60 - half) * 50);
  await live.stop();
});
