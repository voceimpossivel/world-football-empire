import test from 'node:test';
import assert from 'node:assert/strict';
import { advanceDay } from '../../../backend/src/app/world/clock.ts';
import { smallUniverse } from '../../../backend/src/app/universe/generate.ts';
import { audit, toast, visible, world, openCards } from './stack.ts';

test('empréstimo: clubes que o receberiam, valor da tela é o que sai do caixa, acompanhamento e volta', async (t) => {
  const s = await world(t, '2027-01-11', { ...smallUniverse, clubsPerDivision: 4, squads: { men_first: 24, men_u20: 22, men_u17: 20 } }), club = s.u.clubIds[0]!;
  await s.db.query(`UPDATE clubs.club SET control = 'human' WHERE id = $1`, [club]);
  for (const [i, role] of ['owner', 'sporting_director'].entries()) await s.db.query('INSERT INTO permissions.club_role (user_id, club_id, role) VALUES ($1,$2,$3)', [s.s.users[i], club, role]);
  const cash = async () => BigInt(await s.one(`SELECT balance_cents::text v FROM finance.account WHERE club_id = $1 AND code = 'cash'`, [club]));
  const page = await s.signedIn('coach0', { viewport: { width: 390, height: 844 } }), dialog = page.getByRole('dialog');
  await openCards(page);
  // O melhor do sub-20 depois dos goleiros: o clube mais fraco do país o aproveitaria.
  await page.goto(`${s.origin}/club/${club}/academy`);
  await visible(page, '42 de 42 atletas');
  await page.getByRole('button', { name: 'Emprestados' }).click();
  await visible(page, 'Ninguém emprestado neste ano');
  await page.getByRole('button', { name: 'Atletas', exact: true }).click();
  await page.getByRole('button', { name: /^Filtros/ }).click();
  await page.getByLabel('Mostrar primeiro').selectOption({ label: 'Maior nível hoje' });
  const cards = page.locator('.prospect'), names = await cards.locator('h3 a').evaluateAll((all) => all.map((a) => [a.textContent!, a.getAttribute('href')!] as const));
  let name = '', id = '';
  for (const [n, path] of names) {
    await page.goto(`${s.origin}${path}`);
    await page.getByRole('button', { name: 'Renovar', exact: true }).waitFor();
    // Antes dos 18 anos não há empréstimo, e o botão nem aparece.
    const lend = page.getByRole('button', { name: 'Emprestar', exact: true }), age = Number(/(\d+) anos, nasceu/.exec((await page.getByText(/anos, nasceu/).textContent())!)![1]);
    assert.equal(await lend.count(), age >= 18 ? 1 : 0, `${n}, ${age} anos`);
    if (age < 18) continue;
    await lend.click();
    await dialog.getByText(/Quem o receberia|Nenhum clube o receberia|Ele |Renove antes|A equipe de origem/).first().waitFor();
    if (await dialog.getByRole('radio').count()) { name = n; id = path.split('/').at(-1)!; break; }
  }
  assert.ok(id, 'nenhum garoto teria lugar em outro clube');
  const looks = await audit(page, 'emprestar 390');
  if (process.env['WFE_SHOTS']) await page.screenshot({ path: `${process.env['WFE_SHOTS']}/l1.png` });
  const option = dialog.locator('.hosts label', { has: page.locator('[data-role="starter"]') }).last(), host = (await option.locator('.club-name > span').last().textContent())!, terms = (await option.locator('.hint').textContent())!, before = await cash();
  await option.click();
  await dialog.getByRole('button', { name: `Emprestar ao ${host}` }).click();
  await toast(page).getByText(new RegExp(`${name} joga pelo ${host}`)).waitFor();
  const paid = before - await cash();
  if (paid === 0n) assert.equal(terms, 'Eles pagam todo o salário.');
  else assert.ok(terms.includes(new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 2, trailingZeroDisplay: 'stripIfInteger' }).format(Number(paid) / 100)), terms);
  assert.equal(await s.one('SELECT host_club_id::text v FROM transfers.loan WHERE player_id = $1', [id]) !== club, true);

  await page.goto(`${s.origin}/club/${club}/academy`);
  await page.getByRole('button', { name: 'Emprestados' }).click();
  await visible(page, /Vai em 12 de jan\. de 2027/);
  assert.equal(await page.getByRole('button', { name: /^Chamar de volta/ }).count(), 0, 'só depois de um mês');
  looks.push(...await audit(page, 'emprestados 390'));

  // Na janela do meio do ano, o dono o chama de volta.
  for (let day = '2027-01-11'; day < '2027-07-01'; day = (await advanceDay(s.db, s.u.universeId)).day);
  await page.reload();
  await page.getByRole('button', { name: 'Emprestados' }).click();
  await visible(page, /Fica até 30 de dez\. de 2027/);
  if (process.env['WFE_SHOTS']) { await page.waitForTimeout(1500); await page.screenshot({ path: `${process.env['WFE_SHOTS']}/l2.png`, fullPage: true }); }

  // A página dele diz que é meu e está emprestado, em vez de oferecer proposta pelo próprio atleta.
  await page.goto(`${s.origin}/player/${id}`);
  await visible(page, 'Emprestado pelo seu clube'); await visible(page, /Fica até 30 de dez\. de 2027/);
  await page.getByRole('button', { name: `Chamar de volta: ${name}` }).waitFor();
  assert.equal(await page.getByRole('button', { name: 'Fazer proposta' }).count(), 0);
  looks.push(...await audit(page, 'atleta emprestado 390'));
  if (process.env['WFE_SHOTS']) { await page.waitForTimeout(1500); await page.screenshot({ path: `${process.env['WFE_SHOTS']}/l3.png` }); }
  await page.goto(`${s.origin}/club/${club}/academy`);
  await page.getByRole('button', { name: 'Emprestados' }).click();
  await visible(page, /Fica até 30 de dez/);

  assert.notEqual(await page.locator('.prospect dd').first().textContent(), '0 em 0 jogos', 'quem é emprestado joga');
  await page.getByRole('button', { name: `Chamar de volta: ${name}` }).click();
  await dialog.getByRole('button', { name: 'Chamar de volta' }).click();
  await toast(page).getByText(`${name} volta amanhã.`).waitFor();
  await page.locator('.prospect').getByText(`${name} volta amanhã.`).first().waitFor();
  assert.equal(await page.getByRole('button', { name: /^Chamar de volta/ }).count(), 0, 'já chamado');
  assert.equal(await s.one('SELECT recalled_on::text v FROM transfers.loan WHERE player_id = $1', [id]), '2027-07-02');

  // Quem só lê contratos acompanha e não empresta.
  const reader = await s.signedIn('coach1', { viewport: { width: 320, height: 700 } });
  await openCards(reader);
  await reader.goto(`${s.origin}/club/${club}/contracts`);
  await visible(reader, 'Emprestados neste ano');
  looks.push(...await audit(reader, 'contratos 320'));
  assert.deepEqual(looks, []);
  assert.deepEqual(s.problems, []);
});

