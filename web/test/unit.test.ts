import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { contract, toType } from '../scripts/generate-api.ts';
import { START, advance, callKey, coachCall, legs, onPitch, scoreOf } from '../src/app/broadcast.ts';
import { ApiError, supportId, createClient, sseParser, type LiveMessage } from '../src/api/client.ts';
import { LoginError, parseConfig, readEmailReturn, supabaseLogin } from '../src/api/login.ts';
import { ahead, chance, gains, known, nextStep, overall, prospects, room } from '../src/app/academy.ts';
import { rating as academyRating } from '../../backend/src/modules/academy/growth.ts';
import { ATTRIBUTES, formOf, FORMATION_SLOTS, FORMATIONS, addDays, byCountry, centsOf, cashHistory, duration, monthlyFlows, sharesOf, lineupState, meanCondition, redReason, scorersOf, weeksOf, niceTicks, decimal, fillByPosition, lineupProblems, matchMinute, monthStart, natural, countEvents, parseDetail, place, rated, reshape, seasonName, spotsOf, strongest, sum, tableOf, type Draft, clockAt, clockText, clocksOf, shootoutOf, capsOf, mainLeague, monthlyCash } from '../src/app/game.ts';
import { FORMATION_SLOTS as SERVER_SLOTS, rating } from '../../backend/src/app/world/lineup.ts';
import { contrast, CRESTS, crestOf, identityOf, initialsOf, shirtName } from '../src/app/identity.ts';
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
  const { errors } = contract();
  for (const e of Object.keys(errors)) assert.ok(`error.${e}` in LOCALES['pt-BR'].messages, `falta o texto de error.${e} em web/src/i18n (pt-BR, en e es)`);
});

