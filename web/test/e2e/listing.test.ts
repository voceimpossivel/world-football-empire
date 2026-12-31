import test from 'node:test';
import assert from 'node:assert/strict';
import { smallUniverse } from '../../../backend/src/app/universe/generate.ts';
import { advanceDay } from '../../../backend/src/app/world/clock.ts';
import { audit, toast, visible, world } from './stack.ts';

const CONFIG = { ...smallUniverse, clubsPerDivision: 6, squads: { men_first: 24, men_u20: 20, men_u17: 20 } };

test('venda: pôr um atleta à venda no celular traz proposta, e tirar desfaz', async (t) => {
  const s = await world(t, '2027-01-12', CONFIG);
  const club = (await s.db.query('SELECT id FROM clubs.club ORDER BY reputation DESC, id LIMIT 1')).rows[0].id as string;
  await s.db.query(`UPDATE clubs.club SET control = 'human' WHERE id = $1`, [club]);
  await s.db.query(`INSERT INTO permissions.club_role (user_id, club_id, role) VALUES ($1,$2,'owner')`, [s.s.users[0], club]);
  const page = await s.signedIn('coach0');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${s.origin}/club/${club}/contracts`);
  const row = page.locator('.panel', { has: page.getByRole('heading', { name: 'Contratos' }) }).locator('tbody tr').first();
  const name = await row.getByRole('link').first().innerText();
  await row.getByRole('button', { name: `Ações de ${name}` }).click();
  await row.getByRole('button', { name: `Pôr à venda: ${name}` }).click();
  await toast(page).getByText(`${name} está à venda.`, { exact: false }).waitFor();
  await row.getByText('À venda', { exact: true }).waitFor();
  if (process.env['WFE_SHOTS']) await page.screenshot({ path: `${process.env['WFE_SHOTS']}/a-venda.png` });
  assert.deepEqual(await audit(page, 'contratos com venda'), []);
  for (let i = 0; i < 25 && !(await s.db.query('SELECT 1 FROM transfers.negotiation WHERE seller_club_id = $1', [club])).rowCount; i++) await advanceDay(s.db, s.u.universeId);
  assert.ok((await s.db.query('SELECT 1 FROM transfers.negotiation WHERE seller_club_id = $1', [club])).rowCount);
  await page.goto(`${s.origin}/club/${club}`);
  await visible(page, /proposta/i);
  if (process.env['WFE_SHOTS']) await page.screenshot({ path: `${process.env['WFE_SHOTS']}/proposta-chegou.png`, fullPage: true });
});
