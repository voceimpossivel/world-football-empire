import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { connect as dial } from 'node:net';
import { createApi } from '../src/api/server.ts';
import { LiveStream } from '../src/api/v1.ts';
import { inTx, type Db } from '../src/platform/db.ts';
import { decodeFrame, EngineSession } from '../src/modules/engine/contract.ts';
import { kickOff, LiveMatches, rollback } from '../src/modules/matches/contract.ts';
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
  return { db, s, live, login, watch };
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
  const truth = (await e.play(e.totalTicks)).frames;
  await e.close();
  const shown = frames(h.got).map((b) => ({ tick: decodeFrame(b).tick, hex: b.toString('hex') })), first = shown[0]!.tick;
  assert.deepEqual(shown.slice(1).map((f) => f.tick), Array.from({ length: Math.ceil((6000 - first) / 2) }, (_, i) => first + (first % 2 ? 1 : 2) + i * 2), 'sem buraco nem repetição');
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
  assert.deepEqual([extra.status, extra.body.code], [429, 'rate_limited']);
  const rival = await watch(away);
  assert.equal(rival.status, 200);
  assert.equal(live.watchers(), 4);
  assert.equal((await watch(away)).status, 503);
  mine[0]!.stop();
  await until(() => live.watchers() === 3);
  assert.equal((await watch(home)).status, 200, 'sair devolve a vaga');
  // Perdeu o cargo: a transmissão acaba sozinha, e o amistoso deixa de existir para a pessoa.
  await db.query('DELETE FROM permissions.club_role WHERE user_id = $1', [s.users[1]]);
  await until(() => !rival.open);
  assert.equal((await watch(away)).status, 404);
  assert.ok(mine[1]!.open);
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
