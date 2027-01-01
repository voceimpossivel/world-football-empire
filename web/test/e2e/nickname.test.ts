import test from 'node:test';
import assert from 'node:assert/strict';
import { stack, visible } from './stack.ts';
import { foundUniverse } from '../../../backend/src/app/world/found.ts';
import { smallUniverse } from '../../../backend/src/app/universe/generate.ts';
import { paceFor } from '../../../backend/src/app/universe/requests.ts';
import { registerWorld } from '../../../backend/src/modules/permissions/contract.ts';
import { setPace } from '../../../backend/src/modules/world/contract.ts';
import { inTx } from '../../../backend/src/platform/db.ts';

test('quem ainda tem o apelido automático é chamado a escolher um nome ao entrar', async (t) => {
  const s = await stack(t);
  await s.db.query(`UPDATE identity.app_user SET handle = 'treinador-0a1b2c3d4e' WHERE id = $1`, [s.s.users[0]]);
  const page = await s.signedIn('coach0');
  const ask = page.getByRole('dialog', { name: 'Escolher meu nome' });
  await ask.getByRole('button', { name: 'Fechar' }).click();
  await visible(page, 'Os outros ainda não veem o seu nome.');
  await page.reload();
  await visible(page, 'Os outros ainda não veem o seu nome.');
  assert.equal(await ask.count(), 0, 'o pedido não se repete na mesma visita; o lembrete sim');
  await page.getByRole('link', { name: 'Escolher meu nome' }).click();
  await page.getByRole('heading', { level: 1 }).waitFor();
  const again = await s.signedIn('coach0');
  await again.getByRole('dialog').getByLabel('Seu nome no jogo').fill('João da Silva');
  await again.getByRole('dialog').getByRole('button', { name: 'Salvar' }).click();
  await again.getByRole('dialog').waitFor({ state: 'detached' });
  assert.equal((await s.db.query('SELECT handle FROM identity.app_user WHERE id = $1', [s.s.users[0]])).rows[0]!.handle, 'João da Silva');
  assert.equal(await again.getByText('Os outros ainda não veem o seu nome.').count(), 0);
  assert.deepEqual(s.problems, []);
});

test('no clube de uma pessoa o treinador é ela, para quem comanda e para quem visita', async (t) => {
  const s = await stack(t);
  await s.db.query(`UPDATE identity.app_user SET handle = 'Rui Lima' WHERE id = $1`, [s.s.users[1]]);
  const page = await s.signedIn('coach0');
  await page.getByRole('dialog').getByRole('button', { name: 'Fechar' }).click().catch(() => {});
  for (const [club, name] of [[s.s.clubs[0], 'coach0'], [s.s.clubs[1], 'Rui Lima']] as const) {
    await page.goto(`${s.origin}/club/${club}`);
    await visible(page, `Treinador: ${name}.`);
    assert.equal(await page.getByText(/Estilo:/).count(), 0);
  }
  assert.deepEqual(s.problems, []);
});

test('no mundo solo o pedido de nome é só um lembrete: nada cobre a primeira tela nem fala em amigos', async (t) => {
  const s = await stack(t);
  await s.db.query(`UPDATE identity.app_user SET handle = 'treinador-0a1b2c3d4e' WHERE id = $1`, [s.s.users[0]]);
  const u = (await foundUniverse(s.db, { ...smallUniverse, countries: 1, confederations: 1 }, 5, { name: 'Só meu', kind: 'custom' })).universeId;
  await inTx(s.db, async (tx) => { await registerWorld(tx, { universeId: u, mode: 'solo', hostUserId: s.s.users[0]!, maxMembers: 1 }); await setPace(tx, u, paceFor(null)); });
  const page = await s.signedIn('coach0');
  await visible(page, 'Seu treinador ainda não tem nome.');
  assert.equal(await page.getByRole('dialog').count(), 0);
  assert.equal(await page.getByText(/amigos vão ver/).count(), 0);
  assert.deepEqual(s.problems, []);
});
