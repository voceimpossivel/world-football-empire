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
  // Elenco no celular: moral à vista, atributos a um toque, sem rolar para o lado, e a ordem se escolhe numa lista.
  await phone.goto(`${s.origin}/club/${club}/squad`);
  const card = phone.locator('.squad tbody tr').first();
  await card.waitFor();
  assert.equal(await card.locator('.heat:visible').count(), 0);
  assert.ok((await card.boundingBox())!.height <= 130, 'ficha fechada é baixa');
  const more = card.getByRole('button', { name: /^Atributos de / });
  await more.focus(); await phone.keyboard.press('Enter');
  assert.equal(await more.getAttribute('aria-expanded'), 'true');
  assert.equal(await card.locator('.heat:visible').count(), 11);
  const side = await phone.locator('.squad tbody td:visible').evaluateAll((all) => Math.max(...all.map((x) => x.getBoundingClientRect().right)));
  assert.ok(side <= 390, `ficha passa da tela: ${side}`);
  // No celular os filtros começam recolhidos, e o botão diz o que está valendo.
  const filters = phone.getByRole('button', { name: /^Filtros/ });
  assert.equal(await filters.getAttribute('aria-expanded'), 'false');
  assert.match(await filters.innerText(), /Atributos/);
  await filters.click();
  await phone.getByLabel('Ordenar por').selectOption('age');
  const ages = (await phone.locator('.squad tbody td[data-label="Idade"]').allTextContents()).map(Number);
  assert.deepEqual(ages, [...ages].sort((x, y) => y - x));
  looks.push(...await audit(phone, 'elenco no celular'));
  await phone.getByLabel('Ordenar por').selectOption('pace');
  assert.equal(await phone.locator('.squad tbody tr[data-open="false"]').first().locator('.heat:visible').count(), 1, 'o atributo da ordem aparece');
  // Escalação no celular: o campo aparece já na primeira tela, e depois de uma troca o botão de salvar acompanha a rolagem.
  await phone.goto(`${s.origin}/club/${club}/lineup`);
  await phone.locator('.field-map .slot').first().waitFor();
  assert.ok((await phone.locator('.field-map').boundingBox())!.y < 844 / 2 + 60, 'o campo começa na primeira tela');
  await phone.getByLabel('Formação', { exact: true }).selectOption('4-3-3');
  await phone.evaluate(() => scrollTo(0, 0));
  const save = (await phone.getByRole('button', { name: 'Salvar escalação' }).boundingBox())!, bar = (await phone.locator('.tabbar').boundingBox())!;
  assert.ok(save.y > 0 && save.y + save.height <= bar.y, `salvar à vista, acima dos atalhos: ${save.y} e ${bar.y}`);
  looks.push(...await audit(phone, 'escalação no celular'));
  assert.deepEqual(looks, []);
  assert.deepEqual([s.problems, s.logged], [[], []]);
});

test('primeiro acesso: os clubes sem comando à mostra, por divisão, do mais forte ao mais fraco, em qualquer país', async (t) => {
  const s = await world(t, '2027-01-10', 'real');
  s.login.users.set('nova@teste.local', { sub: 'nova', password: 'senha-de-teste' });
  const page = await s.signedIn('nova');
  await visible(page, 'Você ainda não comanda nenhum clube');
  // Os clubes livres de uma divisão do país, do mais forte ao mais fraco.
  const wall = async (code: string, tier: number) => {
    const { rows } = await s.db.query<{ id: string; reputation: number }>(
      `SELECT c.id, c.reputation FROM clubs.club c JOIN world.country k ON k.id = c.country_id WHERE c.control = 'ai' AND k.code = $1 AND $2 = (
         SELECT x.tier FROM clubs.team t JOIN competitions.entry n ON n.team_id = t.id JOIN competitions.edition e ON e.id = n.edition_id JOIN competitions.competition x ON x.id = e.competition_id
         WHERE t.club_id = c.id AND t.category = 'men_first' AND x.tier IS NOT NULL ORDER BY e.id DESC LIMIT 1)`, [code, tier]);
    assert.ok(rows.length > 0, `${code} ${tier}`);
    const of = new Map(rows.map((r) => [`/club/${r.id}`, r.reputation]));
    await page.locator(`.wall a[href="/club/${rows.toSorted((a, b) => b.reputation - a.reputation)[0]!.id}"]`).waitFor();
    const shown = await page.locator('.wall a').evaluateAll((all) => all.map((a) => a.getAttribute('href')!));
    assert.deepEqual(shown.map((h) => of.get(h)), rows.map((r) => r.reputation).sort((a, b) => b - a), `${code} ${tier}`);
  };
  const division = (name: string) => page.getByRole('group', { name: 'Divisão' }).getByRole('button', { name, exact: true });
  // Em português a lista abre no Brasil; os outros países ficam a um toque.
  await wall('BRA', 1);
  assert.equal(await division('Série A').getAttribute('aria-pressed'), 'true');
  for (const [tier, name] of [[2, 'Série B'], [3, 'Série C'], [4, 'Série D']] as const) { await division(name).click(); await wall('BRA', tier); }
  await page.getByLabel('País').selectOption(await s.one(`SELECT id v FROM world.country WHERE code = 'ENG'`, []));
  // Os países vêm juntos por continente, o da língua primeiro, e só os que têm clubes.
  const listed = await page.getByLabel('País').evaluate((e: HTMLSelectElement) => [...e.querySelectorAll('optgroup')].map((g) => [g.label, g.children.length] as const));
  assert.equal(listed[0]![0], 'América do Sul');
  const clubbed = await s.one(`SELECT count(DISTINCT country_id) v FROM clubs.club WHERE universe_id = (SELECT universe_id FROM world.country WHERE id = $1)`, [await page.getByLabel('País').inputValue()]);
  assert.equal(listed.reduce((n, [, x]) => n + x, 0), Number(clubbed));
  // Trocar de país com a Série D marcada: quem não tem a quarta divisão volta à primeira.
  await page.locator('.wall a').first().waitFor();
  await division('Premier League').click();
  await wall('ENG', 1);
  const name = (await page.locator('.wall strong').first().textContent())!;
  await page.locator('.wall a').first().click();
  await page.getByRole('heading', { level: 1, name }).waitFor();
  await page.getByRole('button', { name: /Assumir/ }).waitFor();
  // A liga inglesa atravessa o ano: a temporada leva os dois.
  await page.goto(`${page.url()}/competitions`);
  await page.getByText('2026/27').first().waitFor();
  assert.deepEqual([s.problems, s.logged], [[], []]);
});