test('nenhum texto fixo nas telas', () => {
  // Texto entre tags que não venha de uma expressão, ou atributo visível escrito à mão.
  for (const f of [...readdirSync(new URL('../src/pages', import.meta.url)).map((f) => `pages/${f.replace('.tsx', '')}`), 'app/shell', 'ui/kit', 'main', 'match3d/panel', 'match3d/view']) {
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
  assert.equal(createI18n('es').t('claim.title', { club: 'X' }), 'Tomar X');
});

test('rotas, preferências e nome do aparelho', () => {
  assert.deepEqual(matchPath('/club/12/'), { page: 'club', clubId: '12', section: 'overview', teamId: null });
  assert.deepEqual(matchPath('/club/12/lineup/7'), { page: 'club', clubId: '12', section: 'lineup', teamId: '7' });
  assert.deepEqual(matchPath('/universes/4'), { page: 'universes', universeId: '4' });
  assert.deepEqual(matchPath('/worlds/new/shared'), { page: 'newWorld', mode: 'shared' });
  assert.deepEqual(matchPath('/join/AB2C-DE3F'), { page: 'join', code: 'AB2C-DE3F' });
  assert.deepEqual(matchPath('/match/9'), { page: 'match', matchId: '9' });
  assert.deepEqual(matchPath('/championships'), { page: 'championships' });
  assert.deepEqual(matchPath('/nation/4'), { page: 'nation', teamId: '4' });
  assert.deepEqual(matchPath('/edition/3'), { page: 'edition', editionId: '3', view: 'table' });
  assert.deepEqual(matchPath('/edition/3/games'), { page: 'edition', editionId: '3', view: 'games' });
  for (const p of ['/edition/3/x', '/nation/x', '/club/0', '/club/1x', '/club/1/../2', '/club/1/finance/2', '/club/1/youth', '/match/', '/admin', '/worlds/new', '/join/', '/join/a%2Fb']) assert.equal(matchPath(p).page, 'notFound', p);
  const d = { theme: 'dark', contrast: false, scale: 100, motion: false, keys: true, notify: false, pitch: true, sound: false };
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
  // Conflito de gravação simultânea: o servidor desfez tudo, e a segunda tentativa vai sozinha. Mas não para sempre.
  let tries = 0;
  const busy = (n: number): typeof fetch => async (...a) => (++tries <= n ? reply(409, { code: 'conflict' }) : reply(200, { id: '1' }))(...a);
  assert.deepEqual(await make(busy(1))('getMe', {}), { id: '1' });
  assert.equal(tries, 2);
  tries = 0;
  assert.equal((await fails(busy(9))).code, 'conflict');
  assert.equal(tries, 3);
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
  assert.deepEqual(readEmailReturn('#access_token=t&type=signup'), { kind: 'confirmed', token: 't', email: null });
  const signed = `a.${Buffer.from(JSON.stringify({ email: 'Ana@x.br' })).toString('base64url')}.c`;
  assert.deepEqual(readEmailReturn(`#access_token=${signed}&type=signup`), { kind: 'confirmed', token: signed, email: 'Ana@x.br' });
  assert.deepEqual(readEmailReturn('#error=access_denied&error_code=otp_expired'), { kind: 'expired' });
});

test('dinheiro: centavos exatos acima do limite do número comum', () => {
  assert.deepEqual(['0', '5', '-5', '-1234', '900719925474099312'].map(decimal), ['0.00', '0.05', '-0.05', '-12.34', '9007199254740993.12']);
  assert.equal(createI18n('pt-BR').price('900719925474099312'), '9.007.199.254.740.993,12');
  assert.equal(createI18n('en').price('-1234'), '-12.34');
  assert.equal(createI18n('pt-BR').money('900719925474099312'), '9.007.199.254.740.993', 'nas telas de leitura, sem centavos');
  assert.equal(sum(['900719925474099312', '1', '-3']), '900719925474099310');
  assert.deepEqual([natural('revenue', '-500'), natural('liability', '0'), natural('expense', '500'), natural('asset', '-1')], ['500', '0', '500', '-1']);
});

test('dias do mundo não dependem do fuso de quem vê', () => {
  assert.equal(addDays('2027-02-28', 1), '2027-03-01');
  assert.deepEqual([monthStart('2027-01-31'), monthStart('2027-12-15', 1), monthStart('2027-01-10', -1)], ['2027-01-01', '2028-01-01', '2026-12-01']);
  assert.match(createI18n('pt-BR').day('2027-01-10'), /^10 de jan/);
});

test('súmula: minuto e detalhe do gol', () => {
  assert.deepEqual([0, 1, 3000, 3001, 45 * 3000, 45 * 3000 + 1, 90 * 3000].map(matchMinute), [1, 1, 1, 2, 45, 46, 90]);
  const goal = parseDetail('player=9 x=-1234 y=2 assist=7');
  assert.deepEqual([goal('player'), goal('assist'), goal('own'), goal('x')], [9, 7, null, null]);
  for (const other of ['', '7', 'player=x', 'autor 9']) assert.equal(parseDetail(other)('player'), null, other);
  assert.deepEqual(countEvents([{ type: 'goal', side: 'home' }, { type: 'match_started', side: null }]), [], 'sem lances não há números');
  assert.deepEqual(countEvents([{ type: 'shot', side: 'home' }, { type: 'shot', side: 'home' }, { type: 'corner', side: 'away' }]).filter((r) => r.home + r.away), [{ type: 'shot', home: 2, away: 0 }, { type: 'corner', home: 0, away: 1 }]);
});

test('escalação: trocar, completar e localizar problemas', () => {
  const orders = { formation: null, line: null, width: null, intensity: null };
  const d: Draft = { version: 0, starters: ['1', '2', ...Array<null>(9).fill(null)], bench: ['3', ...Array<null>(6).fill(null)], orders };
  assert.deepEqual(place(d, 'starters', 0, '2').starters.slice(0, 2), ['2', '1'], 'troca entre titulares');
  const swap = place(d, 'starters', 0, '3');
  assert.deepEqual([swap.starters[0], swap.bench[0]], ['3', '1'], 'troca com a reserva');
  assert.equal(place(d, 'starters', 1, null).starters[1], null);
  assert.deepEqual(d.starters.slice(0, 2), ['1', '2'], 'o original não muda');
  const p = (id: string, position: string, condition: number | null) => ({ id, position, condition });
  const full = fillByPosition({ ...d, starters: Array<null>(11).fill(null), bench: Array<null>(7).fill(null) }, [p('10', 'GK', null), p('11', 'GK', .5), p('12', 'CB', .9), p('13', 'CB', 1), p('14', 'AM', 1)]);
  assert.deepEqual(full.starters.slice(0, 4), ['11', null, '13', '12']);
  assert.equal(FORMATION_SLOTS['4-4-2'][full.starters.indexOf('14')], 'CM', 'o meia de ofício joga no meio, não aberto nem na defesa');
  assert.ok(full.bench.includes('10'), 'goleiro não joga na linha');
  assert.equal(fillByPosition({ ...d, starters: Array<null>(11).fill(null) }, [p('30', 'CB', 1)]).starters[0], null, 'nem o zagueiro vai para o gol');
  const men = ['GK', 'GK', 'CB', 'CB', 'CB', 'CM', 'CM', 'CM', 'ST', 'ST', 'ST', 'LW', 'RB', 'LB', 'LB', 'RW', 'CM', 'CB', 'CM', 'GK'].map((position, i) => p(`m${i}`, position, 1 - i / 100));
  const both = fillByPosition({ ...d, starters: Array<null>(11).fill(null), bench: Array<null>(7).fill(null) }, men), of = (id: string | null) => men.find((x) => x.id === id)?.position;
  assert.equal(both.bench.filter(Boolean).length, 7, 'o banco também se completa');
  assert.equal(of(both.bench[0]!), 'GK');
  assert.equal(new Set([...both.starters, ...both.bench]).size, 18, 'ninguém em dois lugares');
  assert.equal(fillByPosition(full, [{ id: '15', position: 'CB', secondaryPositions: ['RB'], condition: 1 }]).starters[1], '15', 'quem também joga ali serve, se não houver um da posição');
  assert.deepEqual(FORMATION_SLOTS, SERVER_SLOTS, 'as mesmas vagas do servidor');
  // O melhor entra mesmo um pouco mais cansado, e a conta é a do servidor.
  const skills = (v: number) => ({ pace: v, acceleration: v + 1, stamina: v + 2, strength: v + 3, passing: v + 4, dribbling: v + 5, finishing: v + 6, tackling: v + 7, positioning: v + 8, goalkeeping: v + 9, composure: v + 10 });
  const star = { ...p('20', 'GK', .85), attributes: skills(75) }, boy = { ...p('21', 'GK', 1), attributes: skills(40) };
  assert.equal(fillByPosition({ ...d, starters: Array<null>(11).fill(null) }, [boy, star]).starters[0], '20');
  for (const slot of new Set(Object.values(FORMATION_SLOTS).flat())) assert.ok(Math.abs(rated(star, slot) - rating({ playerId: '20', position: slot, secondary: [], condition: .85, skills: star.attributes } as never, slot)) < 1e-9, slot);
  // Cada um na sua posição, também depois de mudar a formação e de voltar.
  const team = ['GK', 'RB', 'CB', 'CB', 'LB', 'RW', 'CM', 'CM', 'LW', 'ST', 'ST'].map((position, i) => ({ id: `t${i}`, position, secondaryPositions: i === 10 ? ['CM'] : [] }));
  const flat: Draft = { ...d, starters: team.map((x) => x.id), orders: { ...d.orders, formation: null } };
  const wide = reshape(flat, team, '4-3-3');
  assert.deepEqual(wide.starters, ['t0', 't1', 't2', 't3', 't4', 't5', 't6', 't7', 't8', 't10', 't9'], 'recua o atacante que também é meia');
  assert.deepEqual(reshape(wide, team, '4-4-2').starters, [...flat.starters.slice(0, 9), 't10', 't9'], 'e ele volta ao ataque');
  assert.deepEqual([...reshape(flat, team, '3-5-2').starters].sort(), [...flat.starters].sort(), 'ninguém some nem se repete');
  assert.deepEqual([...lineupProblems(['starters.3.over_age', 'bench.0.repeated', 'version'])], [['starters.3', 'over_age'], ['bench.0', 'repeated']]);
});

test('caixa no tempo e marcas do gráfico', () => {
  const tx = (worldDay: string, ...entries: [string, string][]) => ({ id: '1', code: 'other', worldDay, description: '', postedAt: '', entries: entries.map(([account, cents]) => ({ account, cents })) });
  assert.deepEqual(cashHistory('700', [tx('2027-02-28', ['cash', '-300'], ['wages', '300']), tx('2027-02-28', ['cash', '100'], ['tickets', '-100']), tx('2027-02-10', ['loans', '5'], ['equity', '-5']), tx('2027-01-10', ['cash', '900'], ['equity', '-900'])]).map((p) => [p.day, p.cents]),
    [['2027-01-10', '900'], ['2027-02-10', '900'], ['2027-02-28', '700']]);
  assert.deepEqual(niceTicks(31, 32, 20), [20, 25, 30, 35, 40, 45], 'mudança de um ponto não vira um salto');
  assert.deepEqual(niceTicks(56, 63), [56, 58, 60, 62, 64]);
  assert.deepEqual(createI18n('pt-BR').axis([1_440_000, 1_460_000, 1_480_000]).map((x) => x.replace(/\s/g, ' ')), ['1,44 mi', '1,46 mi', '1,48 mi'], 'nenhum número repetido no eixo');
  assert.deepEqual(createI18n('en').axis([1e6, 1.5e6, 2e6]), ['1M', '1.5M', '2M']);
  for (const [a, b] of [[5, 5], [0, 0], [-3, 12], [4.1e7, 4.7e7], [99, 100]] as const) {
    const k = niceTicks(a, b);
    assert.ok(k[0]! <= a && k.at(-1)! >= b && k.length >= 3 && k.length <= 7, `${a} a ${b}: ${k}`);
  }
});

test('resumo das equipes e motivo do vermelho', () => {
  assert.equal(meanCondition([{ condition: 0.5 }, { condition: null }, { condition: 1 }]), 0.75);
  assert.equal(meanCondition([{ condition: null }]), null);
  const slot = (problem: 'no_contract' | null) => ({ position: 'CB' as const, playerId: '1', name: 'A', problem });
  assert.equal(lineupState({ version: 0, starters: [], bench: [] }), 'none');
  assert.equal(lineupState({ version: 2, starters: [slot(null)], bench: [slot(null)] }), 'saved');
  assert.equal(lineupState({ version: 2, starters: [slot('no_contract')], bench: [slot('no_contract')] }), 2);
  assert.equal(redReason('player=3 reason=second_yellow'), 'second_yellow');
  assert.equal(redReason('player=3'), null);
});

test('transmissão: pedaços cortados, estado, lances e fim', () => {
  const parse = sseParser();
  assert.deepEqual(parse('retry: 1000\n\nid: 1.0.2\nevent: pl'), []);
  assert.deepEqual(parse('ay\ndata: {"a":"x: y"}\n\nevent: end\ndata: {}\n'), [{ id: '1.0.2', event: 'play', data: '{"a":"x: y"}' }]);
  assert.deepEqual(parse('\n'), [{ id: null, event: 'end', data: '{}' }]);

  const control = { home: 'human', away: 'human' } as const, goal = (side: 'home' | 'away') => ({ tick: 10, type: 'goal', side, detail: '' });
  const orders = { home: { formation: '4-3-3', line: 60, width: 50, intensity: 40 }, away: null } as const;
  const play = (tick: number, events: ReturnType<typeof goal>[] = [], c: { home: 'human' | 'autopilot'; away: 'human' } = control): LiveMessage => ({ event: 'play', data: { tick, count: 0, frames: '', control: { ...c }, orders: null, events } });
  const state = (reset: boolean, events: ReturnType<typeof goal>[]): LiveMessage => ({ event: 'state', data: { matchId: '1', tickRate: 50, speed: 8, times: 1, totalTicks: 6000, tick: 5, pitch: { length: 105, width: 68, surface: '' }, teams: { home: { clubId: '1', teamId: '1', players: [] }, away: { clubId: '2', teamId: '2', players: [] } }, frame: '', control, orders, reset, events } });
  let live = advance(START, state(false, [goal('home')]));
  assert.equal(advance(live, play(7)), live, 'nada visível mudou: não redesenha');
  live = advance(live, play(3001, [goal('away')]));
  assert.deepEqual([clockAt(live.tick, live.events, 2700)?.minute, scoreOf(live.events)], [2, { home: 1, away: 1 }]);
  assert.equal(advance(live, play(3002, [], { home: 'autopilot', away: 'human' })).control?.home, 'autopilot');
  assert.equal(advance({ ...live, phase: 'lost' }, state(false, [goal('away')])).events.length, 3, 'retomada só soma o que faltava');
  assert.equal(advance(live, state(true, [])).events.length, 0, 'partida voltou no tempo: descarta');
  assert.equal(advance(live, { event: 'end', data: { status: 'completed', hash: null } }).phase, 'ended');
  assert.equal(advance(live, { event: 'end', data: { status: 'replaced', hash: null } }).phase, 'replaced');
  assert.equal(live.orders?.home?.line, 60, 'lance sem ordens novas mantém as que valiam');
  assert.equal(advance(live, { event: 'play', data: { tick: 3003, count: 0, frames: '', control, orders: { home: { ...orders.home, line: 70 }, away: null }, events: [] } }).orders?.home?.line, 70);
});

test('quem está em campo segue trocas e expulsões do próprio lado', () => {
  const roster = Array.from({ length: 14 }, (_, i) => i), e = (type: string, side: 'home' | 'away', detail: string) => ({ tick: 1, type, side, detail });
  const now = onPitch([e('substitution', 'home', 'out=4 in=12'), e('red_card', 'home', 'player=2 reason=second_yellow'), e('substitution', 'away', 'out=5 in=11'), e('yellow_card', 'home', 'player=3')], 'home', roster);
  assert.deepEqual(now, { playing: [0, 1, 3, 5, 6, 7, 8, 9, 10, 12], waiting: [11, 13] });
});

test('duração na maior unidade inteira', () => {
  assert.deepEqual([0.25, 59, 60, 7199, 86_400 * 2.9].map((s) => duration(s, 'pt-BR').replace(/\s/g, ' ')), ['0,2 s', '59 s', '1 min', '1 h', '2 dias']);
});

test('quantia digitada: inteira, com milhar em qualquer idioma, nunca lida errado', () => {
  assert.deepEqual(['1500', '1.500.000', '1,500,000', '1 500', '007'].map(centsOf), ['150000', '150000000', '150000000', '150000', '700']);
  assert.deepEqual(['', '0', '1,50', '1.5', '-5', '1e3', '1.500,000', '12.34.567', '9'.repeat(14)].map(centsOf), Array(9).fill(null));
});

test('identidade do clube: igual em qualquer aparelho, variada e com iniciais que cabem no escudo', () => {
  assert.deepEqual(identityOf({ name: 'Náutico Cadave' }), identityOf({ name: 'Náutico Cadave' }));
  assert.deepEqual(['Atlético de Farol', 'Juventude', 'Real Porto dos Mares', 'Nacional (URU)', 'Universidad Católica (ECU)', ''].map(initialsOf), ['AF', 'JU', 'RPM', 'NA', 'UC', '']);
  const looks = new Set(Array.from({ length: 200 }, (_, i) => { const x = identityOf({ name: `Clube ${i}` }); return `${x.main}${x.second}${x.pattern}${x.shape}`; }));
  assert.ok(looks.size > 150, `${looks.size} de 200`);
  assert.deepEqual(['Virgil van Dijk', 'Alexis Mac Allister', 'Kevin De Bruyne', 'Marc-André ter Stegen', 'Micky van de Ven', 'Jan Paul van Hecke', 'Nicolás de la Cruz', 'Ben White Johnson'].map((n) => shirtName(n)),
    ['V. van Dijk', 'A. Mac Allister', 'K. De Bruyne', 'M. ter Stegen', 'M. van de Ven', 'J. van Hecke', 'N. de la Cruz', 'B. Johnson']);
  assert.deepEqual(['Virgil van Dijk', 'Giorgian de Arrascaeta'].map((n) => shirtName(n, 9)), ['van Dijk', 'Arrascaeta']);
  assert.deepEqual(['Emerson Royal', 'Vitão', 'Carlos Alberto Souza Júnior'].map((n) => shirtName(n, 9)), ['Royal', 'Vitão', 'Souza Júnior']);
  assert.deepEqual(['Cleclino Vatreira Nunes', 'Dico', 'Alan  Patrick', 'Giorgian de Arrascaeta', 'Carlos Alberto Souza Júnior'].map((n) => shirtName(n)), ['C. Nunes', 'Dico', 'Alan Patrick', 'G. Arrascaeta', 'C. Souza Júnior']);
});

test('cores que a API manda valem mais que as do nome, e as iniciais sempre se leem', () => {
  const name = 'Náutico Cadave', own = identityOf({ name }), sent = identityOf({ name, colours: { main: '#C8102E', second: '#000000' } });
  assert.deepEqual({ ...sent, main: own.main, second: own.second, ink: own.ink, wear: own.wear }, own);
  assert.deepEqual(sent.wear, { main: '#C8102E', second: '#000000', pattern: 'plain' });
  assert.deepEqual([sent.main, sent.second], ['#C8102E', '#000000']);
  for (const main of ['#C8102E', '#000000', '#FFFFFF', '#F2B705', '#777777', '#1F2937']) for (const second of ['#000000', '#FFFFFF', '#C8102E']) {
    assert.ok(contrast(main, identityOf({ name, colours: { main, second } }).ink) >= 3, `${main} ${second}`);
  }
});

test('campo da escalação: as mesmas posições do motor', () => {
  // Cópia declarada de kFormations: se o motor mudar, este teste avisa.
  const source = readFileSync(new URL('../../sim-core/src/move.cpp', import.meta.url), 'utf8');
  const table = /kFormations\[3\]\[kOnPitch\] = \{([\s\S]*?)\n\};/.exec(source)![1]!;
  const numbers = [...table.matchAll(/\{(\.\d+), (-?\.?\d+)\}/g)].map((m) => [Number(m[1]), Number(m[2])]);
  assert.deepEqual(numbers, Object.values(FORMATIONS).flat().map((x) => [...x]));
});

test('relógio: acréscimos, segundo tempo do 46, prorrogação e pênaltis', () => {
  const T = 3000, e = (min: number, type: string, side: 'home' | 'away' | null = null) => ({ tick: min * T, type, side });
  // Primeiro tempo com 3 de acréscimo, segundo com 4, prorrogação com 1 no primeiro tempo.
  const events = [
    e(0, 'match_started'), e(45, 'goal'), e(45, 'stoppage_time'), e(46.5, 'goal'), e(48, 'half_time'), e(48, 'goal'), e(49, 'goal'), e(93, 'goal'), e(96.2, 'goal'), e(97, 'extra_time'),
    e(98, 'goal'), e(112.5, 'goal'), e(113, 'extra_half_time'), e(114, 'goal'), e(128, 'goal'), e(128, 'shootout_started'), e(128, 'shootout_goal', 'home'), e(128, 'shootout_miss', 'away'), e(128, 'full_time'),
  ];
  assert.deepEqual(clocksOf(events, 2700).map((c) => c && clockText(c)), ['1', '45', '45', '45+2', '45+3', '46', '46', '90', '90+4', '90+4', '91', '105+1', '105+1', '106', '120', '120', null, null, null]);
  assert.deepEqual(shootoutOf(events), { home: 1, away: 0 });
  assert.equal(shootoutOf(events.slice(0, 15)), null);
  // Sem acréscimos, como nas partidas já jogadas; e tempos de 40 minutos na base.
  assert.deepEqual(clocksOf([e(0, 'match_started'), e(45, 'half_time'), e(45.1, 'goal'), e(90, 'full_time')], 2700).map((c) => clockText(c!)), ['1', '45', '46', '90']);
  assert.deepEqual([[40, []], [41, []], [42, [e(41, 'half_time')]]].map(([m, b]) => clockText(clockAt((m as number) * T, b as [], 2400)!)), ['40', '40+1', '41']);
  // Ao vivo, o relógio vira o minuto na hora certa também depois de um intervalo fora do minuto cheio.
  const control = { home: 'human', away: 'human' } as const, half = { tick: 145_010, type: 'half_time', side: null, detail: '' };
  const live = advance(START, { event: 'play', data: { tick: 145_010 + T, count: 0, frames: '', control, orders: null, events: [half] } });
  assert.equal(clockText(clockAt(live.tick, live.events, 2700)!), '46');
  const next = advance(live, { event: 'play', data: { tick: 145_010 + T + 1, count: 0, frames: '', control, orders: null, events: [] } });
  assert.equal(clockText(clockAt(next.tick, next.events, 2700)!), '47');
});

test('escudo: arquivo e fonte de cada um existem, e nada executável dentro', () => {
  const dir = new URL('../public/crests/', import.meta.url);
  assert.deepEqual(readdirSync(dir).sort(), CRESTS.map((c) => c.file).sort());
  for (const c of CRESTS) {
    assert.match(c.source, /^https:\/\/commons\.wikimedia\.org\/wiki\/File:/);
    assert.equal(crestOf(c.club), `/crests/${c.file}`);
    if (c.file.endsWith('.svg')) assert.doesNotMatch(readFileSync(new URL(c.file, dir), 'utf8'), /<script|\son\w+=|<foreignObject|<!ENTITY|javascript:/i, c.file);
  }
  assert.equal(crestOf('Corinthians'), null);
});

test('campo em pé: ninguém em cima de ninguém, goleiro atrás e lateral direito à direita', () => {
  for (const f of ['4-4-2', '4-3-3', '3-5-2'] as const) {
    const s = spotsOf(f);
    assert.equal(s.length, 11);
    assert.deepEqual([s[0]!.across, s[0]!.up], [.5, 0]);
    const slots = FORMATION_SLOTS[f];
    for (const [r, l] of [['RB', 'LB'], ['RW', 'LW']]) if (slots.includes(r!)) assert.ok(s[slots.indexOf(r!)]!.across > s[slots.indexOf(l!)]!.across, `${f}: ${r} à direita de ${l}`);
    for (const [i, a] of s.entries()) {
      assert.ok(a.across > 0 && a.across < 1 && a.up >= 0 && a.up <= 1.1, `${f} ${i}`);
      for (const b of s.slice(i + 1)) assert.ok(Math.abs(a.across - b.across) >= .199 || Math.abs(a.up - b.up) >= .2, `${f}: ${JSON.stringify([a, b])}`);
    }
  }
});

test('tabela da equipe: a da liga, a do grupo dela, ou nenhuma', () => {
  const row = (teamId: string) => ({ team: { teamId } }), of = (d: object, id: string) => (tableOf(d as never, id) as unknown as ReturnType<typeof row>[] | null)?.map((r) => r.team.teamId) ?? null;
  assert.deepEqual(of({ table: [row('1'), row('2')], stages: null }, '2'), ['1', '2']);
  const stages = [{ groups: [[row('1'), row('2')], [row('3'), row('4')]] }, { groups: [] }, { groups: [[row('1'), row('4')]] }];
  assert.deepEqual(of({ table: null, stages }, '3'), ['3', '4']);
  assert.deepEqual(of({ table: null, stages }, '4'), ['1', '4'], 'vale a fase mais recente');
  assert.equal(of({ table: null, stages }, '9'), null);
  assert.equal(tableOf(undefined, '1'), null);
});

test('mais fortes do elenco: cada um na sua posição, sem goleiro nem lesionado, e o cansaço não conta', () => {
  const p = (id: string, position: string, level: number, more: object = {}) => ({ id, position, condition: 0.5, injury: null, attributes: Object.fromEntries(ATTRIBUTES.map((k) => [k, level])), ...more }) as unknown as Parameters<typeof strongest>[0][number];
  const squad = [p('gol', 'GK', 99), p('a', 'ST', 70), p('ferido', 'CB', 98, { injury: {} }), p('b', 'CB', 80, { condition: 0.1 }), p('c', 'CM', 75), p('d', 'LB', 60), p('oculto', 'ST', 0, { attributes: null })];
  assert.deepEqual(strongest(squad).map((x) => x.id), ['b', 'c', 'a']);
});

test('base: mesma conta de nível do servidor, degrau seguinte e comparação com o profissional', () => {
  const some = Object.fromEntries(ATTRIBUTES.map((a, i) => [a, 30 + i * 5])) as Record<(typeof ATTRIBUTES)[number], number>;
  for (const keeper of [true, false]) assert.ok(Math.abs(overall(some, keeper) - academyRating(some, keeper)) < 1e-9);
  assert.deepEqual(['men_u15', 'men_u17', 'men_u20', 'men_first', 'women_first'].map(nextStep), ['men_u17', 'men_u20', 'men_first', null, null]);
  const p = (id: string, position: string, n: number | null) => ({ id, position, attributes: n === null ? null : Object.fromEntries(ATTRIBUTES.map((a) => [a, n])) }) as never;
  assert.deepEqual([ahead({ low: 51, high: 74 }, 61.4), ahead({ low: 60, high: 80 }, 50), ahead({ low: 40, high: 55 }, 61)], [{ low: 61, high: 74 }, { low: 60, high: 80 }, null]);
  assert.deepEqual([room({ low: 60, high: 80 }, 50), room({ low: 55, high: 65 }, 50), room({ low: 50, high: 60 }, 51), room({ low: 40, high: 50 }, 52)], ['great', 'good', 'some', 'little']);
  assert.deepEqual([[60, 70], [50, 60], [40, 54]].map(([low, high]) => chance({ low: low!, high: high! }, 55)), ['above', 'around', 'below']);
  assert.deepEqual([.3, .45, .65].map(known), ['little', 'some', 'well']);
  const [boy, unseen] = prospects([{ id: '1', category: 'men_first', players: [p('a', 'CB', 60), p('b', 'CB', 50), p('c', 'ST', 10)] }, { id: '2', category: 'men_u20', players: [p('d', 'CB', 55), p('e', 'GK', null)] }]);
  assert.deepEqual([boy!.level, boy!.bar, boy!.rivals, boy!.passed], [55, 55, 2, 1]);
  assert.deepEqual([unseen!.level, unseen!.bar, unseen!.rivals], [null, null, 0]);
  assert.deepEqual(gains(some, { ...some, pace: some.pace + 2, passing: some.passing - 1 }, ATTRIBUTES), [{ attribute: 'pace', by: 2 }, { attribute: 'passing', by: -1 }]);
});

test('temporada que atravessa o ano leva os dois; a do ano civil, um só', () => {
  assert.equal(seasonName({ season: '2027', seasonStartsYear: 2026 }), '2026/27');
  assert.equal(seasonName({ season: '2100', seasonStartsYear: 2099 }), '2099/00');
  assert.equal(seasonName({ season: '2027', seasonStartsYear: 2027 }), '2027');
});

test('campeonatos do mundo: a casa primeiro, divisões antes das copas, regionais à parte', () => {
  const BR = { id: '1', name: 'Brasil' }, AR = { id: '2', name: 'Argentina' };
  const c = (name: string, country: typeof BR | null, tier: number | null, region: string | null = null, decider = false) => ({ name, country, tier, region, decider });
  const all = [c('Repescagem', BR, null, null, true), c('Copa', BR, null), c('Série B', BR, 2), c('Paulista', BR, null, 'SP'), c('Série A', BR, 1), c('Primera', AR, 1), c('Libertadores', null, null)];
  const seen = byCountry(all, '1', 'pt-BR');
  assert.deepEqual(seen.map((g) => g.country?.name ?? '-'), ['Brasil', '-', 'Argentina']);
  assert.deepEqual(seen[0]!.list.map((x) => x.name), ['Série A', 'Série B', 'Copa', 'Repescagem']);
  assert.deepEqual(seen[0]!.regional.map((x) => x.name), ['Paulista']);
  assert.deepEqual(byCountry(all, null, 'pt-BR').map((g) => g.country?.name ?? '-'), ['-', 'Argentina', 'Brasil']);
});

test('resultado para a equipe da lista: empate decidido nos pênaltis vale o que eles disseram; jogo de volta vencido continua vitória', () => {
  const of = (venue: 'home' | 'away', score: [number, number], kicks?: [number, number]) => formOf({ venue, match: { score: { home: score[0], away: score[1] }, penalties: kicks ? { home: kicks[0], away: kicks[1] } : null } });
  assert.deepEqual([of('home', [0, 0], [0, 2]), of('away', [0, 0], [0, 2]), of('home', [1, 0], [2, 4]), of('away', [1, 1]), formOf({ venue: 'home', match: null })], ['loss', 'win', 'win', 'draw', null]);
});

test('campeonato em destaque: o que está em andamento, a liga nacional antes das outras, e sempre o da equipe principal', () => {
  type List = NonNullable<Parameters<typeof mainLeague>[0]>;
  const c = (name: string, state: string, tier: number | null, category = 'men_first', league = true) => ({ category, league: league ? { position: 1, played: 1, points: 1 } : null, edition: { state, competition: { name, tier } } });
  const pick = (...l: ReturnType<typeof c>[]) => mainLeague(l as unknown as List)?.edition.competition.name;
  assert.equal(pick(c('Série C', 'scheduled', 3), c('Goiano', 'running', null)), 'Goiano');
  assert.equal(pick(c('Goiano', 'running', null), c('Série C', 'running', 3)), 'Série C');
  assert.equal(pick(c('Goiano', 'finished', null), c('Série C', 'scheduled', 3)), 'Série C');
  assert.equal(pick(c('Sub-20', 'running', 1, 'men_u20'), c('Série C', 'scheduled', 3)), 'Série C');
  assert.equal(pick(c('Copa', 'running', null, 'men_first', false)), undefined);
});

test('alcance da busca: parte do caixa e da folha, nunca mais do que a folha ainda sustenta', () => {
  const m = { cash: '154204300', wages: '18922800', payroll: '28922000' };
  assert.deepEqual(capsOf(m, 'sensible'), { fee: '46261290', wage: '2892200' });
  assert.deepEqual(capsOf(m, 'affordable'), { fee: m.cash, wage: m.wages });
  assert.equal(capsOf(m, 'any'), null);
  assert.equal(capsOf({ ...m, wages: '100' }, 'sensible')!.wage, '100');
  assert.deepEqual(capsOf({ ...m, wages: null }, 'sensible'), { fee: '46261290', wage: null });
  assert.equal(capsOf({ ...m, cash: null }, 'sensible'), null);
});

test('todo país do catálogo tem nome na tela, e não a sigla', async () => {
  const { countryName } = await import('../src/app/country.ts');
  const codes = readdirSync(new URL('../../backend/src/app/universe/clubs/countries', import.meta.url)).map((f) => f.replace('.json', ''));
  assert.ok(codes.length > 200);
  for (const locale of ['pt-BR', 'en', 'es']) assert.deepEqual(codes.filter((c) => countryName(c, locale) === c), [], locale);
  assert.deepEqual(['BOL', 'RSA', 'TAN'].map((c) => countryName(c, 'pt-BR')), ['Bolívia', 'África do Sul', 'Tanzânia']);
});

test('placar: gols do mesmo autor numa linha, gol contra com o autor do outro time e expulso no fim', () => {
  const T = 50 * 60, e = (m: number, type: string, side: 'home' | 'away', detail: string) => ({ tick: m * T, type, side, detail });
  const events = [e(9.5, 'goal', 'home', 'player=9 assist=7'), e(20.5, 'red_card', 'home', 'player=3 reason=violent'), e(30.5, 'goal', 'home', 'player=4 own=1'), e(40.5, 'goal', 'home', 'player=9'), e(41, 'goal', 'away', 'player=10')];
  assert.deepEqual(scorersOf(events, 'home', 2700).map((r) => [r.type, r.from, r.player, r.own, r.at.map((c) => clockText(c!)).join()]), [['goal', 'home', 9, false, '10,41'], ['goal', 'away', 4, true, '31'], ['red_card', 'home', 3, false, '21']]);
  assert.equal(scorersOf(events, 'away', 2700).length, 1);
});

test('calendário: semanas do mês começam no domingo ou na segunda e cobrem todos os dias', () => {
  const feb = weeksOf('2027-02-01', 0);
  assert.deepEqual([feb.length, feb[0]![0], feb[0]![1], feb.flat().filter(Boolean).length], [5, null, '2027-02-01', 28]);
  assert.deepEqual([weeksOf('2027-02-01', 1).length, weeksOf('2027-08-01', 1)[0]![6], weeksOf('2028-02-01', 0).flat().filter(Boolean).at(-1)], [4, '2027-08-01', '2028-02-29']);
});

test('cartão do treinador: machucado do próprio time passa na frente do intervalo, e o que foi visto não volta', () => {
  const e = (tick: number, type: string, side: 'home' | 'away' | null) => ({ tick, type, side, detail: 'player=3' });
  const events = [e(100, 'injury', 'away'), e(200, 'half_time', null), e(300, 'injury', 'home')];
  assert.equal(coachCall(events, 400, ['home'], new Set())?.tick, 300);
  assert.equal(coachCall(events, 400, ['home'], new Set([callKey(events[2]!)]))?.type, 'half_time');
  assert.equal(coachCall(events, 400, ['home'], new Set(events.map(callKey))), null);
  assert.equal(coachCall(events, 200 + 11 * 60 * 50, ['home'], new Set()), null);
});

test('fôlego: só de quem o treinador comanda e está em campo, do mais cansado ao mais inteiro', () => {
  const stats = { possession: [10, 30], energy: { home: [[0, 90], [1, 40], [2, 30]], away: null } };
  const off = [{ tick: 1, type: 'withdrawn', side: 'home' as const, detail: 'player=2' }];
  assert.deepEqual(legs(stats, off, ['home', 'away'], () => [0, 1, 2]).map((p) => p.player), [1, 0]);
  assert.deepEqual(legs(null, off, ['home'], () => [0, 1, 2]), []);
});

test('conta do mês: média do que aconteceu, sem abertura nem empréstimo, e nada antes de quatro semanas', () => {
  const tx = (worldDay: string, code: string, cents: string) => ({ id: code + worldDay, code, worldDay, description: '', postedAt: '', entries: [{ account: 'cash', cents }] });
  const list = [tx('2027-03-01', 'wages', '-600'), tx('2027-02-20', 'loan', '5000'), tx('2027-02-10', 'gate', '300'), tx('2027-01-01', 'opening_balance', '90000')];
  assert.deepEqual(monthlyCash(list, '2027-03-02'), { days: 60, in: 150n, out: 300n, once: 0n });
  assert.equal(monthlyCash([tx('2027-02-20', 'wages', '-600')], '2027-03-02'), null);
  assert.equal(monthlyCash([], '2027-03-02'), null);
});
test('linhas de onde veio e foi somam exatamente o total do mês, com o resto em uma linha', () => {
  const tx = (worldDay: string, code: string, cents: string) => ({ id: code + worldDay, code, worldDay, description: '', postedAt: '', entries: [{ account: 'cash', cents }] });
  const list = [tx('2027-03-01', 'gate', '700'), tx('2027-02-25', 'sponsor', '333'), tx('2027-02-20', 'tv', '111'), tx('2027-02-10', 'gate', '501'), tx('2027-02-05', 'prize', '999'), tx('2027-02-03', 'ticket_refund', '41'), tx('2027-03-01', 'wages', '-600'), tx('2027-02-12', 'transport', '-77'), tx('2027-02-20', 'loan', '5000'), tx('2027-01-31', 'utilities', '-13')];
  const f = monthlyFlows(list, '2027-03-02');
  assert.ok(f);
  const sum = (rows: { cents: bigint }[]) => rows.reduce((n, r) => n + r.cents, 0n);
  assert.equal(sum(sharesOf(f.byCode, 'in', f.in)), f.in);
  assert.equal(sum(sharesOf(f.byCode, 'out', f.out)), f.out);
  assert.equal(sharesOf(f.byCode, 'in', f.in).length, 4);
  assert.equal(monthlyCash(list, '2027-03-02')?.in, f.in);
});

test('transmissão: o tick sem arredondar fica em dia onde o campo alagado para o jogo', () => {
  const control = { home: 'human', away: 'human' } as const;
  const play = (tick: number, events: { tick: number; type: string; side: null; detail: string }[] = []): LiveMessage => ({ event: 'play', data: { tick, count: 0, frames: '', control, orders: null, events } });
  let live = advance(START, play(5));
  live = advance(live, play(10));
  assert.equal(live.raw, 10, 'começo atrasado');
  live = advance(live, play(15));
  assert.equal(live.raw, 15, 'saiu da parada');
  // Segundo tempo: o minuto cheio conta do apito do intervalo, que não cai em número redondo.
  live = advance(live, play(135_205, [{ tick: 135_205, type: 'half_time', side: null, detail: '' }]));
  live = advance(live, play(137_800));
  live = advance(live, play(138_205));
  assert.equal(live.raw, 138_205);
  assert.notEqual(advance(live, play(138_210)).raw, 138_205);
});

test('número para o suporte só quando o jogo falhou, não em recusa comum', () => {
  assert.equal(supportId(new ApiError('internal', { requestId: 'r1' })), 'r1');
  assert.equal(supportId(new ApiError('price_out_of_range', { requestId: 'r2' })), null);
  assert.equal(supportId(new ApiError('window_closed', { requestId: 'r3' })), null);
});
