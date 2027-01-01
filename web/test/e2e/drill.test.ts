import test from 'node:test';
import assert from 'node:assert/strict';
import { smallUniverse } from '../../../backend/src/app/universe/generate.ts';
import { audit, toast, visible, world } from './stack.ts';

test('treino individual: escolhido na página de Treino e na ficha, gravado no banco, com o quanto andou', async (t) => {
  const s = await world(t, '2027-02-04', { ...smallUniverse, clubsPerDivision: 4, squads: { men_first: 22, men_u20: 20, men_u17: 20 } }), club = s.u.clubIds[0]!;
  await s.db.query(`UPDATE clubs.club SET control = 'human' WHERE id = $1`, [club]);
  await s.db.query('INSERT INTO permissions.club_role (user_id, club_id, role) VALUES ($1,$2,$3)', [s.s.users[0], club, 'owner']);
  const page = await s.signedIn('coach0', { viewport: { width: 390, height: 844 } });
  await page.goto(`${s.origin}/club/${club}/training`);
  await page.locator('.drills li').first().waitFor();
  const row = page.locator('.drills li').first(), id = (await row.locator('a').getAttribute('href'))!.split('/').at(-1)!;
  await row.locator('select').selectOption({ index: 1 });
  await toast(page).getByText('Treino salvo.').waitFor();
  await row.locator('.drill-progress').waitFor();
  await visible(page, 'O que sobe sai um pouco dos outros atributos.');
  const chosen = await row.locator('select').inputValue();
  assert.equal(await s.one('SELECT drill v FROM academy.drill WHERE player_id = $1 ORDER BY starts_on DESC LIMIT 1', [id]), chosen);
  await audit(page, 'treino individual 390');
  if (process.env['WFE_SHOTS']) { await page.setViewportSize({ width: 390, height: 3000 }); await page.locator('.panel', { has: page.locator('.drills') }).first().screenshot({ path: `${process.env['WFE_SHOTS']}/treino-individual.png` }); await page.setViewportSize({ width: 390, height: 844 }); }

  await page.goto(`${s.origin}/player/${id}`);
  await page.getByRole('button', { name: 'Conversa, treino e papel' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.locator('.drill-progress').waitFor();
  assert.equal(await dialog.getByLabel('Treino individual').inputValue(), chosen);
  await dialog.getByLabel('Treino individual').selectOption('none');
  await dialog.getByRole('button', { name: 'Salvar treino' }).click();
  await toast(page).getByText('Treino salvo.').last().waitFor();
  await page.goto(`${s.origin}/club/${club}/training`);
  await visible(page, 'Um atributo por atleta');
  assert.equal(await page.locator('.drills .drill-progress').count(), 0);
});
