import test from 'node:test';
import assert from 'node:assert/strict';
import { smallUniverse } from '../../../backend/src/app/universe/generate.ts';
import { payrollCeiling } from '../../../backend/src/app/world/market.ts';
import { payroll } from '../../../backend/src/modules/contracts/contract.ts';
import { inTx } from '../../../backend/src/platform/db.ts';
import { createI18n } from '../../src/i18n/index.ts';
import { audit, toast, visible, world } from './stack.ts';

const CONFIG = { ...smallUniverse, clubsPerDivision: 4, squads: { men_first: 24, men_u20: 20, men_u17: 20 } };
const i18n = createI18n('pt-BR');

test('contratos: renovar pelo que o atleta pede, dispensar com multa e mudar de equipe, conferidos no banco', async (t) => {
  const s = await world(t, '2027-01-12', CONFIG), club = s.u.clubIds[0]!;
  await s.db.query(`UPDATE clubs.club SET control = 'human' WHERE id = $1`, [club]);
  for (const [i, role] of ['owner', 'finance_director'].entries()) await s.db.query('INSERT INTO permissions.club_role (user_id, club_id, role) VALUES ($1,$2,$3)', [s.s.users[i], club, role]);
  const people = (category: string, order: string) => s.db.query<{ id: string; name: string; wage: string; until: string }>(`SELECT p.id, p.full_name name, c.wage_cents_month::text wage, upper(c.period)::text until FROM academy.squad_member m JOIN clubs.team t ON t.id = m.team_id JOIN players.player p ON p.id = m.player_id
    JOIN contracts.contract c ON c.player_id = p.id WHERE t.club_id = $1 AND t.category = $2 AND p.position <> 'GK' AND m.period @> '2027-01-12'::date AND c.period @> '2027-01-13'::date ORDER BY ${order}`, [club, category]).then((r) => r.rows);
  const deal = (id: string) => s.db.query<{ wage: string; until: string }>(`SELECT wage_cents_month::text wage, upper(period)::text until FROM contracts.contract WHERE player_id = $1 AND period @> '2027-01-13'::date`, [id]).then((r) => r.rows[0]);

  const page = await s.signedIn('coach0');
  await page.goto(`${s.origin}/club/${club}/contracts`);
  const total = await s.one(`SELECT sum(wage_cents_month)::text v FROM contracts.contract WHERE club_id = $1 AND period @> '2027-01-13'::date`, [club]);
  await visible(page, i18n.money(total));
  await page.getByLabel('Equipe', { exact: true }).selectOption({ label: 'Principal masculino' });

  // Um salário de um por mês é recusado com o motivo; o que ele pede é aceito.
  const [first] = await people('men_first', 'upper(c.period), p.birth_date DESC') as [Awaited<ReturnType<typeof people>>[number]];
  await page.getByRole('button', { name: `Renovar com ${first.name}`, exact: true }).click();
  await page.getByLabel('Salário por mês').fill('1');
  await page.getByRole('button', { name: 'Enviar proposta' }).click();
  await visible(page, /Ele recusou: /);
  assert.equal((await deal(first.id))!.until, first.until, 'recusa não muda nada');
  await visible(page, 'Propostas que ele ainda ouve neste mês: 2.');
  assert.equal(await page.getByText(/Aceita menos do que ganha hoje/).count(), 0, 'depois da recusa só vale o que ela diz');
  await page.getByRole('button', { name: 'Usar o que ele pede' }).click();
  // Antes de enviar, a janela diz como a folha fica e se cabe.
  await visible(page, /Folha depois do negócio: .+ por mês \(hoje .+\)\./);
  await visible(page, /^(Dá|Não dá) para assinar\.$/);
  await visible(page, /Teto da folha \(regra do jogo, impede assinar\)|A folha segue acima do teto/);
  assert.equal(await page.getByText(/Com este salário, a folha passa/).count(), 0, 'um aviso só');
  if (process.env['WFE_SHOTS']) {
    const before = page.viewportSize()!;
    await page.setViewportSize({ width: 390, height: 844 });
    await page.locator('.payroll-after').scrollIntoViewIfNeeded();
    await page.screenshot({ path: `${process.env['WFE_SHOTS']}/folha-depois.png` });
    await page.setViewportSize(before);
  }
  await page.getByRole('button', { name: 'Enviar proposta' }).click();
  await toast(page).getByText(`${first.name} renovou até`).waitFor();
  const now = (await deal(first.id))!;
  assert.ok(now.until > first.until && now.wage !== '100', JSON.stringify(now));
  const row = page.getByRole('row', { name: new RegExp(first.name) }).first();
  await row.getByText(i18n.money(now.wage)).waitFor();
  assert.equal(await row.getByRole('button', { name: /Renovar/ }).count(), 0, 'o contrato novo só começa amanhã');

  // No Elenco, na visão de contratos, a venda se pede na linha.
  await page.goto(`${s.origin}/club/${club}/squad`);
  await page.getByLabel('Mostrar').selectOption('contracts');
  const sell = page.getByRole('button', { name: /^Pôr à venda:/ }).first();
  await sell.waitFor();
  const who = (await sell.getAttribute('aria-label'))!.slice('Pôr à venda: '.length);
  await sell.click();
  await page.getByText(/Nenhuma proposta aberta\./).waitFor();
  if (process.env['WFE_SHOTS']) {
    const before = page.viewportSize()!;
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByRole('button', { name: `Detalhes de ${who}`, exact: true }).click();
    await page.getByText(/Nenhuma proposta aberta\./).scrollIntoViewIfNeeded();
    await page.screenshot({ path: `${process.env['WFE_SHOTS']}/elenco-a-venda.png` });
    await page.setViewportSize(before);
  }
  await page.getByRole('button', { name: `Tirar da venda: ${who}`, exact: true }).click();
  await page.getByRole('button', { name: `Pôr à venda: ${who}`, exact: true }).waitFor();
  if (process.env['WFE_SHOTS']) {
    const before = page.viewportSize()!;
    await page.setViewportSize({ width: 390, height: 844 });
    await sell.scrollIntoViewIfNeeded();
    await page.screenshot({ path: `${process.env['WFE_SHOTS']}/elenco-vender.png` });
    await page.setViewportSize(before);
  }
  await page.goto(`${s.origin}/club/${club}/contracts`);

  // A multa que a tela mostra é a que sai do caixa.
  const cash = () => s.one(`SELECT balance_cents::text v FROM finance.account WHERE club_id = $1 AND code = 'cash'`, [club]);
  const gone = (await people('men_first', 'c.wage_cents_month, p.id')).find((p) => p.id !== first.id)!, before = BigInt(await cash());
  await page.getByRole('button', { name: `Dispensar ${gone.name}`, exact: true }).click();
  const text = (await page.getByText(/de multa hoje/).textContent())!;
  await page.getByRole('dialog').getByRole('button', { name: 'Dispensar', exact: true }).click();
  await toast(page).getByText(`${gone.name} foi dispensado.`).waitFor();
  assert.ok(text.includes(i18n.money(String(before - BigInt(await cash())))), text);
  assert.equal(await deal(gone.id), undefined);
  await page.getByRole('link', { name: gone.name }).first().waitFor({ state: 'detached' });

  // Da base para a principal, a partir de amanhã.
  await page.getByLabel('Equipe', { exact: true }).selectOption({ label: 'Sub-20 masculino' });
  const [young] = await people('men_u20', 'p.id') as [Awaited<ReturnType<typeof people>>[number]];
  await page.getByRole('button', { name: `Mudar de equipe: ${young.name}`, exact: true }).click();
  await page.getByLabel('Equipe de destino').selectOption({ label: 'Principal masculino' });
  await page.getByRole('dialog').getByRole('button', { name: 'Mudar de equipe', exact: true }).click();
  await toast(page).getByText(`${young.name} muda de equipe amanhã.`).waitFor();
  assert.equal(await s.one(`SELECT t.category v FROM academy.squad_member m JOIN clubs.team t ON t.id = m.team_id WHERE m.player_id = $1 AND m.period @> '2027-01-13'::date`, [young.id]), 'men_first');

  await visible(page, 'Se o ano acabasse hoje');
  // Recolhido até pedir.
  assert.equal(await page.getByLabel('Mostrar destinos').count(), 0);
  await page.getByRole('button', { name: 'Ver atleta por atleta' }).click();
  await page.getByLabel('Mostrar destinos').selectOption('all');
  await page.getByRole('row', { name: /Renovaria/ }).first().waitFor();
  const looks = await audit(page, 'contratos');
  await page.setViewportSize({ width: 320, height: 800 });
  // No celular as ações ficam recolhidas, e cada atleta abre as suas.
  await page.getByLabel('Equipe', { exact: true }).selectOption({ label: 'Principal masculino' });
  const more = page.getByRole('button', { name: `Ações de ${first.name}`, exact: true }), lend = page.getByRole('button', { name: `Mudar de equipe: ${first.name}`, exact: true });
  await more.waitFor();
  assert.equal(await lend.isVisible(), false, 'recolhidas até pedir');
  await more.click();
  assert.equal(await more.getAttribute('aria-expanded'), 'true');
  await lend.waitFor();
  assert.deepEqual([...looks, ...await audit(page, 'contratos 320')], []);

  // O diretor financeiro vê tudo e não muda nada.
  const reader = await s.signedIn('coach1');
  await reader.goto(`${s.origin}/club/${club}/contracts`);
  await visible(reader, 'Contratos do clube');
  assert.equal(await reader.getByRole('button', { name: /^(Renovar|Dispensar|Mudar de equipe)/ }).count(), 0);

  // Sem rebaixamento, nenhum aviso. A regra do teto é testada no servidor; aqui a resposta verdadeira ganha só o campo que ela manda na queda.
  assert.equal(await reader.getByText(/O rebaixamento baixou o teto/).count(), 0);
  await reader.route(/\/v1\/clubs\/\d+\/contracts$/, async (route) => {
    const res = await route.fetch(), body = await res.json() as { wagesLimitCentsMonth: string };
    await route.fulfill({ response: res, json: { ...body, wagesLimitBeforeRelegationCentsMonth: String(BigInt(body.wagesLimitCentsMonth) * 2n) } });
  });
  await reader.reload();
  await visible(reader, /O rebaixamento baixou o teto da folha nesta temporada/);
  assert.deepEqual(s.problems, []);
});

