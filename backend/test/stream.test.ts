import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { connect as dial, type Socket } from 'node:net';
import { createApi } from '../src/api/server.ts';
import { LiveStream, toEngine } from '../src/api/v1.ts';
import { connect, inTx, type Db } from '../src/platform/db.ts';
import { decodeFrame, EngineSession } from '../src/modules/engine/contract.ts';
import { kickOff, LiveMatch, LiveMatches, LostMatch, rollback } from '../src/modules/matches/contract.ts';
import { engineInput, lockMatch } from '../src/modules/matches/service.ts';
import { idle } from './api-support.ts';
import { freshDb, seed } from './support.ts';

type Msg = { id?: string; event: 'state' | 'play' | 'end'; data: any };
const sleep = (ms: number) => new Promise((ok) => setTimeout(ok, ms));
const until = async (f: () => unknown, ms = 15_000) => { const t0 = performance.now(); while (!(await f())) { assert.ok(performance.now() - t0 < ms, 'demorou demais'); await sleep(5); } };
const key = (e: any) => `${e.tick} ${e.type} ${e.side} ${e.detail}`;

/** Partida de 2 minutos em trinta vezes a velocidade real, com a API de verdade na frente. */
async function setup(t: TestContext, o: { speed?: number; recheckMs?: number; maxStreams?: number } = {}) {
  const db = await freshDb(t), s = await seed(db);
  const outsider = (await db.query(`INSERT INTO identity.app_user (handle) VALUES ('curioso') RETURNING id`)).rows[0].id as string;
  for (const [i, u] of [...s.users, outsider].entries()) await db.query('INSERT INTO identity.external_identity (issuer, subject, user_id) VALUES ($1,$2,$3)', ['test', `u${i}`, u]);
  const live = new LiveMatches(db, { speed: o.speed ?? 30, checkpointEvery: 250 });
  t.after(() => live.stop());
  const api = createApi({ db, live, verifyLogin: async (k) => ({ issuer: 'test', subject: k.split('.')[0]! }), ...o });
  await new Promise<void>((ok) => api.listen(0, '127.0.0.1', ok));
  t.after(() => { api.closeAllConnections(); api.close(); });
  const port = (api.address() as { port: number }).port, url = `http://127.0.0.1:${port}`;
  const login = async (who: string): Promise<string> => ((await (await fetch(`${url}/v1/sessions`, { method: 'POST', body: JSON.stringify({ loginToken: `${who}.${randomUUID()}`, device: 'teste' }) })).json()) as { token: string }).token;
  const watch = async (token: string, since?: string) => {
    const stop = new AbortController(), got: Msg[] = [];
    const r = await fetch(`${url}/v1/matches/${s.match}/live`, { headers: { authorization: `Bearer ${token}`, ...(since ? { 'last-event-id': since } : {}) }, signal: stop.signal });
    const seen = { status: r.status, type: r.headers.get('content-type'), got, stop: () => stop.abort(), open: r.ok, body: r.ok ? null : await r.json() as any };
    if (r.ok) void (async () => {
      let rest = '';
      try {
        for await (const c of r.body!.pipeThrough(new TextDecoderStream())) {
          const parts = (rest + c).split('\n\n'); rest = parts.pop()!;
          for (const p of parts) {
            const f = Object.fromEntries(p.split('\n').map((l) => { const at = l.indexOf(': '); return [l.slice(0, at), l.slice(at + 2)]; }));
            if (!f['event']) continue;
            const data = JSON.parse(f['data']!);
            LiveStream.shape[f['event'] as Msg['event']].parse(data); // o contrato publicado vale para cada mensagem
            got.push({ ...(f['id'] ? { id: f['id'] } : {}), event: f['event'] as Msg['event'], data });
          }
        }
      } catch { /* queda pedida pelo teste */ }
      seen.open = false;
    })();
    return seen;
  };
  return { db, s, live, login, watch, port };
}
const frames = (got: Msg[]): Buffer[] => got.flatMap((m) => {
  const b = Buffer.from(m.data.frames ?? m.data.frame ?? '', 'base64'), n = m.data.count ?? (m.event === 'state' ? 1 : 0);
  return Array.from({ length: n }, (_, i) => b.subarray(i * b.length / n, (i + 1) * b.length / n));
});
const events = (got: Msg[]): string[] => got.flatMap((m) => (m.data.events ?? []).map(key));
const order = (db: Db, s: Awaited<ReturnType<typeof seed>>, live: LiveMatches, side: 0 | 1, a: number) => live.submit({ matchId: s.match, userId: s.users[side]!, side, clientKey: randomUUID(), type: 1, a });
const official = async (db: Db, side?: 0 | 1) => (await db.query('SELECT tick::int, type, side, detail FROM matches.match_event ORDER BY ordinal')).rows
  .filter((e) => !e.type.startsWith('command_') || e.side === side).map((e) => key({ ...e, side: e.side === null ? null : ['home', 'away'][e.side] }));

