import test from 'node:test';
import assert from 'node:assert/strict';
import { kickOff, LiveMatches } from '../../../backend/src/modules/matches/contract.ts';
import { stack } from './stack.ts';

test('antes do apito, cada um vê as duas escalações e quando o outro está pronto', async (t) => {
  let live!: LiveMatches;
  const s = await stack(t, (db) => (live = new LiveMatches(db, { speed: 1, kickoffSeconds: 25 })));
  t.after(() => live.stop());
  const shots = process.env['SHOTS'];
  const pages = [await s.signedIn('coach0'), await s.signedIn('coach1')];
  for (const p of pages) {
    await p.setViewportSize({ width: 412, height: 800 });
    if (shots) { await p.addInitScript(() => localStorage.setItem('wfe.prefs', '{"pitch":true}')); await p.emulateMedia({ reducedMotion: 'no-preference' }); await p.reload(); }
  }
  await s.db.query("UPDATE clubs.club SET control = 'human'");
  await kickOff(s.db, s.s.match);
  live.start(20);
  const [home, away] = pages as [typeof pages[0], typeof pages[0]];
  // Só o mandante abre a partida: o campo dele carrega, o do outro ainda não.
  await home.getByRole('link', { name: 'Ir para a partida' }).click();
  const card = home.locator('.kickoff-wait');
  await card.getByText(/Apito em até \d+ s\./).waitFor();
  await card.getByText('Pronto').waitFor({ timeout: 20_000 });
  assert.equal(await card.getByText('Preparando o campo').count(), 1);
  assert.equal(await card.locator('li').count(), 22);
  const board = home.locator('.pitch3d .board');
  if (await board.count()) { assert.match(await board.innerText(), /0’$/); assert.match(await home.locator('.pitch3d .badge').innerText(), /já vai começar/i); }
  if (shots) await home.screenshot({ path: `${shots}/espera.png` });
  await away.getByRole('link', { name: 'Ir para a partida' }).click();
  await card.waitFor({ state: 'detached', timeout: 25_000 });
  await away.locator('.kickoff-wait').waitFor({ state: 'detached' });
});
