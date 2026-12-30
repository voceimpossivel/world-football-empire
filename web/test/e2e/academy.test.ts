import test from 'node:test';
import assert from 'node:assert/strict';
import { smallUniverse } from '../../../backend/src/app/universe/generate.ts';
import { audit, toast, visible, world } from './stack.ts';

const CONFIG = { ...smallUniverse, clubsPerDivision: 4, squads: { men_first: 22, men_u20: 20, men_u17: 20 } };

test('base: degraus, filtro, subir de equipe conferido no banco, ficha de desenvolvimento e o que cada cargo pode', async (t) => {
  const s = await world(t, '2027-02-04', CONFIG), club = s.u.clubIds[0]!;
  await s.db.query(`UPDATE clubs.club SET control = 'human' WHERE id = $1`, [club]);
  for (const [i, role] of ['owner', 'youth_coordinator'].entries()) await s.db.query('INSERT INTO permissions.club_role (user_id, club_id, role) VALUES ($1,$2,$3)', [s.s.users[i], club, role]);
  const teamOn = (id: string) => s.one(`SELECT t.category v FROM academy.squad_member m JOIN clubs.team t ON t.id = m.team_id WHERE m.player_id = $1 AND m.period @> '2027-02-05'::date`, [id]);
  const idOf = async (card: ReturnType<typeof page.locator>) => (await card.locator('h3 a').getAttribute('href'))!.split('/').at(-1)!;

  const page = await s.signedIn('coach0', { viewport: { width: 390, height: 844 } });
  await page.goto(`${s.origin}/club/${club}/academy`);
  await visible(page, '40 de 40 atletas');
  const looks = await audit(page, 'base 390');

  await page.getByRole('button', { name: /^Sub-20/ }).click();
  await visible(page, '20 de 40 atletas');
  const card = page.locator('.prospect').first(), id = await idOf(card);
  assert.equal(await teamOn(id), 'men_u20');
  await card.getByRole('button', { name: /^Subir ao Principal/ }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Levar para o Principal' }).click();
  await toast(page).getByText(/muda de equipe amanhã/).waitFor();
  assert.equal(await teamOn(id), 'men_first');

  // Quem sobe amanhã ainda aparece hoje; a ficha tem o caminho, a estimativa e as decisões.
  await page.getByRole('button', { name: /^Sub-17/ }).click();
  await page.locator('.prospect h3 a').first().click();
  await page.getByRole('heading', { name: 'Desenvolvimento' }).waitFor();
  await visible(page, /Faixa estimada pela comissão em/);
  assert.equal(await page.locator('.path [aria-current]').textContent(), 'Sub-17');
  await page.getByRole('button', { name: 'Dispensar' }).waitFor();
  looks.push(...await audit(page, 'ficha 390'));

  // O coordenador da base leva ao sub-20, não ao principal, e não mexe em contrato.
  const youth = await s.signedIn('coach1');
  await youth.goto(`${s.origin}/club/${club}/academy`);
  await youth.getByRole('button', { name: /^Subir ao Sub-20/ }).first().waitFor();
  assert.equal(await youth.getByRole('button', { name: /^Subir ao Principal/ }).count(), 0);
  assert.equal(await youth.getByRole('heading', { name: 'Na virada do ano' }).count(), 0);
  assert.deepEqual([...looks, ...await audit(youth, 'base 1280')], []);
  assert.deepEqual(s.problems, []);
});
