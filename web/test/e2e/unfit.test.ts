import test from 'node:test';
import assert from 'node:assert/strict';
import { audit, toast, world } from './stack.ts';

test('titular que não pode jogar: aviso no Início e na escalação, e a troca num toque', async (t) => {
  const s = await world(t, '2027-03-02'), club = s.u.clubIds[0]!;
  await s.db.query(`UPDATE clubs.club SET control = 'human' WHERE id = $1`, [club]);
  await s.db.query(`INSERT INTO permissions.club_role (user_id, club_id, role) VALUES ($1,$2,'coach')`, [s.s.users[0], club]);
  const team = await s.one(`SELECT id v FROM clubs.team WHERE club_id = $1 AND category = 'men_first'`, [club]);
  const page = await s.signedIn('coach0', { viewport: { width: 390, height: 844 } });
  await page.goto(`${s.origin}/club/${club}/lineup`);
  await page.getByRole('button', { name: 'Salvar escalação' }).click();
  await toast(page).getByText('Escalação salva.').waitFor();
  const saved = async () => (await s.db.query<{ id: string }>(`SELECT player_id::text id FROM matches.preferred_player WHERE team_id = $1 ORDER BY slot`, [team])).rows.map((r) => r.id);
  const before = await saved();
  const hurt = async (id: string) => s.db.query(`INSERT INTO medical.injury (universe_id, player_id, origin, type, severity, recurrence, injured_on, expected_from, expected_to, heals_on) VALUES ($1, $2, 'training', 'muscle_strain', 'moderate', false, '2027-02-20', '2027-04-20', '2027-05-20', '2027-05-01')`, [s.u.universeId, id]);
  const shot = async (name: string) => { if (process.env['WFE_SHOTS']) { await page.waitForTimeout(800); await page.screenshot({ path: `${process.env['WFE_SHOTS']}/${name}.png` }); } };

  // No Início, com um titular machucado.
  await hurt(before[9]!);
  await page.goto(`${s.origin}/`);
  await page.getByRole('heading', { name: 'Titular que não pode jogar (1)' }).waitFor();
  await page.getByRole('heading', { name: 'Titular que não pode jogar (1)' }).evaluate((e) => e.scrollIntoView({ block: 'center' }));
  await shot('inicio-antes');
  assert.deepEqual(await audit(page, 'início com titular fora'), []);
  await page.getByRole('button', { name: 'Trocar agora (1)' }).click();
  await toast(page).getByText('Escalação corrigida e salva.').waitFor();
  await page.getByRole('heading', { name: /^Titular que não pode jogar/ }).waitFor({ state: 'detached' });
  await page.getByText(/Titulares que não podem jogar/).waitFor({ state: 'detached' });
  await shot('inicio-depois');
  const after = await saved();
  assert.notEqual(after[9], before[9]);
  assert.ok(!after.includes(before[9]!));
  assert.equal(new Set(after).size, after.length, 'ninguém repetido');

  // Na própria escalação, com o goleiro e mais um: a troca acerta os dois de uma vez.
  await hurt(after[0]!); await hurt(after[5]!);
  await page.goto(`${s.origin}/club/${club}/lineup`);
  await page.getByRole('heading', { name: 'Titular que não pode jogar (2)' }).waitFor();
  await page.getByRole('heading', { name: 'Titular que não pode jogar (2)' }).evaluate((e) => e.scrollIntoView());
  await shot('escalacao-antes');
  assert.deepEqual(await audit(page, 'escalação com titular fora'), []);
  await page.getByRole('button', { name: 'Trocar agora (2)' }).click();
  await toast(page).getByText('Escalação corrigida e salva.').waitFor();
  await page.getByRole('heading', { name: /^Titular que não pode jogar/ }).waitFor({ state: 'detached' });
  await shot('escalacao-depois');
  const last = await saved();
  assert.ok(!last.includes(after[0]!) && !last.includes(after[5]!));
  assert.equal(await s.one(`SELECT position v FROM players.player WHERE id = $1`, [last[0]]), 'GK');
  assert.deepEqual([s.problems, s.logged], [[], []]);
});
