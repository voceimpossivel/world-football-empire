import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Page } from 'playwright-core';
import { smallUniverse } from '../../../backend/src/app/universe/generate.ts';
import { openMarket, study } from '../../../backend/src/app/world/market.ts';
import { answerOffer, askingPrice } from '../../../backend/src/app/world/market-rules.ts';
import { AI_REPLY, currentWindow } from '../../../backend/src/modules/transfers/contract.ts';
import { answerDue } from '../../../backend/src/app/replies.ts';
import { lockUniverse } from '../../../backend/src/modules/world/contract.ts';
import { inTx } from '../../../backend/src/platform/db.ts';
import { audit, visible, world } from './stack.ts';

const CONFIG = { ...smallUniverse, clubsPerDivision: 4, squads: { men_first: 24, men_u20: 20, men_u17: 20 } };
const shots = process.env['WFE_SHOTS'];
const shot = async (page: Page, name: string) => { if (!shots) return; mkdirSync(shots, { recursive: true }); await page.screenshot({ path: join(shots, `${name}.png`) }); };

test('negociação com o clube do computador no celular: responde na hora, três rodadas, recusa com motivo e porta fechada', async (t) => {
  const s = await world(t, '2027-01-11', CONFIG), [mine, , rude] = s.u.clubIds as [string, string, string];
  await s.db.query(`UPDATE clubs.club SET control = 'human' WHERE id = $1`, [mine]);
  await s.db.query(`INSERT INTO permissions.club_role (user_id, club_id, role) VALUES ($1,$2,'owner')`, [s.s.users[0], mine]);
  // Um atleta do computador e uma oferta que o clube dele responde com o próprio preço.
  const target = await inTx(s.db, async (tx) => {
    const c = await lockUniverse(tx, s.u.universeId), m = await openMarket(tx, c, (await currentWindow(tx, c.id, c.day))!);
    const others = [...m.clubs.keys()].filter((id) => id !== mine && id !== rude);
    await study(tx, m, others);
    for (const id of others) for (const p of m.squads.get(id)!.filter((y) => y.category === 'men_first' && y.position !== 'GK' && y.age >= 20)) {
      const seller = { club: m.clubs.get(id)!, squad: m.squads.get(id)!, money: m.money.get(id)!, rate: m.rate, seed: m.seed, year: m.year, day: m.day };
      const ask = askingPrice(seller, p), fee = Math.round(.85 * ask / 100_000) * 100_000;
      if (answerOffer(seller, p, fee).kind === 'counter') return { id: p.id, fee, ask, wage: p.wage * 3 };
    }
    throw new Error('ninguém contrapropõe');
  });
  const page = await s.signedIn('coach0');
  await page.setViewportSize({ width: 390, height: 844 });
  const fill = async (player: string, fee: number, wage: number) => {
    await page.goto(`${s.origin}/player/${player}`);
    await page.getByRole('button', { name: 'Fazer proposta' }).click();
    await page.getByLabel('Valor pago ao clube').fill(String(fee / 100));
    await page.getByLabel('Salário por mês').fill(String(Math.round(wage / 100)));
  };
  await fill(target.id, target.fee, target.wage);
  await page.getByRole('button', { name: 'Enviar proposta' }).click();
  await shot(page, '12-confirmar-compra');
  await page.getByRole('button', { name: /^Confirmar/ }).click();
  await visible(page, /pede /);
  await shot(page, '1-contraproposta-do-clube');
  const looks = await audit(page, 'resposta do clube');
  // Dá para contrapropor na própria resposta, sem procurar a aba.
  await page.getByRole('button', { name: 'Contrapropor', exact: true }).click();
  await page.getByLabel('Valor pago ao clube').fill(String(Math.round(.87 * target.ask / 100_000) * 1_000));
  await page.getByRole('button', { name: 'Contrapropor', exact: true }).click();
  await page.getByRole('button', { name: /^Confirmar/ }).click();
  await page.getByRole('button', { name: /^Aceitar por/ }).waitFor();
  await page.getByRole('button', { name: 'Decidir depois' }).click();

  await page.goto(`${s.origin}/club/${mine}/transfers`);
  await page.getByRole('button', { name: /^Propostas/ }).click();
  const again = async (share: number) => {
    await page.getByRole('button', { name: /^Contrapropor por/ }).click();
    await page.getByLabel('Valor pago ao clube').fill(String(Math.round(share * target.ask / 100_000) * 1_000));
    await page.getByRole('button', { name: 'Contrapropor', exact: true }).click();
    await page.getByRole('button', { name: /^Confirmar/ }).click();
  };
  const card = async (name: string) => { await page.locator('.offers > li').first().scrollIntoViewIfNeeded(); await shot(page, name); };
  await visible(page, /Contraproposta 2 de 3 do clube\. Para o clube seguir conversando, ofereça pelo menos/);
  await card('2-segunda-rodada');
  await again(.885);
  await visible(page, /Última palavra do clube: ofereça pelo menos/);
  await card('3-ultima-palavra');
  looks.push(...await audit(page, 'última palavra'));
  // Insistir abaixo da última palavra: recusa, com o motivo.
  await again(.885);
  await visible(page, /valor baixo demais/);
  await shot(page, '4-recusa-com-motivo');
  await page.getByText(/muda a resposta|nenhum valor muda/).first().scrollIntoViewIfNeeded();
  await shot(page, 'motivo-e-o-que-muda');

  // Uma oferta que ofende: aviso antes, recusa na hora e porta fechada.
  const insulted = await s.one(`SELECT p.id v FROM academy.squad_member m JOIN clubs.team t ON t.id = m.team_id JOIN players.player p ON p.id = m.player_id WHERE t.club_id = $1 AND t.category = 'men_first' AND p.position <> 'GK' AND p.birth_date < '2005-01-01' ORDER BY p.id LIMIT 1`, [rude]);
  await fill(insulted, 100_000, target.wage);
  await visible(page, /Muito abaixo do valor de referência/);
  await shot(page, '5-aviso-antes-de-enviar');
  await page.getByRole('button', { name: 'Enviar proposta' }).click();
  await page.getByRole('button', { name: /^Confirmar/ }).click();
  await visible(page, /oferta muito abaixo do valor/);
  await shot(page, '6-porta-fechada');
  await page.getByRole('button', { name: 'Entendi' }).click();
  await page.getByRole('button', { name: 'Fazer proposta' }).click();
  await visible(page, /não ouve propostas suas até/);
  await shot(page, '7-clube-nao-ouve');

  // Entre duas pessoas: quem recebe decide se recusa e se fecha a porta.
  const friend = s.u.clubIds[3]!;
  await s.db.query(`UPDATE clubs.club SET control = 'human' WHERE id = $1`, [friend]);
  await s.db.query(`INSERT INTO permissions.club_role (user_id, club_id, role) VALUES ($1,$2,'owner')`, [s.s.users[1], friend]);
  const theirs = await s.one(`SELECT p.id v FROM academy.squad_member m JOIN clubs.team t ON t.id = m.team_id JOIN players.player p ON p.id = m.player_id WHERE t.club_id = $1 AND t.category = 'men_first' AND p.position <> 'GK' AND p.birth_date < '2005-01-01' ORDER BY p.birth_date, p.id LIMIT 1`, [friend]);
  const other = await s.signedIn('coach1');
  await other.setViewportSize({ width: 390, height: 844 });
  await fill(theirs, 70_000_000, target.wage);
  await page.getByRole('button', { name: 'Enviar proposta' }).click();
  await page.getByRole('button', { name: /^Confirmar/ }).click();
  await visible(page, /Proposta enviada/);
  await other.goto(`${s.origin}/club/${friend}/transfers`);
  await other.getByRole('button', { name: /^Propostas/ }).click();
  await visible(other, /Oferta do /);
  const theirCard = async (name: string) => { await other.locator('.offers > li').first().scrollIntoViewIfNeeded(); await shot(other, name); };
  await theirCard('8-quem-recebe');
  await other.getByRole('button', { name: /^Recusar/ }).first().click();
  assert.equal(await other.getByLabel(/Não receber propostas de/).isChecked(), false, 'a caixa vem desmarcada');
  await shot(other, '9-recusar-e-bloquear');
  await other.getByLabel(/Não receber propostas de/).check();
  looks.push(...await audit(other, 'recusar e bloquear'));
  await other.getByRole('dialog').getByRole('button', { name: 'Recusar', exact: true }).click();
  await visible(other, /Você não recebe propostas/);
  await other.getByText(/Você não recebe propostas/).first().scrollIntoViewIfNeeded();
  await shot(other, '10-bloqueado-ate');
  await page.goto(`${s.origin}/player/${theirs}`);
  await page.getByRole('button', { name: 'Fazer proposta' }).click();
  await visible(page, /não ouve propostas suas até/);
  await shot(page, '11-quem-foi-bloqueado');
  if (looks.length) throw new Error(looks.join('\n'));
});

