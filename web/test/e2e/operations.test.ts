import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { completeMatch, kickOff, submitCommand } from '../../../backend/src/modules/matches/contract.ts';
import { audit, stack, visible } from './stack.ts';

test('operação: só operador entra; alerta, investigação e registro vêm do banco', async (t) => {
  assert.ok(process.env['WFE_MATCH_RUNNER'], 'compile o motor: scripts/check.sh interface');
  const s = await stack(t), match = s.s.match;
  const page = await s.signedIn('coach0');
  await page.goto(`${s.origin}/operations`);
  await visible(page, 'Você não tem permissão para ver ou fazer isto.');

  assert.equal(await page.getByRole('link', { name: 'Operação' }).count(), 0);
  await s.db.query(`INSERT INTO permissions.operator (user_id, note) VALUES ($1, 'teste')`, [s.s.users[0]]);
  const order = (side: 0 | 1, type: number, a: number, b: number, tick: number) => submitCommand(s.db, { matchId: match, userId: s.s.users[side]!, side, clientKey: randomUUID(), type, a, b }, tick);
  await order(0, 1, 70, 0, 100);
  await order(1, 4, 0, 99, 3100); // reserva que não existe
  await kickOff(s.db, match);
  for (let i = 0; i < 3; i++) await s.db.query(`INSERT INTO matches.failure (match_id, server, phase, tick, message) VALUES ($1, 'servidor-a', 'play', 50, 'motor parou')`, [match]);
  await page.goto(s.origin);
  await page.getByRole('link', { name: 'Operação' }).click();
  const alert = page.getByRole('row', { name: /Partida falhando/ });
  await alert.getByText('Crítico').waitFor();
  await alert.getByText('3 (limite 3)').waitFor();
  await visible(page, 'Ainda não conferida.');
  await s.db.query(`INSERT INTO platform.integrity_run (server, started_at, checks) VALUES ('servidor-a', now(), $1)`, [JSON.stringify([{ name: 'replay_mismatch', checked: 20, problems: [{ id: '7', detail: 'placar gravado' }] }])]);
  await page.reload();
  await visible(page, 'Partida que não se refaz igual: 1 (o primeiro: 7: placar gravado)');
  await page.getByRole('row', { name: /Integridade falhou na conferência/ }).getByText('Crítico').waitFor();
  const looks = await audit(page, 'operação');

  // Quem treina um dos lados não vê a prancheta do rival com a bola rolando.
  await alert.getByRole('link', { name: `Partida ${match}` }).click();
  await visible(page, 'Você não tem permissão para ver ou fazer isto.');
  await s.db.query('DELETE FROM matches.live');
  await completeMatch(s.db, match);
  await page.getByRole('button', { name: 'Tentar de novo' }).click();
  await page.getByRole('row', { name: /Mandante Altura da defesa \(70\)/ }).getByText('Ordem cumprida').waitFor();
  await page.getByRole('row', { name: /^2’ Visitante Substituição \(0 → 99\)/ }).getByText('quem entraria não está disponível').waitFor();
  looks.push(...await audit(page, 'investigação'));

  await page.goto(`${s.origin}/operations/audit`);
  await page.getByRole('row', { name: /Investigou uma partida/ }).getByText(`match:${match}`).waitFor();
  await page.getByRole('row', { name: /Concedeu o papel de operador/ }).getByText('sistema').waitFor();
  await s.db.query(`INSERT INTO platform.audit (action, target) SELECT 'identity.login', 'conta:' || n FROM generate_series(1, 120) n`);
  await page.getByRole('button', { name: 'Atualizar' }).click();
  await page.getByText('conta:120', { exact: true }).waitFor();
  assert.equal(await page.getByText('conta:20', { exact: true }).count(), 0);
  await page.getByRole('button', { name: 'Mostrar ações mais antigas' }).click();
  await page.getByText('conta:20', { exact: true }).waitFor();
  await page.getByRole('row', { name: /Investigou uma partida/ }).first().waitFor();
  assert.equal(await page.getByRole('button', { name: 'Mostrar ações mais antigas' }).count(), 0, 'chegou ao fim');
  await page.setViewportSize({ width: 320, height: 700 });
  looks.push(...await audit(page, 'registro a 320 px'));
  assert.deepEqual(looks, []);
  assert.deepEqual([s.problems, s.logged], [[], []]);
});

test('operação: cria um mundo escolhendo as ligas, sem linha de comando', async (t) => {
  const s = await stack(t);
  await s.db.query(`INSERT INTO permissions.operator (user_id, note) VALUES ($1, 'teste')`, [s.s.users[0]]);
  const page = await s.signedIn('coach0');
  await page.goto(`${s.origin}/operations`);
  await page.getByRole('link', { name: 'Criar mundo' }).click();
  await visible(page, '1.959 clubes · 0 ligas extras');
  const create = page.getByRole('button', { name: 'Criar mundo', exact: true });
  assert.equal(await create.isDisabled(), true, 'sem nome não cria');
  await page.getByLabel('Nome do mundo').fill('Mundo da Croácia');
  await page.getByText('Europa', { exact: true }).click();
  await page.getByRole('button', { name: 'Marcar todos: Europa' }).click();
  await visible(page, /[12]\.\d{3} clubes · \d+ ligas extras/);
  await page.getByRole('button', { name: 'Desmarcar todos: Europa' }).click();
  await page.getByLabel('Buscar país').fill('croa');
  await page.getByLabel('Croácia', { exact: true }).check();
  await visible(page, '1.975 clubes · 1 ligas extras');
  const looks = await audit(page, 'criar mundo');
  if (process.env['SHOT']) await page.screenshot({ path: `${process.env['SHOT']}-criar.png`, fullPage: true });
  await create.click();
  await visible(page, /Mundo da Croácia: em criação/);
  await page.getByText(/Mundo da Croácia: criado/).waitFor({ timeout: 90_000 });
  await page.setViewportSize({ width: 320, height: 700 });
  looks.push(...await audit(page, 'criar mundo a 320 px'));
  if (process.env['SHOT']) await page.screenshot({ path: `${process.env['SHOT']}-criar-320.png`, fullPage: true });
  await page.getByRole('link', { name: 'Ver os mundos' }).click();
  await page.getByLabel('Universo').selectOption({ label: 'Mundo da Croácia' });
  await page.locator('main p').filter({ hasText: 'Mundo da Croácia' }).first().waitFor();
  assert.deepEqual(looks, []);
  assert.deepEqual([s.problems, s.logged], [[], []]);
});
