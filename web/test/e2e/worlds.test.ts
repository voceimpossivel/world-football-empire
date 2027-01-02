/** Mundos de pessoas: começar um solo pela tela, e duas pessoas no mesmo mundo, cada uma no seu navegador. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { stepUniverse, Pacer } from '../../../backend/src/app/world/pacer.ts';
import { paceFor } from '../../../backend/src/app/universe/requests.ts';
import { foundUniverse } from '../../../backend/src/app/world/found.ts';
import { smallUniverse } from '../../../backend/src/app/universe/generate.ts';
import { registerWorld } from '../../../backend/src/modules/permissions/contract.ts';
import { setPace } from '../../../backend/src/modules/world/contract.ts';
import { inTx } from '../../../backend/src/platform/db.ts';
import { audit, stack, toast, visible } from './stack.ts';

const shot = async (page: import('playwright-core').Page, name: string) => { if (process.env['SHOT']) await page.screenshot({ path: `${process.env['SHOT']}-${name}.png`, fullPage: true }); };
const PHONE = { viewport: { width: 390, height: 844 } }, SMALL = { width: 320, height: 700 };

test('começar um solo: cria o mundo pela tela, escolhe o clube e manda no tempo', async (t) => {
  const s = await stack(t), looks: string[] = [];
  await s.db.query('DELETE FROM permissions.club_role WHERE user_id = $1', [s.s.users[1]]);
  const page = await s.signedIn('coach1', PHONE);
  process.env['WFE_MATCH_RUNNER'] = new URL('../../../backend/test/fake-engine.mjs', import.meta.url).pathname;
  await shot(page, 'inicio');
  assert.equal(await page.getByRole('link', { name: 'Jogar solo' }).getAttribute('href'), '/worlds/new/solo');
  assert.equal(await page.getByRole('link', { name: 'Jogar com amigos' }).getAttribute('href'), '/worlds/new/shared');
  await page.goto(`${s.origin}/worlds`);
  await page.getByRole('heading', { level: 1, name: 'Seus mundos' }).waitFor();
  looks.push(...await audit(page, 'seus mundos'));
  await shot(page, 'formas');
  await page.getByRole('link', { name: 'Começar um solo' }).click();
  await page.getByLabel('Nome do mundo').fill('Minha carreira');
  assert.equal(await page.getByLabel('Quantas pessoas cabem').count(), 0);
  await page.getByText('Somar mais ligas (opcional)').click();
  await page.getByLabel('Buscar país').fill('croa');
  await page.getByLabel('Croácia', { exact: true }).check();
  await visible(page, '2.010 clubes · 1 ligas extras');
  await page.getByText('Somar mais ligas (opcional)').click();
  looks.push(...await audit(page, 'novo mundo'));
  await shot(page, 'novo');
  await page.getByRole('button', { name: 'Criar mundo solo' }).click();
  await visible(page, /Criando Minha carreira/);
  await shot(page, 'criando');
  await page.getByRole('link', { name: 'Escolher meu clube' }).click({ timeout: 100_000 });
  await visible(page, /Minha carreira: hoje é/);
  const club = page.locator('tbody th a').first(), name = (await club.innerText()).trim();
  await club.click();
  await page.getByRole('button', { name: /Assumir/ }).first().click();
  await page.getByRole('dialog').getByRole('button', { name: /Assumir/ }).click();
  const bar = page.getByRole('region', { name: 'Andamento de Minha carreira' });
  await bar.waitFor();
  looks.push(...await audit(page, 'clube com a faixa'));
  await shot(page, 'faixa');
  // O dia fechando, como o servidor o conta: o meu placar já aparece, o resto ainda está sendo jogado.
  const closing = (locked: boolean, mine: boolean) => page.route('**/v1/worlds', async (route) => {
    const answer = await route.fetch(), body = await answer.json() as { worlds: { closing: unknown; matchToday: boolean }[] };
    for (const w of body.worlds) { w.matchToday = true; w.closing = { locked, played: 120, total: 375, mine: mine ? { id: '1', home: 'Alfa', away: 'Beta', homeScore: 2, awayScore: 1, outcome: 'won', competition: null } : null }; }
    await route.fulfill({ response: answer, json: body });
  });
  await closing(true, false);
  await page.reload();
  await bar.getByText('O dia está fechando: 120 de 375 jogos.').waitFor();
  assert.equal(await bar.locator('button').count(), 0, 'fechando, não há o que avançar');
  assert.equal(await page.locator('.day-score').count(), 0);
  assert.equal(await page.getByRole('heading', { name: 'O que fazer agora' }).count(), 0, 'nem o que decidir');
  // O placar chega sem a pessoa recarregar.
  await page.unroute('**/v1/worlds');
  await closing(true, true);
  await bar.locator('.day-score', { hasText: 'Alfa 2 × 1 Beta' }).waitFor({ timeout: 3000 });
  await bar.locator('.day-score', { hasText: 'Ver o resumo do jogo' }).waitFor();
  looks.push(...await audit(page, 'dia fechando'));
  await shot(page, 'fechando');
  await page.unroute('**/v1/worlds');
  await page.reload();
  await bar.getByRole('button', { name: /Avançar um dia|Jogar a partida|Ir até/ }).first().waitFor();
  const u = (await s.db.query<{ id: string; day: string }>(`SELECT id, current_day::text "day" FROM world.universe WHERE kind = 'custom'`)).rows[0]!;
  assert.equal(await stepUniverse(s.db, u.id), 'idle', 'sem ordem o mundo não anda');
  await bar.getByRole('button', { name: /Avançar um dia|Jogar a partida/ }).click();
  await bar.getByText(/Avançando até|Dia de jogo em andamento/).waitFor();
  let step = await stepUniverse(s.db, u.id);
  if (step === 'waiting') {
    // O clube joga hoje: a tela abre a partida sozinha. Sem servidor ao vivo neste teste, o prazo a encerra.
    await page.waitForURL(/\/match\/\d+$/);
    await shot(page, 'dia-de-jogo');
    await inTx(s.db, async (tx) => { await tx.query('SET LOCAL session_replication_role = replica'); await tx.query(`UPDATE matches.kickoff SET kickoff_at = kickoff_at - interval '1 hour', deadline_at = clock_timestamp()`); });
    step = await stepUniverse(s.db, u.id);
  }
  assert.equal(step, 'closed');
  // A tela da partida não tem a faixa do mundo: volta ao clube.
  if (/\/match\//.test(page.url())) await page.goBack();
  await bar.getByRole('button', { name: /Avançar um dia|Jogar a partida/ }).waitFor({ timeout: 15_000 });
  assert.notEqual((await s.db.query<{ day: string }>('SELECT current_day::text "day" FROM world.universe WHERE id = $1', [u.id])).rows[0]!.day, u.day);
  await page.goto(`${s.origin}/worlds`);
  await page.getByRole('link', { name: `Abrir ${name}` }).waitFor();
  await page.getByRole('button', { name: 'Fechar mundo' }).click();
  // Sem digitar a palavra, não fecha.
  const dialog = page.getByRole('dialog'), yes = dialog.getByRole('button', { name: 'Fechar mundo' });
  assert.ok(await yes.isDisabled());
  await dialog.getByLabel('Digite FECHAR para confirmar').fill('fechar');
  looks.push(...await audit(page, 'fechar mundo'));
  await shot(page, 'fechar');
  await yes.click();
  await toast(page).getByText('Feito.').waitFor();
  await page.getByRole('link', { name: `Abrir ${name}` }).waitFor({ state: 'detached' });
  // Foi engano: o anfitrião reabre e o clube volta junto.
  await page.getByRole('button', { name: 'Reabrir mundo' }).waitFor();
  looks.push(...await audit(page, 'mundo fechado'));
  await shot(page, 'fechado');
  await page.getByRole('button', { name: 'Reabrir mundo' }).click();
  await page.getByRole('link', { name: `Abrir ${name}` }).waitFor();
  assert.deepEqual([looks, s.problems, s.logged], [[], [], []]);
});

