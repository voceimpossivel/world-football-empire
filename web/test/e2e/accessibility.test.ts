import test from 'node:test';
import assert from 'node:assert/strict';
import type { Page } from 'playwright-core';
import { audit, world } from './stack.ts';

test('acessibilidade: todas as telas, temas, contraste, idiomas, celular e texto a 200%', async (t) => {
  const s = await world(t, '2027-02-04');
  const club = s.u.clubIds[0]!;
  await s.db.query(`INSERT INTO permissions.club_role (user_id, club_id, role) VALUES ($1,$2,'owner')`, [s.s.users[0], club]);
  await s.db.query(`INSERT INTO permissions.operator (user_id, note) VALUES ($1, 'teste')`, [s.s.users[0]]);
  const player = await s.one(`SELECT m.player_id v FROM academy.squad_member m JOIN clubs.team t ON t.id = m.team_id WHERE t.club_id = $1 AND t.category = 'men_u17' ORDER BY 1 LIMIT 1`, [club]);
  const match = await s.one(`SELECT m.id v FROM matches.match m JOIN calendar.fixture f ON f.id = m.fixture_id JOIN clubs.team t ON t.id IN (f.home_team_id, f.away_team_id) WHERE t.club_id = $1 AND status = 'completed' AND home_score > 0 ORDER BY 1 LIMIT 1`, [club]);
  const edition = await s.one(`SELECT edition_id v FROM competitions.entry e JOIN clubs.team t ON t.id = e.team_id WHERE t.club_id = $1 ORDER BY 1 LIMIT 1`, [club]);
  const paths = ['/', '/universes', `/club/${s.u.clubIds[1]}`, ...['', '/squad', '/lineup', '/daily', '/training', '/academy', '/fixtures', '/competitions', '/transfers', '/contracts', '/finance', '/stadium', '/news', '/history'].map((x) => `/club/${club}${x}`), `/player/${player}`, `/match/${match}`, `/edition/${edition}`, `/edition/${edition}/games`, `/edition/${edition}/leaders`, '/championships', '/account', '/preferences', '/operations', '/operations/audit', `/operations/match/${match}`, '/nada'];
  const found: string[] = [];
  const visit = async (page: Page, where: string) => {
    for (const path of paths) {
      await page.evaluate((p) => { history.pushState(null, '', p); dispatchEvent(new Event('wfe:navigate')); }, path);
      await page.locator('main h1').waitFor();
      await page.waitForFunction(() => !document.querySelector('.loading'));
      if (path.endsWith('/squad')) for (const n of [0, 1]) await page.locator('.panel:has(select) select').nth(n).selectOption({ index: 1 });
      found.push(...await audit(page, `${where} ${path}`));
    }
  };
  const gate = await s.open();
  await gate.locator('h1').waitFor();
  found.push(...await audit(gate, 'entrada'));
  const page = await s.signedIn('coach0');
  // O 3D fica desligado, como no resto dos testes: sem placa de vídeo ele prende a página. As telas com 3D são auditadas em athlete.test.ts e pitch.test.ts.
  const prefer = async (p: object) => { await page.evaluate((v) => localStorage.setItem('wfe.prefs', v), JSON.stringify({ pitch: false, ...p })); await page.reload(); await page.locator('main h1').waitFor(); };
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