test('a transmissão é a partida oficial, quadro a quadro, e esconde a prancheta do rival', async (t) => {
  const { db, s, live, login, watch } = await setup(t);
  const [home, away, other] = [await login('u0'), await login('u1'), await login('u2')];
  assert.equal((await watch(home)).status, 503); // ainda sem servidor: tentar de novo
  await kickOff(db, s.match);
  live.start(20);
  await until(() => live.running.has(s.match));
  const denied = await watch(other);
  assert.deepEqual([denied.status, denied.body.code], [404, 'match_not_found']); // amistoso alheio não existe
  const h = await watch(home), a = await watch(away);
  assert.deepEqual([h.status, h.type], [200, 'text/event-stream']);
  // Entradas em instantes quaisquer, inclusive no meio de um avanço.
  const joined: Awaited<ReturnType<typeof watch>>[] = [];
  const joining = (async () => { for (let i = 0; i < 12; i++) { const w = await watch(i % 2 ? home : away); joined.push(w); await sleep(40); w.stop(); await sleep(7); } })();
  await order(db, s, live, 0, 70); await order(db, s, live, 1, 30); await order(db, s, live, 0, 60);
  await joining;
  await until(() => h.got.at(-1)?.event === 'end' && a.got.at(-1)?.event === 'end');
  const hash = (await db.query('SELECT final_hash FROM matches.match')).rows[0].final_hash;
  assert.deepEqual(h.got.at(-1)!.data, { status: 'completed', hash });
  await until(() => !h.open);

  const input = await inTx(db, async (tx) => engineInput(tx, await lockMatch(tx, s.match))), e = await EngineSession.open(input);
  for (const c of input.commands) e.send(c);
  const truth = (await e.play(1e6)).frames;
  await e.close();
  const shown = frames(h.got).map((b) => ({ tick: decodeFrame(b).tick, hex: b.toString('hex') })), first = shown[0]!.tick;
  assert.deepEqual(shown.slice(1).map((f) => f.tick), Array.from({ length: Math.ceil((2 * (truth.length - 1) - first) / 2) }, (_, i) => first + (first % 2 ? 1 : 2) + i * 2), 'sem buraco nem repetição');
  for (const f of shown) if (f.tick % 2 === 0) assert.equal(f.hex, truth[f.tick / 2], `quadro ${f.tick}`);
  for (const w of joined) { const k = frames(w.got).map((f) => decodeFrame(f).tick); assert.ok(k.every((x, i) => i === 0 || x - k[i - 1]! === (k[i - 1]! % 2 ? 1 : 2)), `buraco em ${k.slice(0, 8).join()}`); }
  assert.deepEqual(events(h.got), await official(db, 0));
  assert.deepEqual(events(a.got), await official(db, 1));
  assert.equal(events(h.got).filter((x) => x.includes('command_')).length, 2);
  assert.equal(events(a.got).filter((x) => x.includes('command_')).length, 1);
  assert.equal((await db.query('SELECT 1 FROM matches.live_event')).rowCount, 0, 'o provisório sai junto com a partida');
  const late = await watch(home);
  assert.deepEqual([late.status, late.body.code], [409, 'match_over']);
});

