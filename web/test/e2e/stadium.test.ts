import test from 'node:test';
import assert from 'node:assert/strict';
import { advanceDay } from '../../../backend/src/app/world/clock.ts';
import { audit, visible, world } from './stack.ts';

const SHOTS = process.env['WFE_SHOTS'];

test('estádio: todos veem dono, formato e vizinhos; o dono do clube aceita show e muda um jogo de lugar', async (t) => {
  const s = await world(t, '2027-01-10', 'real'), looks: string[] = [];
  const club = (name: string) => s.one(`SELECT h.club_id::text v FROM infrastructure.home h JOIN infrastructure.stadium s ON s.id = h.stadium_id JOIN clubs.club c ON c.id = h.club_id WHERE s.name = $1 AND h.tenure <> 'tenant' ORDER BY c.reputation DESC, c.id LIMIT 1`, [name]);
  const id = await club('Maracanã'), inter = await club('Beira-Rio'), url = `${s.origin}/club/${id}/stadium`, page = await s.signedIn('coach0'), main = page.locator('main');
  const shot = async (name: string, whole = true) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: whole }); };
  await s.db.query(`DELETE FROM permissions.club_role WHERE user_id = ANY($1)`, [s.s.users]);

  // De fora: a casa e quem mais joga lá, sem dinheiro nem propostas.
  await page.goto(url);
  await visible(page, 'Também jogam aqui');
  // Sem o 3D fica o desenho visto de cima.
  assert.equal(await page.getByRole('img', { name: 'Maracanã visto de cima' }).count(), 1);
  await page.evaluate(() => localStorage.setItem('wfe.prefs', '{"pitch":true,"motion":true}'));
  await page.reload();
  // O estádio em 3D gira pelo teclado, muda para a noite e diz de onde veio o formato.
  const arena = page.getByRole('slider', { name: /^Maracanã em 3D/ }), at = async () => Number(await arena.getAttribute('aria-valuenow')), night = page.getByRole('button', { name: 'Ver à noite' });
  await night.waitFor({ timeout: 40_000 });
  await visible(page, /Montado a partir de descrições escritas e fotos\. O entorno é inventado/);
  const before = await at(), day = await arena.screenshot();
  await arena.press('ArrowRight');
  assert.notEqual(await at(), before);
  await night.click();
  assert.equal(await night.getAttribute('aria-pressed'), 'true');
  assert.ok(!day.equals(await arena.screenshot()));
  await shot('maracana-noite', false);
  looks.push(...await audit(page, 'em 3D'));
  if (!SHOTS) await page.evaluate(() => localStorage.setItem('wfe.prefs', '{"pitch":false}'));
  assert.equal(await page.getByRole('heading', { name: 'Propostas de show' }).count(), 0);
  looks.push(...await audit(page, 'de fora'));

  const { rows: [game] } = await s.db.query<{ id: string; day: string; opponent: string }>(
    `SELECT f.id::text, f.world_day::text "day", o.name opponent FROM calendar.fixture f JOIN clubs.team h ON h.id = f.home_team_id AND h.category = 'men_first' JOIN clubs.team a ON a.id = f.away_team_id JOIN clubs.club o ON o.id = a.club_id
     WHERE h.club_id = $1 AND f.world_day > '2027-01-14' ORDER BY f.world_day, f.id LIMIT 1`, [id]);
  await s.db.query(`UPDATE clubs.club SET control = 'human' WHERE id = $1`, [id]);
  await s.db.query(`INSERT INTO permissions.club_role (user_id, club_id, role) VALUES ($1,$3,'owner'), ($2,$3,'coach')`, [s.s.users[0], s.s.users[1], id]);
  await s.db.query(`INSERT INTO infrastructure.show (universe_id, stadium_id, kind, starts_on, nights, offered_on, answer_by, fee_cents, club_id)
    SELECT universe_id, stadium_id, 'international', $2::date, 1, '2027-01-09', '2027-01-12', 298000000, club_id FROM infrastructure.home WHERE club_id = $1`, [id, game!.day]);
  await page.reload();
  await visible(page, 'Show internacional');
  const offers = page.locator('.panel', { has: page.getByRole('heading', { name: 'Propostas de show' }) });
  assert.match(await offers.innerText(), new RegExp(`2\\.980\\.000 de aluguel[\\s\\S]*Seu jogo contra ${game!.opponent}[\\s\\S]*sai daqui`));
  looks.push(...await audit(page, 'dono'));
  await shot('maracana');

  // Muda o jogo antes; a recusa de um estádio ocupado diz o motivo.
  const change = page.getByRole('button', { name: `Mudar o estádio do jogo contra ${game!.opponent}` }).first(), dialog = page.getByRole('dialog');
  await change.click();
  const select = dialog.getByRole('combobox'), target = await select.locator('option').nth(1).getAttribute('value');
  await select.selectOption({ index: 1 });
  looks.push(...await audit(page, 'troca'));
  await shot('troca', false);
  await s.db.query(`INSERT INTO infrastructure.show (universe_id, stadium_id, kind, starts_on, nights, offered_on, answer_by, fee_cents, answer, answered_on) VALUES ((SELECT universe_id FROM infrastructure.stadium WHERE id = $1), $1, 'national', $2, 1, '2027-01-09', '2027-01-12', 100, 'accepted', '2027-01-09')`, [target, game!.day]);
  await dialog.getByRole('button', { name: 'Marcar neste estádio' }).click();
  await visible(page, 'Há um show marcado nesses dias');
  // O estádio ocupado sai da lista, e a pessoa escolhe outro.
  await page.waitForFunction((v) => !document.querySelector(`dialog option[value="${v}"], [role=dialog] option[value="${v}"]`), target);
  const second = await select.locator('option').nth(1).getAttribute('value'), name = await s.one('SELECT name v FROM infrastructure.stadium WHERE id = $1', [second]);
  await select.selectOption({ index: 1 });
  await dialog.getByRole('button', { name: 'Marcar neste estádio' }).click();
  await visible(page, `O jogo contra ${game!.opponent} será em: ${name}`);
  assert.equal(await s.one('SELECT stadium_id::text v FROM infrastructure.venue_request WHERE fixture_id = $1', [game!.id]), second);

  await offers.getByRole('button', { name: /^Aceitar/ }).click();
  await visible(page, 'A resposta não pode ser desfeita');
  await dialog.getByRole('button', { name: 'Aceitar' }).click();
  await visible(page, 'Nenhuma proposta esperando resposta');
  assert.equal(await s.one('SELECT answer v FROM infrastructure.show WHERE club_id = $1', [id]), 'accepted');
  await page.setViewportSize({ width: 320, height: 700 });
  looks.push(...await audit(page, 'celular'));
  await page.setViewportSize({ width: 390, height: 844 });
  await shot('celular');
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(`${s.origin}/club/${inter}/stadium`);
  await visible(page, 'Oval.');
  await shot('beira-rio');

  // O treinador vê a casa, mas não o dinheiro. Em inglês, nenhum código fica sem tradução.
  const coach = await s.signedIn('coach1');
  await coach.goto(`${s.origin}/preferences`);
  await coach.locator('main select').first().selectOption('en');
  await coach.waitForFunction(() => document.documentElement.lang === 'en');
  await coach.goto(url);
  await visible(coach, 'Upcoming shows');
  assert.equal(await coach.locator('.panel button').count(), 0);
  assert.doesNotMatch(await main.innerText(), /\b[a-z]+_[a-z_]+\b/, 'nenhum código sem tradução');
  // Obra na casa própria: sem dinheiro só mostra o preço; com ele, a pessoa contrata e vê o prazo.
  await s.db.query('DELETE FROM permissions.club_role WHERE user_id = $1', [s.s.users[1]]);
  await s.db.query(`UPDATE clubs.club SET control = 'human' WHERE id = $1`, [inter]);
  await s.db.query(`INSERT INTO permissions.club_role (user_id, club_id, role) VALUES ($1,$2,'owner')`, [s.s.users[1], inter]);
  await s.db.query(`WITH t AS (INSERT INTO finance.transaction (club_id, world_day, description, idempotency_key) VALUES ($1, '2027-01-10', 'aporte', 'aporte') RETURNING id)
    INSERT INTO finance.entry (club_id, transaction_id, account_id, amount_cents) SELECT $1, t.id, a.id, CASE a.code WHEN 'cash' THEN 1 ELSE -1 END * 6000000000 FROM t, finance.account a WHERE a.club_id = $1 AND a.code IN ('cash', 'equity')`, [inter]);
  await coach.goto(`${s.origin}/club/${inter}/stadium`);
  const works = coach.locator('.panel', { has: coach.getByRole('heading', { name: 'Stadium works' }) }), seats = Number(await s.one('SELECT stadium_capacity::text v FROM clubs.club WHERE id = $1', [inter]));
  await works.getByText(/^Expand the stadium/).click();
  await works.getByRole('button', { name: /^Start the works: 500 more seats/ }).waitFor();
  if (SHOTS) await coach.screenshot({ path: `${SHOTS}/obra.png`, fullPage: true });
  // Preço do ingresso e setores: a pessoa escolhe, vê o efeito e salva.
  const tickets = coach.locator('.panel', { has: coach.getByRole('heading', { name: 'Ticket prices' }) });
  await tickets.getByRole('combobox', { name: 'League' }).selectOption('150');
  await tickets.getByRole('combobox', { name: 'Boxes' }).selectOption('130');
  await tickets.getByText(/paying fans in .* seats/).first().waitFor();
  await tickets.getByRole('button', { name: 'Save prices' }).click();
  await visible(coach, 'Prices saved.');
  assert.equal(await s.one(`SELECT percent::text v FROM infrastructure.ticket_price WHERE club_id = $1 AND kind = 'league'`, [inter]), '150');
  const plan = coach.locator('.panel', { has: coach.getByRole('heading', { name: 'Change the sections' }) });
  await plan.getByRole('combobox', { name: /^Premium/ }).selectOption('12');
  await plan.getByRole('button', { name: 'See cost and effect' }).click();
  await plan.getByText(/The ground will hold/).waitFor();
  looks.push(...await audit(coach, 'setores e ingressos'));
  if (SHOTS) await coach.screenshot({ path: `${SHOTS}/setores.png`, fullPage: true });
  await coach.setViewportSize({ width: 390, height: 844 });
  if (SHOTS) await coach.screenshot({ path: `${SHOTS}/setores-celular.png`, fullPage: true });
  looks.push(...await audit(coach, 'setores no celular'));
  await coach.setViewportSize({ width: 1280, height: 800 });
  await works.getByRole('button', { name: /^Start the works: 500 more seats/ }).click();
  await visible(coach, 'the works cannot be cancelled');
  looks.push(...await audit(coach, 'obra'));
  await coach.getByRole('dialog').getByRole('button', { name: 'Start the works' }).click();
  await visible(coach, 'Under way: 500 more seats');
  assert.equal(Number(await s.one('SELECT stadium_capacity::text v FROM clubs.club WHERE id = $1', [inter])), seats - 250);
  // Depois da partida em casa, o borderô aparece na tela do jogo para quem cuida do clube.
  const tenant = await s.one(`SELECT h.club_id::text v FROM infrastructure.home h JOIN clubs.club c ON c.id = h.club_id WHERE h.tenure = 'tenant' ORDER BY c.reputation DESC, c.id LIMIT 1`);
  await s.db.query(`UPDATE clubs.club SET control = 'ai' WHERE id = $1`, [inter]);
  await s.db.query('DELETE FROM permissions.club_role WHERE user_id = $1', [s.s.users[1]]);
  await s.db.query(`UPDATE clubs.club SET control = 'human' WHERE id = $1`, [tenant]);
  await s.db.query(`INSERT INTO permissions.club_role (user_id, club_id, role) VALUES ($1,$2,'owner')`, [s.s.users[1], tenant]);
  const { rows: [home] } = await s.db.query<{ id: string; day: string }>(
    `SELECT f.id::text, f.world_day::text "day" FROM calendar.fixture f JOIN clubs.team h ON h.id = f.home_team_id AND h.category = 'men_first'
     WHERE h.club_id = $1 AND f.world_day >= (SELECT current_day FROM world.universe WHERE id = h.universe_id) ORDER BY f.world_day, f.id LIMIT 1`, [tenant]);
  await s.db.query(`INSERT INTO infrastructure.ticket_price (universe_id, club_id, kind, percent) SELECT h.universe_id, h.club_id, k, 150 FROM infrastructure.home h, unnest(ARRAY['regional','league','cup','continental','decisive']) k WHERE h.club_id = $1
    ON CONFLICT (club_id, kind) DO UPDATE SET percent = 150`, [tenant]);
  for (let day = ''; day <= home!.day;) day = (await advanceDay(s.db, s.u.universeId)).day;
  await coach.goto(`${s.origin}/preferences`);
  await coach.locator('main select').first().selectOption('pt-BR');
  await coach.waitForFunction(() => document.documentElement.lang === 'pt-BR');
  await coach.setViewportSize({ width: 390, height: 844 });
  await coach.goto(`${s.origin}/match/${await s.one('SELECT id::text v FROM matches.match WHERE fixture_id = $1', [home!.id])}`);
  const gate = coach.locator('.panel', { has: coach.getByRole('heading', { name: 'Borderô' }) });
  await gate.getByText(/pagantes em .* lugares/).waitFor();
  assert.match(await gate.innerText(), /Aluguel do estádio: [\s\S]*Ocupação|Ocupação[\s\S]*Sobrou do jogo, líquido/);
  assert.match(await gate.innerText(), /Aluguel do estádio:/);
  assert.equal(await gate.getByRole('link', { name: 'Mudar o preço dos próximos jogos' }).count(), 1);
  assert.match(await gate.innerText(), /Ingresso a 150[\s\S]*Ao preço de costume/);
  if (SHOTS) await gate.screenshot({ path: `${SHOTS}/bordero-celular.png` });
  if (SHOTS) {
    await s.db.query(`INSERT INTO infrastructure.sector_price (universe_id, club_id, sector, percent) SELECT universe_id, club_id, 'premium', 130 FROM infrastructure.home WHERE club_id = $1`, [tenant]);
    await coach.goto(`${s.origin}/club/${tenant}/stadium`);
    const prices = coach.locator('.panel', { has: coach.getByRole('heading', { name: 'Preço do ingresso' }) });
    await prices.getByRole('combobox', { name: 'Camarotes' }).waitFor();
    await prices.getByText(/o setor mais vazio foi/).waitFor();
    await prices.getByText(/o preço por setor muda pouco|o melhor preço em cada setor rende/).waitFor();
    await coach.setViewportSize({ width: 390, height: 3200 });
    await prices.screenshot({ path: `${SHOTS}/preco-por-setor-celular.png` });
    await coach.goto(`${s.origin}/match/${await s.one('SELECT id::text v FROM matches.match WHERE fixture_id = $1', [home!.id])}`);
    await gate.waitFor();
    await coach.setViewportSize({ width: 390, height: 844 });
  }
  looks.push(...await audit(coach, 'borderô'));
  assert.deepEqual(looks, []);
  assert.deepEqual([s.problems.filter((p) => !p.includes('409')), s.logged], [[], []]);
});
