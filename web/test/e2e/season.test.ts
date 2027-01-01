import test from 'node:test';
import assert from 'node:assert/strict';
import { smallUniverse } from '../../../backend/src/app/universe/generate.ts';
import { audit, visible, world } from './stack.ts';

test('depois de virar a temporada: campeão, aposentado, mercado fechado e todas as telas nos três idiomas', async (t) => {
  const s = await world(t, '2028-02-03', { ...smallUniverse, clubsPerDivision: 4, squads: { men_first: 24, men_u20: 20, men_u17: 20 } }), club = s.u.clubIds[0]!;
  await s.db.query(`UPDATE clubs.club SET control = 'human' WHERE id = $1`, [club]);
  await s.db.query(`INSERT INTO permissions.club_role (user_id, club_id, role) VALUES ($1,$2,'owner')`, [s.s.users[0], club]);
  const old = (await s.db.query<{ id: string; champion: string }>(`SELECT e.id, c.name champion FROM competitions.edition e JOIN clubs.team w ON w.id = e.champion_team_id JOIN clubs.club c ON c.id = w.club_id
    JOIN competitions.entry x ON x.edition_id = e.id JOIN clubs.team m ON m.id = x.team_id AND m.club_id = $1 AND m.category = 'men_first' WHERE e.state = 'finished' ORDER BY e.id LIMIT 1`, [club])).rows[0]!;
  const cup = (await s.db.query<{ id: string; champion: string; rounds: number }>(`SELECT e.id, w.name champion, (SELECT max(round) FROM competitions.tie WHERE edition_id = e.id)::int rounds FROM competitions.edition e JOIN competitions.competition c ON c.id = e.competition_id AND c.format = 'cup' JOIN clubs.team t ON t.id = e.champion_team_id JOIN clubs.club w ON w.id = t.club_id
    JOIN competitions.entry x ON x.edition_id = e.id JOIN clubs.team m ON m.id = x.team_id AND m.club_id = $1 WHERE e.state = 'finished' LIMIT 1`, [club])).rows[0]!;
  const retired = await s.one('SELECT id v FROM players.player WHERE retired_on IS NOT NULL ORDER BY id LIMIT 1');
  const rival = await s.one(`SELECT m.player_id v FROM academy.squad_member m JOIN clubs.team t ON t.id = m.team_id JOIN clubs.club c ON c.id = t.club_id WHERE c.universe_id = $1 AND c.id <> $2 AND m.period @> '2028-02-03'::date AND NOT EXISTS (SELECT 1 FROM transfers.loan l WHERE l.player_id = m.player_id AND l.owner_club_id = $2) ORDER BY 1 LIMIT 1`, [s.u.universeId, club]);
  const page = await s.signedIn('coach0'), looks: string[] = [];
  const paths = ['/', ...['', '/squad', '/lineup', '/training', '/fixtures', '/competitions', '/transfers', '/contracts', '/finance', '/news', '/history', '/summary'].map((x) => `/club/${club}${x}`), `/player/${retired}`, `/player/${rival}`, `/edition/${old.id}`, `/edition/${cup.id}`, `/edition/${cup.id}/games`, `/edition/${old.id}/leaders`, '/championships'];
  for (const locale of ['pt-BR', 'en', 'es']) {
    if (locale !== 'pt-BR') { await page.goto(`${s.origin}/preferences`); await page.locator('main select').first().selectOption(locale); await page.waitForFunction((l) => document.documentElement.lang === l, locale); }
    for (const path of paths) {
      await page.goto(s.origin + path);
      await page.locator('main h1').waitFor();
      await page.waitForFunction(() => !document.querySelector('.loading'));
      looks.push(...await audit(page, `${locale} ${path}`));
      // Código do servidor sem tradução ou chave crua apareceria assim.
      const raw = (await page.locator('main').innerText()).match(/\b[a-z]+(_[a-z]+)+\b|\{\w+\}|undefined|NaN/g);
      if (raw) looks.push(`${locale} ${path}: ${[...new Set(raw)].join(', ')}`);
    }
    // Notícias: a mais nova do clube e a do mundo, no idioma da tela e iguais às que o banco guarda.
    await page.goto(`${s.origin}/club/${club}/news`);
    const first = async (where: string, args: unknown[]) => (await s.db.query<{ n: string }>(`SELECT count(*)::text n FROM press.news WHERE ${where}`, args)).rows[0]!.n;
    assert.ok(Number(await first('universe_id = $1', [s.u.universeId])) > 0);
    await page.locator('main .offers > li').first().waitFor();
    await page.locator('main .filters select').selectOption('world');
    await page.locator('main .filters input').check();
    const main = Math.min(20, Number(await first('universe_id = $1 AND importance >= 2', [s.u.universeId])));
    await page.waitForFunction((n) => document.querySelectorAll('main .offers > li').length === n, main);
    looks.push(...await audit(page, `${locale} notícias do mundo`));
    if (locale === 'en') await visible(page, /are champions|season over/);
    if (locale !== 'pt-BR') continue;
    await page.goto(`${s.origin}/club/${club}/summary`);
    await visible(page, /^Temporada \d{4}$/);
    await page.locator('main .campaigns > li').first().waitFor();
    // Quem treina a equipe vê como ela jogou no ano.
    await page.getByLabel('Temporada', { exact: true }).selectOption('2027');
    await visible(page, /^Como o time jogou \(\d+ jogos\)$/);
    await visible(page, /De .+ a .+\. Dias fora:/); // o período das lesões, junto delas
    if (process.env.SHOT) { await page.setViewportSize({ width: 390, height: 844 }); await page.locator('.review').evaluate((e) => e.scrollIntoView()); await page.screenshot({ path: process.env.SHOT }); await page.setViewportSize({ width: 1280, height: 800 }); }
    await page.goto(`${s.origin}/edition/${old.id}`);
    await visible(page, `Campeão: ${old.champion}`);
    // Copa: da final para trás, com os jogos de cada confronto.
    await page.goto(`${s.origin}/edition/${cup.id}`);
    await visible(page, `Campeão: ${cup.champion}`);
    assert.equal(await page.locator('.panel h2').first().textContent(), 'Final');
    assert.equal(await page.locator('.panel:has(.ties)').count(), cup.rounds);
    await visible(page, new RegExp(`^${cup.champion} é campeão`));
    // Temporada passada escolhida no clube, e o histórico igual ao do banco.
    await page.goto(`${s.origin}/club/${club}/competitions`);
    await page.getByLabel('Temporada', { exact: true }).selectOption('2027');
    await page.locator('.comps').getByRole('link', { name: old.champion }).first().waitFor();
    const titles = await s.one(`SELECT count(*)::text v FROM competitions.edition e JOIN clubs.team t ON t.id = e.champion_team_id WHERE t.club_id = $1 AND t.category = 'men_first'`, [club]);
    assert.equal(await page.locator('.facts div', { hasText: 'Títulos' }).first().locator('dd').textContent(), titles);
    await page.goto(`${s.origin}/player/${retired}`);
    await visible(page, /aposentado/);
    await page.goto(`${s.origin}/player/${rival}`);
    await visible(page, /O mercado está fechado/);
    assert.equal(await page.getByRole('button', { name: 'Fazer proposta' }).count(), 0);
  }
  assert.deepEqual(looks, []);
  assert.deepEqual([s.problems, s.logged], [[], []]);
});
