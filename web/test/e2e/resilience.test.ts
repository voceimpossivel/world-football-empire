import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { smallUniverse } from '../../../backend/src/app/universe/generate.ts';
import { kickOff, LiveMatches } from '../../../backend/src/modules/matches/contract.ts';
import { PASSWORD, audit, stack, toast, visible, world } from './stack.ts';

/** O que a revisão independente quebrou: concorrência, rede ruim, duas contas no mesmo navegador e texto ampliado. */
const CONFIG = { ...smallUniverse, clubsPerDivision: 4, squads: { men_first: 24, men_u20: 20, men_u17: 20 } };
async function club(t: TestContext) {
  const s = await world(t, '2027-01-11', CONFIG), id = s.u.clubIds[0]!;
  await s.db.query(`UPDATE clubs.club SET control = 'human' WHERE id = $1`, [id]);
  await s.db.query(`INSERT INTO permissions.club_role (user_id, club_id, role) VALUES ($1,$2,'owner'), ($3,$2,'coach')`, [s.s.users[0], id, s.s.users[1]]);
  return { ...s, club: id, team: await s.one(`SELECT id v FROM clubs.team WHERE club_id = $1 AND category = 'men_first'`, [id]) };
}
const slowly = (ms: number) => new Promise((ok) => setTimeout(ok, ms));
const alive = async (s: Awaited<ReturnType<typeof stack>>) => (await s.db.query<{ user_id: string }>('SELECT user_id FROM identity.session WHERE revoked_at IS NULL ORDER BY 1')).rows.map((r) => r.user_id);

test('escalação: rascunho não passa para outra conta, e nada muda durante o salvamento', async (t) => {
  const s = await club(t);
  const page = await s.signedIn('coach0');
  await page.goto(`${s.origin}/club/${s.club}/lineup`);
  const keeper = page.getByLabel('Goleiro', { exact: true });
  await keeper.waitFor();
  const staff = await keeper.inputValue();
  assert.ok(staff);
  await page.getByRole('button', { name: 'Limpar o campo' }).click();
  await visible(page, 'Descartar mudanças');
  await page.getByRole('button', { name: 'Sair' }).click();
  await s.enter(page, 'coach1');
  await keeper.waitFor();
  assert.equal(await keeper.inputValue(), staff, 'a segunda conta vê o que está no servidor');
  await page.getByRole('button', { name: 'Limpar o campo' }).click();

  await page.getByRole('button', { name: 'Preencher titulares e reservas' }).click();
  // Pode faltar titular de alguma posição: completa com quem sobrou.
  for (const x of await page.locator('.field-map select').all()) {
    if (await x.inputValue()) continue;
    const used = new Set(await page.locator('.field-map select, .bench select').evaluateAll((e) => e.map((k) => (k as HTMLSelectElement).value)));
    await x.selectOption((await x.locator('option').evaluateAll((o) => o.map((e) => (e as HTMLOptionElement).value))).find((v) => v && !used.has(v))!);
  }
  let release!: () => void;
  const held = new Promise<void>((ok) => { release = ok; });
  await page.route('**/lineup', async (r) => { if (r.request().method() === 'PUT') await held; await r.continue(); });
  const save = page.getByRole('button', { name: 'Salvar escalação' });
  await save.click();
  await page.waitForFunction(() => (document.querySelector('.field-map select') as HTMLSelectElement).disabled);
  assert.equal(await page.evaluate(() => document.activeElement?.textContent), 'Salvar escalação', 'o foco fica no botão');
  release();
  await toast(page).getByText('Escalação salva.').waitFor();
  assert.equal(await keeper.isEnabled(), true);
  assert.deepEqual(s.problems, []);
});

