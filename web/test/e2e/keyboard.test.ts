import test from 'node:test';
import assert from 'node:assert/strict';
import { PASSWORD, stack, visible } from './stack.ts';

test('só com o teclado', async (t) => {
  const s = await stack(t);
  const page = await s.open();
  await page.getByLabel('E-mail').focus();
  await page.keyboard.type('coach0@teste.local');
  await page.keyboard.press('Tab');
  await page.keyboard.type(PASSWORD);
  await page.keyboard.press('Enter');
  await visible(page, 'Seus clubes');
  await page.keyboard.press('Tab');
  assert.equal(await page.evaluate(() => document.activeElement?.textContent), 'Pular para o conteúdo');
  await page.keyboard.press('Enter');
  assert.equal(await page.evaluate(() => document.activeElement?.id), 'main');

  const heading = () => page.evaluate(() => (document.activeElement?.tagName === 'H1' ? document.activeElement.textContent : null));
  await page.keyboard.press('Control+k');
  await page.keyboard.type('preferen');
  await page.keyboard.press('Enter');
  await visible(page, 'Tamanho do texto');
  assert.equal(await heading(), 'Preferências', 'o foco vai para o título da nova tela');
  await page.keyboard.press('g'); await page.keyboard.press('c');
  await visible(page, 'Aparelhos conectados');
  assert.equal(await heading(), 'Conta');
  // Tela que espera o servidor: o foco vai para o título quando ele chega.
  await page.keyboard.press('Control+k');
  await page.keyboard.type('farol: jogos');
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => document.activeElement?.tagName === 'H1' && document.activeElement.textContent === 'Jogos');
  await page.keyboard.press('g'); await page.keyboard.press('c');
  await visible(page, 'Aparelhos conectados');
  // Digitar em um campo nunca dispara atalho.
  await page.getByLabel('Apelido').press('End');
  await page.keyboard.type('gi?');
  assert.equal(await page.getByLabel('Apelido').inputValue(), 'coach0gi?');
  await page.locator('main h1').focus();
  await page.keyboard.press('?');
  await page.getByRole('dialog', { name: 'Atalhos de teclado' }).waitFor();
  await page.keyboard.press('Escape');
  await page.getByRole('dialog').waitFor({ state: 'detached' });
  assert.equal(await heading(), 'Conta', 'fechar devolve o foco');
  await page.keyboard.press('g'); await page.keyboard.press('p');
  await page.getByLabel('Atalhos de uma tecla').press('Space');
  await page.locator('main h1').focus();
  await page.keyboard.press('g'); await page.keyboard.press('i');
  assert.equal(new URL(page.url()).pathname, '/preferences', 'atalhos desligados');
  assert.deepEqual(s.problems, []);
});
