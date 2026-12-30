import test from 'node:test';
import assert from 'node:assert/strict';
import { inTx } from '../../../backend/src/platform/db.ts';
import { kickOff, LiveMatches } from '../../../backend/src/modules/matches/contract.ts';
import { audit, stack, pulse } from './stack.ts';

/** Uma decisão curta e sem gols, jogada pelo motor de verdade: o relógio, os avisos e o placar da disputa vêm todos dele. */
test('campo em 3D: acréscimos, prorrogação e disputa de pênaltis na repetição', async (t) => {
  assert.ok(process.env['WFE_MATCH_RUNNER'], 'compile o motor: scripts/check.sh interface');
  let live!: LiveMatches;
  const s = await stack(t, (db) => (live = new LiveMatches(db, { speed: 8, checkpointEvery: 250 })));
  t.after(() => live.stop());
  await inTx(s.db, async (tx) => {
    await tx.query('SET LOCAL session_replication_role = replica');
    await tx.query('UPDATE matches.match SET extra_time = true, shootout = true, half_seconds = 60 WHERE id = $1', [s.s.match]);
  });
  const page = await s.signedIn('coach0');
  await pulse(t, page);
  await page.getByRole('link', { name: 'Ir para a partida' }).click();
  await kickOff(s.db, s.s.match);
  live.start(20);
  await page.getByText(/Encerrado/).waitFor({ timeout: 120_000 });
  const events = (await s.db.query<{ tick: number; type: string; side: number | null; detail: string }>('SELECT tick::int, type, side, detail FROM matches.match_event ORDER BY ordinal')).rows;
  const first = events.find((e) => e.type === 'shootout_started'), kicks = events.filter((e) => /^shootout_(goal|miss)$/.test(e.type)), end = events.find((e) => e.type === 'full_time')!;
  assert.ok(first && kicks.length >= 6, `esta partida precisa ir para os pênaltis: ${events.map((e) => e.type).join(' ')}`);
  await page.getByRole('button', { name: 'Assistir em 3D' }).click();
  await page.locator('.pitch3d canvas').waitFor({ timeout: 30_000 });
  await page.locator('.pitch3d .wait').waitFor({ state: 'detached', timeout: 30_000 });
  await page.getByRole('button', { name: 'Pausar' }).click();
  const bar = page.getByLabel('Momento da partida'), go = async (tick: number) => { await bar.fill(String(tick)); await page.waitForTimeout(600); };
  await go(events.find((e) => e.type === 'extra_time')!.tick + 50);
  // A repetição abre nos melhores momentos, que aqui são as cobranças; este trecho ainda vai ser baixado.
  await page.locator('.pitch3d .call[data-type=extra_time]').waitFor({ timeout: 30_000 });
  // Página lenta: o efeito dos melhores momentos, atrasado, desfazia o salto da barra em um de cada dez toques.
  const extra = events.find((e) => e.type === 'extra_time')!.tick + 50, slow = await page.context().newCDPSession(page);
  await slow.send('Emulation.setCPUThrottlingRate', { rate: 3 });
  const lost = await page.evaluate(async (goal) => {
    const bar = document.querySelector<HTMLInputElement>('#pitch-seek')!, put = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!, best = [...document.querySelectorAll<HTMLOptionElement>('.pitch3d option')].find((e) => e.value === 'best')!, list = best.closest('select')!, back: number[] = [];
    for (let i = 0; i < 8; i++) {
      list.value = 'best'; list.dispatchEvent(new Event('change', { bubbles: true })); await new Promise((ok) => setTimeout(ok, 400 + i * 13));
      put.call(bar, String(goal)); bar.dispatchEvent(new Event('input', { bubbles: true })); await new Promise((ok) => setTimeout(ok, 500));
      if (Math.abs(Number(bar.value) - goal) > 400) back.push(Number(bar.value));
    }
    return back;
  }, extra);
  await slow.send('Emulation.setCPUThrottlingRate', { rate: 1 }); assert.deepEqual(lost, [], 'a barra voltou para outro lance');
  await page.getByRole('button', { name: 'Pausar' }).click(); await go(extra); await page.locator('.pitch3d .call[data-type=extra_time]').waitFor();
  assert.equal(await page.locator('.pitch3d .kicks').count(), 0, 'antes da disputa não há placar dela');
  await go(kicks.at(-1)!.tick + 20);
  await page.locator('.pitch3d .kicks').first().waitFor();
  const [h, a] = /penalties=(\d+)-(\d+)/.exec(end.detail)!.slice(1).map(Number);
  assert.deepEqual([0, 1].map((side) => kicks.filter((e) => e.type === 'shootout_goal' && e.side === side).length), [h, a]);
  await page.locator('.pitch3d').screenshot({ path: '/tmp/page-pens.png' });
  const found = await audit(page, 'disputa');
  await page.setViewportSize({ width: 320, height: 700 });
  // Na tela estreita, câmera, luz e som ficam atrás de um botão, e a imagem ocupa mais que os controles.
  const light = page.getByLabel('Luz'), high = async (q: string) => (await page.locator(q).boundingBox())!.height;
  assert.equal(await light.isVisible(), false); const [below, scene] = [await high('.pitch3d .controls'), await high('.pitch3d .scene')]; assert.ok(below < scene * 0.6, `controles com ${below} px para ${scene} px de imagem`);
  await page.getByRole('button', { name: 'Mais opções' }).click(); await light.waitFor(); await page.getByRole('button', { name: 'Mais opções' }).click();
  found.push(...await audit(page, 'disputa, 320 px'));
  await page.locator('.pitch3d').screenshot({ path: '/tmp/page-pens-phone.png' });
  assert.deepEqual([found, s.problems, s.logged], [[], [], []]);
});