test('duas pessoas: o convite passa pelo login, cada uma pega um clube, e o dia só passa com as duas prontas', async (t) => {
  process.env['WFE_MATCH_RUNNER'] = new URL('../../../backend/test/fake-engine.mjs', import.meta.url).pathname;
  const s = await stack(t), looks: string[] = [];
  const u = (await foundUniverse(s.db, { ...smallUniverse, countries: 1, confederations: 1 }, 5, { name: 'Liga da turma', kind: 'custom' })).universeId;
  await inTx(s.db, async (tx) => { await registerWorld(tx, { universeId: u, mode: 'shared', hostUserId: s.s.users[0]!, maxMembers: 4 }); await setPace(tx, u, paceFor(null)); });
  const pacer = new Pacer(s.db, { onError: (_, e) => s.logged.push(e) });
  pacer.start(300);
  t.after(() => pacer.stop());

  const host = await s.signedIn('coach0');
  await host.goto(`${s.origin}/worlds`);
  await host.getByRole('button', { name: 'Criar convite' }).click();
  const link = await host.locator('.invite-link').innerText();
  assert.match(link, /\/join\/[2-9A-Z]{8}$/);
  await visible(host, /Vence em \d+ dias, no relógio de verdade/);
  looks.push(...await audit(host, 'convite aberto'));
  await shot(host, 'convite');

  // O amigo abre o link sem estar logado: entra na conta e cai no convite.
  const friend = await s.open(new URL(link).pathname, PHONE);
  await visible(friend, /recebeu um convite/);
  await shot(friend, 'convite-login');
  // O convite abre em criar conta; este amigo já tem uma.
  await friend.getByRole('button', { name: 'Já tenho conta' }).click();
  await s.enter(friend, 'coach1');
  await friend.getByRole('heading', { name: 'Liga da turma' }).waitFor();
  looks.push(...await audit(friend, 'convite'));
  await shot(friend, 'convite-amigo');
  await friend.getByRole('button', { name: 'Entrar no mundo' }).click();
  await visible(friend, /Liga da turma: hoje é/);
  await host.getByText('Pessoas: 2 de 4').waitFor({ timeout: 15_000 });
  // Sem clube ainda, o início já diz em que mundo a pessoa está e quem está nele.
  await friend.goto(`${s.origin}/`);
  await visible(friend, /Você está no mundo Liga da turma/);
  await friend.locator('.who li').getByText('coach0').waitFor({ timeout: 15_000 });
  await friend.getByRole('link', { name: 'Escolher um clube' }).waitFor();
  assert.equal(await friend.locator('.doors').isVisible(), false, 'o clube de outro mundo fica recolhido');
  assert.equal(await friend.getByRole('link', { name: 'Ir para a partida' }).count(), 0, 'nem aviso de partida de outro mundo');
  await shot(friend, 'inicio-sem-clube');

  const take = async (page: typeof host, n: number) => {
    await page.goto(`${s.origin}/universes/${u}`);
    await page.locator('tbody th a').nth(n).click();
    await page.getByRole('button', { name: /Assumir/ }).first().click();
    await page.getByRole('dialog').getByRole('button', { name: /Assumir/ }).click();
    await page.locator('.world-bar').waitFor();
  };
  await take(host, 0); await take(friend, 1);
  // No celular, fora do Início, a faixa é uma linha: abre no toque. E a barra de baixo volta ao último clube, mesmo depois de recarregar.
  const theirs = friend.url().match(/\/club\/\d+/)?.[0] ?? (await friend.getByRole('navigation').getByRole('link', { name: 'Elenco' }).last().getAttribute('href'))!.replace(/\/squad.*$/, '');
  await friend.goto(`${s.origin}${theirs}/squad`);
  await friend.locator('.world-bar.compact .world-line').click();
  await friend.getByRole('button', { name: /Recolher/ }).click();
  await friend.locator('.world-bar.compact').waitFor();
  await friend.goto(`${s.origin}/`);
  await friend.locator('.world-bar').first().waitFor();
  assert.ok((await friend.getByRole('navigation').getByRole('link', { name: 'Elenco' }).last().getAttribute('href'))!.startsWith(theirs), 'volta ao último clube usado');
  const day = async () => (await s.db.query<{ day: string }>('SELECT current_day::text "day" FROM world.universe WHERE id = $1', [u])).rows[0]!.day, before = await day();
  const go = (page: typeof host) => page.locator('.world-bar').getByRole('button', { name: /Avançar um dia|Jogar a partida/ });
  await host.locator('.world-bar').getByText('0 de 2 prontos.').waitFor();
  await visible(host, /o dia espera os outros por no máximo 30 minutos/);
  await shot(host, 'antes');
  await host.setViewportSize(PHONE.viewport);
  await host.goto(s.origin);
  await host.locator('.who li').getByText(/Disponível · ainda não avançou o dia/).waitFor({ timeout: 15_000 });
  await shot(host, 'amigos-celular');
  looks.push(...await audit(host, 'início com amigos a 390'));
  await host.setViewportSize({ width: 1280, height: 800 });
  // Quem está no mundo, quem está conectado e de quem se espera aparecem junto do botão de avançar.
  await visible(host, '2 de 2 online.');
  // A linha do amigo, com o clube que ele pegou, chega na próxima releitura.
  await host.locator('.who li').getByText(/Disponível · ainda não avançou o dia/).waitFor({ timeout: 15_000 });
  await go(host).click();
  await host.locator('.world-bar').getByText(/Você está pronto\. Falta: coach1/).waitFor();
  await friend.locator('.world-bar').getByText(/Esperando você\. Já prontos: coach0/).waitFor({ timeout: 15_000 });
  await visible(friend, /Se alguém não responder, o dia anda em \d+ minutos/);
  await visible(host, /Se alguém não responder, o dia anda em \d+ minutos/);
  await friend.locator('.world-bar').getByText('1 de 2 prontos.').waitFor();
  await host.setViewportSize({ width: 390, height: 844 });
  await shot(host, 'esperando-quem-pediu');
  await shot(friend, 'esperando');
  assert.equal(await day(), before);
  await go(friend).click();
  await friend.locator('.world-now strong').filter({ hasNotText: new Intl.DateTimeFormat('pt-BR', { dateStyle: 'medium', timeZone: 'UTC' }).format(new Date(before)) }).waitFor({ timeout: 20_000 });
  assert.ok(await day() > before);

  // Quem sumiu e volta vê o que aconteceu, até dizer que leu.
  await host.goto(`${s.origin}/worlds`);
  await host.getByRole('button', { name: 'Marcar coach1 como ausente' }).click();
  await host.getByRole('button', { name: 'Voltar a esperar por coach1' }).waitFor();
  const gone = await day();
  await s.db.query(`INSERT INTO squad.quarrel (universe_id, club_id, player_id, happened_on) SELECT c.universe_id, c.club_id, c.player_id, u.current_day FROM permissions.club_role r JOIN contracts.contract c ON c.club_id = r.club_id JOIN world.universe u ON u.id = c.universe_id WHERE r.universe_id = $1 AND r.user_id = $2 LIMIT 1`, [u, s.s.users[1]]);
  // Só o anfitrião pede, e o dia passa.
  await host.goto(`${s.origin}/`);
  await host.locator('.world-bar').getByRole('button', { name: /Avançar um dia|Só o resultado|Jogar a partida/ }).first().click();
  await host.locator('.world-now strong').filter({ hasNotText: new Intl.DateTimeFormat('pt-BR', { dateStyle: 'medium', timeZone: 'UTC' }).format(new Date(gone)) }).waitFor({ timeout: 30_000 });
  await host.goto(`${s.origin}/worlds`);
  await host.getByRole('button', { name: 'Voltar a esperar por coach1' }).click();
  await host.getByRole('button', { name: 'Marcar coach1 como ausente' }).waitFor();
  // A amiga só vê o resumo de volta ao abrir o jogo de novo: recarrega antes de esperar o botão.
  await friend.goto(`${s.origin}/`);
  const read = friend.locator('.world-bar').getByRole('button', { name: 'Já li' });
  await read.waitFor({ timeout: 20_000 });
  looks.push(...await audit(friend, 'resumo de volta'));
  await shot(friend, 'resumo-de-volta');
  await read.click();
  await read.waitFor({ state: 'detached' });

  // Celular estreito, com o mundo cheio de gente e de botões.
  await host.goto(`${s.origin}/worlds`);
  await host.getByText('Configurações do mundo').click();
  await host.setViewportSize(SMALL);
  looks.push(...await audit(host, 'mundo a 320 px'));
  await shot(host, 'mundo-320');
  await host.setViewportSize({ width: 1280, height: 800 });
  await shot(host, 'mundo');
  await host.getByLabel('Tempo limite do dia').selectOption('30');
  await toast(host).getByText('Configuração salva.').waitFor();
  assert.equal((await s.db.query<{ h: number }>('SELECT wait_minutes h FROM permissions.private_world')).rows[0]!.h, 30);
  await host.getByLabel('Como o tempo passa').selectOption('60');
  await toast(host).getByText('Configuração salva.').waitFor();
  await host.getByRole('button', { name: 'Pausar o mundo' }).click();
  await host.getByRole('button', { name: 'Continuar o mundo' }).waitFor();

  // Tirado: o mundo some da tela do amigo, e o link antigo não serve mais.
  await host.getByRole('button', { name: 'Tirar coach1 do mundo' }).click();
  await host.getByRole('dialog').getByRole('button', { name: 'Tirar', exact: true }).click();
  await host.getByText('Pessoas: 1 de 4').waitFor();
  await friend.goto(link);
  await visible(friend, 'Este convite não vale mais.');
  assert.deepEqual([looks, s.problems, s.logged], [[], [], []]);
});
