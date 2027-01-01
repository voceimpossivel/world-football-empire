import test from 'node:test';
import assert from 'node:assert/strict';
import { audit, world } from './stack.ts';
import photos from '../../src/app/photos.json' with { type: 'json' };
import boxes from '../../src/app/face-boxes.json' with { type: 'json' };

const PIXEL = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');

test('foto do atleta: aparece com autor, licença e origem; sem o arquivo, a página segue sem ela', async (t) => {
  const s = await world(t, '2027-01-10'), entry = photos.find((p) => 'licenseUrl' in p && p.license.startsWith('CC BY'))!;
  const id = await s.one(`SELECT p.id v FROM academy.squad_member m JOIN clubs.team t ON t.id = m.team_id JOIN players.player p ON p.id = m.player_id WHERE t.club_id = $1 AND t.category = 'men_first' ORDER BY p.id LIMIT 1`, [s.u.clubIds[0]]);
  await s.db.query('UPDATE players.player SET full_name = $2, birth_date = $3 WHERE id = $1', [id, entry.name, entry.birth]);
  const page = await s.signedIn('coach0');
  let there = true;
  await page.route('**/photos/*', (r) => there ? r.fulfill({ contentType: 'image/png', body: PIXEL }) : r.fulfill({ status: 404 }));
  await page.goto(`${s.origin}/player/${id}`);
  const photo = page.locator('figure.photo');
  await photo.waitFor();
  assert.equal(await photo.locator('img').getAttribute('src'), `/photos/${entry.file}`);
  assert.ok((await photo.innerText()).includes(entry.author));
  assert.deepEqual(await photo.getByRole('link').evaluateAll((l) => l.map((a) => a.getAttribute('href'))), [entry.licenseUrl, entry.source]);
  assert.deepEqual(await audit(page, 'foto do atleta'), []);
  there = false;
  const asked = page.waitForResponse('**/photos/*');
  await page.reload();
  await asked;
  await page.locator('dl.facts').waitFor();
  await photo.waitFor({ state: 'detached' });
});

test('elenco: o adulto com foto livre aparece com o rosto; quem é menor no jogo fica de camisa', async (t) => {
  const s = await world(t, '2027-01-10'), [grown, minor] = photos.filter((p) => p.file in boxes);
  const ids = (await s.db.query<{ id: string }>(`SELECT p.id::text AS id FROM academy.squad_member m JOIN clubs.team t ON t.id = m.team_id JOIN players.player p ON p.id = m.player_id WHERE t.club_id = $1 AND t.category = 'men_first' ORDER BY p.id LIMIT 2`, [s.u.clubIds[0]])).rows;
  await s.db.query(`UPDATE clubs.club SET control = 'human' WHERE id = $1`, [s.u.clubIds[0]]);
  await s.db.query(`INSERT INTO permissions.club_role (user_id, club_id, role) VALUES ($1,$2,'owner')`, [s.s.users[0], s.u.clubIds[0]]);
  await s.db.query('UPDATE players.player SET full_name = $2, birth_date = $3 WHERE id = $1', [ids[0]!.id, grown!.name, grown!.birth]);
  // Mesmo nome e nascimento de uma foto, mas com 17 anos no dia do jogo: a foto não pode aparecer.
  await s.db.query('UPDATE players.player SET full_name = $2, birth_date = $3 WHERE id = $1', [ids[1]!.id, minor!.name, '2009-06-01']);
  const page = await s.signedIn('coach0', { viewport: { width: 390, height: 844 } });
  const asked: string[] = [];
  await page.route('**/photos/*', (r) => { asked.push(r.request().url()); return r.fulfill({ contentType: 'image/png', body: PIXEL }); });
  await page.goto(`${s.origin}/club/${s.u.clubIds[0]}/squad`);
  await page.locator('table.squad tbody tr').first().waitFor(); await page.waitForTimeout(2000);
  await page.locator('.face[data-ready]').first().waitFor();
  assert.equal(await page.locator('.face img').count(), 1);
  assert.equal(await page.locator('.face img').getAttribute('src'), `/photos/${grown!.file}`);
  await page.getByText('Fotos de licença livre.').waitFor();
  assert.deepEqual(asked.filter((u) => u.endsWith(minor!.file)), []);
  assert.deepEqual(await audit(page, 'elenco com rosto'), []);
});
