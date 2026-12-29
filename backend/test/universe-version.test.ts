import test from 'node:test';
import assert from 'node:assert/strict';
import { inTx, type Db } from '../src/platform/db.ts';
import { approveStep, upgradeAll, UNIVERSE_STEPS } from '../src/app/universe-version.ts';
import { createUniverse, currentVersion, upgradeUniverse, type UniverseStep } from '../src/modules/world/contract.ts';
import { freshDb, seed } from './support.ts';

/** Passos só deste teste: cada um deixa uma marca no nome do universo. */
const mark = (to: number, mode: UniverseStep['mode'], text: string): UniverseStep =>
  ({ to, name: `passo ${text}`, mode, summary: `marca ${text}`, apply: async (tx, id) => { await tx.query('UPDATE world.universe SET name = name || $2 WHERE id = $1', [id, text]); } });
const STEPS = [mark(2, 'automatic', 'A'), mark(3, 'assisted', 'B'), mark(4, 'automatic', 'C'), mark(5, 'assisted', 'D')];
const state = async (db: Db, id: string) => (await db.query('SELECT name, version FROM world.universe JOIN world.universe_version ON universe_id = id WHERE id = $1', [id])).rows[0];
const history = async (db: Db) => (await db.query('SELECT to_version, mode, approved_by, note FROM world.universe_version_change ORDER BY universe_id, to_version')).rows.map((r) => [r.to_version, r.mode, r.approved_by, r.note]);

test('automático entra sozinho; assistido espera aprovação e vale só para o passo aprovado', async (t) => {
  const db = await freshDb(t), s = await seed(db), user = s.users[0]!;
  assert.deepEqual(await state(db, s.universe), { name: 'Teste', version: 1 });
  // Vários processos iniciando ao mesmo tempo aplicam o passo uma única vez.
  const runs = (await Promise.all([upgradeAll(db, STEPS), upgradeAll(db, STEPS), upgradeAll(db, STEPS)])).flat();
  assert.deepEqual(runs.flatMap((r) => ('applied' in r ? r.applied : [r.error])), ['passo A']);
  assert.ok(runs.every((r) => 'pending' in r && r.pending?.version === 3));
  assert.deepEqual(await state(db, s.universe), { name: 'TesteA', version: 2 });

  await assert.rejects(approveStep(db, s.universe, { version: 5, userId: user, note: 'x' }, STEPS), /próximo passo a aprovar é o 3/);
  await assert.rejects(approveStep(db, s.universe, { version: 3, userId: '999', note: 'x' }, STEPS), /usuário 999 não existe/);
  await assert.rejects(approveStep(db, s.universe, { version: 3, userId: user, note: ' ' }, STEPS), /justificativa/);
  assert.deepEqual(await state(db, s.universe), { name: 'TesteA', version: 2 });

  const r = await approveStep(db, s.universe, { version: 3, userId: user, note: 'combinado com os clubes' }, STEPS);
  assert.deepEqual([r.version, r.applied, r.pending?.version], [4, ['passo B', 'passo C'], 5]);
  assert.deepEqual(await state(db, s.universe), { name: 'TesteABC', version: 4 });
  assert.deepEqual(await history(db), [[2, 'automatic', null, null], [3, 'assisted', user, 'combinado com os clubes'], [4, 'automatic', null, null]]);
  for (const sql of ['UPDATE world.universe_version_change SET step = $$x$$', 'DELETE FROM world.universe_version_change', 'TRUNCATE world.universe_version_change'])
    await assert.rejects(db.query(sql), /append-only/);
  await assert.rejects(upgradeUniverse(db, s.universe, STEPS.slice(0, 1)), /versão 4, e este código só conhece até a 2/);
});

test('falha no meio do passo desfaz tudo e não atrapalha os outros universos', async (t) => {
  const db = await freshDb(t), a = (await seed(db)).universe;
  const fails: UniverseStep = { ...STEPS[0]!, apply: async (tx, id) => { await STEPS[0]!.apply(tx, id); if (id === a) throw new Error('dado inesperado'); } };
  const b = (await db.query<{ id: string }>(`INSERT INTO world.universe (name, kind, current_day) VALUES ('Outro','custom','2027-01-01') RETURNING id`)).rows[0]!.id;
  assert.deepEqual(await upgradeAll(db, [fails]), [{ universeId: a, error: 'dado inesperado' }, { universeId: b, version: 2, applied: ['passo A'] }]);
  assert.deepEqual([await state(db, a), await state(db, b)], [{ name: 'Teste', version: 1 }, { name: 'OutroA', version: 2 }]);
  assert.equal((await history(db)).length, 1);
});

test('universo novo nasce na versão atual e a lista de passos não pode ter buraco', async (t) => {
  const db = await freshDb(t);
  const id = await inTx(db, (tx) => createUniverse(tx, { name: 'Novo', kind: 'custom', currentDay: '2027-01-01' }, STEPS));
  assert.deepEqual(await state(db, id), { name: 'Novo', version: 5 });
  assert.deepEqual(await upgradeAll(db, STEPS), [{ universeId: id, version: 5, applied: [] }]);
  assert.throws(() => currentVersion([STEPS[0]!, STEPS[2]!]), /esperada a versão 3/);
  assert.equal(currentVersion(UNIVERSE_STEPS), UNIVERSE_STEPS.length + 1);
});
