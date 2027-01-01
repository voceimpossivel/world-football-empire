import test from 'node:test';
import assert from 'node:assert/strict';
import { smallUniverse } from '../../../backend/src/app/universe/generate.ts';
import { visible, world } from './stack.ts';

const CONFIG = { ...smallUniverse, clubsPerDivision: 4, squads: { men_first: 22, men_u20: 20, men_u17: 20 } };

test('observar: mandar observar um atleta da base de outro clube, ver o estado e parar; o botão volta a "Mandar observar"', async (t) => {
  const s = await world(t, '2027-02-04', CONFIG), club = s.u.clubIds[0]!, other = s.u.clubIds[1]!;
  await s.db.query(`UPDATE clubs.club SET control = 'human' WHERE id = $1`, [club]);
  await s.db.query('INSERT INTO permissions.club_role (user_id, club_id, role) VALUES ($1,$2,$3)', [s.s.users[0], club, 'owner']);
  const { id } = (await s.db.query(`SELECT m.player_id::text id FROM academy.squad_member m JOIN clubs.team t ON t.id = m.team_id WHERE t.club_id = $1 AND t.category IN ('men_u20','men_u17') ORDER BY m.player_id LIMIT 1`, [other])).rows[0] as { id: string };

  const page = await s.signedIn('coach0', { viewport: { width: 390, height: 844 } });
  await page.goto(`${s.origin}/player/${id}`);
  const panel = page.locator('section, .panel, article').filter({ hasText: 'Um relatório da comissão' }).last();
  await panel.getByRole('button', { name: 'Mandar observar' }).click();
  await visible(page, 'Em observação, ');
  assert.equal(await panel.getByRole('button', { name: 'Parar de observar' }).count(), 1);
  await panel.getByRole('button', { name: 'Parar de observar' }).click();
  await visible(page, 'Mandar observar');
  assert.equal(await panel.getByRole('button', { name: 'Continuar observando' }).count(), 0, 'depois de parar o botão é o do começo');
  assert.equal(await panel.getByRole('button', { name: 'Mandar observar' }).count(), 1);
});
