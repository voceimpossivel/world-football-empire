import test from 'node:test';
import assert from 'node:assert/strict';
import { advanceDay } from '../../../backend/src/app/world/clock.ts';
import { toast, visible, world } from './stack.ts';

/** O ciclo que importa a quem comanda: o que foi salvo no painel entra em campo, o motor C++ joga e o resultado volta às telas. */
test('dia de jogo: a escalação e as ordens salvas são as que o motor real jogou, e o placar chega à tabela', { timeout: 120_000 }, async (t) => {
  const real = process.env['WFE_MATCH_RUNNER'];
  assert.ok(real, 'compile o motor: scripts/check.sh interface');
  const s = await world(t, '2027-01-12');
  const club = s.u.clubIds[0]!;
  const team = await s.one(`SELECT id v FROM clubs.team WHERE club_id = $1 AND category = 'men_first'`, [club]);
  await s.db.query(`UPDATE clubs.club SET control = 'human' WHERE id = $1`, [club]);
  await s.db.query(`INSERT INTO permissions.club_role (user_id, club_id, role) VALUES ($1,$2,'coach')`, [s.s.users[0], club]);
  // Só o jogo do clube interessa ao motor real; os dias anteriores seguem no motor falso.
  const day = await s.one(`SELECT min(world_day)::text v FROM calendar.fixture WHERE $1 IN (home_team_id, away_team_id) AND world_day >= '2027-01-12'`, [team]);
  for (let d = '2027-01-12'; d < day; d = (await advanceDay(s.db, s.u.universeId)).day);

  const page = await s.signedIn('coach0');
  await page.goto(`${s.origin}/club/${club}/lineup`);
  await page.getByRole('button', { name: 'Limpar o campo' }).click();
  await page.getByRole('button', { name: 'Preencher titulares e reservas' }).click();
  const selects = page.locator('.field-map select');
  const values = () => selects.evaluateAll((l) => l.map((x) => (x as HTMLSelectElement).value));
  for (const select of await selects.all()) if (!(await select.inputValue())) {
    const taken = await values();
    const free = await select.locator('option').evaluateAll((l) => l.map((x) => (x as HTMLOptionElement).value).filter(Boolean));
    await select.selectOption(free.find((v) => !taken.includes(v))!);
  }
  await page.getByLabel('Formação').selectOption('3-5-2');
  for (const [order, key] of [['altura da defesa', 'End'], ['intensidade', 'Home']] as const) {
    await page.getByLabel(`Definir ${order}`).check();
    await page.getByRole('slider', { name: order }).press(key);
  }
  const chosen = await values();
  await page.getByRole('button', { name: 'Salvar escalação' }).click();
  await toast(page).getByText('Escalação salva.').waitFor();

  process.env['WFE_MATCH_RUNNER'] = real;
  await advanceDay(s.db, s.u.universeId);

  const match = (await s.db.query<{ id: string; side: 0 | 1; home: number; away: number }>(
    `SELECT m.id, (f.away_team_id = $1)::int side, m.home_score home, m.away_score away FROM matches.match m JOIN calendar.fixture f ON f.id = m.fixture_id WHERE f.world_day = $2 AND $1 IN (f.home_team_id, f.away_team_id) AND m.status = 'completed'`, [team, day])).rows[0]!;
  assert.notEqual(await s.one(`SELECT engine_build v FROM matches.match WHERE id = $1`, [match.id]), 'fake-linux', 'quem jogou foi o motor de verdade');
  // Tipos 0, 1 e 3: formação, altura da defesa e intensidade, todas antes do apito.
  const orders = (await s.db.query<{ type: number; a: number; tick: string }>(`SELECT type, a, received_tick::text tick FROM matches.command WHERE match_id = $1 AND side = $2 AND NOT helper ORDER BY type`, [match.id, match.side])).rows;
  assert.deepEqual(orders, [{ type: 0, a: 2, tick: '0' }, { type: 1, a: 100, tick: '0' }, { type: 3, a: 0, tick: '0' }]);
  // Sem ninguém mexendo ao vivo, a comissão prepara as trocas: fora as ordens salvas, só substituições.
  const helper = (await s.db.query<{ type: number }>('SELECT type FROM matches.command WHERE match_id = $1 AND side = $2 AND helper', [match.id, match.side])).rows;
  assert.ok(helper.length > 0 && helper.every((c) => c.type === 4), JSON.stringify(helper));

  await page.goto(`${s.origin}/club/${club}/fixtures`);
  await page.locator(`a.score[href="/match/${match.id}"]`).click();
  await visible(page, `${match.home}–${match.away}`);
  await visible(page, 'Início de jogo');
  const links = await page.locator('.roster').nth(match.side).locator('a').evaluateAll((l) => l.map((x) => x.getAttribute('href')!.split('/').pop()!));
  // A tela mostra quem está em campo agora: os onze salvos, com cada substituição da partida na vaga de quem saiu.
  const line = (await s.db.query<{ i: number; p: string }>('SELECT roster_index i, player_id::text p FROM matches.lineup WHERE match_id = $1 AND side = $2 ORDER BY 1', [match.id, match.side])).rows;
  assert.deepEqual(line.slice(0, 11).map((x) => x.p), chosen, 'os onze da súmula são os onze salvos, na mesma ordem');
  // O pé da ficha vai gravado na súmula: é com ele que o replay e a retomada jogam a mesma partida.
  assert.equal(await s.one(`SELECT count(*)::int v FROM matches.lineup l JOIN players.player p ON p.id = l.player_id
    WHERE l.match_id = $1 AND l.foot IS DISTINCT FROM CASE p.preferred_foot WHEN 'left' THEN -1 WHEN 'right' THEN 1 END`, [match.id]), 0);
  const field = line.slice(0, 11).map((x) => x.i);
  for (const e of (await s.db.query<{ detail: string }>(`SELECT detail FROM matches.match_event WHERE match_id = $1 AND side = $2 AND type = 'substitution' ORDER BY ordinal`, [match.id, match.side])).rows) {
    const out = Number(/out=(\d+)/.exec(e.detail)![1]), into = Number(/in=(\d+)/.exec(e.detail)![1]);
    if (field.includes(out)) field[field.indexOf(out)] = into;
  }
  assert.deepEqual(links.slice(0, 11), field.map((i) => line[i]!.p), 'em campo: os onze salvos e as trocas da partida');
  const goals = await page.locator('.events .goal').count();
  assert.equal(goals, match.home + match.away, 'cada gol do placar está nos lances');

  // A tabela mostra o jogo: a conta do servidor, não uma da tela.
  const edition = await s.db.query<{ id: string }>(`SELECT e.edition_id id FROM competitions.entry e WHERE e.team_id = $1`, [team]);
  const mine = match.side ? match.away : match.home, theirs = match.side ? match.home : match.away;
  await page.goto(`${s.origin}/edition/${edition.rows[0]!.id}`);
  const row = page.locator('tbody tr', { has: page.locator(`a[href="/club/${club}"]`) });
  await row.waitFor();
  const cells = await row.locator('td').allTextContents();
  assert.ok(cells.includes(String(mine > theirs ? 3 : mine === theirs ? 1 : 0)), cells.join(' | '));

  // Os destaques do campeonato são os da súmula: cada gol com o autor que o motor registrou.
  await page.getByRole('link', { name: 'Destaques' }).click();
  await page.getByText(/^Jogos disputados neste mundo: /).waitFor();
  const authors = (await s.db.query<{ id: string }>(`SELECT DISTINCT l.player_id::text id FROM matches.match_event e JOIN matches.lineup l ON l.match_id = e.match_id AND l.side = e.side AND l.roster_index = substring(e.detail FROM '(?:^| )player=(\\d+)')::int WHERE e.match_id = $1 AND e.type = 'goal' AND e.detail !~ 'own=1'`, [match.id])).rows.map((r) => r.id);
  const listed = await page.locator('.board a[href^="/player/"]').evaluateAll((l) => l.map((x) => x.getAttribute('href')!.split('/').pop()!));
  for (const id of authors) assert.ok(listed.includes(id), `autor ${id} fora da lista`);

  // A rodada mostra o mesmo placar, e o jogo do clube leva à súmula.
  await page.getByRole('link', { name: 'Jogos', exact: true }).last().click();
  const pick = page.getByLabel('Rodada ou fase');
  await pick.waitFor();
  const round = await s.one(`SELECT f.round::text v FROM calendar.fixture f JOIN matches.match m ON m.fixture_id = f.id WHERE m.id = $1`, [match.id]);
  await pick.selectOption(round);
  await page.locator(`.day-games .own a.score[href="/match/${match.id}"]`).getByText(`${match.home}–${match.away}`).waitFor();

  // Do menu chega-se a este campeonato pela lista do mundo.
  await page.getByRole('link', { name: 'Campeonatos do mundo' }).click();
  await page.getByLabel('Universo').selectOption(s.u.universeId);
  const search = page.getByLabel('Procurar campeonato');
  await search.fill('zzz');
  await visible(page, 'Nenhum campeonato com esse nome.');
  await search.fill('');
  await page.locator(`.champs a[href="/edition/${edition.rows[0]!.id}"]`).click();
  await row.waitFor();
  assert.deepEqual(s.problems, []);
});
