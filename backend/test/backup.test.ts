import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { backup, restore, rotate } from '../src/app/backup.ts';
import { connect, inTx, migrate, type Db } from '../src/platform/db.ts';
import { completeMatch, submitCommand, verifyReplay } from '../src/modules/matches/contract.ts';
import { postTransaction } from '../src/modules/finance/contract.ts';
import { freshDb, seed } from './support.ts';

const nameOf = async (db: Db) => (await db.query<{ d: string }>('SELECT current_database() d')).rows[0]!.d;
const urlOf = (name: string) => { const u = new URL(process.env['WFE_TEST_DATABASE_URL']!); u.pathname = `/${name}`; return u.href; };
const post = (db: Db, club: string, key: string) => inTx(db, (tx) => postTransaction(tx, { clubId: club, worldDay: '2027-01-10', description: 'x', idempotencyKey: key, entries: [{ account: 'cash', cents: 5n }, { account: 'tickets', cents: -5n }] }));

async function empty(t: TestContext): Promise<string> {
  const root = connect(process.env['WFE_TEST_DATABASE_URL']!), name = `wfe_${randomBytes(6).toString('hex')}`;
  await root.query(`CREATE DATABASE ${name}`);
  t.after(async () => { await root.query(`DROP DATABASE ${name} WITH (FORCE)`); await root.end(); });
  return urlOf(name);
}
const folder = (t: TestContext) => { const d = mkdtempSync(join(tmpdir(), 'wfe-bk-')); t.after(() => rmSync(d, { recursive: true, force: true })); return join(d, 'copia'); };

test('cópia com o jogo em uso, restauração idêntica e mundo que continua', async (t) => {
  const db = await freshDb(t);
  const s = await seed(db);
  await submitCommand(db, { matchId: s.match, userId: s.users[0]!, side: 0, clientKey: randomUUID(), type: 1, a: 70 }, 500);
  await completeMatch(db, s.match);
  await db.query(`INSERT INTO multiplayer.presence VALUES (1,'online')`);

  // Lançamentos continuam entrando durante a cópia.
  let on = true, n = 0;
  const writer = (async () => { while (on) await post(db, s.clubs[0]!, `k${n++}`); })();
  const dir = folder(t);
  const m = await backup(urlOf(await nameOf(db)), dir);
  on = false;
  await writer;
  assert.equal(statSync(join(dir, 'data.dump')).mode & 0o077, 0, 'cópia legível por outros usuários');
  const copied = Number(m.tables['finance.transaction']!.rows);
  assert.equal(Number(m.tables['finance.entry']!.rows), copied * 2);
  assert.ok(n > copied, 'o teste precisa ter escrito depois do instante da cópia');

  const target = await empty(t);
  await restore(dir, target);
  const back = connect(target);
  t.after(() => back.end());
  assert.equal((await verifyReplay(back, s.match)).ok, true);
  assert.equal((await back.query('SELECT 1 FROM multiplayer.presence')).rowCount, 0);
  assert.deepEqual(await migrate(back), []);
  assert.equal((await post(back, s.clubs[0]!, 'k0')).replayed, copied > 0); // idempotência atravessa a restauração
  assert.equal((await post(back, s.clubs[0]!, 'depois')).replayed, false); // sequências não colidem
  await assert.rejects(back.query('UPDATE finance.entry SET amount_cents = 1'), /append-only/);
  await assert.rejects(back.query(`UPDATE matches.match SET final_hash = '0'`), /closed/);
});

test('cópia corrompida, destino ocupado e divergência são recusados', async (t) => {
  const db = await freshDb(t);
  await seed(db);
  const dir = folder(t), url = urlOf(await nameOf(db));
  await backup(url, dir);
  await assert.rejects(restore(dir, url), /não está vazio/);
  await assert.rejects(backup(url, dir)); // nunca sobrescreve uma cópia existente
  assert.ok(existsSync(join(dir, 'manifest.json')));

  const target = await empty(t), mf = join(dir, 'manifest.json'), text = readFileSync(mf, 'utf8');
  const lie = JSON.parse(text);
  lie.tables['players.player'].rows = '31';
  writeFileSync(mf, JSON.stringify(lie));
  await assert.rejects(restore(dir, target), /divergente em: players\.player/);
  writeFileSync(mf, text);

  const dump = join(dir, 'data.dump'), bytes = readFileSync(dump);
  bytes[bytes.length >> 1]! ^= 1;
  writeFileSync(dump, bytes);
  await assert.rejects(restore(dir, await empty(t)), /corrompida/);
});

test('falha no meio não deixa cópia com nome final', async (t) => {
  const db = await freshDb(t);
  const dir = folder(t), old = process.env['WFE_PG_BIN'];
  process.env['WFE_PG_BIN'] = '/nao/existe';
  t.after(() => { if (old === undefined) delete process.env['WFE_PG_BIN']; else process.env['WFE_PG_BIN'] = old; });
  await assert.rejects(backup(urlOf(await nameOf(db)), dir));
  assert.equal(existsSync(dir), false);
});

test('cópia automática: guarda só as mais novas e não mexe no que não é dela', async (t) => {
  const db = await freshDb(t);
  const url = urlOf(await nameOf(db)), root = folder(t);
  mkdirSync(join(root, 'fotos'), { recursive: true });
  mkdirSync(join(root, 'copia-2027-01-01T000000-000Z.partial'));
  const made: string[] = [];
  for (const day of [10, 11, 12]) made.push(await rotate(url, root, 2, new Date(Date.UTC(2027, 0, day))));
  assert.deepEqual(readdirSync(root).sort(), ['copia-2027-01-11T000000-000Z', 'copia-2027-01-12T000000-000Z', 'fotos']);
  await restore(made[2]!, await empty(t));
  await assert.rejects(rotate(url, root, 0), /a partir de 1/);
});