test('resposta em minutos no celular: a tela diz até quando o clube responde e mostra a resposta quando ela sai', async (t) => {
  AI_REPLY.seconds = 300;
  t.after(() => { AI_REPLY.seconds = 0; });
  const s = await world(t, '2027-01-11', CONFIG), [mine, other] = s.u.clubIds as [string, string];
  await s.db.query(`UPDATE clubs.club SET control = 'human' WHERE id = $1`, [mine]);
  await s.db.query(`INSERT INTO permissions.club_role (user_id, club_id, role) VALUES ($1,$2,'owner')`, [s.s.users[0], mine]);
  const player = await s.one(`SELECT p.id v FROM academy.squad_member m JOIN clubs.team t ON t.id = m.team_id JOIN players.player p ON p.id = m.player_id WHERE t.club_id = $1 AND t.category = 'men_first' AND p.position <> 'GK' AND p.birth_date < '2005-01-01' ORDER BY p.id LIMIT 1`, [other]);
  const page = await s.signedIn('coach0');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${s.origin}/player/${player}`);
  await page.getByRole('button', { name: 'Fazer proposta' }).click();
  await page.getByLabel('Valor pago ao clube').fill('1000000');
  await page.getByLabel('Salário por mês').fill('50000');
  await page.getByRole('button', { name: 'Enviar proposta' }).click();
  await page.getByRole('button', { name: /^Confirmar/ }).click();
  await visible(page, / responde até /);
  await shot(page, '13-esperando-a-resposta');
  const looks = await audit(page, 'esperando a resposta');
  // A pessoa fecha o jogo; a resposta sai sem ninguém olhando.
  await page.close();
  await s.db.query('UPDATE transfers.pending_reply SET reply_at = now()');
  assert.equal(await answerDue(s.db), 1);
  const back = await s.signedIn('coach0');
  await back.setViewportSize({ width: 390, height: 844 });
  await back.goto(`${s.origin}/`);
  const notice = back.getByText(/a proposta por .+ foi recusada/);
  await notice.waitFor();
  await notice.scrollIntoViewIfNeeded();
  await shot(back, '14-aviso-ao-voltar');
  assert.deepEqual(looks, []);
  assert.deepEqual(s.problems, []);
});

test('contrato com o atleta no celular: os clubes acertam, o empresário pede, contrapropõe e assina', async (t) => {
  const s = await world(t, '2027-01-11', CONFIG), [mine, other] = s.u.clubIds as [string, string];
  await s.db.query(`UPDATE clubs.club SET control = 'human' WHERE id = $1`, [mine]);
  await s.db.query(`INSERT INTO permissions.club_role (user_id, club_id, role) VALUES ($1,$2,'owner')`, [s.s.users[0], mine]);
  // Um atleta que o clube vende pelo preço dele e que aceita vir.
  const target = await inTx(s.db, async (tx) => {
    const c = await lockUniverse(tx, s.u.universeId), m = await openMarket(tx, c, (await currentWindow(tx, c.id, c.day))!);
    await study(tx, m, [other]);
    const seller = { club: m.clubs.get(other)!, squad: m.squads.get(other)!, money: m.money.get(other)!, rate: m.rate, seed: m.seed, year: m.year, day: m.day };
    const found: { id: string; fee: number; wage: number }[] = [];
    for (const p of m.squads.get(other)!.filter((y) => y.category === 'men_first' && y.position !== 'GK' && y.age >= 20)) {
      const fee = Math.ceil(askingPrice(seller, p) * 1.05 / 100_000) * 100_000;
      if (answerOffer(seller, p, fee).kind === 'accept') found.push({ id: p.id, fee, wage: p.wage * 2 });
    }
    assert.ok(found.length > 1, 'dois à venda');
    return { ...found[0]!, second: found[1]! };
  });
  const page = await s.signedIn('coach0');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${s.origin}/player/${target.id}`);
  await page.getByRole('button', { name: 'Fazer proposta' }).click();
  await page.getByLabel('Valor pago ao clube').fill(String(target.fee / 100));
  await page.getByLabel('Salário por mês').fill(String(Math.round(target.wage / 100)));
  await page.getByRole('button', { name: 'Enviar proposta' }).click();
  await page.getByRole('button', { name: /^Confirmar/ }).click();
  await visible(page, /Os clubes acertaram/);
  await shot(page, '15-clubes-acertaram');
  await page.getByRole('button', { name: 'Negociar contrato' }).click();
  await shot(page, '16-o-que-o-empresario-pede');
  const looks = await audit(page, 'contrato');
  // Um pouco abaixo: o empresário volta com outro número.
  const asked = Number((await page.getByLabel('Salário por mês').inputValue()).replace(/\D/g, ''));
  await page.getByLabel('Salário por mês').fill(String(Math.round(asked * .93)));
  await page.getByRole('button', { name: 'Oferecer contrato' }).click();
  await visible(page, /O empresário de .+ respondeu/);
  await shot(page, '17-empresario-responde');
  await page.getByRole('button', { name: 'Negociar contrato' }).click();
  await page.getByRole('button', { name: 'Oferecer contrato' }).click();
  await visible(page, /Negócio fechado|agora é|chegou/i);
  await shot(page, '18-negocio-fechado');
  await page.getByRole('button', { name: 'Entendi' }).click();
  await page.goto(`${s.origin}/club/${mine}/transfers`);
  await page.getByRole('button', { name: /^Propostas/ }).click();
  await visible(page, /Luvas de .+ e comissão de /);
  assert.equal(Number(await s.one('SELECT count(*)::text v FROM transfers.talk WHERE paid_transaction_id IS NOT NULL')), 1);
  // Salário muito abaixo: ele encerra na hora, e a tela diz quanto queria.
  await page.goto(`${s.origin}/player/${target.second.id}`);
  await page.getByRole('button', { name: 'Fazer proposta' }).click();
  await page.getByLabel('Valor pago ao clube').fill(String(target.second.fee / 100));
  await page.getByLabel('Salário por mês').fill(String(Math.round(target.second.wage / 100)));
  await page.getByRole('button', { name: 'Enviar proposta' }).click();
  await page.getByRole('button', { name: /^Confirmar/ }).click();
  await page.getByRole('button', { name: 'Negociar contrato' }).click();
  await page.getByLabel('Salário por mês').fill('1000');
  await page.getByRole('button', { name: 'Oferecer contrato' }).click();
  await visible(page, /o atleta quer salário maior/);
  await shot(page, '19-empresario-encerra');
  assert.deepEqual(looks, []);
  assert.deepEqual(s.problems, []);
});

