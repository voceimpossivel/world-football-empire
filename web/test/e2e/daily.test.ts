import test from 'node:test';
import assert from 'node:assert/strict';
import { smallUniverse } from '../../../backend/src/app/universe/generate.ts';
import { audit, toast, visible, world } from './stack.ts';

test('dia a dia: conversa, treino próprio, papel e braçadeira conferidos no banco, prazos e o que cada cargo pode', async (t) => {
  const s = await world(t, '2027-02-04', { ...smallUniverse, clubsPerDivision: 4, squads: { men_first: 22, men_u20: 20, men_u17: 20 } }), club = s.u.clubIds[0]!;
  await s.db.query(`UPDATE clubs.club SET control = 'human' WHERE id = $1`, [club]);
  for (const [i, role] of ['owner', 'sporting_director'].entries()) await s.db.query('INSERT INTO permissions.club_role (user_id, club_id, role) VALUES ($1,$2,$3)', [s.s.users[i], club, role]);
  const page = await s.signedIn('coach0', { viewport: { width: 390, height: 844 } }), dialog = page.getByRole('dialog');
  await page.goto(`${s.origin}/club/${club}/daily`);
  await visible(page, 'conversas nesta semana');
  assert.equal(await page.locator('.man').count(), 12);
  await page.getByRole('button', { name: 'Mostrar mais' }).click();
  // Os clubes do computador emprestam entre si antes de o clube ter dono: a conta sai do banco.
  assert.equal(String(await page.locator('.man').count()), await s.one(`SELECT count(*)::text v FROM academy.squad_member m JOIN clubs.team t ON t.id = m.team_id WHERE t.club_id = $1 AND t.category = 'men_first' AND m.period @> '2027-02-04'::date`, [club]));
  const looks = await audit(page, 'dia a dia 390');

  // Quem está lesionado não tem papel a combinar.
  const card = page.locator('.man', { hasNot: page.getByText('Lesionado') }).first(), name = (await card.locator('h3').textContent())!, id = (await card.locator('h3 a').getAttribute('href'))!.split('/').at(-1)!;
  await card.getByRole('button', { name: `Cuidar: ${name}` }).click();
  looks.push(...await audit(page, 'cuidar 390'));

  await dialog.getByRole('button', { name: /^Animar/ }).click();
  await toast(page).getByText(`Conversa com ${name} feita.`).waitFor();
  const said = (await s.db.query('SELECT topic, reaction FROM squad.talk WHERE player_id = $1', [id])).rows;
  assert.equal(said.length, 1);
  assert.equal(said[0].topic, 'encourage');
  await dialog.locator(`.answer[data-reaction="${said[0].reaction}"]`).waitFor();
  await visible(page, /Ele volta a conversar em 18 de fev\. de 2027/);
  assert.equal(await dialog.getByRole('button', { name: /^Elogiar/ }).isDisabled(), true);

  await dialog.getByLabel('Carga').selectOption({ label: 'Descanso' });
  await dialog.getByRole('button', { name: 'Salvar treino' }).click();
  await toast(page).getByText('Treino salvo.').waitFor();
  assert.equal(await dialog.getByRole('button', { name: 'Salvar treino' }).count(), 0);
  assert.equal(await dialog.getByLabel('Carga').inputValue(), 'rest');

  await dialog.getByLabel('Papel combinado com ele').selectOption({ label: 'Rodízio' });
  await dialog.getByRole('button', { name: 'Combinar papel' }).click();
  await toast(page).getByText(`Papel combinado com ${name}.`).waitFor();
  assert.equal(await s.one('SELECT role v FROM squad.role_promise WHERE player_id = $1', [id]), 'rotation');

  await dialog.getByRole('button', { name: 'Dar a braçadeira' }).click();
  await visible(page, `${name} é o capitão.`);
  assert.equal(await s.one('SELECT player_id::text v FROM squad.captain WHERE team_id = (SELECT id FROM clubs.team WHERE club_id = $1 AND category = \'men_first\')', [club]), id);
  await dialog.getByRole('button', { name: 'Fechar' }).click();
  await card.waitFor();
  await visible(page, 'Treino próprio amanhã: descanso.');

  // A página dele junta o mesmo dia a dia, o contrato e as decisões.
  await page.goto(`${s.origin}/player/${id}`);
  const desk = page.locator('.panel', { has: page.getByRole('heading', { name: 'Gestão', exact: true }) });
  await desk.getByText('Rodízio').waitFor();
  for (const x of ['Renovar', 'Emprestar', 'Dispensar']) await desk.getByRole('button', { name: x, exact: true }).waitFor();
  looks.push(...await audit(page, 'gestão 390'));
  await desk.getByRole('button', { name: 'Conversa, treino e papel' }).click();
  await dialog.getByLabel('Carga').selectOption({ label: 'Leve' });
  await dialog.getByRole('button', { name: 'Salvar treino' }).click();
  await toast(page).getByText('Treino salvo.').last().waitFor();
  assert.equal(await dialog.getByLabel('Carga').inputValue(), 'light');

  // Quem só vê o elenco lê tudo e não muda nada.
  const reader = await s.signedIn('coach1', { viewport: { width: 320, height: 700 } });
  await reader.goto(`${s.origin}/club/${club}/daily`);
  await reader.getByRole('button', { name: 'Mostrar mais' }).click();
  await reader.getByRole('button', { name: `Cuidar: ${name}` }).click();
  const seen = reader.getByRole('dialog');
  await seen.getByText('Papel no elenco').waitFor();
  assert.equal(await seen.getByRole('button', { name: /^(Animar|Salvar|Combinar|Dar a)/ }).count(), 0);
  assert.equal(await seen.getByLabel('Carga').isDisabled(), true);
  assert.deepEqual([...looks, ...await audit(reader, 'cuidar 320')], []);
  assert.deepEqual(s.problems, []);
});
