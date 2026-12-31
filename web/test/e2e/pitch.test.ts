import test from 'node:test';
import assert from 'node:assert/strict';
import type { Page } from 'playwright-core';
import { kickOff, LiveMatches } from '../../../backend/src/modules/matches/contract.ts';
import { audit, stack, visible, pulse } from './stack.ts';

/** O campo está desenhado e em movimento: a imagem tem gramado e muda com o tempo. */
async function moving(page: Page): Promise<void> {
  // O aviso de carga só some de verdade depois que a tela do campo existe.
  await page.locator('.pitch3d canvas').waitFor({ timeout: 30_000 });
  await page.locator('.pitch3d .wait').waitFor({ state: 'detached', timeout: 30_000 });
  // Sem placa de vídeo e com outros testes ao lado, um quadro pode levar segundos: o prazo comum não basta.
  const shot = () => page.locator('.pitch3d canvas').screenshot({ type: 'png', timeout: 30_000 }).then((b) => b.toString('base64'));
  // Conta de fora da página, pela imagem que a pessoa vê: a política de segurança não deixa ler o canvas de outro jeito.
  const green = (png: string) => page.evaluate(async (src) => {
    const img = new Image(); img.src = `data:image/png;base64,${src}`; await img.decode();
    const c = document.createElement('canvas'); c.width = 80; c.height = 60; const g = c.getContext('2d')!; g.drawImage(img, 0, 0, 80, 60);
    const d = g.getImageData(0, 0, 80, 60).data; let n = 0;
    for (let i = 0; i < d.length; i += 4) if (d[i + 1]! > d[i]! + 15 && d[i + 1]! > d[i + 2]! + 15) n++;
    return n / 4800;
  }, png);
  const first = await shot();
  assert.ok(await green(first) > 0.3, `gramado em ${await green(first)} da imagem`);
  await page.waitForTimeout(1500);
  assert.notEqual(await shot(), first, 'a imagem não mudou');
}

