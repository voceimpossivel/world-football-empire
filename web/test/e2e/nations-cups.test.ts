import test from 'node:test';
import assert from 'node:assert/strict';
import { smallUniverse } from '../../../backend/src/app/universe/generate.ts';
import { advanceDay } from '../../../backend/src/app/world/clock.ts';
import { createNationalTeams } from '../../../backend/src/app/world/nationals.ts';
import { openNations } from '../../../backend/src/app/world/nations.ts';
import { regulations } from '../../../backend/src/modules/competitions/contract.ts';
import { inTx } from '../../../backend/src/platform/db.ts';
import { visible, world } from './stack.ts';

test('eliminatórias da Euro: os grupos com nome, a vaga em aberto explicada e cada seleção levando à página dela', async (t) => {
  const config = { ...smallUniverse, countries: 1, confederations: 1 }, s = await world(t, config.startDay, config);
  const where = await s.one('SELECT min(id) v FROM world.confederation');
  await s.db.query('INSERT INTO world.country (universe_id, confederation_id, code, name) SELECT $1, $2, x, x FROM unnest($3::text[]) x', [s.u.universeId, where, [...regulations.EURO_RANKING, ...regulations.AFRICA_RANKING, ...regulations.CONCACAF_RANKING, ...regulations.ASIA_RANKING, 'GUF']]);
  await inTx(s.db, async (tx) => { await createNationalTeams(tx, s.u.universeId); await openNations(tx, { universeId: s.u.universeId, seed: '1' }); });
  for (let day = ''; day < '2027-03-28';) day = (await advanceDay(s.db, s.u.universeId)).day;
  const page = await s.signedIn('coach0'), id = await s.one(`SELECT e.id v FROM competitions.edition e JOIN competitions.competition c ON c.id = e.competition_id WHERE c.name = 'Eliminatórias da Euro 2028'`);
  await page.goto(`${s.origin}/edition/${id}`);
  await page.getByRole('heading', { level: 1, name: 'Eliminatórias da Euro 2028' }).waitFor();
  await visible(page, 'espera equipes que ainda disputam outro torneio');
  for (const title of ['Grupo G, março', 'Grupo H']) await page.getByRole('heading', { name: title, exact: true }).waitFor();
  assert.equal(await page.getByText(/grupo_|quartas_/).count(), 0, 'nenhum código aparece');
  if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}-euro.png`, fullPage: true });
  await page.locator('table.league').getByRole('link', { name: 'GRE' }).click();
  await page.getByRole('heading', { level: 1, name: 'GRE' }).waitFor();
  assert.ok(page.url().includes('/nation/'));
});
