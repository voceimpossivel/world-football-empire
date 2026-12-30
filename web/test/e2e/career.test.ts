import test from 'node:test';
import assert from 'node:assert/strict';
import { smallUniverse } from '../../../backend/src/app/universe/generate.ts';
import { audit, visible, world } from './stack.ts';

test('carreira real: aparece com as lacunas à vista, e nunca em atleta inventado', async (t) => {
  const s = await world(t, '2027-01-11', { ...smallUniverse, clubsPerDivision: 4, squads: { men_first: 22, men_u20: 20, men_u17: 20 } }), club = s.u.clubIds[0]!;
  const player = await s.one(`SELECT m.player_id::text v FROM academy.squad_member m JOIN clubs.team t ON t.id = m.team_id WHERE t.club_id = $1 AND t.category = 'men_first' ORDER BY m.player_id LIMIT 1`, [club]);
  const page = await s.signedIn('coach0', { viewport: { width: 320, height: 700 } });
  await page.goto(`${s.origin}/player/${player}`);
  await visible(page, 'Estatísticas');
  assert.equal(await page.getByRole('heading', { name: 'Carreira antes do jogo' }).count(), 0, 'atleta inventado não tem carreira real');

  // O mundo de teste só tem gente inventada: a carreira entra na resposta para conferir a tela.
  const spell = (name: string, from: number | null, to: number | null, matches: number | null, clubId: string | null = null) => ({ name, country: 'BRA', clubId, loan: false, from, to, matches, goals: matches });
  let position = 'ST';
  await page.route('**/v1/players/*', async (r) => {
    const got = await r.fetch(), body = await got.json();
    await r.fulfill({ response: got, json: { ...body, position, career: { readOn: '2026-12-30', source: 'https://www.wikidata.org/wiki/Q1', clubs: [spell('Clube Um', 2001, 2001, 0), spell('Clube Dois', null, null, null), spell('Clube Três', 2005, null, 7), spell('Clube Atual', 2026, null, 3, body.club.id)],
      national: [{ country: 'ENG', level: 'U20', from: 2003, to: 2004, matches: 2, goals: null }], lastSeason: { leagues: [], assists: 4, cleanSheets: null }, titles: [{ name: 'Libertadores', team: 'Clube Atual', years: [2020, 2021] }], honours: [{ name: 'Bola de Prata', years: [2022, 2024] }] } } });
  });
  await page.reload();
  await visible(page, 'Carreira antes do jogo');
  const clubs = (await page.locator('.spells').first().locator('li').allTextContents()).map((x) => x.replaceAll('\u00a0', ' '));
  assert.deepEqual(clubs, ['desde 2026, atualClube AtualBrasil, jogos: 3, gols: 3', 'chegou em 2005Clube TrêsBrasil, jogos: 7, gols: 7', 'sem dataClube DoisBrasil', '2001Clube UmBrasil, jogos: 0, gols: 0']);
  await visible(page, /Onde não aparecem jogos, a fonte não informa/);
  assert.deepEqual(await page.locator('.titles li').allTextContents(), ['LibertadoresClube Atual2020 · 2021']);
  await visible(page, /Pelo menos estes/);
  await page.getByRole('link', { name: 'Ver na Wikidata' }).waitFor();
  await visible(page, 'Inglaterra, sub-20'); await visible(page, '2022 e 2024');
  assert.deepEqual(await audit(page, 'carreira 320'), []);
  // Goleiro sem gol não precisa ler "gols: 0"; o gol que ele fez continua à vista.
  position = 'GK';
  await page.reload();
  await visible(page, 'Carreira antes do jogo');
  assert.deepEqual((await page.locator('.spells').first().locator('.spell-did').allTextContents()).map((x) => x.replaceAll('\u00a0', ' ')), ['Brasil, jogos: 3, gols: 3', 'Brasil, jogos: 7, gols: 7', 'Brasil', 'Brasil, jogos: 0']);
  assert.deepEqual(s.problems, []);
});
