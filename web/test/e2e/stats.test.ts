import test from 'node:test';
import assert from 'node:assert/strict';
import { inTx } from '../../../backend/src/platform/db.ts';
import { advanceDay } from '../../../backend/src/app/world/clock.ts';
import { smallUniverse } from '../../../backend/src/app/universe/generate.ts';
import { audit, visible, world } from './stack.ts';

test('estatísticas: tabela do elenco e página do atleta conferidas no banco', async (t) => {
  const s = await world(t, '2027-01-11', { ...smallUniverse, clubsPerDivision: 4, squads: { men_first: 22, men_u20: 20, men_u17: 20 } }), club = s.u.clubIds[0]!;
  await s.db.query(`UPDATE clubs.club SET control = 'human' WHERE id = $1`, [club]);
  await s.db.query(`INSERT INTO permissions.club_role (user_id, club_id, role) VALUES ($1,$2,'owner')`, [s.s.users[0], club]);
  const page = await s.signedIn('coach0', { viewport: { width: 390, height: 844 } }), view = page.locator('select:has(option[value="stats"])');
  await page.goto(`${s.origin}/club/${club}/squad`);
  await page.getByRole('button', { name: /^Filtros/ }).click();
  await view.selectOption('stats');
  await visible(page, 'Nenhum jogo em 2027');
  const team = await s.one(`SELECT id::text v FROM clubs.team WHERE club_id = $1 AND category = 'men_first'`, [club]);
  const goals = `SELECT x.player_id::text id, p.full_name name, sum(x.goals)::int goals, count(*)::int matches, sum(x.minutes)::int minutes FROM matches.player_stats x JOIN players.player p ON p.id = x.player_id JOIN academy.squad_member m ON m.player_id = p.id AND m.team_id = $1 WHERE p.position <> 'GK' GROUP BY 1, 2 HAVING sum(x.minutes) > 0 ORDER BY goals DESC, minutes`;
  // O motor de teste não diz quem marcou: depois de três jogos da equipe, dois feitos vão direto ao banco.
  const played = () => s.one(`SELECT count(DISTINCT x.match_id)::text v FROM matches.player_stats x JOIN academy.squad_member m ON m.player_id = x.player_id AND m.team_id = $1`, [team]);
  for (let i = 0; i < 90 && Number(await played()) < 3; i++) await advanceDay(s.db, s.u.universeId);
  const men = (await s.db.query(goals, [team])).rows;
  assert.ok(men.length > 9, 'a equipe jogou');
  await inTx(s.db, async (tx) => { await tx.query('SET LOCAL session_replication_role = replica'); await tx.query(`UPDATE matches.player_stats SET goals = 2, rating = 8.4, shots = 4, on_target = 3, passes = 20, completed = 15, tackles = 2, tackles_won = 1, interceptions = 1, fouls = 0, saves = 0, distance_m = 9500 WHERE player_id = $1 AND match_id = (SELECT max(match_id) FROM matches.player_stats WHERE player_id = $1)`, [men[0].id]); });
  const top = (await s.db.query(goals, [team])).rows[0];
  assert.equal(top.id, men[0].id);

  await page.reload();
  await page.getByRole('button', { name: /^Filtros/ }).click();
  await view.selectOption('stats');
  const scorer = page.locator('.leaders li').first();
  await scorer.getByText('Artilheiro').waitFor();
  assert.equal(await scorer.locator('strong').textContent(), String(top.goals));
  assert.equal(await scorer.locator('a').textContent(), top.name);
  await page.locator('table.squad thead button', { hasText: /^G/ }).click();
  assert.equal(await page.locator('table.squad tbody th a').first().textContent(), top.name, 'ordena por gols, do maior ao menor');
  const looks = await audit(page, 'elenco, estatísticas 390');

  await scorer.locator('a').click();
  await visible(page, 'Estatísticas de 2027');
  const tile = (name: string) => page.locator('.tiles > div', { has: page.getByText(name, { exact: true }) }).locator('dd').first();
  assert.equal(await tile('Jogos').textContent(), String(top.matches));
  assert.equal(await tile('Gols').textContent(), String(top.goals));
  assert.equal(await tile('Nota média').textContent(), '8,4');
  await visible(page, '75%');
  assert.equal(await page.locator('.played > li').count(), Math.min(5, top.matches));
  looks.push(...await audit(page, 'atleta, estatísticas 390'));

  await page.setViewportSize({ width: 320, height: 700 });
  await page.reload();
  await visible(page, 'Estatísticas de 2027');
  assert.deepEqual([...looks, ...await audit(page, 'atleta, estatísticas 320')], []);
  assert.deepEqual(s.problems, []);
});
