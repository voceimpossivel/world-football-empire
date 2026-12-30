import test from 'node:test';
import assert from 'node:assert/strict';
import { stack, visible } from './stack.ts';

test('presença: o colega aparece como está de verdade', async (t) => {
  const s = await stack(t);
  await s.db.query('DELETE FROM permissions.club_role WHERE user_id = $1', [s.s.users[1]]);
  await s.db.query(`INSERT INTO permissions.club_role VALUES ($1,$2,'finance_director')`, [s.s.users[1], s.s.clubs[0]]);
  const a = await s.signedIn('coach0');
  await a.locator('main').getByRole('link', { name: /Atlético Farol/ }).click();
  const other = a.getByRole('row', { name: /coach1/ });
  await other.getByText('Desconectado').waitFor();
  await a.getByRole('row', { name: /coach0 \(você\)/ }).getByText('Disponível').waitFor();
  const b = await s.signedIn('coach1');
  // O primeiro aviso demora na rede: a escolha feita logo depois não pode ser apagada por ele.
  let late = true;
  await b.route('**/v1/me/presence', async (r) => { if (late) { late = false; await new Promise((go) => setTimeout(go, 1500)); } await r.continue(); });
  await b.reload();
  // A página do colega só pergunta de novo daqui a 20 s: a recarga espera o servidor ter gravado.
  await b.getByLabel('Sua presença').selectOption({ label: 'Ocupado' });
  for (let i = 0; i < 100 && !(await s.db.query(`SELECT 1 FROM multiplayer.presence WHERE user_id = $1 AND status = 'busy'`, [s.s.users[1]])).rowCount; i++) await b.waitForTimeout(100);
  await b.waitForTimeout(2000);
  await a.clock.install();
  await a.reload();
  await other.getByText('Ocupado').waitFor();
  await s.db.query(`UPDATE multiplayer.presence SET seen_at = now() - interval '2 minutes' WHERE user_id = $1`, [s.s.users[1]]);
  await b.close();
  await a.clock.runFor(21_000);
  await other.getByText('Desconectado').waitFor();
  await a.goto(`${s.origin}/club/999`);
  await visible(a, 'Clube não encontrado.');
  await a.goto(`${s.origin}/club/${s.s.clubs[1]}/squad`);
  await visible(a, 'Você não tem cargo neste clube.');
  assert.deepEqual(s.problems, []);
});

test('servidor fora do ar: avisa, mantém o dado com horário e volta sozinho', async (t) => {
  const s = await stack(t);
  const page = await s.open();
  await page.clock.install();
  await page.reload();
  await s.enter(page, 'coach0');
  await page.locator('main').getByRole('link', { name: /Atlético Farol/ }).click();
  await page.getByRole('row', { name: /coach0/ }).waitFor();
  s.setDown(true);
  await page.clock.runFor(21_000);
  await visible(page, /Sem conexão com o servidor/);
  await visible(page, /A última atualização falhou/);
  assert.ok(await page.getByRole('row', { name: /coach0/ }).isVisible());
  s.setDown(false);
  await page.clock.runFor(21_000);
  await page.getByText(/Sem conexão com o servidor/).waitFor({ state: 'detached' });
  await page.getByText(/A última atualização falhou/).waitFor({ state: 'detached' });
  s.setDown(true);
  await page.reload();
  await visible(page, /Não foi possível falar com o servidor/);
  s.setDown(false);
  await page.getByRole('button', { name: 'Tentar de novo' }).click();
  await page.getByRole('row', { name: /coach0/ }).waitFor();
  assert.deepEqual(s.problems, []);
});
