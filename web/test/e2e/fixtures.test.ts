import test from 'node:test';
import assert from 'node:assert/strict';
import { audit, stack, visible } from './stack.ts';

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
  // O calendário mostra os mesmos jogos da lista, cada um no seu dia.
  const days = await page.locator('.games > li time strong').allTextContents(), drawn = await page.locator('.date:has(.date-game) > .num').allTextContents();
  assert.deepEqual([...new Set(drawn)], [...new Set(days)]);
  assert.deepEqual(s.problems, []);
});

test('o aviso de partida em andamento segue o mando', async (t) => {
  const s = await stack(t);
  // O clube de coach1 é o visitante.
  const page = await s.signedIn('coach1');
  await visible(page, 'Atlético Farol x Porto Bravo: a partida está em andamento.');
});

test('partida sem hora marcada: diz que está sendo jogada, sem prometer transmissão, e mostra o resultado quando sai', async (t) => {
  const s = await stack(t);
  // Outra partida no dia seguinte, sem hora marcada, como as da base.
  const match = (await s.db.query<{ id: string }>(`WITH f AS (INSERT INTO calendar.fixture (universe_id, home_team_id, away_team_id, world_day)
      SELECT f.universe_id, f.home_team_id, f.away_team_id, f.world_day + 1 FROM calendar.fixture f JOIN matches.match m ON m.fixture_id = f.id WHERE m.id = $1 RETURNING id)
    INSERT INTO matches.match (fixture_id, engine_rules_version, seed, half_seconds, max_substitutions, pitch_length_m, pitch_width_m, surface)
      SELECT f.id, m.engine_rules_version, m.seed, m.half_seconds, m.max_substitutions, m.pitch_length_m, m.pitch_width_m, m.surface FROM matches.match m, f WHERE m.id = $1 RETURNING id`, [s.s.match])).rows[0]!.id;
  const page = await s.signedIn('coach0');
  await visible(page, /a partida está em andamento/);
  assert.equal(await page.getByRole('link', { name: 'Ir para a partida' }).count(), 1, 'só a transmitida gera aviso');
  await page.goto(`${s.origin}/club/${s.s.clubs[0]}/fixtures`);
  await page.getByRole('link', { name: 'Sendo jogada agora' }).first().click();
  await visible(page, 'Esta partida não tem transmissão. O resultado sai em instantes.');
  assert.equal(new URL(page.url()).pathname, `/match/${match}`);
  assert.equal(await page.getByText(/Esperando o servidor de partidas/).count(), 0);
  for (const width of [1280, 320]) { await page.setViewportSize({ width, height: 800 }); assert.deepEqual(await audit(page, `sem transmissão ${width}`), []); }
  await s.db.query('UPDATE matches.match SET home_score = 3, away_score = 1, status = $2, final_hash = $3, final_tick = 1, completed_at = now(), state_format = 1, engine_version = $4, engine_build = $4 WHERE id = $1', [match, 'completed', '0'.repeat(16), 'teste']);
  await page.locator('.big', { hasText: '3–1' }).waitFor();
  assert.deepEqual(s.problems, []);
});
