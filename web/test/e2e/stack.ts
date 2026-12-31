/** Interface compilada + API real + PostgreSQL real. Só o provedor de login é local, com chaves e assinatura de verdade. */
import type { TestContext } from 'node:test';
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { readFile } from 'node:fs/promises';
import { createServer, request, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { extname, join, resolve } from 'node:path';
import { chromium, type Browser, type BrowserContextOptions, type Page } from 'playwright-core';
import { createApi } from '../../../backend/src/api/server.ts';
import { AppError } from '../../../backend/src/platform/errors.ts';
import { RateLimiter } from '../../../backend/src/platform/rate-limit.ts';
import { freshDb, seed } from '../../../backend/test/support.ts';
import { smallUniverse } from '../../../backend/src/app/universe/generate.ts';
import { advanceDay } from '../../../backend/src/app/world/clock.ts';
import { foundUniverse } from '../../../backend/src/app/world/found.ts';
import { loginService } from './login-service.ts';
import type { LiveMatches } from '../../../backend/src/modules/matches/contract.ts';
import { oidcVerifier } from '../../../backend/src/modules/identity/contract.ts';

const DIST = resolve(import.meta.dirname, '../../dist');
const MIME: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.json': 'application/json', '.woff2': 'font/woff2', '.webp': 'image/webp' };
export const PASSWORD = 'senha-de-teste';

/** Universo gerado de verdade, andado dia a dia pelo relógio do mundo. O placar vem do motor falso do backend, só nos testes. */
export async function world(t: TestContext, until: string, config: Parameters<typeof foundUniverse>[1] = smallUniverse, live?: Parameters<typeof stack>[1]) {
  const s = await stack(t, live);
  const real = process.env['WFE_MATCH_RUNNER'];
  process.env['WFE_MATCH_RUNNER'] = new URL('../../../backend/test/fake-engine.mjs', import.meta.url).pathname;
  t.after(() => { if (real === undefined) delete process.env['WFE_MATCH_RUNNER']; else process.env['WFE_MATCH_RUNNER'] = real; });
  const u = await foundUniverse(s.db, config, 7, { name: 'Mundo de teste' });
  for (let day = config === 'real' ? '2027-01-10' : config.startDay; day < until; day = (await advanceDay(s.db, u.universeId)).day);
  const one = async (sql: string, args: unknown[] = []) => (await s.db.query<{ v: string }>(sql, args)).rows[0]!.v;
  return { ...s, u, one };
}

export async function stack(t: TestContext, live?: (db: Awaited<ReturnType<typeof freshDb>>) => LiveMatches) {
  const login = loginService();
  for (const c of ['coach0', 'coach1']) login.users.set(`${c}@teste.local`, { sub: c, password: PASSWORD });
  let apiPort = 0, down = false;
  const flowing = new Set<ServerResponse>();
  const web = createServer((req, res) => {
    const url = new URL(req.url!, 'http://x');
    if (url.pathname.startsWith('/login/auth/v1')) return void login.handle(req, res, url.pathname.slice('/login/auth/v1'.length));
    if (url.pathname.startsWith('/v1/')) {
      if (down) return void res.writeHead(502, { 'content-type': 'text/html' }).end('<h1>502</h1>');
      const up = request({ port: apiPort, host: '127.0.0.1', method: req.method, path: req.url, headers: req.headers }, (r) => { res.writeHead(r.statusCode!, r.headers); r.on('error', () => res.destroy()); r.pipe(res); });
      flowing.add(res);
      res.on('close', () => { flowing.delete(res); up.destroy(); });
      up.on('error', () => { if (res.headersSent) res.destroy(); else res.writeHead(502).end(); });
      return void req.pipe(up);
    }
    if (url.pathname === '/config.json') return void res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ login: { kind: 'supabase', url: `${origin}/login`, publishableKey: 'chave-publica' } }));
    const file = join(DIST, url.pathname);
    const real = extname(file) && existsSync(file) ? file : join(DIST, 'index.html');
    void readFile(real).then((b) => res.writeHead(200, { 'content-type': MIME[extname(real)] ?? 'application/octet-stream' }).end(b));
  });
  await new Promise<void>((ok) => web.listen(0, '127.0.0.1', ok));
  const origin = `http://127.0.0.1:${(web.address() as AddressInfo).port}`;
  const db = await freshDb(t);
  const s = await seed(db);
  for (const [i, u] of s.users.entries()) await db.query('INSERT INTO identity.external_identity (issuer, subject, user_id) VALUES ($1,$2,$3)', ['test', `coach${i}`, u]);
  await broadcast(db, s.match);
  const logged: unknown[] = [];
  const noMatch = async (): Promise<never> => { throw new AppError('match_server_unavailable'); };
  const api = createApi({
    db, live: live?.(db) ?? { submit: noMatch, attend: noMatch, watch: noMatch, mayWatch: noMatch, running: { size: 0 }, watchers: () => 0, lagSeconds: () => 0 }, logError: (_, e) => logged.push(e), loginLimit: new RateLimiter(1000, 1000), userLimit: new RateLimiter(1000, 1000),
    verifyLogin: oidcVerifier({ issuer: 'test', audience: 'authenticated', jwksUrl: `${origin}/login/auth/v1/.well-known/jwks.json` }),
  });
  await new Promise<void>((ok) => api.listen(0, '127.0.0.1', ok));
  t.after(() => { api.closeAllConnections(); api.close(); });
  apiPort = (api.address() as AddressInfo).port;

  const local = process.env['WFE_BROWSER'] ?? (existsSync('/opt/pw-browsers/chromium') ? '/opt/pw-browsers/chromium' : undefined);
  const browser: Browser = await chromium.launch(local ? { executablePath: local } : { channel: 'chrome' });
  t.after(async () => { await browser.close(); web.closeAllConnections(); web.close(); });

  const problems: string[] = [];
  const open = async (path = '/', o: BrowserContextOptions = {}): Promise<Page> => {
    const ctx = await browser.newContext({ locale: 'pt-BR', viewport: { width: 1280, height: 800 }, ...o });
    // Sem placa de vídeo o campo em 3D toma o processador: só pitch.test.ts o liga, pelo botão da tela.
    await ctx.addInitScript(() => { if (location.protocol === 'http:' && !localStorage.getItem('wfe.prefs')) localStorage.setItem('wfe.prefs', '{"pitch":false}'); });
    ctx.setDefaultTimeout(8000);
    const page = await ctx.newPage();
    page.on('pageerror', (e) => problems.push(String(e)));
    // Respostas de erro esperadas aparecem no console; violação de CSP e avisos do React não são esperados.
    page.on('console', (m) => { if (m.type() === 'error' && !m.text().startsWith('Failed to load resource')) problems.push(m.text()); });
    await page.goto(origin + path);
    return page;
  };
  const enter = async (page: Page, who: string, password = PASSWORD) => {
    await page.getByLabel('E-mail', { exact: true }).fill(`${who}@teste.local`);
    await page.getByLabel('Senha', { exact: true }).fill(password);
    await page.getByRole('button', { name: 'Entrar', exact: true }).click();
  };
  const signedIn = async (who: string, o: BrowserContextOptions = {}): Promise<Page> => {
    const page = await open('/', o);
    await enter(page, who);
    await page.getByRole('heading', { level: 1, name: 'Seus clubes' }).waitFor();
    return page;
  };
  return { db, s, logged, login, origin, open, enter, signedIn, problems, setDown: (v: boolean) => { down = v; if (v) for (const r of flowing) r.destroy(); } };
}

