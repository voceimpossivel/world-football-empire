import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { chmodSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { createServer, type AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const SCRIPT = resolve(import.meta.dirname, '../../../scripts/play.sh');

test('abrir o jogo na própria máquina: do banco vazio a um dia que passa, e fechar sem deixar nada rodando', { timeout: 420_000 }, async (t) => { // três dias do mundo real inteiro: mais de 230 partidas com o motor de verdade, dividindo a máquina com as outras telas
  const dir = mkdtempSync(join(tmpdir(), 'wfe-play-'));
  chmodSync(dir, 0o755); // o PostgreSQL pode rodar com outro usuário
  const probe = createServer().listen(0, 'localhost');
  await new Promise((ok) => probe.once('listening', ok));
  const port = (probe.address() as AddressInfo).port;
  await new Promise((ok) => probe.close(ok));
  const env = { ...process.env, WFE_PLAY_DIR: dir, WFE_PLAY_PORT: String(port) }, origin = `http://localhost:${port}`;
  const stops: (() => Promise<unknown>)[] = [];
  t.after(async () => { for (const s of stops) await s(); rmSync(dir, { recursive: true, force: true }); });
  const open = async () => {
    const game = spawn(SCRIPT, ['local'], { env, detached: true });
    let out = '';
    const closed = new Promise<number | null>((ok) => game.once('close', ok));
    const stop = async () => { try { process.kill(-game.pid!, 'SIGINT'); } catch { /* já fechou */ } return closed; };
    stops.push(stop);
    await new Promise<void>((ok, no) => {
      const read = (b: Buffer) => { out += b; if (out.includes('Abra http')) ok(); };
      game.stdout.on('data', read); game.stderr.on('data', read);
      void closed.then(() => no(new Error(out)));
    });
    return stop;
  };
  let stop = await open();
  assert.match(await (await fetch(origin)).text(), /World Football Empire/);

  // Conta, sessão e universo pelo mesmo caminho que o navegador usa.
  const json = async (path: string, o: RequestInit = {}) => { const r = await fetch(origin + path, o); assert.ok(r.ok, `${path}: ${r.status}`); return r.json() as Promise<Record<string, unknown>>; };
  const { login } = await json('/config.json') as { login: { url: string; publishableKey: string } };
  assert.equal(login.url, `${origin}/login`);
  const form = { method: 'POST', headers: { apikey: login.publishableKey, 'content-type': 'application/json' }, body: JSON.stringify({ email: 'a@b.local', password: 'uma-senha' }) };
  await json('/login/auth/v1/signup', form);
  const { access_token: token } = await json('/login/auth/v1/token?grant_type=password', form);
  const session = await json('/v1/sessions', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ loginToken: token, device: 'teste' }) }) as { token: string };
  const today = async () => ((await json('/v1/universes', { headers: { authorization: `Bearer ${session.token}` } })) as { universes: { name: string; currentDay: string }[] }).universes.map((u) => [u.name, u.currentDay]);
  assert.deepEqual(await today(), [['Meu mundo', '2027-01-10']]);
  const day = spawnSync(SCRIPT, ['dia', '2'], { env, encoding: 'utf8' });
  assert.equal(day.status, 0, day.stderr);
  assert.deepEqual(await today(), [['Meu mundo', '2027-01-12']]);

  // O mundo andando sozinho: o servidor aberto assume o relógio, e passar dias à mão espera ele parar.
  const pace = (...a: string[]) => spawnSync(SCRIPT, a, { env, encoding: 'utf8' });
  assert.equal(pace('ritmo', '5').status, 2, 'uma partida não cabe em um dia de 5 minutos');
  const on = pace('ritmo', '20');
  assert.equal(on.status, 0, on.stderr);
  const refused = pace('dia');
  assert.equal(refused.status, 1);
  assert.match(refused.stderr, /scripts\/play\.sh ritmo parar/);
  assert.equal(pace('ritmo', 'parar').status, 0);
  const again = pace('dia');
  assert.equal(again.status, 0, again.stderr);
  assert.deepEqual(await today(), [['Meu mundo', '2027-01-13']]);

  assert.equal(await stop(), 0);
  await assert.rejects(fetch(origin), 'a tela fechou junto');
  assert.equal(spawnSync(SCRIPT, ['dia'], { env }).status, 1, 'fechado, o mundo não anda');
  stop = await open();
  assert.deepEqual(await today(), [['Meu mundo', '2027-01-13']], 'o mundo e a sessão continuam de onde pararam');

  // A cópia feita ao reabrir traz o mundo de volta depois de ele andar mais.
  const [copy] = readdirSync(join(dir, 'copias'));
  assert.equal(pace('dia').status, 0);
  assert.equal(pace('restaurar', join(dir, 'copias', copy!)).status, 1, 'com o jogo aberto, não restaura');
  assert.equal(await stop(), 0);
  const restored = pace('restaurar', join(dir, 'copias', copy!));
  assert.equal(restored.status, 0, restored.stderr);
  stop = await open();
  assert.deepEqual(await today(), [['Meu mundo', '2027-01-13']]);
  assert.equal(await stop(), 0);
});
