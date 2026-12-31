import test from 'node:test';
import assert from 'node:assert/strict';
import { smallUniverse } from '../../../backend/src/app/universe/generate.ts';
import { payrollCeiling } from '../../../backend/src/app/world/market.ts';
import { payroll } from '../../../backend/src/modules/contracts/contract.ts';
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
  await page.goto(`${s.origin}/club/${club}/transfers`);
  await page.getByRole('button', { name: 'Sem clube' }).click();
  await panel.scrollIntoViewIfNeeded();
  await panel.locator('.card').first().waitFor();
  looks.push(...await audit(page, 'mercado 360'));
  if (process.env['WFE_SHOTS']) await panel.screenshot({ path: `${process.env['WFE_SHOTS']}/mercado-celular.png` });
  assert.deepEqual(looks, []);
  assert.deepEqual(s.problems, []);
});
