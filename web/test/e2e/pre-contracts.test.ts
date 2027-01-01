import test from 'node:test';
import assert from 'node:assert/strict';
import { smallUniverse } from '../../../backend/src/app/universe/generate.ts';
import { advanceDay } from '../../../backend/src/app/world/clock.ts';
import { payrollCeiling } from '../../../backend/src/app/world/market.ts';
import { payroll, signContract } from '../../../backend/src/modules/contracts/contract.ts';
import { recordPreContract } from '../../../backend/src/modules/transfers/contract.ts';
import { inTx } from '../../../backend/src/platform/db.ts';
import { audit, toast, visible, world } from './stack.ts';

const CONFIG = { ...smallUniverse, clubsPerDivision: 4, squads: { men_first: 24, men_u20: 20, men_u17: 20 } };

test('pré-contrato: a proposta aceita espera a decisão, aparece nas duas telas e o dono vê quem procura o seu atleta', async (t) => {
  const s = await world(t, '2027-08-10', CONFIG);
  // O clube com mais folga na folha, para haver quem caiba.
  const room = await inTx(s.db, async (tx) => {
    const wages = await payroll(tx, s.u.clubIds, '2027-08-10', '2027-08-31'), out: [string, bigint][] = [];
    for (const id of s.u.clubIds) out.push([id, await payrollCeiling(tx, id) - (wages.get(id) ?? 0n)]);
    return out;
  });
  const club = room.reduce((a, b) => (b[1] > a[1] ? b : a))[0];
  await s.db.query(`UPDATE clubs.club SET control = 'human' WHERE id = $1`, [club]);
  await s.db.query(`INSERT INTO permissions.club_role (user_id, club_id, role) VALUES ($1,$2,'owner')`, [s.s.users[0], club]);
  const page = await s.signedIn('coach0');
  await page.goto(`${s.origin}/club/${club}/transfers`);
  await page.getByRole('button', { name: 'Sem clube' }).click();
  const panel = page.locator('.panel', { has: page.getByRole('heading', { name: 'Em fim de contrato' }) }), dialog = page.getByRole('dialog');
  await panel.getByText(/Dá para procurar até/).waitFor();
  let name: string | null = null;
  const told: string[] = [];
  for (const o of await panel.getByLabel('Posição em fim de contrato').locator('option').all()) {
    await panel.getByLabel('Posição em fim de contrato').selectOption((await o.getAttribute('value'))!);
    await page.waitForFunction(() => !document.querySelector('.loading'));
    const buttons = panel.getByRole('button', { name: /^Fazer proposta a / });
    for (let i = 0; i < Math.min(4, await buttons.count()) && !name; i++) {
      const who = (await buttons.nth(i).getAttribute('aria-label'))!.replace('Fazer proposta a ', '');
      await buttons.nth(i).click();
      await dialog.getByRole('button', { name: 'Enviar proposta' }).click();
      const done = toast(page).getByText(`${who} gostou da proposta e decide em`);
      await done.or(dialog.locator('.notice')).first().waitFor();
      if (await done.count()) { name = who; break; }
      told.push(`${who}: ${await dialog.locator('.notice').first().innerText()}`);
      await dialog.getByRole('button', { name: 'Fechar' }).click();
    }
    if (name) break;
  }
  assert.ok(name, `alguém ouve a proposta: ${told.join('; ')}`);
  assert.equal(await s.one(`SELECT count(*)::text v FROM transfers.approach a JOIN players.player p ON p.id = a.player_id WHERE a.to_club_id = $1 AND p.full_name = $2 AND a.outcome = 'listening' AND a.control = 'human'`, [club, name]), '1');
  const looks = await audit(page, 'mercado');
  // Um rival procura um dos nossos: a tela de contratos avisa com nome e prazo.
  await s.db.query(`INSERT INTO transfers.approach (universe_id, player_id, from_club_id, to_club_id, control, made_on, month, attempt, wage_cents_month, contract_until, outcome, decides_on)
    SELECT c.universe_id, c.player_id, c.club_id, $2, 'ai', '2027-08-10', 202708, 1, c.wage_cents_month * 2, '2030-01-01', 'listening', '2027-08-30' FROM contracts.contract c JOIN players.player p ON p.id = c.player_id
    WHERE c.club_id = $1 AND upper(c.period) = '2028-01-01' AND p.birth_date < '2005-01-01' ORDER BY c.wage_cents_month DESC LIMIT 1`, [club, s.u.clubIds.find((c) => c !== club)]);
  await page.goto(`${s.origin}/club/${club}/contracts`);
  await visible(page, /fez proposta; ele decide em 30 de ago\. de 2027/);
  await page.locator('.panel', { has: page.getByRole('heading', { name: 'Pré-contratos' }) }).getByRole('link', { name }).waitFor();
  if (process.env['WFE_SHOTS']) await page.screenshot({ path: `${process.env['WFE_SHOTS']}/contratos.png`, fullPage: true });
  looks.push(...await audit(page, 'contratos'));
  await page.setViewportSize({ width: 360, height: 780 });
  looks.push(...await audit(page, 'contratos 360'));
  if (process.env['WFE_SHOTS']) await page.screenshot({ path: `${process.env['WFE_SHOTS']}/contratos-celular.png` });
  // O mesmo caso chega como aviso na tela do clube, e a renovação abre ali, em um toque.
  await page.goto(`${s.origin}/club/${club}`);
  const renew = page.getByRole('button', { name: /^Renovar com / }).first();
  await renew.waitFor();
  await renew.evaluate((e) => { e.scrollIntoView({ block: 'center' }); });
  if (process.env['WFE_SHOTS']) await page.screenshot({ path: `${process.env['WFE_SHOTS']}/aviso-proposta.png` });
  looks.push(...await audit(page, 'aviso de proposta 360'));
  await renew.click();
  await dialog.getByRole('heading', { name: /^Renovar / }).waitFor();
  if (process.env['WFE_SHOTS']) await page.screenshot({ path: `${process.env['WFE_SHOTS']}/renovar-do-aviso.png` });
  await dialog.getByRole('button', { name: 'Fechar' }).click();
  // Assinado com o rival: o aviso troca de "renove" para o fato consumado.
  await s.db.query(`INSERT INTO transfers.approach (universe_id, player_id, from_club_id, to_club_id, control, made_on, month, attempt, wage_cents_month, contract_until, outcome, decides_on)
    SELECT c.universe_id, c.player_id, c.club_id, $2, 'ai', '2027-08-10', 202708, 1, c.wage_cents_month * 2, '2030-01-01', 'listening', '2027-08-11' FROM contracts.contract c JOIN players.player p ON p.id = c.player_id
    WHERE c.club_id = $1 AND upper(c.period) = '2028-01-01' AND p.birth_date < '2005-01-01' ORDER BY c.wage_cents_month LIMIT 1`, [club, s.u.clubIds.find((c) => c !== club)]);
  await advanceDay(s.db, s.u.universeId);
  // Se o sorteio do dia o fez recusar, o acordo é gravado aqui: o que se testa é o aviso.
  await inTx(s.db, async (tx) => {
    const open = (await tx.query(`SELECT a.* FROM transfers.approach a WHERE a.from_club_id = $1 AND a.decides_on = '2027-08-11' AND NOT EXISTS (SELECT 1 FROM transfers.pre_contract x WHERE x.approach_id = a.id)`, [club])).rows[0];
    if (!open) return;
    await signContract(tx, { universeId: open.universe_id, clubId: open.to_club_id, playerId: open.player_id, on: '2028-01-01', until: '2030-01-01', wageCentsMonth: open.wage_cents_month });
    await recordPreContract(tx, { id: open.id, universeId: open.universe_id, playerId: open.player_id, fromClubId: open.from_club_id, toClubId: open.to_club_id, contractUntil: '2030-01-01', wageCentsMonth: open.wage_cents_month } as never, '2027-08-11', '2028-01-01');
  });
  await page.reload();
  const gone = page.getByText(/assinou com .+ para o ano que vem\./);
  await gone.waitFor();
  await gone.evaluate((e) => { e.scrollIntoView({ block: 'center' }); });
  if (process.env['WFE_SHOTS']) await page.screenshot({ path: `${process.env['WFE_SHOTS']}/ja-assinou.png` });
  looks.push(...await audit(page, 'aviso de saída 360'));
  await page.goto(`${s.origin}/club/${club}/transfers`);
  await page.getByRole('button', { name: 'Sem clube' }).click();
  await panel.scrollIntoViewIfNeeded();
  await panel.locator('.card').first().waitFor();
  looks.push(...await audit(page, 'mercado 360'));
  if (process.env['WFE_SHOTS']) await panel.screenshot({ path: `${process.env['WFE_SHOTS']}/mercado-celular.png` });
  // Da busca do mercado, a um toque: quem está em fim de contrato tem o botão no próprio resultado.
  await page.goto(`${s.origin}/club/${club}/transfers`);
  await page.getByRole('button', { name: 'Buscar', exact: true }).click();
  const others = (await s.db.query<{ name: string }>(`SELECT p.full_name name FROM contracts.contract c JOIN players.player p ON p.id = c.player_id
    WHERE c.club_id <> $1 AND upper(c.period) = '2028-01-01' AND p.birth_date < '2003-01-01' AND NOT EXISTS (SELECT 1 FROM transfers.approach a WHERE a.player_id = p.id)
      AND NOT EXISTS (SELECT 1 FROM transfers.pre_contract x WHERE x.player_id = p.id) ORDER BY c.wage_cents_month LIMIT 20`, [club])).rows;
  const sign = page.locator('.market .card .btn.primary').filter({ hasText: 'Assinar para janeiro' });
  let found = '';
  for (const o of others) {
    await page.getByLabel('Ou procure pelo nome').fill(o.name);
    await page.locator('.market .card', { hasText: o.name }).first().waitFor();
    await page.waitForFunction(() => !document.querySelector('.loading'));
    if (await sign.count()) { found = o.name; break; }
  }
  assert.ok(found, 'a busca oferece o pré-contrato');
  const card = page.locator('.market .card', { hasText: found }).first();
  // O botão cobre o cartão fechado inteiro, e em cartão baixo o meio dele é o "Assinar": toca no canto.
  await card.getByRole('button', { name: `Ver a ficha de ${found}` }).click({ position: { x: 8, y: 8 } });
  await card.evaluate((e) => { e.scrollIntoView({ block: 'center' }); });
  if (process.env['WFE_SHOTS']) await page.screenshot({ path: `${process.env['WFE_SHOTS']}/busca-fim-de-contrato.png` });
  looks.push(...await audit(page, 'busca 360'));
  await card.locator('.btn.primary', { hasText: 'Assinar para janeiro' }).click();
  await dialog.getByRole('button', { name: 'Enviar proposta' }).click();
  await toast(page).getByText(/decide em/).or(dialog.locator('.notice')).first().waitFor();
  await page.goto(`${s.origin}/club/${club}`);
  const answer = page.getByText(/responde ao seu pré-contrato até/).first();
  await answer.waitFor();
  await answer.evaluate((e) => { e.scrollIntoView({ block: 'center' }); });
  if (process.env['WFE_SHOTS']) await page.screenshot({ path: `${process.env['WFE_SHOTS']}/inicio-avisos.png` });
  looks.push(...await audit(page, 'início com avisos 360'));
  assert.deepEqual(looks, []);
  assert.deepEqual(s.problems, []);
});

