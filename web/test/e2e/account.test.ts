import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { stack, toast, visible } from './stack.ts';

test('perfil: valida, avisa apelido em uso, grava no banco e sobrevive ao recarregar', async (t) => {
  const s = await stack(t);
  const page = await s.signedIn('coach0');
  await page.getByRole('link', { name: 'Conta' }).click();
  const field = page.getByLabel('Apelido'), save = page.getByRole('button', { name: 'Salvar' });
  for (const [bad, message] of [['x', /Use de 3 a 24/], ['treinador-9', /Use de 3 a 24/], ['COACH1', 'Este apelido já está em uso.']] as const) {
    await field.fill(bad);
    await save.click();
    await visible(page, message);
    assert.equal(await field.getAttribute('aria-invalid'), 'true');
  }
  await field.fill('Zé_do_Apito');
  await save.click();
  await toast(page).getByText('Salvo.').waitFor();
  await page.locator('.me-name', { hasText: 'Zé_do_Apito' }).waitFor();
  await page.reload();
  assert.equal(await field.inputValue(), 'Zé_do_Apito');
  assert.deepEqual((await s.db.query('SELECT handle FROM identity.app_user WHERE id = $1', [s.s.users[0]])).rows, [{ handle: 'Zé_do_Apito' }]);
  assert.deepEqual(s.problems, []);
});

test('aparelhos: desconectar o outro o derruba na próxima chamada', async (t) => {
  const s = await stack(t);
  const a = await s.signedIn('coach0'), b = await s.signedIn('coach0', { userAgent: 'Mozilla/5.0 (Android 16) Firefox/150.0' });
  await a.getByRole('link', { name: 'Conta' }).click();
  await a.getByRole('button', { name: 'Desconectar Firefox, Android' }).click();
  await toast(a).getByText('Firefox, Android foi desconectado.').waitFor();
  await a.getByRole('row', { name: /Firefox/ }).waitFor({ state: 'detached' });
  await b.getByRole('link', { name: 'Conta' }).click();
  await visible(b, 'Sua sessão terminou. Entre de novo.');
  assert.equal(await b.evaluate(() => sessionStorage.getItem('wfe.session')), null);
  assert.deepEqual(s.problems, []);
});

test('dados: baixar traz a conta real; apagar exige digitar o apelido e remove tudo', async (t) => {
  const s = await stack(t);
  const page = await s.signedIn('coach0');
  await page.getByRole('link', { name: 'Conta' }).click();
  const [file] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Baixar meus dados' }).click()]);
  const data = JSON.parse(readFileSync((await file.path())!, 'utf8')) as { profile: { handle: string }; roles: unknown[] };
  assert.deepEqual([data.profile.handle, data.roles.length], ['coach0', 1]);
  await page.getByRole('button', { name: 'Apagar conta' }).click();
  const confirm = page.getByRole('button', { name: 'Apagar conta para sempre' });
  assert.ok(await confirm.isDisabled());
  await page.getByLabel('Para confirmar, digite coach0').fill('coach0');
  await confirm.click();
  await visible(page, 'Sua conta no jogo foi apagada.');
  assert.equal((await s.db.query('SELECT 1 FROM identity.app_user WHERE id = $1 AND deleted_at IS NULL', [s.s.users[0]])).rowCount, 0);
  assert.deepEqual(s.problems, []);
});
