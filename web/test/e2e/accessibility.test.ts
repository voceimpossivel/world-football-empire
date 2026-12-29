import test from 'node:test';
import assert from 'node:assert/strict';
import type { Page } from 'playwright-core';
import { audit, stack } from './stack.ts';

test('acessibilidade: todas as telas, temas, contraste, idiomas, celular e texto a 200%', async (t) => {
  const s = await stack(t);
  const found: string[] = [];
  const visit = async (page: Page, where: string) => {
    for (const path of ['/', `/club/${s.s.clubs[0]}`, '/account', '/preferences', '/nada']) {
      await page.evaluate((p) => { history.pushState(null, '', p); dispatchEvent(new Event('wfe:navigate')); }, path);
      await page.locator('main h1').waitFor();
      await page.locator('.loading').waitFor({ state: 'detached' });
      found.push(...await audit(page, `${where} ${path}`));
    }
  };
  const gate = await s.open();
  await gate.locator('h1').waitFor();
  found.push(...await audit(gate, 'entrada'));
  const page = await s.signedIn('coach0');
  const prefer = async (p: object) => { await page.evaluate((v) => localStorage.setItem('wfe.prefs', v), JSON.stringify(p)); await page.reload(); await page.locator('main h1').waitFor(); };
  for (const theme of ['light', 'dark']) for (const contrast of [false, true]) {
    await prefer({ theme, contrast });
    await visit(page, `${theme} ${contrast ? 'alto contraste' : 'normal'}`);
    await gate.evaluate((v) => localStorage.setItem('wfe.prefs', v), JSON.stringify({ theme, contrast }));
    await gate.reload();
    await gate.locator('h1').waitFor();
    found.push(...await audit(gate, `entrada ${theme} ${contrast}`));
  }
  await prefer({ theme: 'light', scale: 200 });
  await visit(page, 'texto a 200%');
  await prefer({ theme: 'light' });
  await page.setViewportSize({ width: 320, height: 700 });
  await visit(page, '320 px');
  await page.getByRole('button', { name: 'Menu' }).click();
  found.push(...await audit(page, 'menu aberto'));
  await page.getByRole('link', { name: 'Preferências' }).click();
  for (const [lang, title] of [['en', 'Preferences'], ['es', 'Preferencias']] as const) {
    await page.locator('main select').first().selectOption(lang);
    await page.getByRole('heading', { level: 1, name: title }).waitFor();
    await visit(page, lang);
    await page.evaluate(() => { history.pushState(null, '', '/preferences'); dispatchEvent(new Event('wfe:navigate')); });
  }
  assert.deepEqual(found, []);
  assert.deepEqual((await s.db.query('SELECT locale FROM identity.app_user WHERE id = $1', [s.s.users[0]])).rows, [{ locale: 'es' }]);
  assert.deepEqual(s.problems, []);
});
