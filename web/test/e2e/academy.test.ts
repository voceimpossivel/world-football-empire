import test from 'node:test';
import assert from 'node:assert/strict';
import { smallUniverse } from '../../../backend/src/app/universe/generate.ts';
import { audit, toast, visible, world, openCards } from './stack.ts';

const CONFIG = { ...smallUniverse, clubsPerDivision: 4, squads: { men_first: 22, men_u20: 20, men_u17: 20 } };

test('base: degraus, filtro, subir de equipe conferido no banco, ficha de desenvolvimento e o que cada cargo pode', async (t) => {
  const s = await world(t, '2027-02-04', CONFIG), club = s.u.clubIds[0]!;
  await s.db.query(`UPDATE clubs.club SET control = 'human' WHERE id = $1`, [club]);
  for (const [i, role] of ['owner', 'youth_coordinator'].entries()) await s.db.query('INSERT INTO permissions.club_role (user_id, club_id, role) VALUES ($1,$2,$3)', [s.s.users[i], club, role]);
  const teamOn = (id: string) => s.one(`SELECT t.category v FROM academy.squad_member m JOIN clubs.team t ON t.id = m.team_id WHERE m.player_id = $1 AND m.period @> '2027-02-05'::date`, [id]);
  const idOf = async (card: ReturnType<typeof page.locator>) => (await card.locator('h3 a').getAttribute('href'))!.split('/').at(-1)!;

  const page = await s.signedIn('coach0', { viewport: { width: 390, height: 844 } });
  // Os clubes do computador emprestam jovens entre si antes de o clube ter dono: a conta sai do banco.
  const youths = (category = '%') => s.one(`SELECT count(*)::text v FROM academy.squad_member m JOIN clubs.team t ON t.id = m.team_id WHERE t.club_id = $1 AND t.category <> 'men_first' AND t.category LIKE $2 AND m.period @> '2027-02-04'::date`, [club, category]);
  const all = await youths();
  await page.goto(`${s.origin}/club/${club}/academy`);
  await visible(page, `${all} de ${all} atletas`);
  if (process.env['WFE_SHOTS']) await page.locator('.decide').first().screenshot({ path: `${process.env['WFE_SHOTS']}/lista-decidir-390.png` });
  // O número ao lado do conselho é o de quem aparece ao escolher.
  await page.getByRole('button', { name: /^Filtros/ }).click();
  const filter = page.getByLabel('Conselho'), choice = filter.locator('option').nth(1), [, n] = /\((\d+)\)$/.exec((await choice.textContent())!)!;
  await filter.selectOption((await choice.getAttribute('value'))!);
  await visible(page, `${n} de ${all} atletas`);
  await filter.selectOption('');
  // No celular cada atleta é uma linha; o toque abre a ficha com os botões.
  const first = page.locator('.prospect').first();
  assert.ok((await first.boundingBox())!.height <= 130, 'ficha fechada é baixa');
  assert.equal(await first.locator('summary').isVisible(), false);
  await first.getByRole('button', { name: /^Detalhes de / }).click();
  assert.equal(await first.locator('summary').isVisible(), true);
  await openCards(page);
  await page.locator('.prospect summary').first().click();
  await visible(page, 'Minutos no ano');
  const looks = await audit(page, 'base 390');

  await page.getByRole('button', { name: /^Sub-20/ }).click();
  await visible(page, `${await youths('men_u20')} de ${all} atletas`);
  const card = page.locator('.prospect', { hasNot: page.getByText('GOL', { exact: true }) }).first(), id = await idOf(card);
  assert.equal(await teamOn(id), 'men_u20');
  await card.getByRole('button', { name: /^Subir ao Principal/ }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Levar para o Principal' }).click();
  await toast(page).getByText(/muda de equipe amanhã/).waitFor();
  assert.equal(await teamOn(id), 'men_first');
  await page.goto(`${s.origin}/player/${id}`);
  await openCards(page);
  const pendingLine = page.locator('.pending-move');
  await pendingLine.first().waitFor({ timeout: 8000 });
  assert.match((await pendingLine.first().innerText()), /Sobe para o Principal em \d+ de fev\. de 2027/);
  assert.equal(await page.getByRole('button', { name: /^Subir ao Principal/ }).count(), 0, 'o botão de subir some com a mudança marcada');
  if (process.env['WFE_SHOTS'] && (await pendingLine.count())) await pendingLine.first().locator('xpath=ancestor::*[self::section or self::div][1]').screenshot({ path: `${process.env['WFE_SHOTS']}/sobe-amanha-390.png` }).catch(() => undefined);
  await page.goto(`${s.origin}/club/${club}/academy`);
  await visible(page, `${await youths('men_u20')} de ${all} atletas`).catch(() => undefined);

  // O que pede decisão vem no alto; o conselho de renovar vira botão na própria ficha.
  await page.locator('.decide').getByRole('button', { name: /Renovar/ }).click();
  await page.locator('.prospect').getByRole('button', { name: /^Renovar com / }).first().click();
  await page.getByRole('dialog').getByRole('button', { name: 'Enviar proposta' }).waitFor();
  looks.push(...await audit(page, 'renovar pela base 390'));
  if (process.env['WFE_SHOTS']) await page.screenshot({ path: `${process.env['WFE_SHOTS']}/base-renovar.png` });
  await page.keyboard.press('Escape');
  await page.locator('.decide').getByRole('button', { name: /Renovar/ }).click();

  // Quem sobe amanhã ainda aparece hoje; a ficha tem o caminho, a estimativa e as decisões.
  await page.getByRole('button', { name: /^Sub-17/ }).click();
  await page.locator('.prospect h3 a').first().click();
  await page.getByRole('heading', { name: 'Desenvolvimento' }).waitFor();
  await visible(page, /Faixa estimada pela comissão em/);
  assert.equal(await page.locator('.path [aria-current] strong').textContent(), 'Sub-17');
  await page.getByRole('heading', { name: 'Para subir ao Sub-20' }).waitFor();
  await visible(page, 'Ninguém conhece o limite certo dele.');
  await page.getByRole('button', { name: 'Dispensar' }).waitFor();
  looks.push(...await audit(page, 'ficha 390'));

  // Degrau cheio: a lotação aparece antes, sem botão que só falharia no fim. A resposta é a do servidor, com o limite baixado.
  await page.route('**/v1/clubs/*/academy', async (route) => {
    const r = await route.fetch(), d = await r.json();
    for (const x of d.teams) if (x.category === 'men_u20') x.maximum = x.size;
    await route.fulfill({ response: r, json: d });
  });
  await page.goto(`${s.origin}/club/${club}/academy`);
  await page.getByRole('button', { name: /^Sub-17/ }).click();
  await page.locator('.prospect').getByText('Sub-20 cheio').first().waitFor();
  assert.equal(await page.getByRole('button', { name: /^Subir ao Sub-20/ }).count(), 0);
  looks.push(...await audit(page, 'degrau cheio 390'));
  await page.locator('.prospect h3 a').first().click();
  await page.getByRole('button', { name: /^Subir ao Sub-20/ }).click();
  await page.getByRole('dialog').getByText(/^Sub-20 cheio: \d+ de \d+/).waitFor();
  assert.equal(await page.getByRole('dialog').getByRole('button', { name: 'Levar para o Sub-20' }).isDisabled(), true);
  await page.unroute('**/v1/clubs/*/academy');

  // O coordenador da base leva ao sub-20, não ao principal, e não mexe em contrato.
  const youth = await s.signedIn('coach1');
  await youth.goto(`${s.origin}/club/${club}/academy`);
  await youth.getByRole('button', { name: /^Subir ao Sub-20/ }).first().waitFor();
  assert.equal(await youth.getByRole('button', { name: /^Subir ao Principal/ }).count(), 0);
  assert.equal(await youth.getByRole('heading', { name: 'Na virada do ano' }).count(), 0);
  assert.deepEqual([...looks, ...await audit(youth, 'base 1280')], []);
  assert.deepEqual(s.problems, []);
});

test('peneira e investimento: preço da tela é o que sai do caixa, assinatura entra na base com sub-15, limite e cargos', async (t) => {
  const s = await world(t, '2027-02-04', { ...CONFIG, squads: { ...CONFIG.squads, men_u15: 18 } }), club = s.u.clubIds[0]!;
  await s.db.query(`UPDATE clubs.club SET control = 'human' WHERE id = $1`, [club]);
  for (const [i, role] of ['owner', 'coach'].entries()) await s.db.query('INSERT INTO permissions.club_role (user_id, club_id, role) VALUES ($1,$2,$3)', [s.s.users[i], club, role]);
  const cash = () => s.one(`SELECT balance_cents::text v FROM finance.account WHERE club_id = $1 AND code = 'cash'`, [club]);
  const page = await s.signedIn('coach0', { viewport: { width: 390, height: 844 } }), dialog = page.getByRole('dialog');
  await openCards(page);
  // Os clubes do computador emprestam jovens entre si antes de o clube ter dono: a conta sai do banco.
  const youths = (category = '%') => s.one(`SELECT count(*)::text v FROM academy.squad_member m JOIN clubs.team t ON t.id = m.team_id WHERE t.club_id = $1 AND t.category <> 'men_first' AND t.category LIKE $2 AND m.period @> '2027-02-04'::date`, [club, category]);
  const all = await youths();
  await page.goto(`${s.origin}/club/${club}/academy`);
  await visible(page, `${all} de ${all} atletas`);
  assert.deepEqual(await page.locator('.ladder strong').allTextContents(), ['Sub-15', 'Sub-17', 'Sub-20', 'Principal']);
  await page.getByRole('button', { name: 'Peneiras' }).click();
  const before = BigInt(await cash());
  const looksBefore: string[] = [];
  await page.getByLabel('Quem procurar').selectOption({ label: 'Ataque' });
  await page.getByRole('radio', { name: /Busca nacional/ }).check();
  if (process.env['WFE_SHOTS']) await page.locator('.panel', { has: page.getByRole('heading', { name: 'Fazer uma peneira' }) }).screenshot({ path: `${process.env['WFE_SHOTS']}/peneira-alcance.png` });
  looksBefore.push(...await audit(page, 'alcance 390'));
  await page.getByRole('button', { name: 'Fazer peneira' }).click();
  const text = (await dialog.getByText(/O clube paga/).textContent())!;
  await dialog.getByRole('button', { name: 'Fazer peneira' }).click();
  await toast(page).getByText('Peneira feita.').waitFor();
  assert.ok(text.includes(new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 2, trailingZeroDisplay: 'stripIfInteger' }).format(Number(before - BigInt(await cash())) / 100)), text);
  await visible(page, /palpites dos observadores e podem errar\. Os garotos são inventados/);
  assert.equal(await page.locator('.prospect').count(), 16, 'a nacional vê mais garotos');
  assert.equal(await page.getByRole('button', { name: 'Fazer peneira' }).count(), 0, 'a próxima só depois do prazo');
  const looks = [...looksBefore, ...await audit(page, 'peneira 390')], name = (await page.locator('.prospect h3').first().textContent())!;
  await page.getByRole('button', { name: `Assinar: ${name}` }).click();
  await dialog.getByRole('button', { name: 'Assinar', exact: true }).click();
  await toast(page).getByText(`${name} entra na base amanhã.`).waitFor();
  assert.ok(['men_u15', 'men_u17'].includes(await s.one(`SELECT t.category v FROM academy.squad_member m JOIN clubs.team t ON t.id = m.team_id JOIN players.player p ON p.id = m.player_id WHERE p.full_name = $1 AND m.period @> '2027-02-05'::date`, [name])));

  await page.getByRole('button', { name: 'Investimento' }).click();
  // Centro de treinamento: o que é suposto aparece como suposto, e a obra custa o que o diálogo diz.
  await visible(page, 'O número de campos é suposto pelo jogo: não achamos uma fonte.');
  const pitches = Number(await page.locator('.ground dd').first().textContent());
  assert.equal(await page.locator('.ground-plan svg').count(), pitches);
  // O texto acompanha o número de campos: cinco são o centro médio, e cada um vale 0,75%.
  const gap = (Math.min(pitches, 8) - 5) * 75 / 100;
  await page.locator('.ground').getByText(gap === 0 ? 'igual ao de um centro médio' : `${new Intl.NumberFormat('pt-BR').format(Math.abs(gap))}% mais ${gap > 0 ? 'rápido' : 'lento'}`).waitFor();
  await visible(page, `O clube tem ${new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 0 }).format(Number(await cash()) / 100)} em caixa.`);
  looks.push(...await audit(page, 'centro 390'));
  // Sem caixa para a obra, a tela diz antes, sem deixar pedir.
  await page.route('**/v1/clubs/*/finance*', async (route) => {
    const r = await route.fetch(), d = await r.json();
    d.accounts.find((x: { code: string }) => x.code === 'cash').balanceCents = '50000000';
    await route.fulfill({ response: r, json: d });
  });
  await page.reload();
  await page.getByRole('button', { name: 'Investimento' }).click();
  await visible(page, 'O clube tem 500.000 em caixa: não dá para pagar agora.');
  assert.equal(await page.getByRole('button', { name: 'Construir campo' }).isDisabled(), true);
  looks.push(...await audit(page, 'centro sem caixa 390'));
  await page.unroute('**/v1/clubs/*/finance*');
  await page.reload();
  await page.getByRole('button', { name: 'Investimento' }).click();
  await page.getByRole('button', { name: 'Construir campo' }).click();
  const had = BigInt(await cash()), price = (await dialog.getByText(/O clube paga/).textContent())!;
  await dialog.getByRole('button', { name: 'Construir campo' }).click();
  await toast(page).getByText('Obra encomendada.').waitFor();
  assert.ok(price.includes(new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 2, trailingZeroDisplay: 'stripIfInteger' }).format(Number(had - BigInt(await cash())) / 100)), price);
  await visible(page, /Um campo em obra, pronto em/);
  assert.equal(await page.locator('.ground-plan svg').count(), pitches + 1);
  assert.equal(await page.getByRole('button', { name: 'Construir campo' }).count(), 0, 'uma obra de cada vez');
  assert.equal(await s.one('SELECT count(*)::text v FROM academy.pitch_work WHERE club_id = $1', [club]), '1');
  await page.getByRole('button', { name: 'Escolher: Alto' }).click();
  await dialog.getByRole('button', { name: 'Mudar investimento' }).click();
  await visible(page, /Passa para Alto em 1º? de mar\. de 2027/);
  assert.equal(await s.one('SELECT level::text v FROM academy.investment WHERE club_id = $1', [club]), '4');
  looks.push(...await audit(page, 'investimento 390'));

  // O treinador vê tudo e não gasta.
  const coach = await s.signedIn('coach1', { viewport: { width: 320, height: 700 } });
  await openCards(coach);
  await coach.goto(`${s.origin}/club/${club}/academy`);
  await visible(coach, `${all} de ${all} atletas`);
  looks.push(...await audit(coach, 'base 320'));
  await coach.getByRole('button', { name: 'Investimento' }).click();
  await visible(coach, 'Seu cargo permite ver, mas não mudar o investimento.');
  assert.equal(await coach.getByRole('button', { name: 'Construir campo' }).count(), 0);
  assert.equal(await coach.getByRole('button', { name: /^Escolher/ }).count(), 0);
  looks.push(...await audit(coach, 'investimento 320'));
  await coach.getByRole('button', { name: 'Peneiras' }).click();
  await visible(coach, 'Seu cargo permite ver, mas não fazer peneiras.');
  assert.equal(await coach.getByRole('button', { name: /^(Assinar|Fazer peneira)/ }).count(), 0);
  assert.deepEqual([...looks, ...await audit(coach, 'peneira 320')], []);
  assert.deepEqual(s.problems, []);
});