/** Marca a partida para ser transmitida, com a hora já passada. Sem isto o servidor a joga de uma vez, sem plateia. */
export const broadcast = (db: Awaited<ReturnType<typeof freshDb>>, match: string) => db.query(`INSERT INTO matches.kickoff (match_id, kickoff_at, speed, deadline_at) VALUES ($1, now() - interval '1 minute', 1, now() + interval '1 day')`, [match]);

export const visible = (page: Page, text: string | RegExp) => page.getByText(text).first().waitFor();
export const toast = (page: Page) => page.locator('.toast');

const axeSource = readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8');
/** Violações do axe-core, sem exceções de regra, qualquer rolagem horizontal da página e palavras partidas ao meio nas tabelas. */
export async function audit(page: Page, where: string): Promise<string[]> {
  // No meio de uma animação a cor medida não é a que se lê.
  await page.evaluate(() => Promise.allSettled(document.getAnimations().map((a) => a.finished)));
  await page.evaluate(axeSource);
  const found = await page.evaluate(async () => {
    const r = await (globalThis as unknown as { axe: { run: (o: object) => Promise<{ violations: { id: string; nodes: { target: string[]; failureSummary: string }[] }[] }> } }).axe.run({ resultTypes: ['violations'] });
    return r.violations.map((v) => `${v.id}: ${v.nodes.map((n) => `${n.target.join(' ')} (${n.failureSummary})`).join('; ')}`);
  });
  if (await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)) found.push('rolagem horizontal');
  const broken = await page.evaluate(() => [...document.querySelectorAll('tbody th, tbody td')].flatMap((cell) => {
    const out: string[] = [];
    const texts = document.createTreeWalker(cell, NodeFilter.SHOW_TEXT);
    while (texts.nextNode()) if (!texts.currentNode.parentElement!.closest('code')) for (const word of texts.currentNode.textContent!.matchAll(/[\p{L}\d]+/gu)) {
      const range = document.createRange();
      range.setStart(texts.currentNode, word.index); range.setEnd(texts.currentNode, word.index + word[0].length);
      if (new Set([...range.getClientRects()].map((r) => Math.round(r.top))).size > 1) out.push(word[0]);
    }
    return out;
  }));
  if (broken.length) found.push(`palavras partidas na tabela: ${[...new Set(broken)].slice(0, 5).join(', ')}`);
  return found.map((f) => `${where}: ${f}`);
}

