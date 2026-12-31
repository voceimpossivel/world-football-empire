import test from 'node:test';
import assert from 'node:assert/strict';
import { audit, world } from './stack.ts';

test('sem jogo à frente: o Início diz até quando, o que as contas fazem paradas e onde agir', async (t) => {
  const s = await world(t, '2027-05-02'), club = s.u.clubIds[0]!;
  await s.db.query(`UPDATE clubs.club SET control = 'human' WHERE id = $1`, [club]);
  await s.db.query(`INSERT INTO permissions.club_role (user_id, club_id, role) VALUES ($1,$2,'owner')`, [s.s.users[1], club]);
  await s.db.query(`DELETE FROM permissions.club_role WHERE user_id = $1 AND club_id <> $2`, [s.s.users[1], club]);
  const page = await s.signedIn('coach1', { viewport: { width: 390, height: 844 } });
  const gap = page.locator('.panel', { has: page.getByRole('heading', { name: /^Sem jogos/ }) });
  await page.getByRole('heading', { name: 'O que fazer agora' }).waitFor();
  assert.equal(await gap.count(), 0, 'com jogo perto não há aviso');
  // O calendário do time principal vem vazio, como no fim de temporada de quem caiu cedo.
  await page.route(/\/fixtures\?(?=.*limit=1&)(?=.*teamId)|\/fixtures\?(?=.*limit=1$)(?=.*teamId)/, async (route) => {
    const answer = await route.fetch(), body = await answer.json() as { fixtures: unknown[] };
    body.fixtures = [];
    await route.fulfill({ response: answer, json: body });
  });
  await page.reload();
  await gap.getByRole('heading', { name: /^Sem jogos marcados até o fim de 2027$/ }).waitFor();
  await gap.getByText(/por mês/).first().waitFor();
  if (process.env['SHOT']) await gap.screenshot({ path: `${process.env['SHOT']}-parado.png` });
  assert.deepEqual(await audit(page, 'sem jogos 390'), []);
  await gap.getByRole('link', { name: 'Ver contratos' }).click();
  await page.getByRole('heading', { level: 1, name: 'Contratos' }).waitFor();
  assert.deepEqual(s.problems, []);
});
