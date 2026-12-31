import test from 'node:test';
import assert from 'node:assert/strict';
import { smallUniverse } from '../../../backend/src/app/universe/generate.ts';
import { audit, toast, visible, world } from './stack.ts';

test('pegar emprestado: a lista do servidor, o salário e a parte do dono, e o atleta no elenco no dia seguinte', async (t) => {
  const s = await world(t, '2027-01-11', { ...smallUniverse, countries: 1, confederations: 1, clubsPerDivision: 6, squads: { men_first: 24, men_u20: 24, men_u17: 20 } });
  // O clube de menor reputação: os outros emprestam a ele.
  const club = await s.one('SELECT id::text v FROM clubs.club ORDER BY reputation, id LIMIT 1', []);
  await s.db.query(`UPDATE clubs.club SET control = 'human' WHERE id = $1`, [club]);
  for (const [i, role] of ['owner', 'finance_director'].entries()) await s.db.query('INSERT INTO permissions.club_role (user_id, club_id, role) VALUES ($1,$2,$3)', [s.s.users[i], club, role]);
  const cash = async () => BigInt(await s.one(`SELECT balance_cents::text v FROM finance.account WHERE club_id = $1 AND code = 'cash'`, [club]));
  const page = await s.signedIn('coach0', { viewport: { width: 390, height: 844 } }), dialog = page.getByRole('dialog');
  await page.goto(`${s.origin}/club/${club}/transfers`);
  await page.getByRole('button', { name: 'Empréstimos', exact: true }).click();
  await visible(page, 'Pegar emprestado');
  const panel = page.locator('.panel', { has: page.getByRole('heading', { name: 'Pegar emprestado', exact: true }) }), buttons = panel.getByRole('button', { name: /^Pegar emprestado: / });
  await buttons.first().waitFor();
  assert.ok(await buttons.count() <= 6, 'a lista longa abre aos poucos');
  const looks = await audit(page, 'pegar 390');
  if (process.env['WFE_SHOTS']) { await panel.scrollIntoViewIfNeeded(); await page.waitForTimeout(1500); await panel.screenshot({ path: `${process.env['WFE_SHOTS']}/pegar.png` }); }
  // Prefere quem vem com parte do salário paga pelo dono: é a conta que pode enganar.
  const paid = panel.locator('.card', { hasText: 'O dono paga' }), card = await paid.count() ? paid.first() : panel.locator('.card').first();
  const button = card.getByRole('button', { name: /^Pegar emprestado/ }), [, name, owner] = /^Pegar emprestado: (.*), (.*)$/.exec((await button.getAttribute('aria-label'))!)!, note = await card.locator('.card-note').count() ? await card.locator('.card-note').textContent() : null, before = await cash();
  await button.click();
  await visible(page, `Pegar ${name} emprestado do ${owner}?`);
  looks.push(...await audit(page, 'confirmar 390'));
  if (process.env['WFE_SHOTS']) await page.screenshot({ path: `${process.env['WFE_SHOTS']}/pegar2.png` });
  await dialog.getByRole('button', { name: 'Pegar emprestado' }).click();
  await toast(page).getByText(new RegExp(`^${name} chega do ${owner} em `)).waitFor();
  const got = await cash() - before;
  if (note) assert.ok(note.replaceAll('\u00a0', ' ').includes(`O dono paga ${new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 2, trailingZeroDisplay: 'stripIfInteger' }).format(Number(got) / 100)} hoje`), `${note}: entrou ${got}`);
  else assert.equal(got, 0n);
  assert.equal(await s.one('SELECT p.full_name v FROM transfers.loan l JOIN players.player p ON p.id = l.player_id WHERE l.host_club_id = $1', [club]), name);
  assert.equal(await panel.getByRole('button', { name: `Pegar emprestado: ${name}, ${owner}` }).count(), 0, 'saiu da lista');

  const reader = await s.signedIn('coach1', { viewport: { width: 320, height: 700 } });
  // Neste mundo pequeno o dono raramente paga parte: aqui ela entra na resposta, para conferir a frase.
  await reader.route('**/v1/clubs/*/loan-market', async (r) => { const res = await r.fetch(), body = await res.json(); await r.fulfill({ response: res, json: { ...body, athletes: body.athletes.map((x: object) => ({ ...x, wageCentsMonth: '2000000', theyPayCents: '6000050', wePayCentsMonth: '1500000' })) } }); });
  await reader.goto(`${s.origin}/club/${club}/transfers`);
  await reader.getByRole('button', { name: 'Empréstimos', exact: true }).click();
  await visible(reader, 'Pegar emprestado');
  await visible(reader, /O dono ajuda com 60\.00[01], pagos de uma vez hoje\. Com a ajuda, sai por 15\.000 por mês\./);
  assert.equal(await reader.getByRole('button', { name: /^Pegar emprestado/ }).count(), 0, 'quem só lê não pega');
  looks.push(...await audit(reader, 'pegar 320'));
  assert.deepEqual(looks, []);
  assert.deepEqual(s.problems, []);
});

