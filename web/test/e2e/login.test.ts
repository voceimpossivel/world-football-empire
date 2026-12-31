import test from 'node:test';
import assert from 'node:assert/strict';
import { PASSWORD, stack, visible } from './stack.ts';

test('entrar: senha errada, senha certa, sessão descartada no provedor e token só na aba', async (t) => {
  const s = await stack(t);
  const page = await s.open();
  await s.enter(page, 'coach0', 'errada');
  await visible(page, 'E-mail ou senha incorretos.');
  await s.enter(page, 'coach0');
  await page.getByRole('heading', { level: 1, name: 'Seus clubes' }).waitFor();
  const main = page.locator('main');
  await main.getByRole('link', { name: /Atlético Farol ?Treinador/ }).waitFor();
  assert.equal(await main.locator('.clubs a').count(), 1, 'só o clube do usuário');
  const { rows } = await s.db.query<{ device: string }>('SELECT device FROM identity.session');
  assert.match(rows[0]!.device, /^Chrome, /);
  assert.equal(s.login.discarded.length, 1);
  assert.deepEqual(await page.evaluate(() => [Boolean(sessionStorage.getItem('wfe.session')), localStorage.getItem('wfe.session')]), [true, null]);
  await page.reload();
  await visible(page, 'Seus clubes');
  await page.getByRole('button', { name: 'Sair' }).click();
  await page.getByRole('heading', { level: 1, name: 'Entrar' }).waitFor();
  // A tela sai na hora; o servidor encerra em seguida.
  const open = async () => (await s.db.query('SELECT 1 FROM identity.session WHERE revoked_at IS NULL')).rowCount;
  for (let i = 0; i < 50 && await open(); i++) await new Promise((ok) => setTimeout(ok, 100));
  assert.equal(await open(), 0, 'sair encerra no servidor');
  assert.deepEqual([s.problems, s.logged], [[], []]);
});

test('criar conta em espanhol: idioma vai para a conta e o vazio é explícito', async (t) => {
  const s = await stack(t);
  const page = await s.open('/', { locale: 'es-MX' });
  await page.getByRole('button', { name: 'Todavía no tengo cuenta' }).click();
  await page.getByLabel('Correo electrónico').fill('nova@teste.local');
  await page.getByLabel('Contraseña', { exact: true }).fill(PASSWORD);
  await page.getByRole('button', { name: 'Crear cuenta' }).click();
  await visible(page, /nova@teste\.local se puede usar/);
  assert.equal((await s.db.query('SELECT 1 FROM identity.app_user')).rowCount, 2, 'conta do jogo só nasce no primeiro acesso');
  await page.getByLabel('Contraseña', { exact: true }).fill(PASSWORD);
  await page.getByRole('button', { name: 'Entrar', exact: true }).click();
  await visible(page, 'Todavía no diriges ningún club');
  const { rows } = await s.db.query<{ locale: string }>(`SELECT locale FROM identity.app_user WHERE handle LIKE 'treinador-%'`);
  assert.deepEqual(rows, [{ locale: 'es' }]);
  await page.reload();
  await visible(page, 'Todavía no diriges ningún club');
  assert.equal(await page.locator('html').getAttribute('lang'), 'es');
  assert.deepEqual(s.problems, []);
});

test('links do e-mail: confirmação não abre sessão, link vencido avisa, troca de senha vale', async (t) => {
  const s = await stack(t);
  const token = s.login.issue('coach0');
  const page = await s.open(`/#access_token=${token}&type=signup`);
  await visible(page, 'E-mail confirmado. Agora entre com a sua senha.');
  assert.equal(new URL(page.url()).hash, '');
  assert.equal((await s.db.query('SELECT 1 FROM identity.session')).rowCount, 0);
  const old = await s.open('/#error=access_denied&error_code=otp_expired');
  await visible(old, 'Este link venceu ou já foi usado. Peça outro.');
  await old.getByRole('button', { name: 'Esqueci a senha' }).click();
  await old.getByLabel('E-mail').fill('coach0@teste.local');
  await old.getByRole('button', { name: 'Enviar link' }).click();
  await visible(old, /Se houver uma conta com coach0@teste\.local/);
  assert.deepEqual(s.login.recovered, ['coach0@teste.local']);
  const reset = await s.open(`/#access_token=${token}&type=recovery`);
  await reset.getByLabel('Nova senha').fill('outra-senha-boa');
  await reset.getByRole('button', { name: 'Salvar senha' }).click();
  await visible(reset, 'Senha alterada. Entre com a nova senha.');
  await s.enter(reset, 'coach0', 'outra-senha-boa');
  await visible(reset, 'Seus clubes');
  assert.deepEqual(s.problems, []);
});

test('confirmar o e-mail: no navegador do cadastro entra direto no convite; em outro, ou com link de outra pessoa, pede a senha', async (t) => {
  const s = await stack(t);
  const signUp = async (path: string) => {
    const page = await s.open(path);
    const asked = page.waitForRequest((r) => r.url().includes('/signup'));
    await page.getByLabel('E-mail', { exact: true }).fill('nova@teste.local');
    await page.getByLabel('Senha', { exact: true }).fill('senha-de-teste');
    await page.getByRole('button', { name: 'Criar conta', exact: true }).click();
    assert.equal(new URL((await asked).url()).searchParams.get('redirect_to'), `${s.origin}/join/ABCD2345`, 'o link do e-mail volta ao convite');
    await visible(page, /você vai receber um link de confirmação/);
    return page;
  };
  const page = await signUp('/join/ABCD2345');
  const link = (sub: string, email: string) => `/join/ABCD2345#access_token=${s.login.issue(sub, email)}&type=signup`;
  const sessions = async () => (await s.db.query('SELECT 1 FROM identity.session')).rowCount;

  // Outro navegador (o do aplicativo de e-mail): sem sessão, com o convite e o e-mail já preenchido.
  const other = await s.open(link('novo-nova@teste.local', 'nova@teste.local'));
  await visible(other, 'E-mail confirmado. Agora entre com a sua senha.');
  await visible(other, /recebeu um convite/);
  assert.equal(await other.getByLabel('E-mail', { exact: true }).inputValue(), 'nova@teste.local');
  assert.equal(await sessions(), 0);

  // Link de outra pessoa no navegador de quem está se cadastrando: não entra na conta dela.
  await page.goto(`${s.origin}/`);
  await page.goto(`${s.origin}${link('coach1', 'coach1@teste.local')}`);
  await visible(page, /recebeu um convite/);
  assert.equal(await sessions(), 0);

  // O link certo, no navegador do cadastro: entra sem digitar de novo e cai no convite.
  await page.goto(`${s.origin}/`);
  await page.goto(`${s.origin}${link('novo-nova@teste.local', 'nova@teste.local')}`);
  await page.getByRole('heading', { level: 1, name: 'Convite para um mundo' }).waitFor();
  assert.equal(await sessions(), 1);
  assert.equal(new URL(page.url()).hash, '', 'o token sai do endereço');
  const kept = () => page.evaluate(() => localStorage.getItem('wfe.signup'));
  assert.equal(await kept(), null, 'usado, some');
  await page.evaluate(() => localStorage.setItem('wfe.signup', JSON.stringify({ email: 'x@y.z', remember: false, at: Date.now() - 25 * 3600 * 1000 })));
  await page.reload();
  await page.getByRole('heading', { level: 1, name: 'Convite para um mundo' }).waitFor();
  assert.equal(await kept(), null, 'vencido, some ao abrir o site');
  assert.deepEqual(s.problems, []);
});