test('atletas sem clube: a lista sai da virada do ano, e quem assina passa a ser do clube amanhã', async (t) => {
  const s = await world(t, '2028-01-08', CONFIG);
  // Com a folha no teto ou o elenco cheio, ninguém assina: joga com o clube de maior folga entre os que têm vaga.
  const room = await inTx(s.db, async (tx) => {
    const wages = await payroll(tx, s.u.clubIds, '2028-02-01', '2028-02-29'), out: [string, bigint][] = [];
    const open = (await tx.query<{ id: string }>(`SELECT t.club_id id FROM clubs.team t JOIN academy.squad_member m ON m.team_id = t.id AND m.period @> '2028-01-09'::date WHERE t.category = 'men_first' GROUP BY 1 HAVING count(*) < 27`)).rows.map((r) => r.id);
    for (const id of s.u.clubIds.filter((c) => open.includes(c))) out.push([id, await payrollCeiling(tx, id) - (wages.get(id) ?? 0n)]);
    return out;
  });
  const club = room.reduce((a, b) => (b[1] > a[1] ? b : a))[0];
  await s.db.query(`UPDATE clubs.club SET control = 'human' WHERE id = $1`, [club]);
  await s.db.query(`INSERT INTO permissions.club_role (user_id, club_id, role) VALUES ($1,$2,'owner')`, [s.s.users[0], club]);
  const page = await s.signedIn('coach0');
  await page.goto(`${s.origin}/club/${club}/transfers`);
  await page.getByRole('button', { name: 'Sem clube' }).click();
  const panel = page.locator('.panel', { has: page.getByRole('heading', { name: 'Atletas sem clube' }) });
  await panel.waitFor();
  let name: string | null = null;
  const told: string[] = [];
  const dialog = page.getByRole('dialog'), asks = dialog.getByRole('button', { name: 'Usar o que ele pede' });
  for (const position of ['Goleiro', 'Zagueiro', 'Volante', 'Meio-campista', 'Atacante', 'Lateral-direito', 'Lateral-esquerdo']) {
    await panel.getByRole('group', { name: 'Posição do atleta livre' }).getByRole('button', { name: new RegExp(`, ${position}$`) }).click();
    await page.waitForFunction(() => !document.querySelector('.loading'));
    const buttons = panel.getByRole('button', { name: /^Contratar / });
    // Nem todo atleta livre cabe no elenco ou aceita o clube, conforme o ano que passou: tenta alguns de cada posição.
    for (let i = 0; i < Math.min(6, await buttons.count()); i++) {
      const who = (await buttons.nth(i).getAttribute('aria-label'))!.replace('Contratar ', '');
      await buttons.nth(i).click();
      await dialog.getByLabel('Salário por mês').fill('1');
      await dialog.getByRole('button', { name: 'Contratar', exact: true }).click();
      await dialog.locator('.notice', { hasNotText: 'Com este salário' }).first().waitFor();
      if (await asks.count()) { name = who; break; }
      told.push(`${position}: ${await dialog.locator('.notice', { hasNotText: 'Com este salário' }).first().innerText()}`);
      await dialog.getByRole('button', { name: 'Fechar' }).click();
    }
    if (name) break;
  }
  assert.ok(name, `há alguém livre disposto a assinar depois da virada: ${told.join('; ')}`);
  await asks.click();
  await dialog.getByRole('button', { name: 'Contratar', exact: true }).click();
  await toast(page).getByText(new RegExp(`^${name} assinou até .*, por [1-9][\\d.,]* por mês`)).waitFor();
  assert.equal(await s.one(`SELECT count(*)::text v FROM contracts.contract c JOIN players.player p ON p.id = c.player_id WHERE p.full_name = $1 AND c.club_id = $2 AND c.period @> '2028-01-09'::date`, [name, club]), '1');
  assert.deepEqual(s.problems, []);
});

