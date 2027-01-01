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

test('fatias do passe no celular: quem se interessa, vender ao computador, e propor a um amigo, que aceita', async (t) => {
  const s = await world(t, '2027-01-11', CONFIG), mine = s.u.clubIds[0]!, friends = s.u.clubIds[1]!;
  for (const [club, user] of [[mine, s.s.users[0]], [friends, s.s.users[1]]] as const) {
    await s.db.query(`UPDATE clubs.club SET control = 'human' WHERE id = $1`, [club]);
    await s.db.query(`INSERT INTO permissions.club_role (user_id, club_id, role) VALUES ($1,$2,'owner')`, [user, club]);
  }
  // Clubes com caixa e perfil de quem investe, para haver mais de um interessado.
  await s.db.query(`UPDATE clubs.club SET profile = 'investor' WHERE id = ANY($1)`, [s.u.clubIds.slice(2)]);
  const name = (await s.db.query<{ name: string }>('SELECT name FROM clubs.club WHERE id = $1', [friends])).rows[0]!.name;
  const players = (await s.db.query<{ id: string }>(`SELECT p.id FROM academy.squad_member m JOIN clubs.team t ON t.id = m.team_id JOIN players.player p ON p.id = m.player_id WHERE t.club_id = $1 AND t.category = 'men_first' AND p.position <> 'GK' AND p.birth_date BETWEEN '2005-01-01' AND '2007-12-31' ORDER BY p.id LIMIT 2`, [mine])).rows.map((r) => r.id);
  const page = await s.signedIn('coach0');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${s.origin}/player/${players[0]}`);
  await page.getByRole('button', { name: /^Fatias do passe/ }).click();
  await visible(page, /do seu país|de fora do país/);
  await shot(page, '1-opcoes-de-fatia');
  const looks = await audit(page, 'fatias');
  await page.getByRole('button', { name: /^Vender 20% ao / }).first().click();
  await shot(page, '2-confirmar');
  await page.getByRole('button', { name: /^Confirmar por/ }).click();
  await visible(page, /Negócio fechado/);

  // Outro atleta, agora para o amigo.
  await page.goto(`${s.origin}/player/${players[1]}`);
  await page.getByRole('button', { name: /^Fatias do passe/ }).click();
  await page.getByRole('button', { name: `Propor a ${name}: vender 20%` }).click();
  await shot(page, '4-propor-ao-amigo');
  looks.push(...await audit(page, 'proposta de fatia'));
  await page.getByRole('button', { name: 'Enviar proposta' }).click();
  await visible(page, /Proposta enviada/);

  const friend = await s.signedIn('coach1');
  await friend.setViewportSize({ width: 390, height: 844 });
  await friend.goto(`${s.origin}/club/${friends}/transfers`);
  await friend.getByRole('button', { name: /^Propostas/ }).click();
  await visible(friend, /quer vender a você 20%/);
  await friend.getByText(/quer vender a você 20%/).scrollIntoViewIfNeeded();
  await shot(friend, '5-amigo-recebe');
  looks.push(...await audit(friend, 'proposta recebida'));
  await friend.getByRole('button', { name: 'Aceitar' }).click();
  await friend.getByRole('button', { name: /^Confirmar por/ }).click();
  await visible(friend, /Negócio fechado/);

  await page.goto(`${s.origin}/club/${mine}/transfers`);
  await page.getByRole('button', { name: /^Propostas/ }).click();
  await visible(page, /recebe quando você vender/);
  await page.getByText(/recebe quando você vender/).first().scrollIntoViewIfNeeded();
  await shot(page, '3-quadro-de-percentuais');
  looks.push(...await audit(page, 'percentuais com fatia'));
  await page.goto(`${s.origin}/player/${players[0]}`);
  await visible(page, /80% do passe/);
  await page.getByText(/80% do passe/).scrollIntoViewIfNeeded();
  await shot(page, '6-ficha-parte-do-passe');
  looks.push(...await audit(page, 'ficha com parte do passe'));
  assert.deepEqual((await s.db.query('SELECT kind, pct FROM transfers.stake ORDER BY id')).rows, [{ kind: 'sold', pct: 20 }, { kind: 'sold', pct: 20 }]);
  if (looks.length) throw new Error(looks.join('\n'));
});