const side = (tiers: number, roof: 'none' | 'full') => ({ tiers, roof });
const STADIUM = { id: '00000000-0000-4000-8000-000000000001', name: 'Estádio de Teste', city: 'Rio de Janeiro', capacity: 24584, reason: 'home', weather: { rain: 'none', pitch: 'dry', stop: null }, plan: { outline: 'rounded', track: false, corners: 'open', stands: { main: side(2, 'full'), opposite: side(1, 'none'), left: side(1, 'none'), right: side(1, 'none') } } };
test('campo em 3D: ao vivo e na repetição, com o motor de verdade', async (t) => {
  assert.ok(process.env['WFE_MATCH_RUNNER'], 'compile o motor: scripts/check.sh interface');
  // Partida de 80 segundos no relógio da parede: em 30, ela acabava antes das conferências numa máquina lenta, e o campo ao vivo saía da tela.
  let live!: LiveMatches;
  const s = await stack(t, (db) => (live = new LiveMatches(db, { speed: 1.5, checkpointEvery: 250 })));
  t.after(() => live.stop());
  const page = await s.signedIn('coach0');
  await pulse(t, page);
  // O mundo de teste não tem estádios: entra um na resposta, no formato do contrato.
  await page.route('**/v1/matches/*', async (route) => { const r = await route.fetch(); await route.fulfill({ response: r, json: { ...await r.json(), venue: STADIUM } }); });
  await page.getByRole('link', { name: 'Ir para a partida' }).click();
  await kickOff(s.db, s.s.match);
  live.start(20);
  await page.getByRole('button', { name: 'Mostrar o campo' }).click();
  // Montar a cena sem placa de vídeo ocupa a página inteira, e ela não responde enquanto isso: o prazo comum não basta, como em `moving`.
  await page.getByRole('img', { name: /^Campo em 3D: / }).waitFor({ timeout: 30_000 });
  await moving(page);
  assert.match(await page.locator('.pitch3d .board').innerText(), /0–0|\d+–\d+/);
  const found = await audit(page, 'campo ao vivo');
  // À noite o campo continua claro e a partida segue.
  await page.getByLabel('Luz').selectOption('night');
  await moving(page);
  await page.getByRole('button', { name: 'Ligar o som' }).click();
  await page.getByRole('button', { name: 'Desligar o som' }).waitFor();
  // O estádio da partida, visto do alto, é o mesmo que a página cita.
  await page.getByLabel('Câmera').selectOption('air');
  const place = await page.locator('.pitch3d .place b').innerText();
  assert.equal(place, STADIUM.name); await visible(page, 'Capacidade: 24.584.');
  if (process.env['SHOT']) { await page.waitForTimeout(25_000); await page.locator('.pitch3d .scene').screenshot({ path: process.env['SHOT'] }); }
  await page.getByLabel('Câmera').selectOption('tactical');
  await page.setViewportSize({ width: 320, height: 700 });
  found.push(...await audit(page, 'campo ao vivo, 320 px'));
  // Desligar vale para as próximas partidas neste aparelho.
  await page.getByRole('button', { name: 'Esconder o campo' }).click();
  await visible(page, 'O campo em 3D está desligado.');
  assert.equal(await page.locator('canvas').count(), 0);
  assert.equal(await page.evaluate(() => (JSON.parse(localStorage.getItem('wfe.prefs')!) as { pitch: boolean }).pitch), false);
  await page.setViewportSize({ width: 1280, height: 800 });

  // Encerrada: a repetição só é pedida ao servidor quando a pessoa quer.
  await page.getByText(/Encerrado/).waitFor({ timeout: 120_000 });
  const asked: string[] = [];
  page.on('request', (r) => { if (r.url().includes('/replay')) asked.push(r.url()); });
  await page.waitForTimeout(300);
  assert.deepEqual(asked, []);
  await page.getByRole('button', { name: 'Assistir em 3D' }).click();
  await moving(page);
  assert.ok(asked.length > 1);
  await page.getByRole('button', { name: 'Pausar' }).click();
  await page.getByRole('button', { name: 'Continuar' }).waitFor();
  const moment = page.getByLabel('Momento da partida');
  for (const v of ['1000', '3000', '500']) { await moment.fill(v); await page.waitForTimeout(400); assert.equal(await moment.inputValue(), v, 'parada, a barra fica onde a pessoa a deixou'); }
  await moment.press('End');
  await page.getByRole('button', { name: 'Continuar' }).click();
  await page.getByRole('button', { name: 'Ver de novo' }).waitFor({ timeout: 30_000 });
  const m = (await s.db.query<{ h: number; a: number }>('SELECT home_score h, away_score a FROM matches.match')).rows[0]!;
  await page.locator('.pitch3d .board b').getByText(`${m.h}–${m.a}`).waitFor();
  found.push(...await audit(page, 'repetição'));
  await page.getByRole('button', { name: 'Ver de novo' }).click();
  await page.getByRole('button', { name: 'Pausar' }).waitFor();
  assert.deepEqual(found, []);
  assert.deepEqual(s.problems, []);
  assert.deepEqual(s.logged, []);
});

test('campo em 3D: aparelho sem WebGL avisa e o resto da tela continua', async (t) => {
  let live!: LiveMatches;
  const s = await stack(t, (db) => (live = new LiveMatches(db, { speed: 4, checkpointEvery: 250 })));
  t.after(() => live.stop());
  const page = await s.signedIn('coach0');
  await page.evaluate(() => { HTMLCanvasElement.prototype.getContext = () => null; });
  await page.getByRole('link', { name: 'Ir para a partida' }).click();
  await kickOff(s.db, s.s.match);
  live.start(20);
  await page.getByRole('button', { name: 'Mostrar o campo' }).click();
  await visible(page, /não conseguiu mostrar o campo em 3D/);
  await visible(page, 'Início de jogo');
  assert.deepEqual(s.problems.filter((p) => !p.includes('WebGL')), []);
});
