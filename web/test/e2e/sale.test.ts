import test from 'node:test';
import assert from 'node:assert/strict';
import { advanceDay } from '../../../backend/src/app/world/clock.ts';
import { smallUniverse } from '../../../backend/src/app/universe/generate.ts';
import { audit, visible, world } from './stack.ts';

const CONFIG = { ...smallUniverse, clubsPerDivision: 4, squads: { men_first: 24, men_u20: 20, men_u17: 20 } };

test('venda: quem foi posto à venda recebe proposta de verdade, e a linha diz de quem, quanto e até quando', async (t) => {
  const s = await world(t, '2027-01-12', CONFIG), club = s.u.clubIds[0]!;
  await s.db.query(`UPDATE clubs.club SET control = 'human' WHERE id = $1`, [club]);
  await s.db.query('INSERT INTO permissions.club_role (user_id, club_id, role) VALUES ($1,$2,$3)', [s.s.users[0], club, 'owner']);
  const page = await s.signedIn('coach0', { viewport: { width: 390, height: 844 } });
  await page.goto(`${s.origin}/club/${club}/squad`);
  await page.getByRole('button', { name: /^Filtros/ }).click();
  await page.getByLabel('Mostrar').selectOption('contracts');
  // Os cinco mais fracos do principal: quem a IA aceita levar mais depressa.
  const names = await s.db.query<{ name: string }>(`SELECT p.full_name name FROM academy.squad_member m JOIN clubs.team t ON t.id = m.team_id JOIN players.player p ON p.id = m.player_id
    WHERE t.club_id = $1 AND t.category = 'men_first' AND p.position <> 'GK' AND m.period @> '2027-01-12'::date ORDER BY p.birth_date DESC LIMIT 5`, [club]).then((r) => r.rows);
  for (const x of names) {
    await page.getByRole('button', { name: `Detalhes de ${x.name}`, exact: true }).click();
    await page.getByRole('button', { name: `Pôr à venda: ${x.name}`, exact: true }).click();
    await page.getByRole('button', { name: `Detalhes de ${x.name}`, exact: true }).click();
  }

  const open = () => s.db.query<{ player: string; name: string }>(`SELECT n.player_id player, p.full_name name FROM transfers.negotiation n JOIN players.player p ON p.id = n.player_id WHERE n.seller_club_id = $1 AND n.state = 'open'`, [club]).then((r) => r.rows);
  let offers = await open();
  for (let i = 0; !offers.length && i < 40; i++) { await advanceDay(s.db, s.u.universeId); offers = await open(); }
  assert.ok(offers.length, 'nenhuma proposta em 40 dias');

  await page.goto(`${s.origin}/club/${club}/squad`);
  await page.getByRole('button', { name: /^Filtros/ }).click();
  await page.getByLabel('Mostrar').selectOption('contracts');
  // Fechada, a linha avisa que há proposta; aberta, o botão principal é vê-la.
  const card = page.locator('.squad tbody tr', { has: page.locator(`a[href$="/player/${offers[0]!.player}"]`) });
  await card.locator('.flags [data-flag="offer"]').waitFor();
  assert.ok((await card.boundingBox())!.height <= 130, 'ficha fechada é baixa, mesmo com aviso');
  await card.getByRole('button', { name: /^Detalhes de / }).click();
  await visible(page, /Proposta de .* esperando sua resposta até /);
  assert.match((await card.getByRole('link', { name: 'Ver a proposta' }).getAttribute('class'))!, /primary/);
  const looks = await audit(page, 'venda no elenco 390');
  const shot = process.env['WFE_SHOTS'];
  if (shot) {
    await page.getByText(/Proposta de .* esperando/).first().scrollIntoViewIfNeeded();
    await page.screenshot({ path: `${shot}/elenco-com-proposta.png` });
  }
  await page.goto(`${s.origin}/player/${offers[0]!.player}`);
  await visible(page, /Proposta de .* esperando sua resposta até /);
  if (shot) {
    await page.getByText(/Proposta de .* esperando/).first().scrollIntoViewIfNeeded();
    await page.screenshot({ path: `${shot}/ficha-com-proposta.png` });
  }
  assert.deepEqual(looks, []);
  assert.deepEqual(s.problems, []);
});
