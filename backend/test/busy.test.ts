import test from 'node:test';
import assert from 'node:assert/strict';
import { smallUniverse } from '../src/app/universe/generate.ts';
import { foundUniverse } from '../src/app/world/found.ts';
import { getTraining, putTraining } from '../src/app/management.ts';
import { claimClub } from '../src/app/claims.ts';
import { processDay } from '../src/modules/academy/contract.ts';
import { lockUniverse } from '../src/modules/world/contract.ts';
import { inTx, inTxAgain, type Db } from '../src/platform/db.ts';
import { AppError } from '../src/platform/errors.ts';
import { Gate } from '../src/platform/gate.ts';
import { start } from './api-support.ts';
import { freshDb } from './support.ts';

const CONFIG = { ...smallUniverse, clubsPerDivision: 4, squads: { men_first: 24, men_u20: 20, men_u17: 20 } };
const one = async <T = string>(db: Db, sql: string, args: unknown[] = []): Promise<T> => Object.values((await db.query(sql, args)).rows[0]!)[0] as T;
const wait = (ms: number) => new Promise((ok) => setTimeout(ok, ms));
const busy = (e: unknown) => e instanceof AppError && e.code === 'rate_limited' && (e as { retryAfter?: number }).retryAfter === 1;

test('fila das operações pesadas: por processo, por pessoa, e quem espera demais desiste', async () => {
  // Prazo folgado onde se conta quem passa: uma pausa da máquina não pode virar desistência. O curto fica só para a desistência.
  let gate = new Gate({ slots: 3, perKey: 2, queue: 5, waitMs: 10_000 });
  let now = 0, top = 0; const mine = new Map<string, number>();
  const job = (key: string, ms: number) => gate.run(key, async () => {
    const n = (mine.get(key) ?? 0) + 1; mine.set(key, n); assert.ok(n <= 2, 'por pessoa'); top = Math.max(top, ++now);
    await wait(ms); now--; mine.set(key, mine.get(key)! - 1); return key;
  });
  // Uma pessoa insistente não ocupa a vaga dos outros: roda 2, espera 4, e o resto é recusado na hora.
  const spam = Array.from({ length: 8 }, () => job('a', 10)), other = job('b', 10);
  const done = await Promise.allSettled(spam);
  assert.equal(await other, 'b');
  assert.deepEqual([done.filter((r) => r.status === 'fulfilled').length, top], [6, 3]);
  for (const r of done) if (r.status === 'rejected') assert.ok(busy(r.reason));
  gate = new Gate({ slots: 3, perKey: 2, queue: 5, waitMs: 60 });
  const slow = [job('a', 150), job('a', 150)];
  await assert.rejects(job('a', 1), busy, 'esperou demais');
  await Promise.all(slow);
  // Falha devolve a vaga.
  for (let i = 0; i < 5; i++) await assert.rejects(gate.run('c', async () => { throw new Error('x'); }), /x/);
  assert.equal(await job('c', 1), 'c');
});

