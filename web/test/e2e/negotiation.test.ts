import test from 'node:test';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import type { Page } from 'playwright-core';
import { smallUniverse } from '../../../backend/src/app/universe/generate.ts';
import { openMarket, study } from '../../../backend/src/app/world/market.ts';
import { answerOffer, askingPrice } from '../../../backend/src/app/world/market-rules.ts';
import { currentWindow } from '../../../backend/src/modules/transfers/contract.ts';
import { lockUniverse } from '../../../backend/src/modules/world/contract.ts';
import { inTx } from '../../../backend/src/platform/db.ts';
import { audit, visible, world } from './stack.ts';

const CONFIG = { ...smallUniverse, clubsPerDivision: 4, squads: { men_first: 24, men_u20: 20, men_u17: 20 } };
const shots = process.env['WFE_SHOTS'];
const shot = async (page: Page, name: string) => { if (!shots) return; mkdirSync(shots, { recursive: true }); await page.screenshot({ path: join(shots, `${name}.png`) }); };

test('negociação com o clube do computador no celular: responde na hora, última palavra e porta fechada', async (t) => {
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
      if (answerOffer(seller, p, fee).kind === 'counter') return { id: p.id, fee, wage: p.wage * 3 };
    }
    throw new Error('ninguém contrapropõe');
  });
  await s.db.query(`UPDATE finance.account SET balance_cents = balance_cents WHERE club_id = $1`, [mine]);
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
  await visible(page, /pede /);
  await shot(page, '1-resposta-na-hora');
  const looks = await audit(page, 'resposta do clube');
  await page.getByRole('button', { name: 'Entendi' }).click();

  await page.goto(`${s.origin}/club/${mine}/transfers`);
  await page.getByRole('button', { name: /^Propostas/ }).click();
  const again = async () => {
    await page.getByRole('button', { name: /^Contrapropor por/ }).click();
    await page.getByLabel('Valor pago ao clube').fill(String(target.fee / 100));
    await page.getByRole('button', { name: 'Contrapropor', exact: true }).click();
  };
  await again();
  await visible(page, 'Última palavra do clube: insistir abaixo disso encerra a conversa.');
  await page.locator('.offers > li').first().scrollIntoViewIfNeeded();
  await shot(page, '2-ultima-palavra');
  looks.push(...await audit(page, 'última palavra'));

  // Uma oferta que ofende: aviso antes, recusa na hora e porta fechada.
  const insulted = await s.one(`SELECT p.id v FROM academy.squad_member m JOIN clubs.team t ON t.id = m.team_id JOIN players.player p ON p.id = m.player_id WHERE t.club_id = $1 AND t.category = 'men_first' AND p.position <> 'GK' AND p.birth_date < '2005-01-01' ORDER BY p.id LIMIT 1`, [rude]);
  await fill(insulted, 100_000, target.wage);
  await visible(page, /Muito abaixo do valor de referência/);
  await shot(page, '3-aviso-antes-de-enviar');
  await page.getByRole('button', { name: 'Enviar proposta' }).click();
  await visible(page, /oferta muito abaixo do valor/);
  await shot(page, '4-porta-fechada');
  await page.getByRole('button', { name: 'Entendi' }).click();
  await page.getByRole('button', { name: 'Fazer proposta' }).click();
  await visible(page, /não ouve propostas suas até/);
  await shot(page, '5-clube-nao-ouve');
  if (looks.length) throw new Error(looks.join('\n'));
});
