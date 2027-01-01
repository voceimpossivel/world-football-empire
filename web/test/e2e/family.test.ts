import test from 'node:test';
import assert from 'node:assert/strict';
import { smallUniverse } from '../../../backend/src/app/universe/generate.ts';
import { postTransaction } from '../../../backend/src/modules/finance/contract.ts';
import { inTx } from '../../../backend/src/platform/db.ts';
import { audit, toast, visible, world } from './stack.ts';

test('famílias: o custo inteiro antes de propor, apoio ao garoto da casa e proposta por um de fora, gravados no banco', async (t) => {
  const s = await world(t, '2027-02-04', { ...smallUniverse, countries: 1, confederations: 1, squads: { men_first: 24, men_u20: 20, men_u17: 20, men_u15: 18 } }), club = s.u.clubIds[0]!;
  await s.db.query(`UPDATE clubs.club SET control = 'human' WHERE id = $1`, [club]);
  await s.db.query('INSERT INTO permissions.club_role (user_id, club_id, role) VALUES ($1,$2,$3)', [s.s.users[0], club, 'owner']);
  await inTx(s.db, (tx) => postTransaction(tx, { clubId: club, worldDay: '2027-01-10', description: 'aporte', idempotencyKey: 'aporte', entries: [{ account: 'cash', cents: 50_000_000_000n }, { account: 'equity', cents: -50_000_000_000n }] }));
  const page = await s.signedIn('coach0', { viewport: { width: 390, height: 844 } }), dialog = page.getByRole('dialog');
  const shot = async (name: string, what = page.locator('main')) => { if (process.env['WFE_SHOTS']) { await page.setViewportSize({ width: 390, height: 3000 }); await what.screenshot({ path: `${process.env['WFE_SHOTS']}/${name}.png` }); await page.setViewportSize({ width: 390, height: 844 }); } };
  await page.goto(`${s.origin}/club/${club}/academy`);
  await page.getByRole('button', { name: 'Famílias' }).click();
  await visible(page, 'Garotos de outras bases');
  await audit(page, 'famílias 390');
  await shot('familias');

  await page.getByRole('button', { name: /^Apoiar a família:/ }).first().click();
  const send = dialog.getByRole('button', { name: /^Propor por/ });
  assert.equal(await send.isDisabled(), true);
  await dialog.getByLabel('Escola').check();
  await audit(page, 'apoiar 390');
  await send.click();
  await toast(page).getByText(/tem o apoio do clube/).waitFor();
  assert.equal(await s.one('SELECT outcome v FROM academy.family_offer WHERE club_id = $1', [club]), 'kept');
  await visible(page, 'Apoio dado: escola.');

  await page.getByRole('button', { name: /^Propor:/ }).first().click();
  for (const item of ['Emprego para os pais', 'Moradia', 'Escola', 'Plano de saúde']) await dialog.getByLabel(item).check();
  await visible(page, 'Custo total');
  await shot('proposta', dialog);
  await dialog.getByRole('button', { name: /^Propor por/ }).click();
  await dialog.waitFor({ state: 'detached' });
  assert.equal(await s.one('SELECT count(*)::text v FROM academy.family_offer WHERE club_id = $1', [club]), '2');
  await visible(page, 'Propostas deste ano');
  await shot('familias-depois');
  // A regra dos 16 aparece na ficha do garoto, onde ficaria o botão de subir.
  const kid = await s.one(`SELECT m.player_id::text v FROM academy.squad_member m JOIN clubs.team t ON t.id = m.team_id JOIN players.player p ON p.id = m.player_id WHERE t.club_id = $1 AND t.category = 'men_u15' AND upper_inf(m.period) AND p.birth_date > date '2012-01-01' LIMIT 1`, [club]);
  await page.goto(`${s.origin}/player/${kid}`);
  await visible(page, 'Sobe ao principal só a partir dos 16 anos.');
  await visible(page, 'Bolsa por mês');
  await visible(page, 'Formação até');
  assert.equal(await page.getByText('Salário por mês').count(), 0);
  assert.equal(await page.getByRole('button', { name: 'Renovar', exact: true }).count(), 0);
  if (process.env['WFE_SHOTS']) await page.screenshot({ path: `${process.env['WFE_SHOTS']}/ficha-alto.png` });
  if (process.env['WFE_SHOTS']) { await page.getByText('Sobe ao principal só a partir dos 16 anos.').evaluate((e) => e.scrollIntoView({ block: 'center' })); await page.screenshot({ path: `${process.env['WFE_SHOTS']}/ficha-celular.png` }); }
  await page.goto(`${s.origin}/club/${club}/academy`);
  await page.getByRole('button', { name: 'Famílias' }).click();
  await visible(page, 'Garotos de outras bases');
  if (process.env['WFE_SHOTS']) { await page.screenshot({ path: `${process.env['WFE_SHOTS']}/aba-celular.png` }); await page.getByText('Seus garotos de 14 e 15').scrollIntoViewIfNeeded(); await page.evaluate(() => window.scrollBy(0, 300)); await page.screenshot({ path: `${process.env['WFE_SHOTS']}/aba-celular-2.png` }); }

  // Outra pessoa tenta levar um garoto do clube: quem recebe vê o aviso com o prazo.
  const rival = s.u.clubIds[1]!;
  await s.db.query(`UPDATE clubs.club SET control = 'human' WHERE id = $1`, [rival]);
  await s.db.query('INSERT INTO permissions.club_role (user_id, club_id, role) VALUES ($1,$2,$3)', [s.s.users[1], rival, 'owner']);
  await inTx(s.db, (tx) => postTransaction(tx, { clubId: rival, worldDay: '2027-01-10', description: 'aporte', idempotencyKey: 'aporte-rival', entries: [{ account: 'cash', cents: 50_000_000_000n }, { account: 'equity', cents: -50_000_000_000n }] }));
  const other = await s.signedIn('coach1', { viewport: { width: 390, height: 844 } });
  await other.goto(`${s.origin}/club/${rival}/academy`);
  await other.getByRole('button', { name: 'Famílias' }).click();
  const theirs = other.locator('.panel', { hasText: 'Garotos de outras bases' });
  await theirs.locator('li').first().waitFor();
  const more = theirs.getByRole('button', { name: /^Ver todos/ });
  if (await more.count()) await more.click();
  await theirs.locator('li', { hasText: (await s.one('SELECT name v FROM clubs.club WHERE id = $1', [club]))! }).first().getByRole('button').click();
  await other.getByRole('dialog').getByLabel('Escola').check();
  await other.getByRole('dialog').getByRole('button', { name: /^Propor por/ }).click();
  await other.getByRole('dialog').waitFor({ state: 'detached' });
  await page.reload();
  await page.getByRole('button', { name: 'Famílias' }).click();
  await visible(page, /quer levar/);
  await visible(page, /A família responde em 18 de fev\. de 2027/);
  await audit(page, 'famílias com proposta recebida 390');
  await shot('recebida', page.locator('.notice', { hasText: 'quer levar' }));
});
