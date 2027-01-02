import test from 'node:test';
import assert from 'node:assert/strict';
import { smallUniverse } from '../src/app/universe/generate.ts';
import { foundUniverse } from '../src/app/world/found.ts';
import { dismissExecutive, executiveMarket, hireExecutive } from '../src/app/executives.ts';
import { freshDb } from './support.ts';
import { fakeEngine } from './world-support.ts';

// O candidato do mercado mostra o salário calculado para o clube que está olhando: clube forte paga mais pelo mesmo nome.
test('mercado mostra o salário pela receita de referência do clube que olha', async (t) => {
  fakeEngine(t);
  const db = await freshDb(t), { universeId } = await foundUniverse(db, { ...smallUniverse, clubsPerDivision: 8 }, 13);
  const [strong, weak] = await Promise.all([
    db.query<{ id: string }>(`SELECT id::text FROM clubs.club WHERE universe_id = $1 ORDER BY reputation DESC, id LIMIT 1`, [universeId]),
    db.query<{ id: string }>(`SELECT id::text FROM clubs.club WHERE universe_id = $1 ORDER BY reputation ASC, id LIMIT 1`, [universeId]),
  ]);
  const a = strong.rows[0]!.id, b = weak.rows[0]!.id;
  assert.notEqual(a, b, 'dois clubes diferentes');
  const owners: string[] = [];
  for (const [i, club] of [a, b].entries()) {
    const user = (await db.query<{ id: string }>(`INSERT INTO identity.app_user (handle) VALUES ($1) RETURNING id::text`, [`dono-mercado${i}`])).rows[0]!.id;
    await db.query(`INSERT INTO permissions.club_role VALUES ($1,$2,'owner')`, [user, club]);
    owners.push(user);
  }
  const forStrong = await executiveMarket(db, owners[0]!, a), forWeak = await executiveMarket(db, owners[1]!, b);
  assert.equal(forStrong.executives.length, 12, 'mercado cheio');
  assert.equal(forWeak.executives.length, 12, 'mercado cheio');
  for (const [i, e] of forStrong.executives.entries()) {
    const w = forWeak.executives[i]!;
    assert.equal(e.id, w.id, 'mesma pessoa nos dois clubes');
    assert.ok(e.salary > 0 && w.salary > 0, 'salário positivo');
    assert.ok(e.salary > w.salary, `clube forte paga mais por ${e.name}`);
  }
  // Quem olha não recebe o salário do banco: o valor vem do clube que pergunta.
  const stored = (await db.query<{ salary: number }>(`SELECT salary FROM executives.executive WHERE id = $1`, [forStrong.executives[0]!.id])).rows[0]!.salary;
  assert.equal(stored, 0, 'o banco não guarda o salário de quem está livre');
});

// A taxa que a lista mostra é a que o ato cobra: o mesmo nome, no mesmo clube, pelo mesmo cálculo.
test('taxa de contratação na lista é a cobrada no ato', async (t) => {
  fakeEngine(t);
  const db = await freshDb(t), { universeId } = await foundUniverse(db, { ...smallUniverse, clubsPerDivision: 8 }, 13);
  const club = (await db.query<{ id: string }>(`SELECT id::text FROM clubs.club WHERE universe_id = $1 ORDER BY reputation DESC, id LIMIT 1`, [universeId])).rows[0]!.id;
  const user = (await db.query<{ id: string }>(`INSERT INTO identity.app_user (handle) VALUES ('dono-taxa') RETURNING id::text`)).rows[0]!.id;
  await db.query(`INSERT INTO permissions.club_role VALUES ($1,$2,'owner')`, [user, club]);
  const held = (await db.query<{ id: string }>(`SELECT id::text FROM executives.executive WHERE club_id = $1 AND role = 'director' AND state = 'active'`, [club])).rows[0]!.id;
  await dismissExecutive(db, user, club, held);
  const listed = (await executiveMarket(db, user, club)).executives;
  assert.ok(listed.length > 0 && listed.every((e) => Number.isInteger(e.hireFeeThousands)), 'toda linha traz a taxa');
  const pick = listed.find((e) => e.role === 'director') ?? listed[0]!;
  const done = await hireExecutive(db, user, club, pick.id);
  assert.equal(done.feeThousands, pick.hireFeeThousands, 'o que a lista mostra é o que o ato cobra');
});