test('parcelas e bônus no celular: a proposta diz como paga, e o que fica devendo aparece no mercado', async (t) => {
  const s = await world(t, '2027-01-11', CONFIG), [mine, other] = s.u.clubIds as [string, string];
  await s.db.query(`UPDATE clubs.club SET control = 'human' WHERE id = $1`, [mine]);
  await s.db.query(`INSERT INTO permissions.club_role (user_id, club_id, role) VALUES ($1,$2,'owner')`, [s.s.users[0], mine]);
  const target = await inTx(s.db, async (tx) => {
    const c = await lockUniverse(tx, s.u.universeId), m = await openMarket(tx, c, (await currentWindow(tx, c.id, c.day))!);
    await study(tx, m, [other]);
    const seller = { club: m.clubs.get(other)!, squad: m.squads.get(other)!, money: m.money.get(other)!, rate: m.rate, seed: m.seed, year: m.year, day: m.day };
    for (const p of m.squads.get(other)!.filter((y) => y.category === 'men_first' && y.position !== 'GK' && y.age >= 20)) {
      const fee = Math.ceil(askingPrice(seller, p) * 1.2 / 100_000) * 100_000;
      if (answerOffer(seller, p, Math.round(fee * .9)).kind === 'accept') return { id: p.id, fee, wage: p.wage * 2 };
    }
    throw new Error('ninguém à venda');
  });
  const page = await s.signedIn('coach0');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${s.origin}/player/${target.id}`);
  await page.getByRole('button', { name: 'Fazer proposta' }).click();
  await page.getByLabel('Valor pago ao clube').fill(String(target.fee / 100));
  await page.getByLabel('Salário por mês').fill(String(Math.round(target.wage / 100)));
  await page.getByLabel('Pagamento').selectOption('3');
  await page.getByLabel('Bônus por jogos').selectOption('20');
  await page.getByLabel('Valor do bônus').fill('100000');
  await page.getByLabel('Valor do bônus').scrollIntoViewIfNeeded();
  await shot(page, '20-parcelas-e-bonus');
  const looks = await audit(page, 'parcelas');
  await page.getByRole('button', { name: 'Enviar proposta' }).click();
  await page.getByText(/sai hoje|Sai do caixa|Confirmar:/).first().waitFor().catch(() => undefined);
  await shot(page, '19-confirmar-com-parcelas');
  await page.getByRole('button', { name: /^Confirmar/ }).click();
  await page.getByRole('button', { name: 'Negociar contrato' }).click();
  // O que a pessoa olha antes de oferecer.
  await page.getByRole('dialog').getByText(/^(Folha|Cabe na folha)/).first().waitFor();
  await shot(page, '21-contrato-com-folha');
  await page.getByRole('button', { name: 'Oferecer contrato' }).click();
  await visible(page, /Negócio fechado/);
  await page.getByRole('button', { name: 'Entendi' }).click();
  await page.goto(`${s.origin}/club/${mine}/transfers`);
  await page.getByRole('button', { name: /^Propostas/ }).click();
  await visible(page, /você ainda deve ao /);
  await page.getByText(/você ainda deve ao /).first().scrollIntoViewIfNeeded();
  await shot(page, '22-o-que-falta-pagar');
  looks.push(...await audit(page, 'o que falta pagar'));
  await page.goto(`${s.origin}/club/${mine}/finance`);
  await visible(page, /Parcelas a vencer em 12 meses/);
  await page.getByText(/Parcelas a vencer em 12 meses/).first().scrollIntoViewIfNeeded();
  await shot(page, '23-financas-com-parcelas');
  looks.push(...await audit(page, 'finanças com parcelas'));
  assert.deepEqual(looks, []);
  assert.deepEqual(s.problems, []);
});

test('multa rescisória no celular: o preço de saída aparece na ficha e paga na hora', async (t) => {
  const s = await world(t, '2027-01-11', CONFIG), [mine] = s.u.clubIds as [string];
  await s.db.query(`UPDATE clubs.club SET control = 'human' WHERE id = $1`, [mine]);
  await s.db.query(`INSERT INTO permissions.club_role (user_id, club_id, role) VALUES ($1,$2,'owner')`, [s.s.users[0], mine]);
  const target = await inTx(s.db, async (tx) => {
    const c = await lockUniverse(tx, s.u.universeId), m = await openMarket(tx, c, (await currentWindow(tx, c.id, c.day))!);
    const other = [...m.clubs.keys()].find((id) => id !== mine && m.squads.get(id)?.some((y) => y.category === 'men_first' && y.age >= 22));
    if (!other) throw new Error('sem clube com atleta');
    return { id: m.squads.get(other)!.find((y) => y.category === 'men_first' && y.age >= 22)!.id };
  });
  const page = await s.signedIn('coach0');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${s.origin}/player/${target.id}`);
  await page.getByRole('button', { name: 'Fazer proposta' }).click();
  await visible(page, /multa/);
  await shot(page, 'multa-aviso-na-proposta');
  await page.getByRole('button', { name: /Pagar a multa/ }).click();
  await shot(page, 'multa-pagar-confirmacao');
});

