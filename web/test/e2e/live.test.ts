import test from 'node:test';
import assert from 'node:assert/strict';
import { kickOff, LiveMatches } from '../../../backend/src/modules/matches/contract.ts';
import { audit, stack, visible } from './stack.ts';

/** Partida de verdade, no motor C++ e no servidor de partidas. Sem o motor compilado não há o que testar: falha. */
test('ao vivo: placar e lances da transmissão, queda, retomada e súmula oficial', async (t) => {
  assert.ok(process.env['WFE_MATCH_RUNNER'], 'compile o motor: scripts/check.sh interface');
  let live!: LiveMatches;
  const s = await stack(t, (db) => (live = new LiveMatches(db, { speed: 4, checkpointEvery: 250 })));
  t.after(() => live.stop());
  // Tudo que não é da partida acontece antes do início: com a bola rolando, uma máquina lenta perderia o segundo minuto.
  const page = await s.signedIn('coach0'), others = [await s.signedIn('coach0'), await s.signedIn('coach0'), await s.signedIn('coach0')];
  // Em qualquer tela, quem comanda o time é avisado da partida e chega a ela por um clique.
  await page.getByRole('link', { name: 'Ir para a partida' }).click();
  assert.equal(await page.getByRole('link', { name: 'Ir para a partida' }).count(), 0, 'na própria partida não há aviso');
  await visible(page, /Esperando o servidor de partidas/);
  assert.equal(await page.locator('.big').textContent(), 'Sem placar', 'sem transmissão não há placar');
  await kickOff(s.db, s.s.match);
  live.start(20);
  await page.getByText('1’ ao vivo').waitFor();
  await visible(page, 'Início de jogo');
  const looks: string[] = [];
  for (const [w, theme, contrast] of [[1280, 'light', false], [320, 'light', false], [1280, 'dark', true]] as const) {
    await page.setViewportSize({ width: w, height: 800 });
    await page.evaluate(([t, c]) => { document.documentElement.dataset['theme'] = t; document.documentElement.dataset['contrast'] = c; }, [theme, contrast ? 'high' : 'normal'] as const);
    looks.push(...await audit(page, `ao vivo ${w} ${theme}`));
  }
  assert.deepEqual(looks, []);

  // Ordens: gravadas no banco, cumpridas pelo motor e vistas só por quem mandou.
  await page.getByText(/Em vigor: 50\./).first().waitFor();
  await page.getByLabel('Largura do time').fill('80');
  await page.getByRole('button', { name: 'Mudar largura' }).click();
  await visible(page, 'Ordem cumprida');
  // Quem mandou lê na súmula qual ordem pegou.
  await visible(page, /Time: aberto \(80\)/);
  await page.getByText(/Em vigor: 80\./).waitFor();
  await page.getByLabel('Sai', { exact: true }).selectOption({ label: 'Jogador 0-9' });
  await page.getByLabel('Entra', { exact: true }).selectOption({ label: 'Jogador 0-12' });
  await page.getByRole('button', { name: 'Substituir' }).click();
  await page.getByLabel('Sai', { exact: true }).locator('option:checked').getByText('Escolha').waitFor({ state: 'attached' });
  const orders = (await s.db.query('SELECT side, type, a, b FROM matches.command ORDER BY seq')).rows;
  assert.deepEqual(orders, [{ side: 0, type: 2, a: 80, b: 0 }, { side: 0, type: 4, a: 9, b: 12 }]);

  // Quarta tela da mesma pessoa: a primeira para e não disputa o lugar; volta só a pedido.
  for (const other of others) {
    await other.goto(page.url());
    await other.getByText(/’ ao vivo/).waitFor();
  }
  await visible(page, /Você abriu esta partida em outros lugares/);
  assert.equal(await page.getByRole('button', { name: 'Substituir' }).count(), 0);
  await page.getByRole('button', { name: 'Assistir aqui' }).click();
  await page.getByText(/Você abriu esta partida em outros lugares/).waitFor({ state: 'detached' });
  await visible(others[0]!, /Você abriu esta partida em outros lugares/);
  for (const other of others) await other.context().close();

  // Queda do servidor: avisa, mantém o que mostrou e retoma sem repetir lance.
  s.setDown(true);
  await visible(page, /A transmissão caiu/);
  await visible(page, 'Início de jogo');
  s.setDown(false);
  await page.getByText(/A transmissão caiu/).waitFor({ state: 'detached' });
  await page.getByText('2’ ao vivo').waitFor({ timeout: 40_000 });
  assert.equal(await page.getByText('Início de jogo', { exact: true }).count(), 1);

  // No fim a tela troca sozinha para a súmula gravada, igual à do banco.
  await page.getByText(/Encerrado/).waitFor({ timeout: 60_000 });
  const m = (await s.db.query<{ h: number; a: number; events: number }>(`SELECT home_score h, away_score a, (SELECT count(*)::int FROM matches.match_event e WHERE e.match_id = m.id) events FROM matches.match m`)).rows[0]!;
  assert.equal(await page.locator('.big [aria-hidden]').textContent(), `${m.h}–${m.a}`);
  // A opção só existe se há lance secundário escondido, e o tick em que cada ordem chega muda os lances de uma rodada para outra.
  const all = page.getByLabel(/Mostrar todos/);
  if (await all.count()) await all.check();
  assert.equal(await page.locator('.events li').count(), m.events);
  assert.deepEqual(s.problems, []);
  assert.deepEqual(s.logged, []);
});