test('quem cai retoma do último lance, mesmo que a partida tenha trocado de servidor', async (t) => {
  const { db, s, live, login, watch } = await setup(t);
  const home = await login('u0');
  await kickOff(db, s.match);
  live.start(20);
  await until(() => live.running.has(s.match));
  const one = await watch(home);
  for (const a of [10, 20, 30]) { await order(db, s, live, 0, a); await sleep(60); }
  await until(() => events(one.got).length >= 3);
  one.stop();
  const last = one.got.findLast((m) => m.id)!.id!;
  for (const a of [40, 50]) { await order(db, s, live, 0, a); await sleep(60); }
  await until(async () => (await db.query('SELECT 1 FROM matches.live_event')).rowCount! >= 4);

  // O servidor larga a partida; outro a retoma do checkpoint, sem ter visto o começo.
  const all = await watch(home);
  await live.stop();
  await until(() => !all.open);
  assert.notEqual(all.got.at(-1)!.event, 'end', 'queda não é fim de jogo');
  const next = new LiveMatches(db, { speed: 30, checkpointEvery: 250 });
  t.after(() => next.stop());
  Object.assign(live, { watch: next.watch, mayWatch: next.mayWatch });
  next.start(20);
  await until(() => next.running.has(s.match));
  assert.ok(next.running.get(s.match)!.resumedFrom > 0, 'retomou de um checkpoint');
  const two = await watch(home, last), fresh = await watch(home);
  await until(() => two.got.length);
  assert.equal(two.got[0]!.data.reset, false);
  await until(() => two.got.at(-1)?.event === 'end' && fresh.got.at(-1)?.event === 'end');
  assert.deepEqual([...events(one.got.slice(0, one.got.findLastIndex((m) => m.id === last) + 1)), ...events(two.got)], await official(db, 0), 'nenhum lance perdido nem repetido');
  assert.deepEqual(events(fresh.got), await official(db, 0), 'quem chega agora recebe desde o começo');
});

test('depois de um rollback, quem reconecta é avisado para descartar o que viu', async (t) => {
  const { db, s, live, login, watch } = await setup(t);
  const home = await login('u0');
  await kickOff(db, s.match);
  live.start(20);
  await until(() => live.running.has(s.match));
  const w = await watch(home);
  await order(db, s, live, 0, 10);
  await until(() => events(w.got).length > 0 && (live.running.get(s.match)?.head ?? 0) > 1000);
  const last = w.got.findLast((m) => m.id)!.id!;
  await rollback(db, { matchId: s.match, toTick: 0, reason: 'infrastructure', note: 'teste', actorUserId: s.users[0]! });
  assert.equal((await db.query('SELECT 1 FROM matches.live_event')).rowCount, 0);
  await until(() => !w.open);
  let again: Awaited<ReturnType<typeof watch>>;
  await until(async () => { again = await watch(home, last); return again.status === 200; });
  await until(() => again.got.length);
  assert.equal(again!.got[0]!.data.reset, true);
  await until(() => again.got.at(-1)?.event === 'end');
  assert.deepEqual(events(again!.got), await official(db, 0));
  assert.ok(!events(again!.got).some((x) => x.includes('command_')), 'a ordem desfeita não aparece');
});

test('limites: por pessoa, por servidor, cliente parado e cargo perdido', async (t) => {
  const { db, s, live, login, watch } = await setup(t, { speed: 1, recheckMs: 100, maxStreams: 4 });
  const [home, away] = [await login('u0'), await login('u1')];
  await kickOff(db, s.match);
  live.start(20);
  await until(() => live.running.has(s.match));
  const mine = [await watch(home), await watch(home), await watch(home)];
  const extra = await watch(home);
  assert.equal(extra.status, 200, 'a nova toma o lugar da mais antiga');
  await until(() => !mine[0]!.open);
  assert.deepEqual(mine[0]!.got.at(-1)!.data, { status: 'replaced', hash: null });
  const rival = await watch(away);
  assert.equal(rival.status, 200);
  assert.equal(live.watchers(), 4);
  const reserve = await watch(away);
  assert.equal(reserve.status, 200, 'acima do limite, ainda há vaga para quem tem cargo');
  assert.equal((await watch(away)).status, 503);
  reserve.stop();
  await until(() => live.watchers() === 4);
  extra.stop();
  await until(() => live.watchers() === 3);
  assert.equal((await watch(home)).status, 200, 'sair devolve a vaga');
  // Perdeu o cargo: a transmissão acaba sozinha, e o amistoso deixa de existir para a pessoa.
  await db.query('DELETE FROM permissions.club_role WHERE user_id = $1', [s.users[1]]);
  await until(() => !rival.open);
  assert.equal((await watch(away)).status, 404);
  assert.ok(mine[1]!.open);
});

