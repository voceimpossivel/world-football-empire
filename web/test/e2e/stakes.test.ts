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

test('fatias do passe no celular: vender uma parte de um jovem do elenco e vê-la no quadro de percentuais', async (t) => {
  const s = await world(t, '2027-01-11', CONFIG), mine = s.u.clubIds[0]!;
  await s.db.query(`UPDATE clubs.club SET control = 'human' WHERE id = $1`, [mine]);
  await s.db.query(`INSERT INTO permissions.club_role (user_id, club_id, role) VALUES ($1,$2,'owner')`, [s.s.users[0], mine]);
  // Um clube com caixa e perfil de quem investe, para haver comprador.
  await s.db.query(`UPDATE clubs.club SET profile = 'investor' WHERE id = ANY($1)`, [s.u.clubIds.slice(1)]);
  const player = await s.one(`SELECT p.id v FROM academy.squad_member m JOIN clubs.team t ON t.id = m.team_id JOIN players.player p ON p.id = m.player_id WHERE t.club_id = $1 AND t.category = 'men_first' AND p.position <> 'GK' AND p.birth_date BETWEEN '2005-01-01' AND '2007-12-31' ORDER BY p.id LIMIT 1`, [mine]);
  const page = await s.signedIn('coach0');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${s.origin}/player/${player}`);
  await page.getByRole('button', { name: /^Fatias do passe/ }).click();
  await visible(page, /Vender 20% ao /);
  await shot(page, '1-opcoes-de-fatia');
  const looks = await audit(page, 'fatias');
  await page.getByRole('button', { name: /^Vender 20% ao / }).click();
  await shot(page, '2-confirmar');
  await page.getByRole('button', { name: /^Confirmar por/ }).click();
  await visible(page, /Negócio fechado/);
  await page.goto(`${s.origin}/club/${mine}/transfers`);
  await page.getByRole('button', { name: /^Propostas/ }).click();
  await visible(page, /recebe quando você vender/);
  await page.getByText(/recebe quando você vender/).first().scrollIntoViewIfNeeded();
  await shot(page, '3-quadro-de-percentuais');
  looks.push(...await audit(page, 'percentuais com fatia'));
  assert.equal((await s.db.query('SELECT kind, pct FROM transfers.stake')).rows[0].pct, 20);
  if (looks.length) throw new Error(looks.join('\n'));
});