test('pré-contrato recusado diz o motivo', async (t) => {
  const s = await world(t, '2027-08-10', CONFIG);
  const club = s.u.clubIds[0]!;
  await s.db.query(`UPDATE clubs.club SET control = 'human' WHERE id = $1`, [club]);
  await s.db.query(`INSERT INTO permissions.club_role (user_id, club_id, role) VALUES ($1,$2,'owner')`, [s.s.users[0], club]);
  // O atleta ouve e, no prazo, o clube dele já não vai perdê-lo: a proposta da pessoa paga pouco e ele fica.
  await s.db.query(`INSERT INTO transfers.approach (universe_id, player_id, from_club_id, to_club_id, control, made_on, month, attempt, wage_cents_month, contract_until, outcome, decides_on)
    SELECT c.universe_id, c.player_id, c.club_id, $1, 'human', '2027-08-10', 202708, 1, 1000, '2030-01-01', 'listening', '2027-08-16' FROM contracts.contract c JOIN players.player p ON p.id = c.player_id
    WHERE c.club_id <> $1 AND upper(c.period) = '2028-01-01' AND p.birth_date < '2005-01-01' ORDER BY c.wage_cents_month DESC, p.id LIMIT 1`, [club]);
  for (let i = 0; i < 8; i++) await advanceDay(s.db, s.u.universeId);
  const page = await s.signedIn('coach0');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${s.origin}/club/${club}`);
  await visible(page, /não aceitou o seu pré-contrato\. (Assinou|Renovou|Não havia|Preferiu)/);
  if (process.env['WFE_SHOTS']) await page.getByText(/não aceitou o seu pré-contrato/).first().screenshot({ path: `${process.env['WFE_SHOTS']}/recusa-com-motivo.png` });
});