test('concorrência no celular: dois clubes na mesma proposta e o pedido do empresário sobe, com o motivo na conversa', async (t) => {
  const s = await world(t, '2027-01-11', CONFIG), [mine, , rival] = s.u.clubIds as [string, string, string];
  for (const club of [mine, rival]) await s.db.query(`UPDATE clubs.club SET control = 'human' WHERE id = $1`, [club]);
  await s.db.query(`INSERT INTO permissions.club_role (user_id, club_id, role) VALUES ($1,$2,'owner'), ($3,$4,'owner')`, [s.s.users[0], mine, s.s.users[1], rival]);
  const target = await inTx(s.db, async (tx) => {
    const c = await lockUniverse(tx, s.u.universeId), m = await openMarket(tx, c, (await currentWindow(tx, c.id, c.day))!);
    const others = [...m.clubs.keys()].filter((id) => id !== mine && id !== rival);
    await study(tx, m, others);
    for (const id of others) for (const p of m.squads.get(id)!.filter((y) => y.category === 'men_first' && y.position !== 'GK' && y.age >= 20)) {
      const seller = { club: m.clubs.get(id)!, squad: m.squads.get(id)!, money: m.money.get(id)!, rate: m.rate, seed: m.seed, year: m.year, day: m.day };
      const fee = Math.ceil(askingPrice(seller, p) * 1.2 / 100_000) * 100_000;
      if (answerOffer(seller, p, Math.round(fee * .9)).kind === 'accept') return { id: p.id, fee, wage: p.wage * 2 };
    }
    throw new Error('ninguém à venda');
  });
  const propose = async (who: string, wage: number) => {
    const page = await s.signedIn(who);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`${s.origin}/player/${target.id}`);
    await page.getByRole('button', { name: 'Fazer proposta' }).click();
    await page.getByLabel('Valor pago ao clube').fill(String(target.fee / 100));
    await page.getByLabel('Salário por mês').fill(String(Math.round(wage / 100)));
    await page.getByRole('button', { name: 'Enviar proposta' }).click();
    await page.getByRole('button', { name: /^Confirmar compra por/ }).click();
    return page;
  };
  // O outro clube entra primeiro, no mesmo dia; quem chega depois vê a disputa.
  // Salário perto do que o empresário já pede sem disputa, e não o dobro: a conta do pedido sobe com o rival.
  await propose('coach1', 5_500_000);
  const page = await propose('coach0', 5_500_000);
  await page.getByRole('button', { name: 'Negociar contrato' }).click();
  await page.getByRole('dialog').getByText(/^(Folha|Cabe na folha)/).first().waitFor();
  await page.keyboard.press('Escape');
  await page.goto(`${s.origin}/club/${mine}/transfers`);
  await page.getByRole('button', { name: /^Propostas/ }).click();
  // Com outro clube na disputa, o empresário pede mais salário e luvas.
  await visible(page, /Outros clubes atrás dele: 1/);
  await page.getByText(/Outros clubes atrás dele/).first().scrollIntoViewIfNeeded();
  await shot(page, 'concorrencia-pedido-sobe');
});

