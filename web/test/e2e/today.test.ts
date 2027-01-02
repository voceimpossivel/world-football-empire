import test from 'node:test';
import assert from 'node:assert/strict';
import { audit, visible, world } from './stack.ts';

test('Início: o que fazer agora a um toque, e os primeiros passos de quem assumiu', async (t) => {
  const s = await world(t, '2027-03-02'), club = s.u.clubIds[0]!;
  await s.db.query(`UPDATE clubs.club SET control = 'human' WHERE id = $1`, [club]);
  await s.db.query(`INSERT INTO permissions.club_role (user_id, club_id, role) VALUES ($1,$2,'owner')`, [s.s.users[1], club]);
  await s.db.query(`DELETE FROM permissions.club_role WHERE user_id = $1 AND club_id <> $2`, [s.s.users[1], club]);
  const page = await s.signedIn('coach1', { viewport: { width: 390, height: 844 } });
  const guide = page.locator('.panel', { has: page.getByRole('heading', { name: 'Primeiros passos' }) });
  await guide.getByRole('link', { name: 'Escolha a escalação' }).waitFor();
  assert.equal(await guide.locator('li').count(), 5);
  await page.screenshot({ path: `${process.env['WFE_SHOTS'] ?? '/tmp'}/primeira-hora-390.png` });
  assert.equal(await guide.locator('li[data-done]').count(), 0);
  // Antes do próximo jogo, e o quarto passo diz o que vale neste mundo.
  const top = async (l: import('playwright-core').Locator) => (await l.boundingBox())!.y;
  assert.ok(await top(guide) < await top(page.getByRole('heading', { name: 'Próximo jogo' })));
  await guide.getByText('Neste mundo online você não adianta o tempo').waitFor();
  await guide.getByRole('link', { name: 'Veja o seu elenco' }).click();
  await page.getByRole('heading', { level: 1, name: 'Elenco' }).waitFor();
  await page.goto(s.origin);
  await guide.locator('li[data-done]').getByRole('link', { name: 'Veja o seu elenco' }).waitFor();
  const todo = page.locator('.todo');
  // Com os passos na tela, escalação e treino não se repetem na lista de baixo.
  await page.getByRole('heading', { name: 'O que fazer agora' }).waitFor();
  assert.equal(await todo.getByRole('link', { name: /contra .+A comissão escolhe o time|treino da próxima semana/ }).count(), 0);
  const looks = await audit(page, 'início 390');
  await guide.getByRole('button', { name: 'Esconder os passos' }).click();
  await guide.waitFor({ state: 'detached' });
  await page.reload();
  await todo.waitFor();
  assert.equal(await page.getByRole('heading', { name: 'Primeiros passos' }).count(), 0, 'os passos escondidos não voltam sozinhos');
  await todo.getByRole('link', { name: /contra .+A comissão escolhe o time/ }).waitFor();
  await todo.getByRole('link', { name: /treino da próxima semana/ }).waitFor();
  await page.getByRole('button', { name: 'Como se joga' }).click();
  await page.getByRole('heading', { name: 'Como se joga' }).waitFor();
  await todo.getByRole('link', { name: /contra / }).click();
  await page.getByRole('heading', { level: 1, name: 'Escalação' }).waitFor();
  await page.setViewportSize({ width: 320, height: 700 });
  await page.goto(s.origin);
  await visible(page, 'O que fazer agora');
  assert.deepEqual([...looks, ...await audit(page, 'início 320')], []);
  assert.deepEqual(s.problems, []);
});
