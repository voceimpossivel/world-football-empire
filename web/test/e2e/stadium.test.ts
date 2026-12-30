import test from 'node:test';
import assert from 'node:assert/strict';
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
  assert.match(await offers.innerText(), new RegExp(`2\\.980\\.000 de aluguel[\\s\\S]*vão para outro estádio: ${game!.opponent}`));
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
  assert.deepEqual(looks, []);
  assert.deepEqual([s.problems.filter((p) => !p.includes('409')), s.logged], [[], []]);
});
