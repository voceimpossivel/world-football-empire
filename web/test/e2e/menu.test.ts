import test from 'node:test';
import assert from 'node:assert/strict';
import { audit, visible, world } from './stack.ts';

test('menu do jogo: portas com leituras do servidor, grupos no menu lateral e menu do celular', async (t) => {
  const s = await world(t, '2027-03-02'), club = s.u.clubIds[0]!;
  await s.db.query(`UPDATE clubs.club SET control = 'human' WHERE id = $1`, [club]);
  await s.db.query(`INSERT INTO permissions.club_role (user_id, club_id, role) VALUES ($1,$2,'owner')`, [s.s.users[1], club]);
  await s.db.query(`DELETE FROM permissions.club_role WHERE user_id = $1 AND club_id <> $2`, [s.s.users[1], club]);
  const page = await s.signedIn('coach1');
  const door = (name: string) => page.locator('.doors li', { has: page.locator('.tile-name', { hasText: name }) });
  // Cada número da porta é o do banco.
  const squad = await s.one(`SELECT count(*)::text v FROM academy.squad_member m JOIN clubs.team t ON t.id = m.team_id AND t.club_id = $1 AND t.category = 'men_first' WHERE m.period @> '2027-03-02'::date`, [club]);
  await door('Elenco').locator('strong').waitFor();
  assert.equal(await door('Elenco').locator('strong').textContent(), squad);
  const ending = await s.one(`SELECT count(*)::text v FROM academy.squad_member m JOIN clubs.team t ON t.id = m.team_id AND t.club_id = $1 AND t.category = 'men_first' JOIN contracts.contract c ON c.player_id = m.player_id AND c.period @> '2027-03-02'::date WHERE m.period @> '2027-03-02'::date AND upper(c.period) - 1 BETWEEN '2027-03-02' AND '2027-12-31'`, [club]);
  await door('Contratos').locator('strong').waitFor();
  assert.equal(await door('Contratos').locator('strong').textContent(), ending);
  assert.equal(await door('Treino').locator('strong').textContent(), 'Equilibrado');
  // No topo, as camisas de três atletas do próprio elenco, cada uma com a sua página.
  await page.getByRole('list', { name: 'Os mais fortes do elenco' }).waitFor();
  const stars = await page.getByRole('list', { name: 'Os mais fortes do elenco' }).getByRole('link').evaluateAll((all) => all.map((x) => x.getAttribute('href')!.split('/').pop()!));
  assert.equal(new Set(stars).size, 3);
  assert.equal(await s.one(`SELECT count(*)::text v FROM academy.squad_member m JOIN clubs.team t ON t.id = m.team_id AND t.club_id = $1 AND t.category = 'men_first' WHERE m.player_id = ANY($2)`, [club, stars]), '3');
  const names = await page.locator('.tile-name').allTextContents();
  assert.deepEqual(names, ['Escalação', 'Elenco', 'Treino', 'Jogos', 'Competições', 'Transferências', 'Finanças', 'Contratos', 'Notícias', 'História']);
  const nav = page.getByRole('navigation', { name: 'Principal' });
  assert.deepEqual(await nav.locator('.nav-group').allTextContents(), ['Clube', 'Time', 'Temporada', 'Negócios', 'Jogo']);
  await door('Elenco').getByRole('link').click();
  await page.getByRole('heading', { level: 1, name: 'Elenco' }).waitFor();

  // No celular o menu ocupa a tela; Esc fecha e devolve o foco.
  const phone = await s.signedIn('coach1', { viewport: { width: 390, height: 844 } }), looks: string[] = [];
  await phone.getByRole('button', { name: 'Menu' }).click();
  const body = (await phone.locator('#side-body').boundingBox())!;
  assert.ok(body.y + body.height >= 844, 'o menu cobre a tela até embaixo');
  looks.push(...await audit(phone, 'menu do celular'));
  await phone.keyboard.press('Escape');
  assert.equal(await phone.evaluate(() => document.activeElement?.textContent), 'Menu');
  assert.equal(await phone.locator('#side-body').isVisible(), false);
  looks.push(...await audit(phone, 'início no celular'));
  // Elenco no celular: moral e atributos à vista, sem rolar para o lado, e a ordem se escolhe numa lista.
  await phone.goto(`${s.origin}/club/${club}/squad`);
  const card = phone.locator('.squad tbody tr').first();
  await card.waitFor();
  assert.equal(await card.locator('.heat').count(), 11);
  const side = await phone.locator('.squad tbody td:visible').evaluateAll((all) => Math.max(...all.map((x) => x.getBoundingClientRect().right)));
  assert.ok(side <= 390, `ficha passa da tela: ${side}`);
  await phone.getByLabel('Ordenar por').selectOption('age');
  const ages = (await phone.locator('.squad tbody td[data-label="Idade"]').allTextContents()).map(Number);
  assert.deepEqual(ages, [...ages].sort((x, y) => y - x));
  looks.push(...await audit(phone, 'elenco no celular'));
  assert.deepEqual(looks, []);
  assert.deepEqual([s.problems, s.logged], [[], []]);
});

test('primeiro acesso: os clubes sem comando à mostra, do mais forte ao mais fraco', async (t) => {
  const s = await world(t, '2027-02-15');
  s.login.users.set('nova@teste.local', { sub: 'nova', password: 'senha-de-teste' });
  const page = await s.signedIn('nova');
  await visible(page, 'Você ainda não comanda nenhum clube');
  await page.locator('.wall li').first().waitFor();
  const shown = await page.locator('.wall strong').allTextContents();
  const first = (await page.locator('.wall a').first().getAttribute('href'))!.split('/').at(-1);
  const { rows } = await s.db.query<{ name: string; reputation: number }>(`SELECT name, reputation FROM clubs.club WHERE control = 'ai' AND universe_id = (SELECT universe_id FROM clubs.club WHERE id = $1) ORDER BY reputation DESC`, [first]);
  assert.equal(shown.length, Math.min(12, rows.length));
  const of = new Map(rows.map((r) => [r.name, r.reputation])), values = shown.map((n) => of.get(n)!);
  assert.deepEqual(values, rows.slice(0, 12).map((r) => r.reputation));
  await page.locator('.wall a').first().click();
  await page.getByRole('heading', { level: 1, name: shown[0]! }).waitFor();
  await page.getByRole('button', { name: /Assumir/ }).waitFor();
  assert.deepEqual([s.problems, s.logged], [[], []]);
});
