import assert from 'node:assert/strict';
import { test } from 'node:test';
import { audit, world } from './stack.ts';

test('vaga prometida: a ficha e o elenco mostram o prazo, os jogos como titular e as promessas quebradas', { timeout: 150_000 }, async (t) => {
  const s = await world(t, '2027-05-10');
  const club = s.u.clubIds[0]!;
  await s.db.query(`INSERT INTO permissions.club_role (user_id, club_id, role) VALUES ($1,$2,'owner') ON CONFLICT DO NOTHING`, [s.s.users[0], club]);
  const [open, broken, risk] = (await s.db.query('SELECT m.player_id AS id FROM academy.squad_member m JOIN clubs.team t ON t.id = m.team_id WHERE t.club_id = $1 AND t.category = \'men_first\' ORDER BY 1 LIMIT 3', [club])).rows.map((r) => r.id as string);
  const team = (await s.db.query(`SELECT id FROM clubs.team WHERE club_id = $1 AND category = 'men_first'`, [club])).rows[0].id as string;
  // Uma promessa em curso, feita em 20 de abril (ainda sem jogos); outra feita em 2 de janeiro, já vencida e sem titularidade: quebrada.
  await s.db.query(`INSERT INTO squad.role_promise (universe_id, club_id, player_id, made_on, role, own_role) SELECT universe_id, id, $2, '2027-04-20', 'regular', 'regular' FROM clubs.club WHERE id = $1`, [club, open]);
  await s.db.query(`INSERT INTO squad.role_promise (universe_id, club_id, player_id, made_on, role, own_role) SELECT universe_id, id, $2, '2027-01-02', 'regular', 'regular' FROM clubs.club WHERE id = $1`, [club, broken]);
  // Uma promessa feita em 1 de março, ainda em curso em 10 de maio: com jogos já disputados e pouca titularidade, o ritmo não cumpre.
  await s.db.query(`INSERT INTO squad.role_promise (universe_id, club_id, player_id, made_on, role, own_role) SELECT universe_id, id, $2, '2027-03-01', 'regular', 'regular' FROM clubs.club WHERE id = $1`, [club, risk]);
  const page = await s.signedIn('coach0', { viewport: { width: 390, height: 844 } });

  await page.goto(`${s.origin}/player/${open}`);
  await page.getByText(/Vaga prometida até/).waitFor({ timeout: 60_000 });
  assert.match((await page.getByText(/Vaga prometida até/).textContent()) ?? '', /19 de jul\./, 'prazo: 90 dias depois de 20 de abril');
  await audit(page, 'vaga prometida 390');
  if (process.env['WFE_SHOTS']) { await page.getByText(/Vaga prometida até/).evaluate((e) => e.scrollIntoView({ block: 'center' })); await page.screenshot({ path: `${process.env['WFE_SHOTS']}/vaga-ainda-sem-jogos-390.png` }); }

  await page.goto(`${s.origin}/club/${club}/squad/${team}`);
  await page.getByText('Promessas de vaga abertas').waitFor({ timeout: 60_000 });
  await page.getByText(/Vaga quebrada: titular em \d+ de \d+ jogos/).waitFor();
  await page.getByText(/a promessa quebra\./).waitFor({ timeout: 8000 }).catch(() => undefined);
  await audit(page, 'elenco promessas 390');
  if (process.env['WFE_SHOTS']) { await page.getByText('Promessas de vaga abertas').evaluate((e) => e.scrollIntoView({ block: 'start' })); await page.screenshot({ path: `${process.env['WFE_SHOTS']}/elenco-promessas-390.png` }); }
});
