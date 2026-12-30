import test from 'node:test';
import assert from 'node:assert/strict';
import { stack, visible } from './stack.ts';

test('jogo encerrado hoje sai dos próximos, e um mês sem jogo leva ao próximo', async (t) => {
  const s = await stack(t), [home, away] = s.s.teams;
  await s.db.query(`INSERT INTO calendar.fixture (universe_id, home_team_id, away_team_id, world_day) VALUES ($1,$2,$3,'2027-03-05')`, [s.s.universe, away, home]);
  await s.db.query('UPDATE matches.match SET home_score = 2, away_score = 1, status = $2, final_hash = $3, final_tick = 1, completed_at = now(), state_format = 1, engine_version = $4, engine_build = $4 WHERE id = $1', [s.s.match, 'completed', '0'.repeat(16), 'teste']);
  const page = await s.signedIn('coach0');
  const next = page.getByRole('region', { name: 'Próximo jogo: Atlético Farol' });
  await next.getByText('sex., 5 de mar.').waitFor();
  await page.locator('main').getByRole('link', { name: /Atlético Farol/ }).first().click();
  const panel = (title: string) => page.locator('.panel').filter({ has: page.getByRole('heading', { name: title }) }).locator('.games > li');
  await panel('Últimos resultados').filter({ hasText: '2–1' }).waitFor();
  await panel('Próximos jogos').filter({ hasText: /5\s*mar/ }).waitFor();
  assert.equal(await panel('Próximos jogos').count(), 1, 'só o jogo de março');

  // Janeiro tem jogo; fevereiro, não.
  await page.goto(`${s.origin}/club/${s.s.clubs[0]}/fixtures`);
  await page.getByRole('button', { name: 'Próximo mês' }).click();
  await visible(page, 'Nenhum jogo neste mês');
  await page.getByRole('button', { name: 'Ir para o próximo jogo' }).click();
  await page.getByRole('heading', { name: 'março de 2027' }).waitFor();
  await page.locator('.games > li').filter({ hasText: /Porto Bravo.*[Ff]ora/ }).waitFor();
  assert.deepEqual(s.problems, []);
});

test('o aviso de partida em andamento segue o mando', async (t) => {
  const s = await stack(t);
  // O clube de coach1 é o visitante.
  const page = await s.signedIn('coach1');
  await visible(page, 'Atlético Farol x Porto Bravo: a partida está em andamento.');
});