test('treino: a tela segue a mudança de outra pessoa e não a desfaz; equipe de outro clube não aparece aqui', async (t) => {
  const s = await club(t);
  const page = await s.open();
  await page.clock.install();
  await page.reload();
  await s.enter(page, 'coach0');
  await visible(page, 'Seus clubes');
  await page.goto(`${s.origin}/club/${s.club}/training`);
  const focus = page.getByRole('group', { name: 'Foco' });
  await focus.waitFor();
  const token = await page.evaluate(() => sessionStorage.getItem('wfe.session'));
  const url = `${s.origin}/v1/teams/${s.team}/training`, headers = { authorization: `Bearer ${token}`, 'content-type': 'application/json' };
  const next = async () => (await (await fetch(url, { headers })).json() as { next: { weekStart: string; focus: string; intensity: number } }).next;
  const before = await next();
  assert.equal((await fetch(url, { method: 'PUT', headers, body: JSON.stringify({ weekStart: before.weekStart, focus: 'physical', intensity: 90 }) })).status, 200);
  await page.clock.runFor(61_000);
  await page.waitForFunction(() => document.querySelector('main input[name=focus][value=physical]:checked') !== null);
  assert.equal(await page.getByLabel('Intensidade').inputValue(), '90');
  assert.equal(await page.getByRole('button', { name: 'Salvar' }).isEnabled(), false, 'ninguém mexeu aqui');
  await focus.getByRole('radio', { name: /^Tático/ }).check();
  await page.getByRole('button', { name: 'Salvar' }).click();
  await toast(page).getByText(/./).waitFor();
  assert.deepEqual([(await next()).focus, (await next()).intensity], ['tactical', 90], 'só o que foi tocado muda');

  await page.goto(`${s.origin}/club/${s.s.clubs[1]}/squad/${s.team}`);
  await page.goto(`${s.origin}/club/${s.u.clubIds[0]}/squad/${await s.one(`SELECT id v FROM clubs.team WHERE club_id = $1 LIMIT 1`, [s.u.clubIds[1]])}`);
  await visible(page, 'Ver as equipes deste clube');
  assert.equal(await page.locator('.squad').count(), 0);
});

test('sair: na hora com a rede muda, com aviso se o servidor falhar, e sem derrubar a conta guardada em outra aba', async (t) => {
  const s = await stack(t);
  const a = await s.signedIn('coach0');
  const b = await a.context().newPage();
  await b.goto(s.origin);
  await b.getByLabel('Continuar conectado neste aparelho').check();
  await s.enter(b, 'coach1');
  await visible(b, 'Seus clubes');
  const title = a.getByRole('heading', { level: 1, name: 'Entrar' });
  await a.getByRole('button', { name: 'Sair' }).click();
  await title.waitFor();
  for (let i = 0; i < 50 && (await alive(s)).length > 1; i++) await slowly(100);
  assert.deepEqual(await alive(s), [String(s.s.users[1])]);
  assert.ok(await b.evaluate(() => localStorage.getItem('wfe.session')), 'a sessão da outra aba continua guardada');
  await b.reload();
  await visible(b, 'Seus clubes');
  await b.context().close();

  // Rede muda: os dados do clube somem da tela sem esperar o servidor.
  const c = await s.signedIn('coach0');
  await c.route('**/v1/**', () => {});
  await c.getByRole('button', { name: 'Sair' }).click();
  await c.getByRole('heading', { level: 1, name: 'Entrar' }).waitFor({ timeout: 3000 });
  assert.equal(await c.evaluate(() => sessionStorage.getItem('wfe.session')), null);

  const d = await s.signedIn('coach0');
  await d.route('**/v1/me/sessions**', (r) => r.fulfill({ status: 503, body: '<h1>503</h1>' }));
  await d.route('**/v1/sessions**', (r) => r.fulfill({ status: 503, body: '<h1>503</h1>' }));
  await d.getByRole('button', { name: 'Sair' }).click();
  await visible(d, /o servidor não confirmou o fim da sessão/);
});