test('plateia não ocupa a vaga dos treinadores', async (t) => {
  const { db, s, live, login, watch } = await setup(t, { speed: 1, maxStreams: 2 });
  const one = async (sql: string, args: unknown[] = []) => (await db.query(sql, args)).rows[0].id as string;
  const rules = await one(`INSERT INTO competitions.rule_set (name, version, half_seconds, max_substitutions, pitch_length_m, pitch_width_m) VALUES ('L',1,60,5,105,68) RETURNING id`);
  const c = await one(`INSERT INTO competitions.competition (universe_id, name, category) VALUES ($1,'Liga','men_first') RETURNING id`, [s.universe]);
  const e = await one(`INSERT INTO competitions.edition (competition_id, season, rule_set_id, universe_id, category) VALUES ($1,'2027',$2,$3,'men_first') RETURNING id`, [c, rules, s.universe]);
  await inTx(db, async (tx) => { await tx.query('SET LOCAL session_replication_role = replica'); await tx.query(`UPDATE calendar.fixture SET edition_id = $1, category = 'men_first', phase = 'league', round = 1, slot = 1, attempt = 1`, [e]); });
  await kickOff(db, s.match);
  live.start(20);
  await until(() => live.running.has(s.match));
  const fan = await login('u2');
  assert.deepEqual([(await watch(fan)).status, (await watch(fan)).status, (await watch(fan)).status], [200, 200, 503]);
  assert.equal((await watch(await login('u0'))).status, 200);
});

test('quem cai durante a autenticação não vira espectador fantasma', async (t) => {
  const { db, s, live, login, watch, port } = await setup(t, { speed: 1 });
  await kickOff(db, s.match);
  live.start(20);
  await until(() => live.running.has(s.match));
  const token = await login('u0');
  for (let i = 0; i < 24; i++) {
    const c = dial(port, '127.0.0.1');
    c.on('error', () => {});
    await new Promise<void>((ok) => c.once('connect', () => ok()));
    c.write(`GET /v1/matches/${s.match}/live HTTP/1.1\r\nHost: x\r\nAuthorization: Bearer ${token}\r\n\r\n`);
    await sleep(i % 6);
    if (i % 2) c.destroy(); else c.resetAndDestroy();
  }
  await sleep(500);
  assert.equal(live.watchers(), 0);
  assert.equal((await watch(token)).status, 200);
});

test('cada treinador vê as próprias ordens em vigor, e só as dele', async (t) => {
  const { db, s, live, login, watch } = await setup(t, { speed: 5 });
  await kickOff(db, s.match);
  live.start(20);
  await until(() => live.running.has(s.match));
  const [home, away] = [await login('u0'), await login('u1')];
  const w = await watch(home), rival = await watch(away), start = { formation: '4-4-2', line: 50, width: 50, intensity: 50 };
  await until(() => w.got.length && rival.got.length);
  assert.deepEqual(w.got[0]!.data.orders, { home: start, away: null });
  assert.deepEqual(rival.got[0]!.data.orders, { home: null, away: start });
  const send = (c: Parameters<typeof toEngine>[0]) => live.submit({ matchId: s.match, userId: s.users[0]!, side: 0, clientKey: c.clientKey, ...toEngine(c) });
  await send({ side: 'home', clientKey: randomUUID(), type: 'set_formation', formation: '3-5-2' });
  await send({ side: 'home', clientKey: randomUUID(), type: 'set_width', value: 80 });
  const now = { ...start, formation: '3-5-2', width: 80 };
  await until(() => events(w.got).length >= 3);
  assert.deepEqual(w.got.findLast((m) => m.data.orders)!.data.orders, { home: now, away: null });
  assert.ok(rival.got.slice(1).every((m) => !m.data.orders), 'o rival não recebe nem o aviso de que algo mudou');
  // Outro servidor, sem lances guardados, como numa partida que começou antes de eles existirem.
  await until(async () => (await db.query('SELECT 1 FROM matches.checkpoint')).rowCount);
  await live.stop();
  await db.query('DELETE FROM matches.live_event');
  const next = new LiveMatches(db, { speed: 5, checkpointEvery: 250 });
  t.after(() => next.stop());
  Object.assign(live, { watch: next.watch, mayWatch: next.mayWatch });
  next.start(20);
  await until(() => next.running.has(s.match));
  const again = await watch(home);
  await until(() => again.got.length);
  assert.deepEqual(again.got[0]!.data.orders, { home: now, away: null });
  assert.ok(events(again.got).some((x) => x.includes('match_started')), 'refez do início e recuperou os lances');
});