/** Anota no relatório do teste onde a página parou de responder. Só mede: não espera nem perdoa nada. */
export async function pulse(t: TestContext, page: Page): Promise<void> {
  page.on('console', (m) => { if (m.type() === 'debug' && m.text().startsWith('pulso')) t.diagnostic(m.text()); });
  await page.evaluate(() => {
    const g = document.createElement('canvas').getContext('webgl2'), i = g?.getExtension('WEBGL_debug_renderer_info');
    console.debug(`pulso: ${navigator.hardwareConcurrency} núcleos, ${navigator.userAgent.match(/Chrome\/[\d.]+/)?.[0]}, ${g && i ? g.getParameter(i.UNMASKED_RENDERER_WEBGL) : 'sem WebGL'}`);
    g?.getExtension('WEBGL_lose_context')?.loseContext();
    let frame = performance.now(), task = frame;
    const seconds = (ms: number) => (ms / 1000).toFixed(1);
    const beat = (at: number) => { const now = performance.now(); if (now - frame > 1200) console.debug(`pulso: ${seconds(now - frame)} s sem quadro, até ${seconds(now)} s`); frame = now; requestAnimationFrame(beat); void at; };
    requestAnimationFrame(beat);
    setInterval(() => { const now = performance.now(); if (now - task > 1200) console.debug(`pulso: ${seconds(now - task)} s com a página ocupada, até ${seconds(now)} s`); task = now; }, 100);
  });
}

/** No celular as fichas das listas começam fechadas: daqui em diante a página as abre sozinha, para o teste mexer no que há dentro. */
export async function openCards(page: Page) {
  const open = () => {
    const all = () => document.querySelectorAll<HTMLElement>('.fold-toggle[aria-expanded="false"]').forEach((b) => { if (!b.dataset.seen) { b.dataset.seen = '1'; if (b.offsetParent) b.click(); } });
    new MutationObserver(all).observe(document, { childList: true, subtree: true });
    all();
  };
  await page.addInitScript(open);
  await page.evaluate(open).catch(() => {});
}
