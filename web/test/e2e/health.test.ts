import test from 'node:test';
import assert from 'node:assert/strict';
import { smallUniverse } from '../../../backend/src/app/universe/generate.ts';
import { closeMonth } from '../../../backend/src/app/world/finance.ts';
import { postTransaction } from '../../../backend/src/modules/finance/contract.ts';
import { inTx } from '../../../backend/src/platform/db.ts';
import { walkTo } from '../../../backend/test/support.ts';
import { audit, visible, world } from './stack.ts';

test('situação financeira: em dia, em atraso com data do acordo, e acordo que impede comprar', async (t) => {
  const s = await world(t, '2027-01-10', { ...smallUniverse, countries: 1, confederations: 1, clubsPerDivision: 2 }), club = s.u.clubIds[0]!;
  await s.db.query(`UPDATE clubs.club SET control = 'human' WHERE id = $1`, [club]);
  await s.db.query(`INSERT INTO permissions.club_role (user_id, club_id, role) VALUES ($1,$2,'owner')`, [s.s.users[0], club]);
  const page = await s.signedIn('coach0'), looks: string[] = [];
  const see = async (status: string) => { await page.goto(`${s.origin}/club/${club}/finance`); await visible(page, status); looks.push(...await audit(page, status)); };
  await see('Contas em dia');

  // O clube fica sem caixa e com uma folha que a receita não paga; os meses fecham pelas regras de verdade.
  const cash = BigInt(await s.one(`SELECT balance_cents::text v FROM finance.account WHERE club_id = $1 AND code = 'cash'`, [club]));
  await inTx(s.db, (tx) => postTransaction(tx, { clubId: club, worldDay: '2027-01-10', description: 'Gasto', idempotencyKey: 'gasto', entries: [{ account: 'cash', cents: -cash }, { account: 'equity', cents: cash }] }));
  await s.db.query('UPDATE contracts.contract SET wage_cents_month = wage_cents_month * 6 WHERE club_id = $1', [club]);
  await s.db.query(`UPDATE contracts.contract SET period = daterange(lower(period), '2040-01-01') WHERE universe_id = $1`, [s.u.universeId]);
  const text = () => page.locator('main').innerText();
  let month = 0, body = '';
  const until = async (status: string) => {
    for (;;) {
      const end = new Date(Date.UTC(2027, ++month, 0)).toISOString().slice(0, 10);
      assert.ok(month < 30, body);
      await walkTo(s.db, s.u.universeId, end);
      await inTx(s.db, (tx) => closeMonth(tx, s.u.universeId, end));
      await see('Situação financeira');
      if ((body = await text()).includes(status)) return;
    }
  };
  await until('Contas em atraso\n\n');
  assert.match(body, /o clube deve [\d.,]+(\s(mil|mi|bi))? em contas atrasadas, que pagam juros de \d+% ao ano/);
  assert.match(body, /Se continuar assim até .* começa um acordo de recuperação/);
  assert.match(body, /A folha está acima/);
  await until('Em acordo de recuperação');
  assert.match(body, /Até lá o clube não compra atletas/);
  assert.match(body, /Falta pagar/);
  assert.doesNotMatch(body, /\b[a-z]+_[a-z_]+\b/, 'nenhum código sem tradução');
  await page.setViewportSize({ width: 320, height: 700 });
  await see('Em acordo de recuperação');
  assert.deepEqual(looks, []);
  assert.deepEqual([s.problems, s.logged], [[], []]);
});
