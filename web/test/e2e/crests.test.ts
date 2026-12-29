import test from 'node:test';
import assert from 'node:assert/strict';
import { audit, visible, world } from './stack.ts';

test('escudos: clube real mostra o arquivo dele, os outros o desenho, e a fonte está em Preferências', async (t) => {
  const s = await world(t, '2027-01-10'), [mine, other] = s.u.clubIds;
  await s.db.query(`UPDATE clubs.club SET name = 'Palmeiras', primary_color = '#006437', secondary_color = '#FFFFFF' WHERE id = $1`, [mine]);
  const page = await s.signedIn('coach0');
  await page.goto(`${s.origin}/club/${mine}`);
  const crest = page.locator('.hero img.crest');
  await crest.waitFor();
  await page.waitForFunction(() => { const i = document.querySelector<HTMLImageElement>('.hero img.crest'); return i?.complete && i.naturalWidth > 0; });
  assert.equal(await crest.getAttribute('src'), '/crests/palmeiras.svg');
  if (process.env['WFE_SHOT']) await page.screenshot({ path: process.env['WFE_SHOT'] });
  await page.goto(`${s.origin}/club/${other}`);
  await page.locator('.hero svg.crest').waitFor();
  assert.equal(await page.locator('.hero img.crest').count(), 0);
  await page.goto(`${s.origin}/preferences`);
  await visible(page, /marcas registradas de cada clube/);
  assert.match(await page.getByRole('link', { name: 'Palmeiras' }).last().getAttribute('href') ?? '', /^https:\/\/commons\.wikimedia\.org\//);
  assert.deepEqual(await audit(page, 'preferências'), []);
});