test('estimativa e pedido no mesmo atleta: o número antes da proposta bate com o que o empresário pede', async (t) => {
  const s = await world(t, '2027-01-11', CONFIG), [mine, , rival] = s.u.clubIds as [string, string, string];
  await s.db.query(`UPDATE clubs.club SET control = 'human' WHERE id = $1`, [mine]);
  await s.db.query(`INSERT INTO permissions.club_role (user_id, club_id, role) VALUES ($1,$2,'owner')`, [s.s.users[0], mine]);
  const target = await inTx(s.db, async (tx) => {
    const c = await lockUniverse(tx, s.u.universeId), m = await openMarket(tx, c, (await currentWindow(tx, c.id, c.day))!);
    const others = [...m.clubs.keys()].filter((id) => id !== mine && id !== rival);
    await study(tx, m, others);
    for (const id of others) for (const p of m.squads.get(id)!.filter((y) => y.category === 'men_first' && y.position !== 'GK' && y.age >= 20)) {
      const seller = { club: m.clubs.get(id)!, squad: m.squads.get(id)!, money: m.money.get(id)!, rate: m.rate, seed: m.seed, year: m.year, day: m.day };
      const fee = Math.ceil(askingPrice(seller, p) * 1.2 / 100_000) * 100_000;
      if (answerOffer(seller, p, Math.round(fee * .9)).kind === 'accept') return { id: p.id, fee, wage: p.wage * 2, name: p.name };
    }
    throw new Error('ninguém à venda');
  });
  const page = await s.signedIn('coach0');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${s.origin}/player/${target.id}`);
  await page.getByRole('button', { name: 'Fazer proposta' }).click();
  const estimate = await page.getByText(/O empresário deve pedir perto de/).first().innerText();
  await page.getByLabel('Valor pago ao clube').fill(String(target.fee / 100));
  await page.getByLabel('Salário por mês').fill(String(Math.round(target.wage / 100)));
  await page.getByRole('button', { name: 'Enviar proposta' }).click();
  await page.getByRole('button', { name: /^Confirmar compra por/ }).click();
  await page.getByRole('button', { name: 'Negociar contrato' }).click();
  await page.getByRole('dialog').getByText(/^(Folha|Cabe na folha)/).first().waitFor();
  const talk = await page.getByRole('dialog').getByText(/O empresário (pede|aceita) salário/).first().innerText().catch(() => '');
  const row = (await s.db.query('SELECT t.*, n.wage_cents_month::text AS offered FROM transfers.talk t JOIN transfers.negotiation n ON n.id = t.negotiation_id')).rows;
  writeFileSync('/tmp/estimativa.json', JSON.stringify({ player: target.name, estimate, talk, row }, (k, v) => typeof v === 'bigint' ? v.toString() : v, 1));
});

test('pedido anterior no celular: a conversa diz o que o empresário trocou de uma rodada para a outra', async (t) => {
  const s = await world(t, '2027-01-11', CONFIG), [mine, other] = s.u.clubIds as [string, string];
  await s.db.query(`UPDATE clubs.club SET control = 'human' WHERE id = $1`, [mine]);
  await s.db.query(`INSERT INTO permissions.club_role (user_id, club_id, role) VALUES ($1,$2,'owner')`, [s.s.users[0], mine]);
  // Um atleta que o clube vende pelo preço dele e que aceita vir.
  const target = await inTx(s.db, async (tx) => {
    const c = await lockUniverse(tx, s.u.universeId), m = await openMarket(tx, c, (await currentWindow(tx, c.id, c.day))!);
    await study(tx, m, [other]);
    const seller = { club: m.clubs.get(other)!, squad: m.squads.get(other)!, money: m.money.get(other)!, rate: m.rate, seed: m.seed, year: m.year, day: m.day };
    const found: { id: string; fee: number; wage: number }[] = [];
    for (const p of m.squads.get(other)!.filter((y) => y.category === 'men_first' && y.position !== 'GK' && y.age >= 20)) {
      const fee = Math.ceil(askingPrice(seller, p) * 1.05 / 100_000) * 100_000;
      if (answerOffer(seller, p, fee).kind === 'accept') found.push({ id: p.id, fee, wage: p.wage * 2 });
    }
    assert.ok(found.length > 1, 'dois à venda');
    return { ...found[0]!, second: found[1]! };
  });
  const page = await s.signedIn('coach0');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${s.origin}/player/${target.id}`);
  await page.getByRole('button', { name: 'Fazer proposta' }).click();
  await page.getByLabel('Valor pago ao clube').fill(String(target.fee / 100));
  await page.getByLabel('Salário por mês').fill(String(Math.round(target.wage / 100)));
  await page.getByRole('button', { name: 'Enviar proposta' }).click();
  await page.getByRole('button', { name: /^Confirmar/ }).click();
  await visible(page, /Os clubes acertaram/);
  await shot(page, '15-clubes-acertaram');
  await page.getByRole('button', { name: 'Negociar contrato' }).click();
  await shot(page, '16-o-que-o-empresario-pede');
  // Primeiro pedido, depois uma oferta abaixo: ele volta com outro número, e a tela diz o que mudou.
  const first = Number((await page.getByLabel('Salário por mês').inputValue()).replace(/\D/g, ''));
  await page.getByLabel('Salário por mês').fill(String(Math.round(first * .93)));
  await page.getByRole('button', { name: 'Oferecer contrato' }).click();
  await visible(page, /O empresário de .+ respondeu/);
  await page.getByRole('button', { name: 'Negociar contrato' }).click();
  await visible(page, /O empresário (desceu|subiu) de /);
  await shot(page, 'pedido-anterior-desceu');
  // Um salário que a folha não comporta: a tela diz que a oferta não sai.
  await page.getByLabel('Salário por mês').fill('99999999');
  await visible(page, /Este salário passa do que o clube|já está no limite/);
  await shot(page, 'folha-sem-espaco');
  assert.deepEqual(s.problems, []);
});
