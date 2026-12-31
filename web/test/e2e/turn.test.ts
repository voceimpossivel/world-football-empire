import test from 'node:test';
import assert from 'node:assert/strict';
import { smallUniverse } from '../../../backend/src/app/universe/generate.ts';
import { world } from './stack.ts';
test('na virada do ano: o Início avisa quem saiu e chegou, e o resumo mostra cada um com o motivo', async (t) => {
  const s = await world(t, '2028-01-02', { ...smallUniverse, clubsPerDivision: 4, squads: { men_first: 24, men_u20: 20, men_u17: 20 } }), club = s.u.clubIds[0]!;
  await s.db.query(`UPDATE clubs.club SET control = 'human' WHERE id = $1`, [club]);
  await s.db.query(`INSERT INTO permissions.club_role (user_id, club_id, role) VALUES ($1,$2,'owner')`, [s.s.users[0], club]);
  const page = await s.signedIn('coach0');
  await page.setViewportSize({ width: 390, height: 1400 });
  await page.goto(`${s.origin}/`);
  await page.getByText(/Virada do ano: saíram \d+, chegaram \d+/).first().waitFor();
  await page.goto(`${s.origin}/club/${club}/summary`);
  await page.locator('.campaigns > li').first().waitFor();
  for (const d of await page.locator('main details > summary').all()) await d.click();
  await page.getByText('Fim de contrato', { exact: false }).first().waitFor();
  await page.getByText(/^Eliminado por |^Campeão|º de /).first().waitFor();
  assert.deepEqual([s.problems, s.logged], [[], []]);
});
