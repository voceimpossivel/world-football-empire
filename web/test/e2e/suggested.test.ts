import test from 'node:test';
import assert from 'node:assert/strict';
import { audit, toast, world } from './stack.ts';

test('escalação sugerida: titulares e reservas aptos, na formação da pessoa, e o placar dos pênaltis nos jogos', async (t) => {
  const s = await world(t, '2027-03-02'), club = s.u.clubIds[0]!;
  await s.db.query(`UPDATE clubs.club SET control = 'human' WHERE id = $1`, [club]);
  await s.db.query(`INSERT INTO permissions.club_role (user_id, club_id, role) VALUES ($1,$2,'coach')`, [s.s.users[0], club]);
  const team = await s.one(`SELECT id v FROM clubs.team WHERE club_id = $1 AND category = 'men_first'`, [club]);
  const page = await s.signedIn('coach0');
  await page.goto(`${s.origin}/club/${club}/lineup`);
  await page.getByLabel('Formação').selectOption('4-3-3');
  await page.getByRole('button', { name: 'Usar o time da comissão' }).click();
  const values = (at: string) => page.locator(`${at} select`).evaluateAll((l) => l.map((x) => (x as HTMLSelectElement).value));
  await page.waitForFunction(() => [...document.querySelectorAll<HTMLSelectElement>('.field-map select')].every((x) => x.value));
  const eleven = await values('.field-map'), bench = (await values('.bench')).filter(Boolean);
  assert.equal(new Set([...eleven, ...bench]).size, 11 + bench.length, 'ninguém repetido');
  assert.ok(bench.length > 0);
  const out = await s.one(`SELECT count(*)::text v FROM medical.injury WHERE player_id = ANY($1::bigint[]) AND returned_on IS NULL`, [[...eleven, ...bench]]);
  assert.equal(out, '0', 'nenhum lesionado');
  assert.equal(await page.getByLabel('Formação').inputValue(), '4-3-3', 'a formação da pessoa fica');
  assert.deepEqual(await audit(page, 'escalação sugerida'), []);
  await page.getByRole('button', { name: 'Salvar escalação' }).click();
  await toast(page).getByText('Escalação salva.').waitFor();
  assert.deepEqual((await s.db.query<{ id: string }>(`SELECT player_id::text id FROM matches.preferred_player WHERE team_id = $1 ORDER BY slot`, [team])).rows.map((r) => r.id), [...eleven, ...bench]);
  // Titular exausto: o aviso está na própria escalação, com o motivo.
  await s.db.query('UPDATE academy.condition SET fatigue = 6500 WHERE player_id = $1', [eleven[10]]);
  await page.reload();
  const watch = page.locator('.eleven-watch li').filter({ hasText: await s.one('SELECT full_name v FROM players.player WHERE id = $1', [eleven[10]]) });
  await watch.first().getByText(/Risco (muito )?alto de lesão: .*cansaço/).waitFor();
  // O risco também fica marcado na própria camisa, onde a escolha é feita.
  await page.locator('.field-map .slot').nth(10).locator('.slot-risk').waitFor();
  assert.deepEqual(await audit(page, 'avisos na escalação'), []);
  // Cada camisa diz o nível, e quem está fora de posição aparece: o primeiro defensor troca de lugar com o último atacante.
  assert.equal(await page.locator('.field-map .slot-level').count(), 11);
  await page.locator('.field-map select').nth(10).selectOption(eleven[1]!);
  await page.locator('.field-map .slot-off[data-fit="wrong"]').first().waitFor();
  assert.deepEqual(await audit(page, 'fora de posição'), []);
  if (process.env.WFE_SHOTS) { await page.setViewportSize({ width: 390, height: 844 }); await page.locator('.eleven-watch').scrollIntoViewIfNeeded(); await page.screenshot({ path: `${process.env.WFE_SHOTS}/escalacao-avisos.png` }); }
  // O placar da disputa vem do servidor, ao lado do placar do jogo.
  const drawn = await s.one(`SELECT m.id v FROM matches.match m JOIN calendar.fixture f ON f.id = m.fixture_id WHERE m.status = 'completed' AND $1 IN (f.home_team_id, f.away_team_id) ORDER BY f.world_day DESC LIMIT 1`, [team]);
  // Partida encerrada não muda; só este banco descartável aceita, com as proteções suspensas nesta transação.
  await s.db.query(`BEGIN; SET LOCAL session_replication_role = replica; UPDATE matches.match SET home_score = 1, away_score = 1, home_penalties = 5, away_penalties = 4 WHERE id = ${Number(drawn)}; COMMIT`);
  await page.goto(`${s.origin}/club/${club}/fixtures`);
  if (!(await s.one(`SELECT to_char(f.world_day, 'YYYY-MM') v FROM matches.match m JOIN calendar.fixture f ON f.id = m.fixture_id WHERE m.id = $1`, [drawn])).startsWith('2027-03')) await page.getByRole('button', { name: 'Mês anterior' }).click();
  await page.locator(`a.score[href="/match/${drawn}"]`).filter({ hasText: '1–1 (5–4 nos pênaltis)' }).waitFor();
  await page.goto(`${s.origin}/match/${drawn}`);
  await page.getByText('5 a 4 nos pênaltis').waitFor();
  assert.deepEqual([s.problems, s.logged], [[], []]);
});
