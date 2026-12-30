import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { inTx, type Db } from '../src/platform/db.ts';
import { checkIntegrity } from '../src/app/integrity.ts';
import { completeMatch } from '../src/modules/matches/contract.ts';
import { postTransaction } from '../src/modules/finance/contract.ts';
import { freshDb, seed } from './support.ts';

const found = async (db: Db) => Object.fromEntries((await checkIntegrity(db)).filter((c) => c.problems.length).map((c) => [c.name, c.problems.map((p) => p.id)]));
const cli = (db: Db, env: NodeJS.ProcessEnv = {}, ...args: string[]) =>
  spawnSync(process.execPath, [new URL('../src/app/integrity.ts', import.meta.url).pathname, ...args], { encoding: 'utf8', env: { ...process.env, WFE_DATABASE_URL: (db.options as { connectionString: string }).connectionString, ...env } });
/** Adultera como faria quem tem acesso total ao banco: sem gatilhos. */
const tamper = (db: Db, sql: string) => inTx(db, async (tx) => { await tx.query('SET LOCAL session_replication_role = replica'); await tx.query(sql); });

test('banco íntegro passa; cada adulteração é achada pela sua verificação, e só por ela', async (t) => {
  const db = await freshDb(t);
  const s = await seed(db);
  await completeMatch(db, s.match);
  const post = (k: string) => inTx(db, (tx) => postTransaction(tx, { clubId: s.clubs[0]!, worldDay: '2027-01-10', description: 'x', idempotencyKey: k, entries: [{ account: 'cash', cents: 500n }, { account: 'tickets', cents: -500n }] }));
  const [a, b] = [await post('a'), await post('b')];
  const sign = (period: string) => `INSERT INTO contracts.contract (universe_id, club_id, player_id, period, wage_cents_month) VALUES (${s.universe}, ${s.clubs[0]}, ${s.squads[0]![0]}, '${period}', 1)`;
  await db.query(`${sign('[2027-01-01,2028-01-01)')}; ${sign('[2028-01-01,2029-01-01)')}`); // vizinhos, sem sobrepor
  assert.deepEqual(await found(db), {});
  assert.deepEqual((await checkIntegrity(db)).map((c) => c.checked), [2, 2, 1, 2, 1]);
  assert.equal(cli(db).status, 0);

  await tamper(db, `UPDATE finance.entry SET amount_cents = 501 WHERE transaction_id = ${a.id} AND amount_cents > 0`);
  assert.deepEqual(await found(db), { unbalanced_transaction: [a.id] });
  await tamper(db, `UPDATE finance.entry SET amount_cents = 500 WHERE transaction_id = ${a.id} AND amount_cents > 0`);

  await tamper(db, `DELETE FROM finance.entry WHERE transaction_id = ${b.id}`);
  assert.deepEqual(await found(db), { incomplete_transaction: [b.id] });
  await tamper(db, `DELETE FROM finance.transaction WHERE id = ${b.id}`);

  await db.query('ALTER TABLE contracts.contract DROP CONSTRAINT contract_player_id_period_excl');
  const c = (await db.query<{ id: string }>(`${sign('[2028-06-01,2028-07-01)')} RETURNING id`)).rows[0]!.id;
  const r = (await checkIntegrity(db, 0)).find((x) => x.name === 'overlapping_contract')!;
  assert.equal(r.problems.length, 1);
  assert.match(r.problems[0]!.detail, new RegExp(`atleta ${s.squads[0]![0]} também no contrato ${c}, em \\[2028-06-01,2028-07-01\\)`));
  await db.query(`DELETE FROM contracts.contract WHERE id = ${c}`);

  const event = `dedupe_key = 'match-completed:${s.match}'`;
  await tamper(db, `UPDATE platform.event SET data = jsonb_set(data, '{hash}', '"0"') WHERE ${event}`);
  assert.deepEqual(await found(db), { missing_match_event: [s.match] });
  await tamper(db, `DELETE FROM platform.event WHERE ${event}`);
  assert.deepEqual(await found(db), { missing_match_event: [s.match] });
  // Partida que veio de outra instalação não traz evento; a que terminou depois da importação precisa ter.
  const imported = (at: string) => db.query(`INSERT INTO platform.audit (action, target, at) VALUES ('universe.imported', 'universe:${s.universe}', ${at})`);
  await imported(`now() - interval '1 day'`);
  assert.deepEqual(await found(db), { missing_match_event: [s.match] });
  await imported('now()');
  assert.deepEqual(await found(db), {});
  await tamper(db, `DELETE FROM platform.audit WHERE action = 'universe.imported'`);
  await tamper(db, `INSERT INTO platform.event (type, version, source, data, dedupe_key) SELECT 'matches.match_completed', 1, 'matches', jsonb_build_object('hash', final_hash), 'match-completed:' || id FROM matches.match`);
  assert.deepEqual(await found(db), {});

  // Partida: atleta mais rápido, resultado trocado, súmula apagada.
  for (const [change, undo] of [
    [`UPDATE matches.lineup SET max_speed = max_speed + 1 WHERE side = 0 AND roster_index = 3`, `UPDATE matches.lineup SET max_speed = ${7.1 + 3 * 0.13} WHERE side = 0 AND roster_index = 3`],
    [`UPDATE matches.match_event SET type = 'invented' WHERE type = 'half_time'`, `UPDATE matches.match_event SET type = 'half_time' WHERE type = 'invented'`],
    [`UPDATE matches.match SET home_score = home_score + 1`, `UPDATE matches.match SET home_score = home_score - 1`],
    [`UPDATE matches.lineup SET accel = 1e9 WHERE side = 1 AND roster_index = 1`, null],
  ] as const) {
    await tamper(db, change);
    assert.deepEqual(await found(db), { replay_mismatch: [s.match] }, change);
    if (undo) { await tamper(db, undo); assert.deepEqual(await found(db), {}, undo); }
  }
  const bad = cli(db);
  assert.equal(bad.status, 1);
  assert.match(bad.stdout, /PROBLEMA replay_mismatch: 1 conferidos, 1 com problema/);
  assert.equal(cli(db, {}, '--sample=0').status, 0);
});

test('outra versão do motor não é fraude; sem motor ou sem banco não há veredito', async (t) => {
  const db = await freshDb(t);
  const s = await seed(db);
  await completeMatch(db, s.match);
  await tamper(db, 'UPDATE matches.match SET engine_rules_version = 99');
  const r = (await checkIntegrity(db)).find((c) => c.name === 'replay_mismatch')!;
  assert.deepEqual([r.checked, r.problems, r.inconclusive], [1, [], [s.match]]);
  const ok = cli(db);
  assert.equal(ok.status, 0);
  assert.match(ok.stdout, /1 de outra versão do motor, não julgados/);
  assert.equal(cli(db, { WFE_MATCH_RUNNER: '/nao/existe' }).status, 2);
  assert.equal(cli(db, { WFE_DATABASE_URL: 'postgresql://wfe@127.0.0.1:1/x' }).status, 2);
  assert.equal(cli(db, {}, '--sample=muito').status, 2);
});