test('empréstimo com a janela fechada: a tela diz quando ela abre', async (t) => {
  const s = await world(t, '2027-03-01', { ...smallUniverse, clubsPerDivision: 4, squads: { men_first: 24, men_u20: 22, men_u17: 20 } }), club = s.u.clubIds[0]!;
  await s.db.query(`UPDATE clubs.club SET control = 'human' WHERE id = $1`, [club]);
  for (const [i, role] of ['owner', 'sporting_director'].entries()) await s.db.query('INSERT INTO permissions.club_role (user_id, club_id, role) VALUES ($1,$2,$3)', [s.s.users[i], club, role]);
  const man = await s.one(`SELECT p.id::text v FROM academy.squad_member m JOIN clubs.team t ON t.id = m.team_id JOIN players.player p ON p.id = m.player_id WHERE t.club_id = $1 AND t.category = 'men_first' AND m.period @> '2027-03-01'::date AND p.birth_date < '2000-01-01' ORDER BY p.id LIMIT 1`, [club]);
  const page = await s.signedIn('coach0', { viewport: { width: 390, height: 844 } }), dialog = page.getByRole('dialog');
  await page.goto(`${s.origin}/player/${man}`);
  await page.getByRole('button', { name: 'Emprestar', exact: true }).click();
  await dialog.getByText(/A janela abre em \d+ de jul\. de 2027/).waitFor();
  assert.deepEqual(await audit(page, 'emprestar com a janela fechada'), []);
});
