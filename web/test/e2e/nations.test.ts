import test from 'node:test';
import assert from 'node:assert/strict';
import { smallUniverse } from '../../../backend/src/app/universe/generate.ts';
import { advanceDay } from '../../../backend/src/app/world/clock.ts';
import { createNationalTeams } from '../../../backend/src/app/world/nationals.ts';
import { inTx } from '../../../backend/src/platform/db.ts';
import { visible, world } from './stack.ts';

test('seleções: a lista, os convocados e os amistosos, e o clube avisado de quem vai perder', async (t) => {
  const config = { ...smallUniverse, countries: 4, confederations: 1 };
  const s = await world(t, config.startDay, config);
  const page = await s.signedIn('coach0');
  // Um mundo sem seleções diz isso, em vez de mostrar uma lista em branco.
  await page.goto(`${s.origin}/nations`);
  await page.getByLabel('Universo').selectOption({ label: 'Mundo de teste' });
  await visible(page, 'Este mundo não tem seleções');

  await inTx(s.db, (tx) => createNationalTeams(tx, s.u.universeId));
  const run = async (until: string) => { for (let day = ''; day < until; day = (await advanceDay(s.db, s.u.universeId)).day); };
  await run('2027-03-16');
  const { rows: [called] } = await s.db.query<{ player: string; name: string; club: string; team: string; country: string }>(
    `SELECT p.id player, p.full_name name, x.club_id club, c.team_id team, k.name country FROM academy.call_up c JOIN players.player p ON p.id = c.player_id JOIN contracts.contract x ON x.player_id = p.id AND x.period @> DATE '2027-03-16'
     JOIN clubs.team t ON t.id = c.team_id JOIN world.country k ON k.id = t.country_id ORDER BY c.player_id LIMIT 1`);
  assert.ok(called);
  await page.reload();
  await page.getByLabel('Universo').selectOption({ label: 'Mundo de teste' });
  const nations = page.locator('.nations a');
  await nations.nth(3).waitFor();
  assert.equal(await nations.count(), 4);
  const search = page.getByLabel('Procurar país');
  await search.fill('xyz');
  await visible(page, 'Nenhum país com esse nome.');
  await search.fill(called.country.toUpperCase());
  assert.deepEqual(await nations.locator('span:last-child').allTextContents(), [called.country]);
  await nations.filter({ hasText: called.country }).click();
  await page.getByRole('heading', { level: 1, name: called.country }).waitFor();
  assert.equal(await page.locator('.called li').count(), 26);
  // Com os de março já chamados, a próxima data é a seguinte.
  const next = await page.locator('.bio dd').allTextContents();
  assert.equal(next.length, 2);
  assert.doesNotMatch(next.join(), /mar\. de 2027/);
  await visible(page, 'de 22 de mar. de 2027 a 30 de mar. de 2027');
  assert.equal(await page.getByText('A jogar').count(), 2);

  // O dono do clube vê quem perde, no elenco e na escalação.
  const coach = await s.one(`SELECT user_id v FROM identity.external_identity WHERE subject = 'coach0'`);
  await s.db.query(`UPDATE clubs.club SET control = 'human' WHERE id = $1`, [called.club]);
  await s.db.query(`INSERT INTO permissions.club_role (user_id, club_id, role) VALUES ($1, $2, 'owner')`, [coach, called.club]);
  // O país do clube vem antes da lista.
  await page.goto(`${s.origin}/nations`);
  await page.getByLabel('Universo').selectOption({ label: 'Mundo de teste' });
  const home = await s.one(`SELECT k.name v FROM clubs.club c JOIN world.country k ON k.id = c.country_id WHERE c.id = $1`, [called.club]);
  await page.locator('.panel', { hasText: 'A sua seleção' }).getByRole('link', { name: home }).waitFor();
  await page.goto(`${s.origin}/club/${called.club}/squad`);
  const away = page.locator('.away');
  await away.getByRole('link', { name: called.name }).waitFor();
  await page.goto(`${s.origin}/club/${called.club}/lineup`);
  await away.getByRole('link', { name: called.name }).waitFor();
  assert.equal(await page.locator('option', { hasText: 'na seleção' }).count(), 0, 'antes da data, ainda pode jogar');

  await run('2027-03-24');
  await page.reload();
  await away.getByRole('link', { name: called.name }).waitFor();
  assert.ok(await page.locator('option', { hasText: 'na seleção' }).count() > 0);
  assert.equal(await page.getByRole('button', { name: 'Limpar o campo' }).count(), 0, 'com o elenco curto pela convocação, a comissão não tem onze: o campo abre vazio');
  await page.getByRole('button', { name: 'Preencher titulares e reservas' }).click();
  const seated = await page.locator('.field-map select, .bench select').evaluateAll((l) => l.map((x) => (x as HTMLSelectElement).value));
  assert.ok(seated.some(Boolean) && !seated.includes(called.player), 'completar não chama quem está fora');

  await run('2027-04-01');
  await page.goto(`${s.origin}/nation/${called.team}`);
  await page.locator('.day-games strong').nth(1).waitFor();
  assert.equal(await page.getByText('A jogar').count(), 0);
});
