import test from 'node:test';
import assert from 'node:assert/strict';
import { inTx } from '../../../backend/src/platform/db.ts';
import { audit, visible, world } from './stack.ts';

/** A súmula é trocada direto no banco de teste: o que se confere aqui é a leitura, não o motor. */
test('súmula com acréscimos, prorrogação e pênaltis nos três idiomas', async (t) => {
  const s = await world(t, '2027-02-15'), T = 3000, page = await s.signedIn('coach0'), looks: string[] = [];
  const club = s.u.clubIds[0]!;
  await s.db.query(`UPDATE clubs.club SET control = 'human' WHERE id = $1`, [club]);
  await s.db.query(`INSERT INTO permissions.club_role (user_id, club_id, role) VALUES ($1,$2,'coach')`, [s.s.users[0], club]);
  const id = await s.one(`SELECT m.id::text v FROM matches.match m JOIN calendar.fixture f ON f.id = m.fixture_id JOIN clubs.team h ON h.id IN (f.home_team_id, f.away_team_id) WHERE m.status = 'completed' AND h.category = 'men_first' AND h.club_id = $1 ORDER BY m.id LIMIT 1`, [club]);
  const events: [number, string, number | null, string][] = [
    [0, 'match_started', null, ''], [45, 'stoppage_time', null, 'seconds=180'], [46.5, 'goal', 0, 'player=9'], [48, 'half_time', null, ''], [48.5, 'goal', 1, 'player=9'], [60, 'advantage', 0, ''], [97, 'extra_time', null, ''],
    [112.5, 'yellow_card', 0, 'player=3'], [113, 'extra_half_time', null, ''], [128, 'shootout_started', null, ''], [128, 'shootout_goal', 0, 'player=9'], [128, 'shootout_miss', 1, 'player=9'], [128, 'full_time', null, 'penalties=1-0'],
  ];
  await inTx(s.db, async (tx) => {
    await tx.query('SET LOCAL session_replication_role = replica');
    await tx.query('DELETE FROM matches.match_event WHERE match_id = $1', [id]);
    for (const [i, [min, type, side, detail]] of events.entries()) await tx.query('INSERT INTO matches.match_event (match_id, ordinal, tick, type, side, detail) VALUES ($1,$2,$3,$4,$5,$6)', [id, i, min * T, type, side, detail]);
  });
  await page.goto(`${s.origin}/match/${id}`);
  await visible(page, '1 a 0 nos pênaltis');
  const rows = await page.locator('.events > li').evaluateAll((l) => l.map((x) => [x.querySelector('.num')!.textContent, x.querySelector('strong')!.textContent].join(' ')));
  assert.deepEqual(rows, ['1’ Início de jogo', '45’ Acréscimos', '45+2’ Gol', '45+3’ Intervalo', '46’ Gol', '90+4’ Começa a prorrogação', '105+1’ Cartão amarelo', '105+1’ Segundo tempo da prorrogação', '120’ Disputa de pênaltis', 'Pên. Pênalti convertido', 'Pên. Pênalti perdido', 'Pên. Fim de jogo']);
  assert.match(await page.locator('.events > li').nth(1).innerText(), /3 min/);
  // Embaixo do placar, quem marcou, pelo mesmo relógio da súmula.
  assert.match(await page.locator('.scorers[data-side=home]').innerText(), /45\+2’$/);
  assert.match(await page.locator('.scorers[data-side=away]').innerText(), /46’$/);
  await page.getByLabel(/todos os/i).check();
  await visible(page, 'Vantagem');
  for (const locale of ['pt-BR', 'en', 'es']) {
    if (locale !== 'pt-BR') { await page.goto(`${s.origin}/preferences`); await page.locator('main select').first().selectOption(locale); await page.waitForFunction((l) => document.documentElement.lang === l, locale); await page.goto(`${s.origin}/match/${id}`); await page.locator('.events > li').first().waitFor(); }
    assert.doesNotMatch(await page.locator('main').innerText(), /\b[a-z]+_[a-z_]+\b/, `${locale}: nenhum código sem tradução`);
    await page.setViewportSize({ width: 320, height: 700 });
    looks.push(...await audit(page, locale));
    await page.setViewportSize({ width: 1280, height: 800 });
  }
  assert.deepEqual(looks, []);
  assert.deepEqual([s.problems, s.logged], [[], []]);
});
