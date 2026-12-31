import test from 'node:test';
import assert from 'node:assert/strict';
import { broadcast, audit, stack, visible } from './stack.ts';

test('aviso de partida: título da aba, permissão do navegador e aviso único com a aba escondida', async (t) => {
  const s = await stack(t);
  // A partida do cenário já nasce ao vivo: anula e cria outra no dia seguinte quando a aba estiver escondida.
  const close = (id: string) => s.db.query(`UPDATE matches.match SET status = 'void' WHERE id = $1`, [id]);
  await close(s.s.match);
  const page = await s.signedIn('coach0');
  // O Chromium sem tela não mostra avisos; o que se confere é o pedido de permissão e o que seria mostrado.
  await page.addInitScript(() => {
    const w = window as unknown as { answer: string; shown: string[]; hide: boolean; Notification: unknown };
    w.shown = []; w.answer = 'denied'; w.hide = false;
    class Fake { static permission = 'granted'; static requestPermission = async () => w.answer; constructor(title: string, o: { tag: string }) { w.shown.push(`${o.tag} ${title}`); } close() {} }
    w.Notification = Fake;
    Object.defineProperty(document, 'hidden', { get: () => w.hide });
  });
  await page.goto(`${s.origin}/preferences`);
  const box = page.getByLabel('Avisar quando a partida do meu time começar');
  assert.equal(await box.isChecked(), false);
  await box.click();
  await visible(page, /O navegador não permitiu avisos/);
  assert.equal(await box.isChecked(), false, 'recusado não fica ligado');
  assert.deepEqual(await audit(page, 'aviso recusado'), []);
  await page.evaluate(() => { (window as unknown as { answer: string }).answer = 'granted'; });
  await box.check();
  await page.clock.install();
  await page.reload();
  assert.ok(await box.isChecked(), 'a escolha fica neste aparelho');
  assert.equal(await page.title(), 'Preferências · World Football Empire');

  // Uma releitura pula a vez se a anterior ainda não respondeu; a seguinte a alcança.
  const titled = async (title: string) => {
    for (let i = 0; i < 4; i++) {
      await page.clock.runFor(10_500);
      if (await page.waitForFunction((x) => document.title === x, title, { timeout: 2000 }).then(() => true, () => false)) return;
    }
    assert.equal(await page.title(), title);
  };
  await page.evaluate(() => { (window as unknown as { hide: boolean }).hide = true; });
  const match = (await s.db.query<{ id: string }>(`WITH f AS (INSERT INTO calendar.fixture (universe_id, home_team_id, away_team_id, world_day)
      SELECT f.universe_id, f.home_team_id, f.away_team_id, f.world_day + 1 FROM calendar.fixture f JOIN matches.match m ON m.fixture_id = f.id WHERE m.id = $1 RETURNING id)
    INSERT INTO matches.match (fixture_id, engine_rules_version, seed, half_seconds, max_substitutions, pitch_length_m, pitch_width_m, surface)
      SELECT f.id, m.engine_rules_version, m.seed, m.half_seconds, m.max_substitutions, m.pitch_length_m, m.pitch_width_m, m.surface FROM matches.match m, f WHERE m.id = $1 RETURNING id`, [s.s.match])).rows[0]!.id;
  await broadcast(s.db, match);
  await titled('(ao vivo) Preferências · World Football Empire');
  await page.clock.runFor(10_500);
  await visible(page, /a partida está em andamento/);
  assert.deepEqual(await page.evaluate(() => (window as unknown as { shown: string[] }).shown), [`wfe-match-${match} Atlético Farol x Porto Bravo: a partida está em andamento.`], 'uma vez por partida');
  await close(match);
  await titled('Preferências · World Football Empire');
  assert.deepEqual(s.problems, []);
});

test('aviso com o jogo fechado: liga e desliga o aparelho no servidor', async (t) => {
  const s = await stack(t);
  const page = await s.signedIn('coach0');
  // O Chromium sem tela não tem serviço de avisos: finge o do navegador e confere o que chega ao servidor.
  await page.addInitScript(() => {
    let made: object | null = null;
    const sub = () => ({ endpoint: 'https://fcm.googleapis.com/fcm/send/teste', unsubscribe: async () => { made = null; sessionStorage.removeItem('made'); return true; } });
    if (sessionStorage.getItem('made')) made = sub();
    const registration = { pushManager: { getSubscription: async () => made, subscribe: async () => { sessionStorage.setItem('made', '1'); return (made = sub()); } } };
    Object.defineProperty(navigator, 'serviceWorker', { value: { getRegistration: async () => registration, register: async () => registration, ready: Promise.resolve(registration) } });
    (window as unknown as { Notification: unknown }).Notification = class { static permission = 'granted'; static requestPermission = async () => 'granted'; };
  });
  await page.goto(`${s.origin}/preferences`);
  const box = page.getByLabel('Avisar no celular quando algo esperar por mim');
  const devices = async () => (await s.db.query('SELECT endpoint FROM notifications.push')).rowCount;
  await box.click();
  await page.waitForFunction(() => sessionStorage.getItem('made') === '1');
  for (let i = 0; i < 50 && (await devices()) !== 1; i++) await page.waitForTimeout(100);
  assert.equal(await devices(), 1);
  await page.reload();
  // Quem diz se está ligado é o navegador, e a resposta chega depois de a tela aparecer.
  await box.and(page.locator(':checked')).waitFor();
  assert.deepEqual(await audit(page, 'aviso ligado'), []);
  await box.click();
  for (let i = 0; i < 50 && (await devices()) !== 0; i++) await page.waitForTimeout(100);
  assert.equal(await devices(), 0);
  assert.deepEqual(s.problems, []);
});
