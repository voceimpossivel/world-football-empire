import assert from 'node:assert/strict';
import { test } from 'node:test';
import { audit, world } from './stack.ts';

test('atleta em 3D: gira pelo teclado, diz de onde vem a aparência e a camisa dele chega ao elenco', { timeout: 150_000 }, async (t) => {
  const s = await world(t, '2027-03-02');
  const club = s.u.clubIds[0]!;
  await s.db.query(`INSERT INTO permissions.club_role (user_id, club_id, role) VALUES ($1,$2,'owner') ON CONFLICT DO NOTHING`, [s.s.users[0], club]);
  const player = (await s.db.query('SELECT m.player_id AS id FROM academy.squad_member m JOIN clubs.team t ON t.id = m.team_id WHERE t.club_id = $1 ORDER BY 1 LIMIT 1', [club])).rows[0].id as string;
  const page = await s.signedIn('coach0');

  // Com o 3D desligado fica o desenho, e nada do modelo é baixado.
  const asked: string[] = [];
  page.on('request', (r) => { if (r.url().includes('/match3d/')) asked.push(r.url()); });
  await page.goto(`${s.origin}/player/${player}`);
  await page.locator('.hero svg.shirt').waitFor();
  assert.equal(await page.locator('.stand').count(), 0);
  assert.deepEqual(asked, []);

  await page.evaluate(() => localStorage.setItem('wfe.prefs', '{"pitch":true,"motion":true}'));
  await page.reload();
  const figure = page.locator('.stand canvas');
  await page.locator('.stand figcaption').waitFor({ timeout: 60_000 });
  // Nenhum atleta do mundo de teste tem foto: a tela tem de dizer que a aparência é inventada.
  assert.equal(await page.locator('.stand figcaption').innerText(), 'Aparência inventada: não temos foto de uso livre deste jogador.');
  const look = () => figure.evaluate((c) => (c as HTMLCanvasElement).toDataURL());
  const before = await look();
  await figure.focus();
  await page.keyboard.press('ArrowRight');
  assert.notEqual(await look(), before);
  assert.equal(await figure.getAttribute('aria-valuenow'), '38', 'começa de frente, um pouco de lado');
  assert.deepEqual(await audit(page, 'atleta em 3D'), []);

  await page.goto(`${s.origin}/club/${club}/squad`);
  await page.locator('.squad .jersey img').first().waitFor({ timeout: 60_000 });
  assert.deepEqual(await audit(page, 'elenco com camisas em 3D'), []);
  assert.deepEqual(s.problems, []);
});
