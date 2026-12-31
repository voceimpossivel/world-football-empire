import test from 'node:test';
import assert from 'node:assert/strict';
import { smallUniverse } from '../../../backend/src/app/universe/generate.ts';
import { raiseAsk } from '../../../backend/src/modules/squad/contract.ts';
import { audit, toast, visible, world } from './stack.ts';

test('vestiário: prometer a saída, afastar, multar e conversar, conferidos no banco, no computador e no celular', async (t) => {
  const s = await world(t, '2027-02-09', { ...smallUniverse, clubsPerDivision: 4, squads: { men_first: 24, men_u20: 20, men_u17: 20 } }), club = s.u.clubIds[0]!;
  await s.db.query(`UPDATE clubs.club SET control = 'human' WHERE id = $1`, [club]);
  await s.db.query(`INSERT INTO permissions.club_role (user_id, club_id, role) VALUES ($1,$2,'owner')`, [s.s.users[0], club]);
  const page = await s.signedIn('coach0'), dialog = page.getByRole('dialog');
  await page.goto(`${s.origin}/club/${club}/daily`);
  await visible(page, 'O vestiário está em paz.');
  const men = (await s.db.query<{ id: string; name: string }>(`SELECT p.id, p.full_name name FROM academy.squad_member m JOIN clubs.team t ON t.id = m.team_id JOIN players.player p ON p.id = m.player_id JOIN contracts.contract c ON c.player_id = p.id AND c.club_id = t.club_id AND c.period @> '2027-02-10'::date
    WHERE t.club_id = $1 AND t.category = 'men_first' AND m.period @> '2027-02-09'::date AND p.position <> 'GK' ORDER BY p.id LIMIT 4`, [club])).rows as [{ id: string; name: string }, { id: string; name: string }, { id: string; name: string }, { id: string; name: string }];
  const uni = await s.one('SELECT universe_id::text v FROM clubs.club WHERE id = $1', [club]);
  await s.db.query(`INSERT INTO squad.unrest VALUES ($1,$2,$3,'2027-02-08',90,'wants_out','{offer,ambition}'), ($1,$2,$4,'2027-02-08',55,'complains','{minutes}')`, [uni, club, men[0].id, men[1].id]);
  await s.db.query(`INSERT INTO squad.quarrel (universe_id, club_id, player_id, other_id, happened_on) VALUES ($1,$2,$3,$4,'2027-02-01'), ($1,$2,$5,NULL,'2027-02-08')`, [uni, club, men[1].id, men[2].id, men[3].id]);
  // O valor do pedido sai da conta do próprio jogo (depois de uma proposta de fora), não de um número posto à mão.
  const pay = await s.one(`SELECT wage_cents_month::text v FROM contracts.contract WHERE club_id = $1 AND player_id = $2 ORDER BY lower(period) DESC LIMIT 1`, [club, men[2].id]);
  const top = await s.one(`SELECT max(wage_cents_month)::text v FROM contracts.contract WHERE club_id = $1 AND period @> '2027-02-10'::date`, [club]);
  await s.db.query(`INSERT INTO squad.raise_request (universe_id, club_id, player_id, made_on, reason, wage_cents_month) VALUES ($1,$2,$3,'2027-02-05','offer',$4)`, [uni, club, men[2].id, raiseAsk('offer', Number(pay), 0, Number(top))]);
  await s.db.query(`INSERT INTO squad.outburst (universe_id, club_id, player_id, happened_on, kind) VALUES ($1,$2,$3,'2027-02-06','statement')`, [uni, club, men[0].id]);
  await page.setViewportSize({ width: 390, height: 780 });
  await page.goto(`${s.origin}/club/${club}`);
  await visible(page, /respostas pendentes no vestiário: 4\./);
  const home = await audit(page, 'aviso do vestiário 390');
  if (process.env['WFE_SHOTS']) {
    await page.getByRole('link', { name: 'Responder no vestiário' }).evaluate((e) => { e.scrollIntoView({ block: 'center' }); });
    await page.screenshot({ path: `${process.env['WFE_SHOTS']}/aviso-celular.png` });
  }
  await page.getByRole('link', { name: 'Responder no vestiário' }).click();
  await visible(page, 'Pediu para sair do clube.');
  if (process.env['WFE_SHOTS']) {
    await page.getByRole('heading', { name: 'Pedidos de aumento' }).evaluate((e) => { e.scrollIntoView(); scrollBy(0, -90); });
    await page.screenshot({ path: `${process.env['WFE_SHOTS']}/vestiario-pedidos.png` });
  }
  await page.getByRole('button', { name: `Aceitar o aumento de ${men[2].name}` }).click();
  if (process.env['WFE_SHOTS']) await page.screenshot({ path: `${process.env['WFE_SHOTS']}/aumento-resposta.png` });
  await dialog.getByRole('button', { name: 'Cancelar' }).click();
  await page.getByRole('button', { name: `Fazer uma contraproposta por ${men[2].name}` }).click();
  await dialog.getByLabel('O que propor').selectOption({ label: 'Valor do meio e mais um ano' });
  await visible(page, /Hoje: .+ Pedido: /);
  const counterLooks = await audit(page, 'contraproposta 390');
  if (process.env['WFE_SHOTS']) await page.screenshot({ path: `${process.env['WFE_SHOTS']}/contraproposta.png` });
  await dialog.getByRole('button', { name: 'Propor', exact: true }).click();
  await toast(page).getByText(/(aceitou|recusou) a contraproposta/).waitFor();
  assert.equal(await s.one('SELECT offer v FROM squad.raise_answer'), 'longer');
  await page.getByRole('button', { name: /Menu/ }).click();
  if (process.env['WFE_SHOTS']) await page.screenshot({ path: `${process.env['WFE_SHOTS']}/menu-numero.png` });
  await page.getByRole('button', { name: 'Fechar', exact: true }).first().click();
  await page.setViewportSize({ width: 1280, height: 800 });
  await visible(page, 'Pediu para sair do clube.');
  await visible(page, `${men[3].name} discutiu com o treinador em 8 de fev. de 2027.`);
  const looks = [...home, ...await audit(page, 'vestiário')];
  if (process.env['WFE_SHOTS']) await page.locator('.panel', { has: page.getByRole('heading', { name: 'Vestiário' }) }).screenshot({ path: `${process.env['WFE_SHOTS']}/vestiario.png` });

  await page.getByRole('button', { name: `Prometer a saída a ${men[0].name}` }).click();
  await dialog.getByRole('button', { name: 'Prometer a saída' }).click();
  await toast(page).getByText(`Saída prometida a ${men[0].name}.`).waitFor();
  assert.equal(await s.one('SELECT until::text v FROM squad.exit_promise WHERE player_id = $1', [men[0].id]), '2027-06-09');
  await page.getByRole('button', { name: `Afastar ${men[0].name}` }).click();
  await dialog.getByRole('button', { name: 'Afastar', exact: true }).click();
  await visible(page, 'Afastado. Pode voltar a jogar em 24 de fev. de 2027.');
  const fight = page.locator('li', { has: page.getByRole('button', { name: `Multar: ${men[1].name} e ${men[2].name}` }) });
  await fight.getByText('O que cada resposta faz').click();
  await fight.getByText(/Sem resposta, o mal-estar pesa/).waitFor();
  if (process.env['WFE_SHOTS']) {
    await page.setViewportSize({ width: 390, height: 780 });
    await fight.evaluate((e) => { e.scrollIntoView({ block: 'center' }); });
    await page.screenshot({ path: `${process.env['WFE_SHOTS']}/briga.png` });
    await page.setViewportSize({ width: 1280, height: 800 });
  }
  await page.getByRole('button', { name: `Multar: ${men[1].name} e ${men[2].name}` }).click();
  await dialog.getByLabel('Quem leva a multa').selectOption({ label: men[2].name });
  await visible(page, `Multar ${men[2].name}`);
  await dialog.getByRole('button', { name: 'Multar', exact: true }).click();
  await toast(page).getByText(`${men[2].name} foi multado.`).waitFor();
  assert.equal(await s.one('SELECT blamed_id::text v FROM squad.quarrel_ruling WHERE kind = $1', ['fine']), men[2].id);

  await page.setViewportSize({ width: 390, height: 780 });
  await page.getByRole('button', { name: `Prometer mais jogos a ${men[1].name}` }).click();
  if (process.env['WFE_SHOTS']) await page.screenshot({ path: `${process.env['WFE_SHOTS']}/promessa.png` });
  await dialog.getByRole('button', { name: 'Prometer mais jogos' }).click();
  await visible(page, /Você prometeu mais jogos: ele espera até/);
  await visible(page, /Desde a promessa: entrou em \d+ de \d+ jogos/);
  await page.getByRole('button', { name: `Multar: ${men[0].name}`, exact: true }).click();
  if (process.env['WFE_SHOTS']) await page.screenshot({ path: `${process.env['WFE_SHOTS']}/multa-declaracao.png` });
  await dialog.getByRole('button', { name: 'Multar', exact: true }).click();
  await visible(page, /Multado em .+ Ele (baixou a cabeça|se voltou contra o clube)\./);
  assert.equal(await s.one('SELECT count(*)::text v FROM squad.play_promise'), '1');
  assert.equal(await s.one('SELECT count(*)::text v FROM squad.outburst_fine'), '1');
  for (const width of [390, 320, 360]) { await page.setViewportSize({ width, height: 780 }); looks.push(...await audit(page, `vestiário ${width}`)); }
  await page.getByRole('button', { name: `Conversar: ${men[1].name}`, exact: true }).click();
  await dialog.getByRole('heading', { name: 'Conversar' }).waitFor();
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: `Conversar: ${men[3].name}` }).click();
  looks.push(...await audit(page, 'conversar 360'));
  await dialog.getByRole('button', { name: 'Conversar', exact: true }).click();
  await visible(page, /A conversa (resolveu|não resolveu)/);
  if (process.env['WFE_SHOTS']) await page.locator('.panel', { has: page.getByRole('heading', { name: 'Vestiário' }) }).screenshot({ path: `${process.env['WFE_SHOTS']}/vestiario-celular.png` });
  assert.deepEqual([...looks, ...counterLooks], []);
  assert.deepEqual(s.problems, []);
});
