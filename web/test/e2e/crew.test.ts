import test from 'node:test';
import assert from 'node:assert/strict';
import { smallUniverse } from '../../../backend/src/app/universe/generate.ts';
import { audit, toast, visible, world } from './stack.ts';

test('comissão técnica: contratar e encerrar conferidos no banco, e o que cada cargo pode', async (t) => {
  const s = await world(t, '2027-01-12', { ...smallUniverse, clubsPerDivision: 4 }), club = s.u.clubIds[0]!;
  await s.db.query(`UPDATE clubs.club SET control = 'human' WHERE id = $1`, [club]);
  for (const [i, role] of ['owner', 'coach'].entries()) await s.db.query('INSERT INTO permissions.club_role (user_id, club_id, role) VALUES ($1,$2,$3)', [s.s.users[i], club, role]);
  const page = await s.signedIn('coach0', { viewport: { width: 390, height: 844 } }), dialog = page.getByRole('dialog');
  await page.goto(`${s.origin}/club/${club}/training`);
  const job = page.locator('.crew-job', { has: page.getByRole('heading', { name: 'Fisioterapeuta' }) });
  await job.getByText('Ninguém nesta função.').waitFor();
  const looks = await audit(page, 'comissão 390'), name = (await job.locator('.crew-row strong').first().textContent())!;
  assert.equal(await page.getByRole('button', { name: `Contratar ${name}` }).isVisible(), false, 'candidatos recolhidos até pedir');
  await job.getByText(/^Candidatos/).click();
  await page.getByRole('button', { name: `Contratar ${name}` }).click();
  await dialog.getByRole('button', { name: 'Contratar' }).click();
  await toast(page).getByText(`${name} começa em 13 de jan. de 2027.`).waitFor();
  assert.equal(await s.one('SELECT name v FROM staff.crew_term WHERE club_id = $1', [club]), name);
  assert.equal(await job.getByRole('button', { name: /^Contratar/ }).count(), 0, 'a função já tem dono');
  await page.getByRole('button', { name: `Encerrar o contrato de ${name}` }).click();
  await dialog.getByRole('button', { name: 'Encerrar' }).click();
  await visible(page, /Fica até 31 de jan\. de 2027/);

  const coach = await s.signedIn('coach1', { viewport: { width: 320, height: 700 } });
  await coach.goto(`${s.origin}/club/${club}/training`);
  await visible(coach, 'Quem gere os cargos do clube contrata a comissão.');
  assert.equal(await coach.getByRole('button', { name: /^(Contratar|Encerrar)/ }).count(), 0);
  assert.deepEqual([...looks, ...await audit(coach, 'comissão 320')], []);
  assert.deepEqual(s.problems, []);
});
