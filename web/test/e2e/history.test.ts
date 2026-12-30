import test from 'node:test';
import assert from 'node:assert/strict';
import { audit, visible, world } from './stack.ts';

test('história e ídolos: todos leem; o dono chama e encerra; falecido nunca é candidato; salário que mudou é avisado', async (t) => {
  const s = await world(t, '2027-01-10', 'real'), looks: string[] = [];
  const { rows: [club] } = await s.db.query<{ id: string; dead: string; alive: string; living: number }>(
    `SELECT c.id, min(i.name) FILTER (WHERE i.deceased) dead, min(i.name) FILTER (WHERE NOT i.deceased) alive, count(*) FILTER (WHERE NOT i.deceased)::int living
     FROM clubs.club c JOIN staff.idol i ON i.club_id = c.id GROUP BY c.id HAVING bool_or(i.deceased) AND count(*) FILTER (WHERE NOT i.deceased) > 2 ORDER BY c.reputation DESC, c.id LIMIT 1`);
  const { id, dead, alive, living } = club!, url = `${s.origin}/club/${id}/history`, page = await s.signedIn('coach0'), main = page.locator('main');

  // De fora: a história e os ídolos, sem os cargos.
  await page.goto(url);
  await visible(page, 'Fundação');
  assert.equal(await page.locator('.idols > li').count(), Number(await s.one('SELECT count(*)::text v FROM staff.idol WHERE club_id = $1', [id])));
  assert.match(await page.locator('.idols > li', { hasText: dead }).first().innerText(), /Já faleceu/);
  assert.match(await page.getByRole('link', { name: 'Fonte: Wikipédia' }).getAttribute('href') ?? '', /^https:\/\/pt\.wikipedia\.org\//);
  assert.equal(await page.getByRole('heading', { name: 'Ídolos em cargos do clube' }).count(), 0);
  looks.push(...await audit(page, 'de fora'));

  // Clube sem história nem ídolos: um aviso só, e as temporadas no jogo no lugar do vazio.
  const bare = await s.one('SELECT c.id::text v FROM clubs.club c WHERE NOT EXISTS (SELECT 1 FROM staff.idol i WHERE i.club_id = c.id) ORDER BY c.reputation, c.id LIMIT 1');
  await page.goto(`${s.origin}/club/${bare}/history`);
  await visible(page, 'Temporadas anteriores');
  await visible(page, 'Nenhuma temporada encerrada ainda.');
  assert.equal(await main.getByText('Nenhum ídolo registrado neste clube.').count() + await main.getByText('ainda não foram registrados').count(), 1);
  looks.push(...await audit(page, 'sem história'));
  await page.setViewportSize({ width: 390, height: 844 });
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(url);

  await s.db.query(`UPDATE clubs.club SET control = 'human' WHERE id = $1`, [id]);
  await s.db.query(`DELETE FROM permissions.club_role WHERE user_id = ANY($1)`, [s.s.users]);
  await s.db.query(`INSERT INTO permissions.club_role (user_id, club_id, role) VALUES ($1,$3,'owner'), ($2,$3,'coach')`, [s.s.users[0], s.s.users[1], id]);
  await page.reload();
  await visible(page, 'Isto é ficção do jogo');
  const ambassador = page.locator('.posts > li', { has: page.getByRole('heading', { name: 'Embaixador do clube' }) }), who = ambassador.getByRole('combobox');
  await who.waitFor(); // o aviso aparece antes de a lista chegar
  const names = (await who.locator('option').allInnerTexts()).slice(1).map((n) => n.replace(/ \([^)]*\)$/, ''));
  assert.equal(names.length, living);
  assert.ok(!names.includes(dead));
  looks.push(...await audit(page, 'dono'));

  // O salário muda entre a leitura e o pedido: a pessoa vê o novo antes de aceitar.
  const pick = async () => { await who.selectOption({ index: 1 + names.indexOf(alive) }); await ambassador.getByRole('button', { name: 'Chamar' }).click(); };
  await pick();
  const dialog = page.getByRole('dialog');
  assert.match(await dialog.innerText(), /A pessoa real não ocupa o cargo/);
  const seats = await s.one('SELECT stadium_capacity::text v FROM clubs.club WHERE id = $1', [id]);
  await s.db.query('UPDATE clubs.club SET stadium_capacity = 3000 WHERE id = $1', [id]);
  await dialog.getByRole('button', { name: 'Chamar' }).click();
  await visible(page, 'O salário agora é');
  await s.db.query('UPDATE clubs.club SET stadium_capacity = $2 WHERE id = $1', [id, seats]);
  await dialog.getByRole('button', { name: 'Cancelar' }).click();
  await page.reload();
  await pick();
  await dialog.getByRole('button', { name: 'Chamar' }).click();
  await visible(page, `${alive} assume o cargo em 11 de jan. de 2027`);
  assert.equal(await s.one('SELECT idol_name v FROM staff.post_term WHERE club_id = $1', [id]), alive);
  // Quem já tem cargo sai da lista do outro.
  const youth = page.locator('.posts > li', { has: page.getByRole('heading', { name: 'Coordenador da base' }) });
  assert.ok(!(await youth.locator('option').allInnerTexts()).some((n) => n.startsWith(`${alive} (`)));

  await page.getByRole('button', { name: `Encerrar o cargo de ${alive}` }).click();
  await dialog.getByRole('button', { name: 'Encerrar' }).click();
  await visible(page, `${alive} fica no cargo até 31 de jan. de 2027`);
  // Com data para vagar, o cargo já aceita o próximo.
  assert.equal(await who.count(), 1);
  await page.setViewportSize({ width: 320, height: 700 });
  looks.push(...await audit(page, 'celular'));

  // Quem não gere cargos lê, sem botões. Em inglês, a página avisa que o texto é em português.
  const coach = await s.signedIn('coach1');
  await coach.goto(`${s.origin}/preferences`);
  await coach.locator('main select').first().selectOption('en');
  await coach.waitForFunction(() => document.documentElement.lang === 'en');
  await coach.goto(url);
  await visible(coach, 'chooses the legends');
  await visible(coach, 'only available in Portuguese');
  assert.equal(await coach.locator('.posts button').count(), 0);
  assert.doesNotMatch(await main.innerText(), /\b[a-z]+_[a-z_]+\b/, 'nenhum código sem tradução');
  assert.deepEqual(looks, []);
  assert.deepEqual([s.problems.filter((p) => !p.includes('409')), s.logged], [[], []]);
});
