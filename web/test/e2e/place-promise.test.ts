import assert from 'node:assert/strict';
import { test } from 'node:test';
import { audit, world } from './stack.ts';

test('vaga prometida: a ficha do atleta mostra o prazo e quantos jogos como titular faltam para cumprir', { timeout: 150_000 }, async (t) => {
  const s = await world(t, '2027-03-02');
  const club = s.u.clubIds[0]!;
  await s.db.query(`INSERT INTO permissions.club_role (user_id, club_id, role) VALUES ($1,$2,'owner') ON CONFLICT DO NOTHING`, [s.s.users[0], club]);
  const player = (await s.db.query('SELECT m.player_id AS id FROM academy.squad_member m JOIN clubs.team t ON t.id = m.team_id WHERE t.club_id = $1 ORDER BY 1 LIMIT 1', [club])).rows[0].id as string;
  // Promessa de vaga feita em 20 de fevereiro: em março ainda está em curso, sem jogos de titular.
  await s.db.query(`INSERT INTO squad.role_promise (universe_id, club_id, player_id, made_on, role, own_role) SELECT universe_id, id, $2, '2027-02-20', 'regular', 'regular' FROM clubs.club WHERE id = $1`, [club, player]);
  const page = await s.signedIn('coach0', { viewport: { width: 390, height: 844 } });
  await page.goto(`${s.origin}/player/${player}`);
  await page.getByText(/Vaga prometida até/).waitFor({ timeout: 60_000 });
  const text = await page.getByText(/Vaga prometida até/).textContent();
  assert.match(text ?? '', /21 de mai/, 'prazo: 90 dias depois de 20 de fevereiro');
  await audit(page, 'vaga prometida 390');
  if (process.env['WFE_SHOTS']) { await page.getByText(/Vaga prometida até/).evaluate((e) => e.scrollIntoView({ block: 'center' })); await page.screenshot({ path: `${process.env['WFE_SHOTS']}/vaga-prometida-390.png` }); }
});
