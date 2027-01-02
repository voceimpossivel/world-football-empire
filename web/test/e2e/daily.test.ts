import test from 'node:test';
import assert from 'node:assert/strict';
import { smallUniverse } from '../../../backend/src/app/universe/generate.ts';
import { advanceDay } from '../../../backend/src/app/world/clock.ts';
import { audit, toast, visible, world } from './stack.ts';

test('dia a dia: conversa, treino próprio, papel e braçadeira conferidos no banco, prazos e o que cada cargo pode', async (t) => {
  const s = await world(t, '2027-02-04', { ...smallUniverse, clubsPerDivision: 4, squads: { men_first: 22, men_u20: 20, men_u17: 20 } }), club = s.u.clubIds[0]!;
  await s.db.query(`UPDATE clubs.club SET control = 'human' WHERE id = $1`, [club]);
  for (const [i, role] of ['owner', 'sporting_director'].entries()) await s.db.query('INSERT INTO permissions.club_role (user_id, club_id, role) VALUES ($1,$2,$3)', [s.s.users[i], club, role]);
  const page = await s.signedIn('coach0', { viewport: { width: 390, height: 844 } }), dialog = page.getByRole('dialog');
  await page.goto(`${s.origin}/club/${club}/daily`);
  await visible(page, 'conversas nesta semana');
  assert.equal(await page.locator('.man').count(), 12);
  await page.getByRole('button', { name: 'Mostrar mais' }).click();
  // Os clubes do computador emprestam entre si antes de o clube ter dono: a conta sai do banco.
  assert.equal(String(await page.locator('.man').count()), await s.one(`SELECT count(*)::text v FROM academy.squad_member m JOIN clubs.team t ON t.id = m.team_id WHERE t.club_id = $1 AND t.category = 'men_first' AND m.period @> '2027-02-04'::date`, [club]));
  const looks = await audit(page, 'dia a dia 390');

  // Quem está lesionado não tem papel a combinar.
  const card = page.locator('.man', { hasNot: page.getByText('Lesionado') }).first(), name = (await card.locator('h3').textContent())!, id = (await card.locator('h3 a').getAttribute('href'))!.split('/').at(-1)!;
  await card.getByRole('button', { name: `Cuidar: ${name}` }).click();
  looks.push(...await audit(page, 'cuidar 390'));

  await dialog.getByRole('button', { name: /^Animar/ }).click();
  await toast(page).getByText(`Conversa com ${name} feita.`).waitFor();
  const said = (await s.db.query('SELECT topic, reaction FROM squad.talk WHERE player_id = $1', [id])).rows;
  assert.equal(said.length, 1);
  assert.equal(said[0].topic, 'encourage');
  await dialog.locator(`.answer[data-reaction="${said[0].reaction}"]`).waitFor();
  await visible(page, /Ele volta a conversar em 18 de fev\. de 2027/);
  assert.equal(await dialog.getByRole('button', { name: /^Elogiar/ }).isDisabled(), true);

  await dialog.getByLabel('Carga').selectOption({ label: 'Descanso' });
  await dialog.getByRole('button', { name: 'Salvar treino' }).click();
  await toast(page).getByText('Treino salvo.').waitFor();
  assert.equal(await dialog.getByRole('button', { name: 'Salvar treino' }).count(), 0);
  assert.equal(await dialog.getByLabel('Carga').inputValue(), 'rest');

  await dialog.getByLabel('Papel combinado com ele').selectOption({ label: 'Rodízio' });
  await dialog.getByRole('button', { name: 'Combinar papel' }).click();
  await toast(page).getByText(`Papel combinado com ${name}.`).waitFor();
  assert.equal(await s.one('SELECT role v FROM squad.role_promise WHERE player_id = $1', [id]), 'rotation');

  await dialog.getByRole('button', { name: 'Dar a braçadeira' }).click();
  await visible(page, `${name} é o capitão.`);
  assert.equal(await s.one('SELECT player_id::text v FROM squad.captain WHERE team_id = (SELECT id FROM clubs.team WHERE club_id = $1 AND category = \'men_first\')', [club]), id);
  await dialog.getByRole('button', { name: 'Fechar' }).click();
  await card.waitFor();
  await visible(page, 'Treino próprio amanhã: descanso.');

  // Mentor: um garoto recebe um veterano livre; a escolha vale na hora, trava a troca por um mês e pode acabar antes.
  await page.reload();
  await page.getByRole('button', { name: 'Mostrar mais' }).click();
  const kid = await s.one(`SELECT p.id::text v FROM players.player p JOIN academy.squad_member m ON m.player_id = p.id AND upper_inf(m.period) JOIN clubs.team t ON t.id = m.team_id WHERE t.club_id = $1 AND t.category = 'men_first' ORDER BY p.birth_date DESC LIMIT 1`, [club]);
  const kidCard = page.locator('.man', { has: page.locator(`a[href$="/player/${kid}"]`) });
  await kidCard.getByRole('button', { name: /^Cuidar/ }).click();
  await dialog.getByText('Ninguém cuida dele de perto.').waitFor();
  const veteran = dialog.getByLabel('Escolher mentor'), pickedId = (await veteran.locator('option').nth(1).getAttribute('value'))!;
  await veteran.selectOption(pickedId);
  looks.push(...await audit(page, 'mentor 390'));
  await dialog.getByRole('button', { name: 'Confirmar mentor' }).click();
  await dialog.getByText(/cuida dele desde 4 de fev/).waitFor();
  assert.equal(await s.one('SELECT mentor_id::text v FROM squad.mentor WHERE player_id = $1', [kid]), pickedId);
  await dialog.getByRole('button', { name: 'Encerrar' }).click();
  await dialog.getByText('Ninguém cuida dele de perto.').waitFor();
  assert.equal(await s.one('SELECT mentor_id::text v FROM squad.mentor WHERE player_id = $1', [kid]), null);
  // No mesmo dia da escolha ainda dá para corrigir; o prazo começa no dia seguinte.
  await dialog.getByRole('button', { name: 'Fechar' }).click();

  // A página dele junta o mesmo dia a dia, o contrato e as decisões.
  await page.goto(`${s.origin}/player/${id}`);
  const desk = page.locator('.panel', { has: page.getByRole('heading', { name: 'Gestão', exact: true }) });
  await desk.getByText('Rodízio').waitFor();
  for (const x of ['Renovar', 'Emprestar', 'Dispensar']) await desk.getByRole('button', { name: x, exact: true }).waitFor();
  // No alto, sem rolar: como está, quanto custa e o que fazer; e a venda se pede daqui mesmo.
  await page.locator('.quick').getByText('Salário por mês').waitFor();
  await page.locator('.quick').getByRole('button', { name: 'Vender, renovar ou emprestar' }).waitFor();
  await desk.getByRole('button', { name: 'Pôr à venda', exact: true }).click();
  await desk.getByRole('button', { name: 'Tirar da venda', exact: true }).click();
  await desk.getByRole('button', { name: 'Pôr à venda', exact: true }).waitFor();
  looks.push(...await audit(page, 'gestão 390'));
  await desk.getByRole('button', { name: 'Conversa, treino e papel' }).click();
  await dialog.getByLabel('Carga').selectOption({ label: 'Leve' });
  await dialog.getByRole('button', { name: 'Salvar treino' }).click();
  await toast(page).getByText('Treino salvo.').last().waitFor();
  assert.equal(await dialog.getByLabel('Carga').inputValue(), 'light');

  // Quem só vê o elenco lê tudo e não muda nada.
  assert.equal(await s.one("UPDATE academy.athlete_plan SET load = 'rest' WHERE player_id = $1 RETURNING load v", [id]), 'rest');
  await page.goto(`${s.origin}/club/${club}/training`);
  await page.getByText('O que o treino mudou').waitFor();
  // O auxiliar se liga e desliga no Treino, com o que ele faz escrito ali.
  await page.getByRole('button', { name: 'Ligar', exact: true }).click();
  await page.getByRole('button', { name: 'Desligar', exact: true }).waitFor();
  if (process.env['WFE_SHOTS']) { await page.getByRole('heading', { name: 'Auxiliar', exact: true }).evaluate((e) => e.scrollIntoView()); await page.waitForTimeout(600); await page.screenshot({ path: `${process.env['WFE_SHOTS']}/auxiliar.png` }); }
  await page.getByRole('button', { name: 'Desligar', exact: true }).click();
  await page.getByRole('button', { name: 'Ligar', exact: true }).waitFor();
  // Quem ficou em descanso aparece pelo nome e volta ao treino num toque: o descanso não vence sozinho.
  await page.getByRole('button', { name: /^Devolver ao treino/ }).click();
  await page.getByText(/^De volta ao treino:/).waitFor();
  await page.getByRole('button', { name: /^Devolver ao treino/ }).waitFor({ state: 'detached' });
  const reader = await s.signedIn('coach1', { viewport: { width: 320, height: 700 } });
  await reader.goto(`${s.origin}/club/${club}/daily`);
  await reader.getByRole('button', { name: 'Mostrar mais' }).click();
  await reader.getByRole('button', { name: `Cuidar: ${name}` }).click();
  const seen = reader.getByRole('dialog');
  await seen.getByText('Papel no elenco').waitFor();
  assert.equal(await seen.getByRole('button', { name: /^(Animar|Salvar|Combinar|Dar a)/ }).count(), 0);
  assert.equal(await seen.getByLabel('Carga').isDisabled(), true);
  assert.deepEqual([...looks, ...await audit(reader, 'cuidar 320')], []);
  assert.deepEqual(s.problems, []);
  // Captura do Início com o relatório do dia aberto (390 px), para conferir a ordem.
  if (process.env['WFE_SHOTS']) {
    // Um titular machucado: o dia tem pendência, e a linha de decisões aparece no alto.
    const team = await s.one(`SELECT id v FROM clubs.team WHERE club_id = $1 AND category = 'men_first'`, [club]);
    const starter = (await s.db.query<{ id: string }>(`SELECT m.player_id::text id FROM academy.squad_member m JOIN clubs.team t ON t.id = m.team_id WHERE t.id = $1 LIMIT 1`, [team])).rows[0]!.id;
    await advanceDay(s.db, s.u.universeId);
    await s.db.query(`INSERT INTO medical.injury (universe_id, player_id, origin, type, severity, recurrence, injured_on, expected_from, expected_to, heals_on) VALUES ($1, $2, 'training', 'muscle_strain', 'moderate', false, '2027-02-04', '2027-02-06', '2027-03-05', '2027-03-01')`, [s.u.universeId, starter]);
    await page.goto(`${s.origin}/`);
    await page.getByRole('heading', { name: 'Desde ontem no elenco' }).scrollIntoViewIfNeeded();
    await page.waitForTimeout(800);
    await page.screenshot({ path: `${process.env['WFE_SHOTS']}/inicio-relatorio-390.png` });
  }
});
