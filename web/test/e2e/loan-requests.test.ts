import test from 'node:test';
import assert from 'node:assert/strict';
import { advanceDay } from '../../../backend/src/app/world/clock.ts';
import { smallUniverse } from '../../../backend/src/app/universe/generate.ts';
import { audit, toast, visible, world, openCards } from './stack.ts';

test('pedido de empréstimo de outro clube: aviso, condições, recusar e aceitar', async (t) => {
  const s = await world(t, '2027-01-11', { ...smallUniverse, clubsPerDivision: 4, squads: { men_first: 24, men_u20: 22, men_u17: 20 } }), club = s.u.clubIds[0]!;
  await s.db.query(`UPDATE clubs.club SET control = 'human' WHERE id = $1`, [club]);
  for (const [i, role] of ['owner', 'finance_director'].entries()) await s.db.query('INSERT INTO permissions.club_role (user_id, club_id, role) VALUES ($1,$2,$3)', [s.s.users[i], club, role]);
  // Clube da IA só pede em certos dias: aqui os pedidos entram na resposta, e o envio é conferido campo a campo.
  const ask = (n: string, name: string, subsidyCents: string) => ({ requestId: n, contractId: `9${n}`, player: { id: n, name, position: 'ST', age: 19 }, category: 'men_u20', host: { id: s.u.clubIds[1]!, name: 'Clube Vizinho', shortName: 'VIZ', colours: { main: '#123456', second: '#ffffff' } }, reputation: 40, askedOn: '2027-01-10', answerUntil: '2027-01-17', role: 'starter', startsOn: '2027-01-12', endsOn: '2027-12-30', hostPaysCentsMonth: '500000', subsidyCents });
  let asks = [ask('1', 'Garoto Um', '0'), ask('2', 'Garoto Dois', '1234500')];
  const sent: [string, unknown][] = [];
  const mock = async (page: Awaited<ReturnType<typeof s.signedIn>>) => {
    await page.route('**/v1/clubs/*/loans', async (r) => { const got = await r.fetch(); await r.fulfill({ response: got, json: { ...await got.json(), requests: asks } }); });
    for (const what of ['decline-loan', 'loan']) await page.route(`**/v1/clubs/*/players/*/${what}`, async (r) => { const id = r.request().url().split('/').at(-2)!; sent.push([`${what} ${id}`, r.request().postDataJSON()]); asks = asks.filter((x) => x.player.id !== id); await r.fulfill({ status: 200, json: {} }); });
  };
  const page = await s.signedIn('coach0', { viewport: { width: 390, height: 844 } }), dialog = page.getByRole('dialog');
  await openCards(page);
  await mock(page);
  await page.goto(`${s.origin}/club/${club}`);
  await visible(page, /pediram emprestado Garoto Um e Garoto Dois\. Responda até 17 de jan\. de 2027/);
  await page.getByRole('link', { name: 'Ver pedidos' }).click();
  await visible(page, 'Pedidos de empréstimo');
  const cards = page.locator('.prospect');
  assert.match((await cards.nth(0).locator('.prospect-say').textContent())!, /Eles pagam todo o salário\.$/);
  assert.match((await cards.nth(1).locator('.prospect-say').textContent())!.replaceAll('\u00a0', ' '), /O clube economiza 5\.000 por mês na folha\. Seu clube paga 12\.345 agora/);
  const looks = await audit(page, 'pedidos 390');
  if (process.env['WFE_SHOTS']) { await page.waitForTimeout(1500); await page.screenshot({ path: `${process.env['WFE_SHOTS']}/pedidos.png` }); }

  await page.getByRole('button', { name: 'Recusar: Garoto Um, Clube Vizinho' }).click();
  await dialog.getByRole('button', { name: 'Recusar' }).click();
  await toast(page).getByText('Pedido do Clube Vizinho por Garoto Um recusado.').waitFor();
  await page.getByRole('button', { name: 'Aceitar: Garoto Dois, Clube Vizinho' }).click();
  await visible(page, 'Emprestar Garoto Dois ao Clube Vizinho?');
  looks.push(...await audit(page, 'aceitar 390'));
  if (process.env['WFE_SHOTS']) await page.screenshot({ path: `${process.env['WFE_SHOTS']}/aceitar.png` });
  await dialog.getByRole('button', { name: 'Aceitar' }).click();
  await toast(page).getByText('Garoto Dois joga pelo Clube Vizinho a partir de 12 de jan. de 2027.').waitFor();
  assert.deepEqual(sent, [['decline-loan 1', { requestId: '1' }], ['loan 2', { contractId: '92', hostClubId: s.u.clubIds[1]!, subsidyCents: '1234500' }]]);
  assert.equal(await page.getByRole('heading', { name: 'Pedidos de empréstimo' }).count(), 0, 'sem pedido, não ocupa a tela');

  // Quem não decide contratos vê o pedido e não responde, nem recebe o aviso.
  asks = [ask('3', 'Garoto Três', '0')];
  const reader = await s.signedIn('coach1', { viewport: { width: 320, height: 700 } });
  await openCards(reader);
  await mock(reader);
  await reader.goto(`${s.origin}/club/${club}/contracts`);
  await visible(reader, 'Garoto Três');
  assert.equal(await reader.getByRole('button', { name: /^(Aceitar|Recusar)/ }).count(), 0);
  looks.push(...await audit(reader, 'pedidos 320'));
  assert.deepEqual(looks, []);
  assert.deepEqual(s.problems, []);
});

