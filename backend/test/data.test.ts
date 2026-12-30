import test from 'node:test';
import assert from 'node:assert/strict';
import { inTx, migrate, type Tx } from '../src/platform/db.ts';
import { consume, pendingEvents, publish } from '../src/platform/events.ts';
import { postTransaction, balance } from '../src/modules/finance/contract.ts';
import { freshDb, seed } from './support.ts';

const code = (c: string) => (e: unknown) => { assert.equal((e as { code?: string }).code, c); return true; };

test('migração é repetível', async (t) => {
  const db = await freshDb(t);
  assert.deepEqual(await migrate(db), []);
});

test('atleta não pode ter dois contratos no mesmo dia, nem em corrida', async (t) => {
  const db = await freshDb(t);
  const s = await seed(db);
  const sign = (club: string, period: string) => db.query('INSERT INTO contracts.contract (universe_id, club_id, player_id, period, wage_cents_month) VALUES ($1,$2,$3,$4,100000)', [s.universe, club, s.squads[0]![0], period]);
  const race = await Promise.allSettled([sign(s.clubs[0]!, '[2027-01-01,2028-01-01)'), sign(s.clubs[1]!, '[2027-06-01,2029-01-01)')]);
  assert.equal(race.filter((r) => r.status === 'fulfilled').length, 1);
  await sign(s.clubs[1]!, '[2029-01-01,2030-01-01)');
});

test('nada cruza universos', async (t) => {
  const db = await freshDb(t);
  const s = await seed(db);
  const other = (await db.query<{ id: string }>(`INSERT INTO world.universe (name, kind, current_day) VALUES ('Outro','custom','2027-01-01') RETURNING id`)).rows[0]!.id;
  await assert.rejects(db.query(`INSERT INTO contracts.contract (universe_id, club_id, player_id, period, wage_cents_month) VALUES ($1,$2,$3,'[2027-01-01,2028-01-01)',1)`, [other, s.clubs[0], s.squads[0]![0]]), code('23503'));
});

test('contabilidade: balanceada, idempotente e imutável', async (t) => {
  const db = await freshDb(t);
  const { clubs: [club] } = await seed(db);
  const p = { clubId: club!, worldDay: '2027-01-10', description: 'Bilheteria', idempotencyKey: 'gate:1', entries: [{ account: 'cash', cents: 500_00n }, { account: 'tickets', cents: -500_00n }] };
  const runs = await Promise.all(Array.from({ length: 8 }, () => inTx(db, (tx) => postTransaction(tx, p))));
  assert.equal(runs.filter((r) => !r.replayed).length, 1);
  assert.equal(await inTx(db, (tx) => balance(tx, club!, 'cash')), 500_00n);
  await assert.rejects(inTx(db, (tx) => postTransaction(tx, { ...p, idempotencyKey: 'bad', entries: [{ account: 'cash', cents: 1n }] })), code('23514'));
  await assert.rejects(inTx(db, (tx) => postTransaction(tx, { ...p, idempotencyKey: 'empty', entries: [] })), code('23514'));
  await assert.rejects(db.query('UPDATE finance.entry SET amount_cents = 1'), code('23000'));
  await assert.rejects(db.query('DELETE FROM finance.transaction'), code('23000'));
  assert.equal(await inTx(db, (tx) => balance(tx, club!, 'cash')), 500_00n);
});

test('evento: falha do consumidor desfaz o efeito e a entrega é refeita uma vez', async (t) => {
  const db = await freshDb(t);
  const { clubs: [club] } = await seed(db);
  await inTx(db, async (tx) => { for (let i = 0; i < 2; i++) await publish(tx, { type: 'matches.match_completed', version: 1, source: 'test', data: {}, dedupeKey: 'k' }); });
  const pay = (fail: boolean) => consume(db, 'finance', ['matches.match_completed'], async (tx, e) => {
    await postTransaction(tx, { clubId: club!, worldDay: '2027-01-10', description: 'x', idempotencyKey: e.id, entries: [{ account: 'cash', cents: 7n }, { account: 'tickets', cents: -7n }] });
    if (fail) throw new Error('queda simulada');
  });
  await assert.rejects(pay(true), /queda simulada/);
  assert.equal(await inTx(db, (tx) => balance(tx, club!, 'cash')), 0n);
  const counts = await Promise.all([pay(false), pay(false), pay(false)]);
  assert.equal(counts.reduce((a, b) => a + b), 1);
  assert.equal(await inTx(db, (tx) => balance(tx, club!, 'cash')), 7n);
});

test('evento: o atalho da fila não pula quem terminou de publicar depois, quem falhou nem um tipo novo', async (t) => {
  const db = await freshDb(t), got: number[] = [];
  const post = (tx: Tx, type: string, n: number) => publish(tx, { type, version: 1, source: 'test', data: { n } });
  const cursor = async (who: string) => (await db.query<{ p: number }>('SELECT position::int p FROM platform.event_cursor WHERE consumer = $1', [who])).rows[0]?.p;
  const read = (who: string, types = ['a.x'], fail = 0) => consume(db, who, types, async (_tx, e) => { if (e.data['n'] === fail) throw new Error('defeito'); got.push(Number(e.data['n'])); });

  // A posição 1 ainda não foi gravada quando a 2 é entregue: o atalho espera em vez de passar por cima dela.
  const slow = await db.connect();
  await slow.query('BEGIN'); await post(slow, 'a.x', 1);
  await inTx(db, (tx) => post(tx, 'a.x', 2));
  assert.equal(await read('um'), 1);
  assert.equal(await cursor('um'), undefined);
  await slow.query('COMMIT'); slow.release();
  assert.equal(await read('um'), 1);
  assert.deepEqual([got.splice(0), await cursor('um')], [[2, 1], 2]);

  // Um evento com defeito segura o atalho logo antes dele, e é entregue quando o defeito acaba.
  await inTx(db, async (tx) => { await post(tx, 'a.x', 3); await post(tx, 'a.x', 4); });
  await assert.rejects(read('dois', ['a.x'], 3), /defeito/);
  assert.equal(await cursor('dois'), 2);
  assert.deepEqual((await pendingEvents(db, [['dois', ['a.x']]])).map((r) => r.pending), [2]);
  await read('dois');
  assert.deepEqual(got.splice(0), [1, 2, 3, 4]);

  // Quem passa a pedir outro tipo recebe também os antigos dele, uma vez cada.
  await inTx(db, (tx) => post(tx, 'b.y', 5));
  await read('tres'); got.length = 0;
  assert.equal(await cursor('tres'), 5);
  assert.deepEqual((await pendingEvents(db, [['tres', ['a.x', 'b.y']]])).map((r) => r.pending), [1]);
  await read('tres', ['a.x', 'b.y']);
  assert.deepEqual(got.splice(0), [5]);

  // Apagar as entregas pede tudo de novo, e só a quem as teve apagadas.
  await db.query(`DELETE FROM platform.event_consumption WHERE consumer = 'dois'`);
  assert.deepEqual([await cursor('dois'), await cursor('um')], [undefined, 2]);
  await read('dois');
  assert.deepEqual(got.splice(0), [1, 2, 3, 4]);
  await db.query('TRUNCATE platform.event_consumption');
  assert.equal(await cursor('um'), undefined);
});
