import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CONTRACT, toType } from '../scripts/generate-api.ts';
import { ApiError, createClient } from '../src/api/client.ts';
import { LoginError, parseConfig, readEmailReturn, supabaseLogin } from '../src/api/login.ts';
import { matchPath } from '../src/app/paths.ts';
import { parsePrefs } from '../src/app/prefs.ts';
import { deviceName } from '../src/app/token.ts';
import { LOCALES, createI18n, localeCodes, pickLocale } from '../src/i18n/index.ts';

test('gerador de tipos entende o contrato e recusa o que não conhece', () => {
  assert.equal(toType({ type: 'object', properties: { a: { type: ['string', 'null'] }, b: { type: 'array', items: { enum: ['x', 'y'] } } }, required: ['a'] }), '{ "a": string | null; "b"?: ("x" | "y")[] }');
  assert.throws(() => toType({ type: 'object', patternProperties: {} }), /não suportado/);
});

test('todos os idiomas têm as mesmas variáveis em cada texto', () => {
  const vars = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort();
  for (const l of localeCodes) for (const [k, text] of Object.entries(LOCALES[l].messages)) {
    assert.ok(text.trim(), `${l} ${k} vazio`);
    assert.deepEqual(vars(text), vars(LOCALES['pt-BR'].messages[k as 'app.name']), `${l} ${k}`);
  }
});

test('todo código de erro do servidor tem texto', () => {
  const { errors } = JSON.parse(readFileSync(CONTRACT, 'utf8')) as { errors: object };
  for (const e of Object.keys(errors)) assert.ok(`error.${e}` in LOCALES['pt-BR'].messages, `falta o texto de error.${e} em web/src/i18n (pt-BR, en e es)`);
});

test('nenhum texto fixo nas telas', () => {
  // Texto entre tags que não venha de uma expressão, ou atributo visível escrito à mão.
  for (const f of ['pages/login', 'pages/home', 'pages/club', 'pages/account', 'pages/preferences', 'app/shell', 'ui/kit', 'main']) {
    const src = readFileSync(new URL(`../src/${f}.tsx`, import.meta.url), 'utf8');
    for (const [all] of src.matchAll(/(?:aria-label|title|placeholder|alt|label|hint)="[^"]*\p{L}[^"]*"/gu)) assert.fail(`${f}: ${all}`);
    for (const [, text] of src.matchAll(/<\/?[a-zA-Z][^<>{}=]*>([^<>{}()=;]*\p{L}{3}[^<>{}()=;]*)</gu)) assert.fail(`${f}: ${text}`);
  }
});

test('escolha de idioma e formatos', () => {
  assert.equal(pickLocale(['fr', 'es-MX', 'en']), 'es');
  assert.equal(pickLocale(['pt']), 'pt-BR');
  assert.equal(pickLocale([null, 'zz']), 'pt-BR');
  const now = Date.parse('2026-12-29T12:00:00Z');
  assert.equal(createI18n('pt-BR').ago('2026-12-29T09:00:00Z', now), 'há 3 horas');
  assert.equal(createI18n('en').ago('2026-12-29T12:00:09Z', now), 'now'); // relógio do servidor adiantado
  assert.equal(createI18n('es').t('home.club', { id: '7' }), 'Club 7');
});

test('rotas, preferências e nome do aparelho', () => {
  assert.deepEqual(matchPath('/club/12/'), { page: 'club', clubId: '12' });
  for (const p of ['/club/0', '/club/1x', '/club/1/../2', '/admin']) assert.equal(matchPath(p).page, 'notFound', p);
  const d = { theme: 'system', contrast: false, scale: 100, motion: false, keys: true };
  for (const bad of [null, '', 'null', '[]', '{"scale":9999,"theme":"x","contrast":"sim"}']) assert.deepEqual(parsePrefs(bad), d);
  assert.equal(parsePrefs('{"scale":150,"contrast":true}').scale, 150);
  assert.equal(deviceName('Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/140.0 Safari/537.36 Edg/140.0'), 'Edge, Windows');
  assert.equal(deviceName('?'), 'Web');
});

const reply = (status: number, body: unknown, headers: Record<string, string> = {}) => (async () => new Response(body === undefined ? null : typeof body === 'string' ? body : JSON.stringify(body), { status, headers })) as typeof fetch;

test('cliente: token, parâmetros e erros', async () => {
  let seen: [string, RequestInit] | undefined;
  const ended: string[] = [];
  const make = (f: typeof fetch) => createClient({ token: () => 'tk', onUnauthenticated: (t) => ended.push(t), fetch: (u, i) => { seen = [String(u), i!]; return f(u, i); } });
  await make(reply(204, undefined))('deleteSession', { params: { sessionId: 'a/b' } });
  assert.equal(seen![0], '/v1/sessions/a%2Fb');
  assert.equal((seen![1].headers as Record<string, string>)['authorization'], 'Bearer tk');
  await make(reply(201, { token: 'x', userId: '1', created: true }))('createSession', { body: { loginToken: 'l', device: 'd' } });
  assert.equal((seen![1].headers as Record<string, string>)['authorization'], undefined, 'rota pública não leva a sessão');

  const fails = async (f: typeof fetch) => { try { await make(f)('getMe', {}); } catch (e) { assert.ok(e instanceof ApiError); return e; } return assert.fail(); };
  const limited = await fails(reply(429, { code: 'rate_limited', requestId: 'r1' }, { 'retry-after': '3' }));
  assert.deepEqual([limited.code, limited.requestId, limited.retryAfter], ['rate_limited', 'r1', 3]);
  assert.equal((await fails(async () => { throw new TypeError('x'); })).code, 'offline');
  assert.equal((await fails(reply(502, '<html>'))).code, 'offline');
  assert.equal((await fails(reply(200, '<html>'))).code, 'bad_response');
  assert.deepEqual(ended, []);
  await fails(reply(401, { code: 'unauthenticated' }));
  assert.deepEqual(ended, ['tk']);
});

test('login: códigos do provedor nos dois formatos e configuração', async () => {
  const cfg = parseConfig({ login: { kind: 'supabase', url: 'https://x.test/', publishableKey: 'k' } }).login;
  assert.equal(cfg.url, 'https://x.test');
  for (const bad of [null, {}, { login: { kind: 'outro' } }, { login: { kind: 'supabase', url: 'x', publishableKey: 'k' } }]) assert.throws(() => parseConfig(bad));
  const code = (f: typeof fetch) => supabaseLogin(cfg, 'https://jogo.test', f).signIn('a', 'b').then(() => 'ok', (e: LoginError) => e.code);
  assert.equal(await code(reply(400, { code: 400, error_code: 'invalid_credentials' })), 'invalid_credentials');
  assert.equal(await code(reply(400, { code: 'email_not_confirmed' })), 'email_not_confirmed');
  assert.equal(await code(reply(429, {})), 'too_many');
  assert.equal(await code(reply(500, '<html>')), 'unavailable');
  assert.equal(await code(reply(200, {})), 'failed');
});

test('link do e-mail: só a troca de senha usa o token', () => {
  assert.equal(readEmailReturn(''), null);
  assert.deepEqual(readEmailReturn('#access_token=t&type=recovery'), { kind: 'reset', token: 't' });
  assert.deepEqual(readEmailReturn('#access_token=t&type=signup'), { kind: 'confirmed' });
  assert.deepEqual(readEmailReturn('#error=access_denied&error_code=otp_expired'), { kind: 'expired' });
});
