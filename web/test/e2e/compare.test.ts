import test from 'node:test';
import assert from 'node:assert/strict';
import { smallUniverse } from '../../../backend/src/app/universe/generate.ts';
import { audit, visible, world } from './stack.ts';

const CONFIG = { ...smallUniverse, clubsPerDivision: 4, squads: { men_first: 24, men_u20: 20, men_u17: 20 } };

test('comparar no celular: pela ficha com um da casa e do mercado, e pela linha do Elenco', async (t) => {
  const s = await world(t, '2027-02-04', CONFIG), club = s.u.clubIds[0]!;
  await s.db.query(`UPDATE clubs.club SET control = 'human' WHERE id = $1`, [club]);
  for (const [i, role] of ['owner', 'finance_director'].entries()) await s.db.query('INSERT INTO permissions.club_role (user_id, club_id, role) VALUES ($1,$2,$3)', [s.s.users[i], club, role]);
  const page = await s.signedIn('coach0', { viewport: { width: 390, height: 844 } }), shots = process.env['WFE_SHOTS'];
  const one = async (sql: string) => (await s.db.query<{ id: string; name: string }>(sql, [club])).rows[0]!;
  const mine = `SELECT p.id, p.full_name name FROM academy.squad_member m JOIN clubs.team t ON t.id = m.team_id JOIN players.player p ON p.id = m.player_id WHERE t.club_id = $1 AND t.category = 'men_first' AND m.period @> '2027-02-04'::date AND p.position <> 'GK' ORDER BY p.id`;
  const first = await one(`${mine} LIMIT 1`), second = await one(`${mine} OFFSET 1 LIMIT 1`);

  await page.goto(`${s.origin}/player/${first.id}`);
  await page.getByRole('button', { name: 'Comparar com…' }).click();
  const dialog = page.getByRole('dialog'), table = dialog.locator('.face-off');
  await dialog.locator(`option[value="${second.id}"]`).waitFor({ state: 'attached' });
  await dialog.getByLabel('Segundo atleta').selectOption(second.id);
  await table.getByText('Salário por mês').waitFor();
  await table.getByText(second.name).waitFor();
  assert.ok(await table.locator('dd[data-best]').count() > 0, 'alguém é melhor em alguma linha');
  const position = async (id: string) => (await s.db.query<{ p: string }>('SELECT position p FROM players.player WHERE id = $1', [id])).rows[0]!.p;
  assert.equal(await dialog.getByText('Posições diferentes').count(), (await position(first.id)) === (await position(second.id)) ? 0 : 1);
  const looks = await audit(page, 'comparar 390');
  if (shots) await page.screenshot({ path: `${shots}/comparar-casa.png` });

  // Do mercado: sem atributos nem condição, e o salário é uma referência.
  // Nem todo atleta de fora pode vir (cota, idade): o teste escolhe o primeiro que a busca oferecer.
  const others = (await s.db.query<{ id: string; name: string }>(`SELECT p.id, p.full_name name FROM academy.squad_member m JOIN clubs.team t ON t.id = m.team_id JOIN players.player p ON p.id = m.player_id
    WHERE t.club_id <> $1 AND (SELECT universe_id FROM clubs.club WHERE id = t.club_id) = (SELECT universe_id FROM clubs.club WHERE id = $1) AND t.category = 'men_first' AND m.period @> '2027-02-04'::date AND p.position <> 'GK' ORDER BY p.id LIMIT 40`, [club])).rows;
  let other: (typeof others)[number] | undefined;
  for (const x of others) {
    const answered = page.waitForResponse((r) => r.url().includes('transfer-targets') && new URL(r.url()).searchParams.get('name') === x.name);
    await dialog.getByLabel('Buscar no mercado pelo nome').fill(x.name);
    if (((await (await answered).json()) as { players: { id: string }[] }).players.some((y) => y.id === x.id)) { other = x; break; }
  }
  assert.ok(other, 'a busca do mercado acha alguém');
  await dialog.locator(`option[value="${other.id}"]`).waitFor({ state: 'attached' });
  await dialog.getByLabel('Segundo atleta').selectOption(other.id);
  await visible(page, 'De fora do clube só se vê');
  await table.getByText(/cerca de/).waitFor();
  looks.push(...await audit(page, 'comparar com o mercado'));
  if (shots) await page.screenshot({ path: `${shots}/comparar-mercado.png` });
  await dialog.getByRole('button', { name: 'Fechar' }).click();

  await page.goto(`${s.origin}/club/${club}/squad`);
  await page.getByRole('button', { name: `Detalhes de ${first.name}`, exact: true }).click();
  await page.getByRole('button', { name: `Comparar com… (${first.name})`, exact: true }).click();
  await dialog.locator(`option[value="${second.id}"]`).waitFor({ state: 'attached' });
  assert.equal(await dialog.locator(`option[value="${first.id}"]`).count(), 0, 'ele mesmo não está na lista');
  assert.deepEqual(looks, []);
});