test('idioma: vale a última escolha, e a conta nova abre no idioma do navegador; senha trocada com sessão aberta pede a nova', async (t) => {
  const s = await stack(t);
  const page = await s.signedIn('coach0');
  await page.goto(`${s.origin}/preferences`);
  await page.route('**/v1/me', async (r) => { if (r.request().method() !== 'GET') await slowly(400); await r.continue(); });
  const lang = page.locator('main select').first();
  await lang.selectOption('en');
  const saved = page.waitForResponse((r) => r.request().method() === 'PATCH' && r.request().postData()!.includes('es'));
  await lang.selectOption('es');
  await saved;
  assert.equal(await page.locator('html').getAttribute('lang'), 'es');
  assert.deepEqual((await s.db.query('SELECT locale FROM identity.app_user WHERE id = $1', [s.s.users[0]])).rows, [{ locale: 'es' }]);

  s.login.users.set('nova@teste.local', { sub: 'nova', password: PASSWORD });
  const fresh = await s.open('/', { locale: 'en-US' });
  await fresh.route('**/v1/me', async (r) => { if (r.request().method() !== 'GET') await slowly(400); await r.continue(); });
  await fresh.getByLabel('Email').fill('nova@teste.local');
  await fresh.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await fresh.getByRole('button', { name: 'Sign in', exact: true }).click();
  await fresh.locator('.me-name').waitFor();
  assert.equal(await fresh.locator('html').getAttribute('lang'), 'en');

  await fresh.goto('about:blank');
  await fresh.goto(`${s.origin}/#access_token=${s.login.issue('coach0')}&type=recovery`);
  await fresh.getByLabel('New password').fill('outra-senha-boa');
  await fresh.getByRole('button', { name: 'Save password' }).click();
  await visible(fresh, 'Password changed.');
  await fresh.getByRole('heading', { level: 1, name: 'Sign in' }).waitFor();
  assert.deepEqual(s.problems, []);
});

test('ao vivo: resposta de um intermediário não encerra a transmissão, a ordem pelo teclado mantém o foco e o aviso sobrevive a uma rede lenta', async (t) => {
  let live!: LiveMatches;
  const s = await stack(t, (db) => (live = new LiveMatches(db, { speed: 1, checkpointEvery: 250 })));
  t.after(() => live.stop());
  const slow = await s.open();
  await slow.route('**/fixtures?**', async (r) => { await slowly(11_000); await r.continue().catch(() => {}); });
  await s.enter(slow, 'coach0');
  const page = await s.signedIn('coach0');
  await kickOff(s.db, s.s.match);
  live.start(20);
  await page.goto(`${s.origin}/match/${s.s.match}`);
  await page.getByText(/’ ao vivo/).waitFor();
  await page.getByLabel('Largura do time').fill('80');
  await page.getByRole('button', { name: 'Mudar largura' }).focus();
  await page.keyboard.press('Enter');
  await toast(page).getByText('Ordem recebida').waitFor();
  assert.equal(await page.evaluate(() => document.activeElement?.textContent), 'Mudar largura');

  let tries = 0;
  await page.route('**/live', async (r) => { if (++tries === 1) await r.fulfill({ status: 520, contentType: 'text/html', body: '<h1>520</h1>' }); else await r.continue(); });
  s.setDown(true);
  await visible(page, /A transmissão caiu/);
  s.setDown(false);
  await page.getByText(/A transmissão caiu/).waitFor({ state: 'detached' });
  assert.ok(tries > 1, 'tentou de novo depois do 520');
  assert.equal(await page.getByRole('button', { name: 'Substituir' }).count(), 1, 'o comando continua na tela');
  await slow.getByRole('link', { name: 'Ir para a partida' }).waitFor({ timeout: 40_000 });
});

test('texto ampliado no celular: nada rola de lado e o menu continua à vista', async (t) => {
  const s = await club(t);
  const page = await s.signedIn('coach0');
  const wrong: string[] = [];
  for (const [w, scale] of [[320, 150], [360, 200], [412, 200], [320, 200]] as const) {
    await page.setViewportSize({ width: w, height: 700 });
    await page.evaluate((x) => localStorage.setItem('wfe.prefs', JSON.stringify({ scale: x })), scale);
    for (const p of ['/', '/account', `/club/${s.club}`, `/club/${s.club}/lineup`, `/club/${s.club}/contracts`, `/club/${s.club}/finance`]) {
      await page.goto(s.origin + p);
      await page.locator('h1').waitFor();
      await page.waitForLoadState('networkidle');
      wrong.push(...await audit(page, `${p} ${w} px a ${scale}%`));
    }
    const box = (await page.getByRole('button', { name: 'Menu' }).boundingBox())!;
    if (box.x < 0 || box.x + box.width > w) wrong.push(`menu fora da tela em ${w} a ${scale}%`);
  }
  assert.deepEqual(wrong, []);
});