test('pedido de verdade: o clube da IA pede, recusar tira da lista, aceitar empresta', async (t) => {
  const s = await world(t, '2027-01-11', { ...smallUniverse, countries: 1, confederations: 1, clubsPerDivision: 6, squads: { men_first: 24, men_u20: 24, men_u17: 20 } });
  // O clube de maior reputação: só clube igual ou menor pede atleta dele.
  const club = await s.one('SELECT id::text v FROM clubs.club ORDER BY reputation DESC, id LIMIT 1', []);
  await s.db.query(`UPDATE clubs.club SET control = 'human' WHERE id = $1`, [club]);
  await s.db.query(`INSERT INTO permissions.club_role (user_id, club_id, role) VALUES ($1,$2,'owner')`, [s.s.users[0], club]);
  // A uma pessoa só pedem quem tem contrato para o ano seguinte: sem isto, o mundo pequeno fica com um pedido só.
  await s.db.query(`UPDATE contracts.contract SET period = daterange(lower(period), '2029-01-01') WHERE club_id = $1 AND upper(period) = '2028-01-01'`, [club]);
  const page = await s.signedIn('coach0', { viewport: { width: 390, height: 844 } }), dialog = page.getByRole('dialog');
  await openCards(page);
  await page.goto(`${s.origin}/club/${club}/contracts`);
  await visible(page, 'Folha salarial');
  assert.equal(await page.getByRole('heading', { name: 'Pedidos de empréstimo' }).count(), 0);
  // Os clubes olham o mercado uma vez por semana; três semanas bastam para dois pedidos.
  let day = '2027-01-11';
  const wait = async () => { for (const last = day; day < '2027-02-12';) { day = (await advanceDay(s.db, s.u.universeId)).day; if (day > last && Number(await s.one('SELECT count(*)::text v FROM transfers.loan_request WHERE declined_on IS NULL AND asked_on = $1::date - 1', [day]))) break; } await page.reload(); await visible(page, 'Pedidos de empréstimo'); };
  await wait();
  const first = page.locator('.prospect').first(), who = (await first.locator('h3').textContent())!, host = (await first.locator('.loan-at .club-name > span').last().textContent())!;
  if (process.env['WFE_SHOTS']) { await page.waitForTimeout(1500); await page.screenshot({ path: `${process.env['WFE_SHOTS']}/pedido-real.png` }); }
  await page.getByRole('button', { name: `Recusar: ${who}, ${host}` }).click();
  await dialog.getByRole('button', { name: 'Recusar' }).click();
  await toast(page).getByText(`Pedido do ${host} por ${who} recusado.`).waitFor();
  assert.equal(await page.getByRole('button', { name: `Aceitar: ${who}, ${host}` }).count(), 0);

  if (!(await page.locator('.prospect').getByRole('button', { name: /^Aceitar/ }).count())) await wait();
  const accept = page.getByRole('button', { name: /^Aceitar/ }).first(), taken = /^Aceitar: (.*), (.*)$/.exec((await accept.getAttribute('aria-label'))!)!;
  assert.notEqual(taken[1], who, 'quem foi negado não é pedido de novo logo em seguida');
  await accept.click();
  await dialog.getByRole('button', { name: 'Aceitar' }).click();
  await toast(page).getByText(new RegExp(`^${taken[1]} joga pelo ${taken[2]} a partir de`)).waitFor();
  assert.equal(await s.one(`SELECT p.full_name v FROM transfers.loan l JOIN players.player p ON p.id = l.player_id WHERE l.owner_club_id = $1`, [club]), taken[1]);
  await visible(page, 'Emprestados neste ano');
  assert.deepEqual(s.problems, []);
});
