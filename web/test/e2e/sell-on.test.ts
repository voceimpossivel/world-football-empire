import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import type { Page } from 'playwright-core';
import { smallUniverse } from '../../../backend/src/app/universe/generate.ts';
import { audit, visible, world } from './stack.ts';

const CONFIG = { ...smallUniverse, clubsPerDivision: 4, squads: { men_first: 24, men_u20: 20, men_u17: 20 } };
const shots = process.env['WFE_SHOTS'];
const shot = async (page: Page, name: string) => { if (!shots) return; mkdirSync(shots, { recursive: true }); await page.screenshot({ path: join(shots, `${name}.png`) }); };

test('percentual da próxima venda no celular: a proposta leva a parte, quem vende pode mudá-la e os dois veem o que ficou', async (t) => {
  const s = await world(t, '2027-01-11', CONFIG), [mine, , , friend] = s.u.clubIds as [string, string, string, string];
  for (const [i, club] of [mine, friend].entries()) {
    await s.db.query(`UPDATE clubs.club SET control = 'human' WHERE id = $1`, [club]);
    await s.db.query(`INSERT INTO permissions.club_role (user_id, club_id, role) VALUES ($1,$2,'owner')`, [s.s.users[i], club]);
  }
  const player = await s.one(`SELECT p.id v FROM academy.squad_member m JOIN clubs.team t ON t.id = m.team_id JOIN players.player p ON p.id = m.player_id WHERE t.club_id = $1 AND t.category = 'men_first' AND p.position <> 'GK' AND p.birth_date BETWEEN '2006-01-01' AND '2008-12-31' ORDER BY p.id LIMIT 1`, [friend]);
  const page = await s.signedIn('coach0'), other = await s.signedIn('coach1');
  for (const x of [page, other]) await x.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${s.origin}/player/${player}`);
  await page.getByRole('button', { name: 'Fazer proposta' }).click();
  await page.getByLabel('Valor pago ao clube').fill('600000');
  await page.getByLabel('Salário por mês').fill('200000');
  await page.getByLabel('Parte da próxima venda para quem vende').selectOption('10');
  await page.getByLabel('Parte da próxima venda para quem vende').scrollIntoViewIfNeeded();
  await shot(page, '1-proposta-com-percentual');
  const looks = await audit(page, 'proposta com percentual');
  await page.getByRole('button', { name: 'Enviar proposta' }).click();
  await page.getByRole('button', { name: /^Confirmar compra por/ }).click();
  await visible(page, /Proposta enviada/);

  // Quem vende pede uma parte maior.
  await other.goto(`${s.origin}/club/${friend}/transfers`);
  await other.getByRole('button', { name: /^Propostas/ }).click();
  await visible(other, /\+ 10% da próxima venda/);
  await other.getByRole('button', { name: /^Contrapropor por/ }).click();
  await other.getByLabel('Ficar com parte do passe (da próxima venda)').selectOption('30');
  await shot(other, '2-vendedor-fica-com-parte');
  looks.push(...await audit(other, 'contraproposta com percentual'));
  await other.getByRole('dialog').getByRole('button', { name: 'Contrapropor', exact: true }).click();
  await visible(other, /\+ 30% da próxima venda/);

  await page.goto(`${s.origin}/club/${mine}/transfers`);
  await page.getByRole('button', { name: /^Propostas/ }).click();
  await visible(page, /\+ 30% da próxima venda/);
  await shot(page, '3-comprador-recebe-a-contraproposta');
  await page.getByRole('button', { name: /^Aceitar/ }).first().click();
  await page.getByRole('dialog').getByRole('button', { name: 'Aceitar', exact: true }).click();
  await visible(page, /Os clubes acertaram/);
  await page.getByRole('button', { name: /^Negociar contrato de / }).click();
  await page.getByRole('button', { name: 'Oferecer contrato' }).click();
  await visible(page, /Negócio fechado/);
  await visible(page, /recebe quando você vender/);
  await page.getByText(/recebe quando você vender/).first().scrollIntoViewIfNeeded();
  await shot(page, '4-comprador-deve');
  looks.push(...await audit(page, 'percentuais'));

  await other.goto(`${s.origin}/club/${friend}/transfers`);
  await other.getByRole('button', { name: /^Propostas/ }).click();
  await visible(other, /você recebe quando o .* vender/);
  await other.getByText(/você recebe quando/).first().scrollIntoViewIfNeeded();
  await shot(other, '5-vendedor-a-receber');
  assert.equal((await s.db.query('SELECT pct FROM transfers.sell_on')).rows[0].pct, 30);
  if (looks.length) throw new Error(looks.join('\n'));
});