test('rollback e checkpoint pegam as travas na mesma ordem', async (t) => {
  const { db, s } = await setup(t);
  await kickOff(db, s.match);
  const live = await LiveMatch.open(db, s.match, { checkpointEvery: 5, leaseMs: 60_000 });
  t.after(() => live.stop());
  // Um rollback parado depois da primeira trava: o checkpoint tem de esperar por ela sem segurar a outra.
  const tx = await db.connect();
  try {
    await tx.query('BEGIN');
    await tx.query('SELECT 1 FROM matches.match WHERE id = $1 FOR UPDATE', [s.match]);
    const going = live.advanceTo(live.head + 5).catch((e: unknown) => e);
    await until(async () => (await db.query(`SELECT 1 FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'`)).rowCount);
    await tx.query('UPDATE matches.live SET owner = NULL, lease_until = now() WHERE match_id = $1', [s.match]);
    await tx.query('COMMIT');
    assert.ok(await going instanceof LostMatch);
  } finally { tx.release(); }
});

test('conferir quem assiste não gasta conexão da simulação', async (t) => {
  const { db, s } = await setup(t), dead = connect('postgresql://nao-usado');
  assert.equal(await new LiveMatches(dead, { viewerDb: db }).mayWatch(s.match, s.users[0]!), 'true,false');
});

test('sessão encerrada tira da transmissão mesmo com a outra conferência falhando; e quem não lê o fim é cortado', async (t) => {
  const x = await setup(t), token = await x.login('u0'), closers: (() => void)[] = [];
  let asked = 0, socket!: Socket;
  const api = createApi({ db: x.db, recheckMs: 50, lingerMs: 200, verifyLogin: async () => ({ issuer: 'test', subject: 'u0' }), live: {
    submit: async () => { throw new Error(); }, attend: async () => { throw new Error(); }, ...idle,
    mayWatch: async () => { if (asked++) throw new Error('banco fora do ar'); return 'true,false'; },
    watch: async (_m, _u, _s, w) => { 
      closers.push(() => w.close());
      for (let i = 0; i < 2000 && socket.writableLength < 100_000; i++) { w.send(Buffer.alloc(32_768, 32)); await sleep(1); } // até o sistema parar de aceitar
      assert.ok(socket.writableLength >= 100_000);
      return () => {};
    } } });
  api.on('connection', (c) => { socket = c; });
  await new Promise<void>((ok) => api.listen(0, '127.0.0.1', ok));
  t.after(() => { api.closeAllConnections(); api.close(); });
  const open = () => new Promise<number>((ok) => api.getConnections((_e, n) => ok(n)));
  const mute = async () => {
    const c = dial((api.address() as { port: number }).port, '127.0.0.1');
    c.on('error', () => {}); c.pause(); t.after(() => c.destroy());
    c.write(`GET /v1/matches/1/live HTTP/1.1\r\nHost: x\r\nAuthorization: Bearer ${token}\r\n\r\n`);
    const n = closers.length;
    await until(() => closers.length > n);
  };
  await mute();
  await until(() => asked > 3);
  assert.equal(await open(), 1, 'falha do banco, sozinha, não tira ninguém');
  closers[0]!();
  await until(async () => (await open()) === 0, 3000);
  asked = 0;
  await mute();
  await x.db.query('DELETE FROM identity.session').catch(() => x.db.query('UPDATE identity.session SET revoked_at = now()'));
  await until(async () => (await open()) === 0, 3000);
});

test('quem abre e não lê é desligado, sem crescer na memória', async (t) => {
  let sent = 0, left = false;
  const x = await setup(t);
  const api = createApi({ db: x.db, verifyLogin: async (k) => ({ issuer: 'test', subject: k.split('.')[0]! }), live: {
    submit: async () => { throw new Error(); }, attend: async () => { throw new Error(); }, mayWatch: async () => '', ...idle,
    watch: async (_m, _u, _s, w) => {
      const timer = setInterval(() => { for (let i = 0; i < 16; i++) { w.send(Buffer.alloc(65_536, 32)); sent += 65_536; } }, 1);
      return () => { left = true; clearInterval(timer); };
    } } });
  await new Promise<void>((ok) => api.listen(0, '127.0.0.1', ok));
  t.after(() => { api.closeAllConnections(); api.close(); });
  const mute = dial((api.address() as { port: number }).port, '127.0.0.1');
  mute.on('error', () => {});
  t.after(() => mute.destroy());
  mute.pause();
  mute.write(`GET /v1/matches/1/live HTTP/1.1\r\nHost: x\r\nAuthorization: Bearer ${await x.login('u0')}\r\n\r\n`);
  await until(() => left);
  assert.ok(sent < 64 * 2 ** 20, `enviou ${sent} bytes a quem não lia`);
});