test('entre duas pessoas: um treinador pede, o outro recusa e depois aceita outro pedido', async (t) => {
  const s = await world(t, '2027-01-11', { ...smallUniverse, countries: 1, confederations: 1, clubsPerDivision: 6, squads: { men_first: 24, men_u20: 24, men_u17: 20 } });
  // Quem pede é o clube mais fraco; o dono, o mais forte: é dele que há titular para emprestar.
  const small = await s.one('SELECT id::text v FROM clubs.club ORDER BY reputation, id LIMIT 1', []), big = await s.one('SELECT id::text v FROM clubs.club ORDER BY reputation DESC, id LIMIT 1', []);
  for (const [i, c] of [small, big].entries()) {
    await s.db.query(`UPDATE clubs.club SET control = 'human' WHERE id = $1`, [c]);
    await s.db.query(`INSERT INTO permissions.club_role (user_id, club_id, role) VALUES ($1,$2,'owner')`, [s.s.users[i], c]);
    await s.db.query(`UPDATE contracts.contract SET period = daterange(lower(period), '2029-01-01') WHERE club_id = $1 AND upper(period) = '2028-01-01'`, [c]);
  }
  const asker = await s.signedIn('coach0', { viewport: { width: 390, height: 844 } }), dialog = asker.getByRole('dialog');
  await asker.goto(`${s.origin}/club/${small}/transfers`);
  await asker.getByRole('button', { name: 'Empréstimos', exact: true }).click();
  await visible(asker, 'De outros treinadores');
  const asks = asker.getByRole('button', { name: /^Pedir: / });
  await asks.first().waitFor();
  assert.ok(await asks.count() <= 6, 'a lista dos outros treinadores também abre aos poucos');
  const looks = await audit(asker, 'pedir 390');
  if (process.env['WFE_SHOTS']) { const panel = asker.locator('.panel', { has: asker.getByRole('heading', { name: 'Pegar emprestado', exact: true }) }); await asker.waitForTimeout(1500); await panel.screenshot({ path: `${process.env['WFE_SHOTS']}/pedir.png` }); }
  const send = async () => {
    const [, name, owner] = /^Pedir: (.*), (.*)$/.exec((await asks.first().getAttribute('aria-label'))!)!;
    await asks.first().click();
    await dialog.getByRole('button', { name: 'Pedir' }).click();
    await toast(asker).getByText(new RegExp(`Pedido de ${name} enviado ao ${owner}`)).waitFor();
    return { name: name!, owner: owner! };
  };
  const first = await send();
  await visible(asker, 'Pedidos que você fez');
  await visible(asker, /Aguardando resposta até/);
  assert.equal(await asker.getByRole('button', { name: `Pedir: ${first.name}, ${first.owner}` }).count(), 0, 'já pedido');

  const owner = await s.signedIn('coach1', { viewport: { width: 390, height: 844 } }), answer = owner.getByRole('dialog');
  await owner.goto(`${s.origin}/club/${big}/contracts`);
  await owner.getByRole('button', { name: new RegExp(`^Recusar: ${first.name}`) }).click();
  await answer.getByRole('button', { name: 'Recusar' }).click();
  await toast(owner).getByText(/recusado/).waitFor();
  await asker.reload();
  await asker.getByRole('button', { name: 'Empréstimos', exact: true }).click();
  await visible(asker, 'Recusado.');

  const second = await send();
  await owner.reload();
  await owner.getByRole('button', { name: new RegExp(`^Aceitar: ${second.name}`) }).click();
  await answer.getByRole('button', { name: 'Aceitar' }).click();
  await toast(owner).getByText(new RegExp(`${second.name} joga pelo`)).waitFor();
  assert.equal(await s.one('SELECT p.full_name v FROM transfers.loan l JOIN players.player p ON p.id = l.player_id WHERE l.host_club_id = $1', [small]), second.name);
  looks.push(...await audit(asker, 'pedidos feitos 390'));
  assert.deepEqual(looks, []);
  assert.deepEqual(s.problems, []);
});
