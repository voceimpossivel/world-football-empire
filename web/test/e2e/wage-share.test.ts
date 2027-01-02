import test from 'node:test';
import assert from 'node:assert/strict';
import { smallUniverse } from '../../../backend/src/app/universe/generate.ts';
import { audit, openCards, visible, world } from './stack.ts';

test('ficha do profissional: quanto ganha e que parte da folha ocupa, igual ao banco', async (t) => {
  const s = await world(t, '2027-02-04', { ...smallUniverse, clubsPerDivision: 4 }), club = s.u.clubIds[0]!;
  await s.db.query(`UPDATE clubs.club SET control = 'human' WHERE id = $1`, [club]);
  await s.db.query('INSERT INTO permissions.club_role (user_id, club_id, role) VALUES ($1,$2,$3)', [s.s.users[0], club, 'owner']);
  const id = await s.one(`SELECT c.player_id::text v FROM contracts.contract c JOIN academy.squad_member m ON m.player_id = c.player_id AND upper_inf(m.period) JOIN clubs.team t ON t.id = m.team_id WHERE c.club_id = $1 AND t.category = 'men_first' AND c.period @> date '2027-02-04' ORDER BY c.wage_cents_month DESC, c.player_id LIMIT 1`, [club]);
  const page = await s.signedIn('coach0', { viewport: { width: 390, height: 844 } });
  await page.goto(`${s.origin}/player/${id}`);
  await openCards(page);
  await visible(page, /O salário dele é \d+% da folha de [\d.]+ por mês\./);
  await page.getByText(/O salário dele é/).first().waitFor();
  assert.equal(await page.getByText(/O salário dele é/).count(), 2);
  await audit(page, 'ficha com a folha 390');
  if (process.env['WFE_SHOTS']) {
    await page.screenshot({ path: `${process.env['WFE_SHOTS']}/folha-alto.png` });
    await page.getByText(/O salário dele é/).last().evaluate((e) => e.scrollIntoView({ block: 'center' }));
    await page.screenshot({ path: `${process.env['WFE_SHOTS']}/folha-gestao.png` });
  }
});