test('com o universo travado, 12 pedidos de mercado não seguram uma leitura simples nem esperam sem fim', async (t) => {
  const x = await start(t), { db } = x, { universeId: u } = await foundUniverse(db, CONFIG, 7), tok = await x.login('dono'), other = await x.login('outro');
  const c = await one(db, 'SELECT min(id)::text FROM clubs.club WHERE universe_id = $1', [u]);
  assert.equal((await x.call('POST', `/v1/clubs/${c}/claim`, { token: tok })).status, 200);
  const player = await one(db, `SELECT s.player_id::text FROM academy.squad_member s JOIN clubs.team g ON g.id = s.team_id JOIN players.player p ON p.id = s.player_id
    WHERE g.category = 'men_first' AND g.club_id <> $1 AND g.universe_id = $2 AND p.birth_date < '2005-01-01' ORDER BY 1 LIMIT 1`, [c, u]);
  const tx = await db.connect();
  try {
    await tx.query('BEGIN'); await lockUniverse(tx, u); // o relógio fechando o dia
    // O que já dá para recusar é recusado sem esperar a trava.
    let t0 = performance.now();
    const wrong = await Promise.all([x.call('POST', `/v1/clubs/${c}/transfers/999999/answer`, { token: tok, body: { version: 1, action: 'accept' } }),
      x.call('POST', `/v1/clubs/${c}/transfers`, { token: other, body: { playerId: player, feeCents: '1', wageCentsMonth: '100000', seasons: 1 } }),
      x.call('POST', `/v1/clubs/${c}/transfers`, { token: tok, body: { playerId: '99999999', feeCents: '1', wageCentsMonth: '100000', seasons: 1 } })]);
    assert.deepEqual(wrong.map((r) => r.body['code']), ['negotiation_not_found', 'forbidden', 'player_not_found']);
    assert.ok(performance.now() - t0 < 1000);

    t0 = performance.now();
    const all = Array.from({ length: 12 }, () => x.call('POST', `/v1/clubs/${c}/transfers`, { token: tok, body: { playerId: player, feeCents: '1', wageCentsMonth: '100000', seasons: 1 } }));
    await wait(300);
    const t1 = performance.now(), me = await x.call('GET', '/v1/me', { token: other }), read = performance.now() - t1;
    const answers = await Promise.all(all), total = performance.now() - t0, codes = answers.map((r) => r.body['code'] as string);
    t.diagnostic(`leitura simples ao lado de 12 pedidos: ${Math.round(read)} ms; os 12 responderam em ${Math.round(total)} ms: ${codes.join()}`);
    assert.equal(me.status, 200);
    assert.ok(read < 1000, `${read} ms`);
    assert.ok(total < 8000, `${total} ms`);
    assert.deepEqual([...new Set(codes)].sort(), ['conflict', 'rate_limited']);
    assert.ok(answers.every((r) => r.body['code'] !== 'rate_limited' || r.headers.get('retry-after') === '1'));
  } finally { await tx.query('ROLLBACK'); tx.release(); }
  assert.deepEqual(x.logged, []);
});

test('primeiro dia: treino salvo durante o fechamento não derruba o relógio', async (t) => {
  const db = await freshDb(t), { universeId: u } = await foundUniverse(db, CONFIG, 7), me = await one(db, `INSERT INTO identity.app_user (handle) VALUES ('solo') RETURNING id`);
  const c = await one(db, 'SELECT min(id)::text FROM clubs.club'); await claimClub(db, me, c);
  const team = await one(db, `SELECT id FROM clubs.team WHERE club_id = $1 AND category = 'men_first'`, [c]), { next } = await getTraining(db, me, team);
  const plan = { weekStart: next.weekStart, focus: 'technical', intensity: 60 } as const;
  let training: Promise<unknown> = Promise.resolve();
  await inTx(db, async (tx) => {
    await lockUniverse(tx, u);
    training = putTraining(db, me, team, plan).then(() => 'ok', (e: AppError) => e.code);
    await wait(400);
    await processDay(tx, u, '2027-01-10');
  });
  assert.equal(await training, 'ok');
  // A linha já nasce com o universo.
  assert.equal(await one(db, 'SELECT count(*)::int FROM academy.clock WHERE universe_id = $1', [u]), 1);
});

test('o relógio tenta de novo ao perder uma disputa de travas, e só um número limitado de vezes', async (t) => {
  const db = await freshDb(t);
  await db.query('CREATE TABLE public.x (id int PRIMARY KEY, n int NOT NULL); INSERT INTO public.x VALUES (1, 0), (2, 0)');
  // Duas transações em ordem contrária: uma delas perde com 40P01 e termina na segunda tentativa.
  let tries = 0;
  const cross = (a: number, b: number) => inTxAgain(db, async (tx) => { tries++; await tx.query('UPDATE public.x SET n = n + 1 WHERE id = $1', [a]); await wait(100); await tx.query('UPDATE public.x SET n = n + 1 WHERE id = $1', [b]); });
  await Promise.all([cross(1, 2), cross(2, 1)]);
  assert.deepEqual([tries, (await db.query('SELECT n FROM public.x ORDER BY id')).rows.map((r) => r.n)], [3, [2, 2]]);
  for (const [sqlstate, times] of [['40001', 4], ['40P01', 4], ['23505', 1]] as const) {
    let n = 0;
    await assert.rejects(inTxAgain(db, async (tx) => { n++; await tx.query(`DO $$ BEGIN RAISE EXCEPTION 'x' USING ERRCODE = '${sqlstate}'; END $$`); }), (e: { code?: string }) => e.code === sqlstate);
    assert.equal(n, times);
  }
});