test('clube sem base: a tela oferece criar com o custo do servidor, e fechar solta os garotos', async (t) => {
  const s = await world(t, '2027-02-04', CONFIG), club = s.u.clubIds[0]!;
  await s.db.query(`UPDATE clubs.club SET control = 'human' WHERE id = $1`, [club]);
  // Como a maioria dos clubes do mundo real: só a equipe principal.
  await s.db.query(`DELETE FROM academy.squad_member WHERE team_id IN (SELECT id FROM clubs.team WHERE club_id = $1 AND category <> 'men_first')`, [club]);
  await s.db.query(`DELETE FROM calendar.fixture f USING clubs.team t WHERE t.id IN (f.home_team_id, f.away_team_id) AND t.club_id = $1 AND t.category <> 'men_first' AND NOT EXISTS (SELECT 1 FROM matches.match m WHERE m.fixture_id = f.id)`, [club]);
  await s.db.query(`UPDATE transfers.loan SET recalled_on = '2027-02-04' WHERE $1 IN (owner_club_id, host_club_id) AND recalled_on IS NULL AND ends_on > '2027-02-04'`, [club]);
  await s.db.query(`UPDATE clubs.team SET closed_on = '2026-01-01' WHERE club_id = $1 AND category <> 'men_first'`, [club]);
  await s.db.query(`INSERT INTO permissions.club_role (user_id, club_id, role) VALUES ($1,$2,'owner')`, [s.s.users[0], club]);
  const youths = () => s.one(`SELECT count(*)::text v FROM academy.squad_member m JOIN clubs.team t ON t.id = m.team_id WHERE t.club_id = $1 AND t.category = 'men_u20' AND m.period @> '2027-02-05'::date`, [club]);
  const page = await s.signedIn('coach0', { viewport: { width: 390, height: 844 } }), dialog = page.getByRole('dialog');
  await openCards(page);
  await page.goto(`${s.origin}/club/${club}/academy`);
  await visible(page, /Um ano de base é .* disso\./);
  await page.getByRole('button', { name: 'Criar a base' }).click();
  await dialog.getByRole('button', { name: 'Criar a base' }).click();
  await toast(page).getByText('Base criada.').waitFor();
  await page.locator('.ladder').waitFor();
  assert.ok(Number(await youths()) > 0);
  await page.getByRole('heading', { name: 'Amistosos do sub-20' }).or(page.getByText('Amistosos do sub-20')).first().waitFor();
  const looks = await audit(page, 'base criada 390');

  await page.getByRole('button', { name: 'Investimento' }).click();
  await page.getByRole('button', { name: 'Fechar a base' }).click();
  await dialog.getByRole('button', { name: 'Fechar a base' }).click();
  await toast(page).getByText('Base fechada.').waitFor();
  // Fechou este ano: a oferta volta, mas só para o ano que vem.
  await visible(page, 'O clube fechou a base há pouco.');
  assert.equal(await page.getByRole('button', { name: 'Criar a base' }).isDisabled(), true);
  assert.equal(await youths(), '0');
  assert.deepEqual([...looks, ...await audit(page, 'oferta 390')], []);
  assert.deepEqual(s.problems, []);
});
