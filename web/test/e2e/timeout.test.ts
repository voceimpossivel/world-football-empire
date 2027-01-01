import test from 'node:test';
import assert from 'node:assert/strict';
import { kickOff, LiveMatches } from '../../../backend/src/modules/matches/contract.ts';
import { stack } from './stack.ts';

test('pausa pedida entre duas pessoas: o outro vê quem parou, e quem pediu devolve a bola antes', async (t) => {
  let live!: LiveMatches;
  const s = await stack(t, (db) => (live = new LiveMatches(db, { speed: 1 })));
  t.after(() => live.stop());
  const shots = process.env['SHOTS'];
  const pages = [await s.signedIn('coach0'), await s.signedIn('coach1')];
  for (const p of pages) {
    await p.setViewportSize({ width: 412, height: 800 });
    if (shots) { await p.addInitScript(() => localStorage.setItem('wfe.prefs', '{"pitch":true}')); await p.emulateMedia({ reducedMotion: 'no-preference' }); await p.reload(); }
  }
  await s.db.query("UPDATE clubs.club SET control = 'human'");
  await kickOff(s.db, s.s.match);
  // A tela chega antes de o servidor abrir a partida: espera calada e tenta de novo.
  const refused = pages[0]!.waitForResponse((r) => r.status() === 503);
  for (const p of pages) await p.getByRole('link', { name: 'Ir para a partida' }).click();
  await refused;
  for (const p of pages) assert.equal(await p.getByRole('alert').count(), 0);
  live.start(20);
  const [home, away] = pages as [typeof pages[0], typeof pages[0]];
  const ask = (p: typeof home) => p.getByRole('button', { name: /^Tempo \(\d\)$/ }).filter({ visible: true });
  await ask(home).waitFor();
  assert.equal(await ask(home).textContent(), 'Tempo (3)');
  if (shots) { await home.waitForTimeout(8000); await home.screenshot({ path: `${shots}/pausa-botao.png` }); }
  await ask(home).click();
  await home.getByText(/^Você pediu tempo: \d+ s\./).waitFor();
  await away.getByText(/pediu tempo: \d+ s\./).waitFor();
  assert.equal(await away.getByRole('button', { name: 'Voltar ao jogo' }).count(), 0, 'só quem pediu encerra');
  assert.equal(await ask(away).isDisabled(), true);
  assert.equal(await ask(home).textContent(), 'Tempo (2)');
  if (shots) { await home.waitForTimeout(3000);
    // Nada do campo fica atrás da barra de botões.
    for (const p of pages) assert.ok((await p.getByText('Esconder o campo').boundingBox())!.y + 20 < (await p.locator('.live-bar').boundingBox())!.y, 'botão do campo coberto'); await home.screenshot({ path: `${shots}/pausa-quem-pediu.png` }); await away.screenshot({ path: `${shots}/pausa-adversario.png` }); }
  await home.getByRole('button', { name: 'Voltar ao jogo' }).click();
  await away.getByText(/pediu tempo/).waitFor({ state: 'detached' });
  await home.getByText(/pediu tempo/).waitFor({ state: 'detached' });
  assert.equal(await ask(away).textContent(), 'Tempo (3)');
  assert.equal(await ask(away).isDisabled(), false);
});
