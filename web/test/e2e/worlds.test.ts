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
import { answerTransfer, proposeTransfer } from '../../../backend/src/app/transfers.ts';
import { openMarket } from '../../../backend/src/app/world/market.ts';
import { feeRange } from '../../../backend/src/app/world/market-rules.ts';
import { currentWindow } from '../../../backend/src/modules/transfers/contract.ts';
import { lockUniverse } from '../../../backend/src/modules/world/contract.ts';
import { audit, stack, toast, visible } from './stack.ts';

const shot = async (page: import('playwright-core').Page, name: string) => { if (process.env['SHOT']) await page.screenshot({ path: `${process.env['SHOT']}-${name}.png`, fullPage: true }); };
const PHONE = { viewport: { width: 390, height: 844 } }, SMALL = { width: 320, height: 700 };

test('começar um solo: cria o mundo pela tela, escolhe o clube e manda no tempo', async (t) => {
  const s = await stack(t), looks: string[] = [];
  await s.db.query('DELETE FROM permissions.club_role WHERE user_id = $1', [s.s.users[1]]);
  const page = await s.signedIn('coach1', PHONE);
  process.env['WFE_MATCH_RUNNER'] = new URL('../../../backend/test/fake-engine.mjs', import.meta.url).pathname;
  await shot(page, 'inicio');
  await page.getByRole('link', { name: 'Mundo solo ou com amigos' }).click();
  await page.getByRole('heading', { level: 1, name: 'Seus mundos' }).waitFor();
  looks.push(...await audit(page, 'seus mundos'));
  await shot(page, 'formas');
  await page.getByRole('link', { name: 'Começar um solo' }).click();
  await page.getByLabel('Nome do mundo').fill('Minha carreira');
  assert.equal(await page.getByLabel('Quantas pessoas cabem').count(), 0);
  await page.getByText('Somar mais ligas (opcional)').click();
  await page.getByLabel('Croácia', { exact: true }).check();
  await visible(page, 'Total: até 1.351 clubes.');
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
  const u = (await s.db.query<{ id: string; day: string }>(`SELECT id, current_day::text "day" FROM world.universe WHERE kind = 'custom'`)).rows[0]!;
  assert.equal(await stepUniverse(s.db, u.id), 'idle', 'sem ordem o mundo não anda');
  await bar.getByRole('button', { name: /Avançar um dia|Jogar a partida/ }).click();
  await bar.getByText(/Avançando até|Dia de jogo em andamento/).waitFor();
  let step = await stepUniverse(s.db, u.id);
  if (step === 'waiting') {
    // O clube joga hoje: o aviso da partida chega sozinho. Sem servidor ao vivo neste teste, o prazo a encerra.
    await visible(page, /começa|em andamento/);
    await shot(page, 'dia-de-jogo');
    await inTx(s.db, async (tx) => { await tx.query('SET LOCAL session_replication_role = replica'); await tx.query(`UPDATE matches.kickoff SET kickoff_at = kickoff_at - interval '1 hour', deadline_at = clock_timestamp()`); });
    step = await stepUniverse(s.db, u.id);
  }
  assert.equal(step, 'closed');
  await bar.getByRole('button', { name: /Avançar um dia|Jogar a partida/ }).waitFor({ timeout: 15_000 });
  assert.notEqual((await s.db.query<{ day: string }>('SELECT current_day::text "day" FROM world.universe WHERE id = $1', [u.id])).rows[0]!.day, u.day);
  await page.goto(`${s.origin}/worlds`);
  await page.getByRole('link', { name: `Abrir ${name}` }).waitFor();
  await page.getByRole('button', { name: 'Fechar mundo' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Fechar mundo' }).click();
  await toast(page).getByText('Feito.').waitFor();
  await page.getByRole('link', { name: `Abrir ${name}` }).waitFor({ state: 'detached' });
  assert.deepEqual([looks, s.problems, s.logged], [[], [], []]);
});

test('duas pessoas: o convite passa pelo login, cada uma pega um clube, e o dia só passa com as duas prontas', async (t) => {
  process.env['WFE_MATCH_RUNNER'] = new URL('../../../backend/test/fake-engine.mjs', import.meta.url).pathname;
  const s = await stack(t), looks: string[] = [];
  const u = (await foundUniverse(s.db, { ...smallUniverse, countries: 1, confederations: 1, clubsPerDivision: 4, squads: { men_first: 24, men_u20: 20, men_u17: 20 } }, 5, { name: 'Liga da turma', kind: 'custom' })).universeId;
  await inTx(s.db, async (tx) => { await registerWorld(tx, { universeId: u, mode: 'shared', hostUserId: s.s.users[0]!, maxMembers: 4 }); await setPace(tx, u, paceFor(null)); });
  const pacer = new Pacer(s.db, { onError: (_, e) => s.logged.push(e) });
  pacer.start(300);
  t.after(() => pacer.stop());

  const host = await s.signedIn('coach0');
  await host.goto(`${s.origin}/worlds`);
  await host.getByRole('button', { name: 'Criar convite' }).click();
  const link = await host.locator('.invite-link').innerText();
  assert.match(link, /\/join\/[2-9A-Z]{8}$/);
  looks.push(...await audit(host, 'convite aberto'));
  await shot(host, 'convite');

  // O amigo abre o link sem estar logado: entra na conta e cai no convite.
  const friend = await s.open(new URL(link).pathname, PHONE);
  await visible(friend, /recebeu um convite/);
  await shot(friend, 'convite-login');
  await s.enter(friend, 'coach1');
  await friend.getByRole('heading', { name: 'Liga da turma' }).waitFor();
  looks.push(...await audit(friend, 'convite'));
  await shot(friend, 'convite-amigo');
  await friend.getByRole('button', { name: 'Entrar no mundo' }).click();
  await visible(friend, /Liga da turma: hoje é/);
  await host.getByText('Pessoas: 2 de 4').waitFor({ timeout: 15_000 });

  const take = async (page: typeof host, n: number) => {
    await page.goto(`${s.origin}/universes/${u}`);
    await page.locator('tbody th a').nth(n).click();
    await page.getByRole('button', { name: /Assumir/ }).first().click();
    await page.getByRole('dialog').getByRole('button', { name: /Assumir/ }).click();
    await page.locator('.world-bar').waitFor();
  };
  await take(host, 0); await take(friend, 1);
  // Negócio entre os dois: o anfitrião propõe, o amigo aceita, e cada um fica sabendo do outro na tela inicial.
  const m = await inTx(s.db, async (tx) => { const c = await lockUniverse(tx, u); return openMarket(tx, c, (await currentWindow(tx, u, c.day))!); });
  const clubOf = async (user: string) => (await s.db.query<{ id: string }>('SELECT club_id id FROM permissions.club_role WHERE user_id = $1 AND universe_id = $2', [user, u])).rows[0]!.id;
  const [a, b] = [await clubOf(s.s.users[0]!), await clubOf(s.s.users[1]!)];
  const p = m.squads.get(b)!.find((x) => x.category === 'men_first' && x.position !== 'GK' && x.age >= 18)!;
  const n = await proposeTransfer(s.db, s.s.users[0]!, a, { playerId: p.id, feeCents: String(Math.round(feeRange(m.rate, m.seed, p, m.year, 'human').min * 1.2)), wageCentsMonth: String(p.wage * 3), seasons: 3, category: 'men_first' });
  await friend.goto(s.origin);
  await visible(friend, /uma proposta esperando a sua resposta/);
  await visible(friend, /jogo contra coach0|o jogo contra coach0/);
  await answerTransfer(s.db, s.s.users[1]!, b, n.id, { version: 1, action: 'accept' });
  await host.goto(s.origin);
  await visible(host, /coach1 aceitou o negócio|não aceitou o negócio com coach1/);
  looks.push(...await audit(host, 'avisos do amigo'));
  await shot(host, 'avisos');
  await host.goto(`${s.origin}/club/${a}`);
  await friend.goto(`${s.origin}/club/${b}`);
  const day = async () => (await s.db.query<{ day: string }>('SELECT current_day::text "day" FROM world.universe WHERE id = $1', [u])).rows[0]!.day, before = await day();
  const go = (page: typeof host) => page.locator('.world-bar').getByRole('button', { name: /Avançar um dia|Jogar a partida/ });
  await shot(host, 'antes');
  await go(host).click();
  await host.locator('.world-bar').getByText(/Você está pronto\. Falta: coach1/).waitFor();
  await friend.locator('.world-bar').getByText(/Esperando você\. Já prontos: coach0/).waitFor({ timeout: 15_000 });
  await visible(friend, /Sem resposta, o dia anda em/);
  await shot(friend, 'esperando');
  assert.equal(await day(), before);
  await go(friend).click();
  await friend.locator('.world-now strong').filter({ hasNotText: new Intl.DateTimeFormat('pt-BR', { dateStyle: 'medium', timeZone: 'UTC' }).format(new Date(before)) }).waitFor({ timeout: 20_000 });
  assert.ok(await day() > before);

  // Celular estreito, com o mundo cheio de gente e de botões.
  await host.goto(`${s.origin}/worlds`);
  await host.getByText('Configurações do mundo').click();
  await host.setViewportSize(SMALL);
  looks.push(...await audit(host, 'mundo a 320 px'));
  await shot(host, 'mundo-320');
  await host.setViewportSize({ width: 1280, height: 800 });
  await shot(host, 'mundo');
  await host.getByLabel('Quanto esperar por quem não responde').selectOption('6');
  await toast(host).getByText('Configuração salva.').waitFor();
  assert.equal((await s.db.query<{ h: number }>('SELECT wait_hours h FROM permissions.private_world')).rows[0]!.h, 6);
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