test('atletas sem clube com a janela fechada: a tela diz por que não há como contratar', async (t) => {
  const s = await world(t, '2027-05-10', CONFIG), club = s.u.clubIds[0]!;
  await s.db.query(`UPDATE clubs.club SET control = 'human' WHERE id = $1`, [club]);
  await s.db.query(`INSERT INTO permissions.club_role (user_id, club_id, role) VALUES ($1,$2,'owner')`, [s.s.users[0], club]);
  const page = await s.signedIn('coach0');
  await page.goto(`${s.origin}/club/${club}/transfers`);
  await page.getByRole('button', { name: 'Sem clube' }).click();
  const panel = page.locator('.panel', { has: page.getByRole('heading', { name: 'Atletas sem clube' }) });
  await panel.getByText(/A janela (de transferências )?está fechada/).waitFor();
  assert.equal(await panel.getByRole('button', { name: /^Contratar / }).count(), 0);
  assert.deepEqual(s.problems, []);
});

test('contratos acabando: o início avisa quem sai sem custo na virada, titulares primeiro, com renovar a um toque', async (t) => {
  const s = await world(t, '2027-11-20', CONFIG), club = s.u.clubIds[0]!;
  await s.db.query(`UPDATE clubs.club SET control = 'human' WHERE id = $1`, [club]);
  for (const [i, role] of ['owner', 'finance_director'].entries()) await s.db.query('INSERT INTO permissions.club_role (user_id, club_id, role) VALUES ($1,$2,$3)', [s.s.users[i], club, role]);
  const page = await s.signedIn('coach0'), notice = page.locator('.notice', { hasText: 'Contratos que acabam em 31 de dez. de 2027' });
  await page.setViewportSize({ width: 390, height: 844 });
  await notice.waitFor();
  // A menos de sessenta dias o aviso muda de tom.
  assert.match((await notice.textContent())!, /último aviso/);
  // Todo nome citado tem mesmo contrato que acaba na virada e nenhum contrato seguinte.
  const ending = (await s.db.query<{ name: string }>(`SELECT p.full_name name FROM contracts.contract c JOIN players.player p ON p.id = c.player_id WHERE c.club_id = $1 GROUP BY p.id, p.full_name HAVING max(upper(c.period)) = '2028-01-01'`, [club])).rows.map((r) => r.name);
  const named = await notice.locator('.ending strong').allTextContents();
  assert.ok(named.length > 0 && named.every((n) => ending.includes(n)), named.join());
  assert.deepEqual(await audit(page, 'aviso de contratos'), []);
  if (process.env['WFE_SHOTS']) await notice.screenshot({ path: `${process.env['WFE_SHOTS']}/aviso-ultimo-ano.png` });
  await notice.getByRole('button', { name: /^Renovar com / }).first().click();
  await page.getByLabel('Salário por mês').waitFor();
  await page.keyboard.press('Escape');
  // O clube encolheu (a trava da reputação fica de fora só aqui) e outro clube procurou quem está no fim do contrato.
  await s.db.query('ALTER TABLE clubs.club DISABLE TRIGGER USER');
  await s.db.query('UPDATE clubs.club SET reputation = reputation - 8 WHERE id = $1', [club]);
  await s.db.query(`INSERT INTO transfers.approach (universe_id, player_id, from_club_id, to_club_id, control, made_on, month, attempt, wage_cents_month, contract_until, outcome, decides_on)
    SELECT c.universe_id, c.player_id, c.club_id, $2, 'ai', '2027-11-20', 202711, 1, c.wage_cents_month * 2, '2030-01-01', 'listening', '2027-12-06' FROM contracts.contract c
    WHERE c.club_id = $1 GROUP BY c.universe_id, c.player_id, c.club_id, c.wage_cents_month HAVING max(upper(c.period)) = '2028-01-01'`, [club, s.u.clubIds[1]]);
  await notice.getByRole('link', { name: /^Ver (contratos|os )/ }).click();
  await visible(page, 'Contratos do clube');
  // O painel de risco diz por que cada um pode sair.
  const urgent = page.locator('.risk .urgent');
  await urgent.waitFor();
  assert.ok(await urgent.locator('.why').count() > 0);
  assert.match((await urgent.textContent())!, /O que pesa: |Quem o quer: /);
  if (process.env['WFE_SHOTS']) await urgent.screenshot({ path: `${process.env['WFE_SHOTS']}/por-que-sai.png` });
  // Além de renovar, o dono pode prometer reforço a quem cobra um time melhor.
  await urgent.getByRole('button', { name: /^Prometer reforço: / }).first().click();
  await urgent.getByText('Você prometeu um reforço de nível titular.').waitFor();
  assert.equal(await s.one('SELECT count(*)::text v FROM squad.signing_promise'), '1');
  if (process.env['WFE_SHOTS']) await urgent.screenshot({ path: `${process.env['WFE_SHOTS']}/acoes.png` });
  // Quem não pode renovar não recebe o aviso.
  const reader = await s.signedIn('coach1');
  await reader.locator('.doors strong').first().waitFor();
  assert.equal(await reader.getByText('sai sem custo').count(), 0);
});
