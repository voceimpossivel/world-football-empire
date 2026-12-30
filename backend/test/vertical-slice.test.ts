import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import { promisify } from 'node:util';
import { inTx } from '../src/platform/db.ts';
import { decodeFrame, type Frame } from '../src/modules/engine/contract.ts';
import { setPace } from '../src/modules/world/contract.ts';
import { SLOTS } from '../src/app/management.ts';
import { provider } from './api-support.ts';
import { freshDb } from './support.ts';

type Json = Record<string, any>;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function until<T>(what: string, ask: () => Promise<T | undefined | false>, ms = 45_000): Promise<T> {
  for (const t0 = performance.now(); ; await sleep(150)) { const v = await ask(); if (v) return v; assert.ok(performance.now() - t0 < ms, `demorou demais: ${what}`); }
}
const shift = (day: string, n: number): string => new Date(Date.parse(day) + n * 86_400_000).toISOString().slice(0, 10);
const median = (x: number[]): number => [...x].sort((a, b) => a - b)[x.length >> 1]!;
const framesOf = (b64: string, count: number): Frame[] => { const b = Buffer.from(b64, 'base64'), size = b.length / count; return Array.from({ length: count }, (_, i) => decodeFrame(b.subarray(i * size, (i + 1) * size))); };

/** O que se vê nos quadros: a bola no chão que sai de um atleta e chega a um companheiro (passe) e a que anda cinco metros junto ao mesmo pé (condução). */
function seen(frames: Frame[]): { passes: number; carries: number } {
  let passes = 0, carries = 0, holder = '', from = { x: 0, y: 0 }, counted = false;
  for (const f of frames) {
    const near = f.players.map((p) => ({ id: `${p.side}.${p.roster}`, d: Math.hypot(p.x - f.ball.x, p.y - f.ball.y) })).sort((a, b) => a.d - b.d)[0]!;
    if (near.d > 1.2 || f.ball.z > 0.6) continue;
    if (near.id !== holder) {
      if (holder.split('.')[0] === near.id.split('.')[0]) passes++;
      holder = near.id; from = { x: f.ball.x, y: f.ball.y }; counted = false;
    } else if (!counted && Math.hypot(f.ball.x - from.x, f.ball.y - from.y) > 5) { carries++; counted = true; }
  }
  return { passes, carries };
}

/** O servidor de produção, em processo próprio, com o processo do mundo e os motores C++ que ele abre. */
async function boot(t: TestContext, env: NodeJS.ProcessEnv) {
  const p = spawn(process.execPath, [new URL('../src/app/main.ts', import.meta.url).pathname], { env, stdio: ['ignore', 'pipe', 'inherit'] });
  t.after(() => p.kill('SIGKILL'));
  let out = '';
  p.stdout.setEncoding('utf8').on('data', (d: string) => { out += d; });
  const port = await until('subir o servidor', async () => /api na porta (\d+)/.exec(out)?.[1]);
  return { kill: async () => { const end = once(p, 'exit'); p.kill('SIGKILL'); await end; }, url: `http://127.0.0.1:${port}` };
}

/**
 * A primeira fatia vertical, do começo ao fim, como pessoas a jogariam: só a API pública, com os processos e o motor de verdade.
 * O que NÃO é o jogo de produção, e por quê:
 * - a liga profissional tem tempos de 60 s, gravados por SQL antes de alguém entrar: 90 minutos a 8x levam mais de 11 minutos. Sub-20 e sub-17 jogam o regulamento inteiro.
 * - o ritmo é de um dia a cada 5 s, posto por setPace: pace.ts recusa dia em que não cabem 90 minutos.
 * - as semanas sem jogo andam por run.ts, o comando do operador, que processa cada dia por inteiro.
 */
test('fatia vertical: três pessoas, dois clubes, do login ao dia seguinte à rodada, com queda do servidor', async (t) => {
  assert.match(process.env['WFE_MATCH_RUNNER'] ?? '', /wfe_match_runner$/, 'só com o motor C++');
  const idp = await provider(t), db = await freshDb(t);
  const env = { ...process.env, WFE_DATABASE_URL: (db.options as { connectionString: string }).connectionString, WFE_OIDC_ISSUER: 'https://login.test', WFE_OIDC_AUDIENCE: 'wfe', WFE_OIDC_JWKS_URL: idp.jwksUrl, PORT: '0' };
  const cli = async (file: string, ...args: string[]) => (await promisify(execFile)(process.execPath, [new URL(`../src/app/${file}`, import.meta.url).pathname, ...args], { env })).stdout;
  const t0 = performance.now(), lap = (s: string) => t.diagnostic(`${((performance.now() - t0) / 1000).toFixed(1)} s: ${s}`);

  await cli('universe/create.ts', '--name', 'Fatia', '--seed', '7', '--countries', '1', '--confederations', '1', '--divisions', '1', '--clubs', '4');
  await inTx(db, async (tx) => { await tx.query('SET LOCAL session_replication_role = replica'); await tx.query(`UPDATE competitions.rule_set SET half_seconds = 60 WHERE name = 'Liga profissional'`); });
  let server = await boot(t, env);
  const call = async (token: string | null, method: string, path: string, body?: unknown): Promise<{ status: number; body: Json }> => {
    const r = await fetch(`${server.url}/v1${path}`, { method, headers: token ? { authorization: `Bearer ${token}` } : {}, ...(body === undefined ? {} : { body: JSON.stringify(body) }) }), text = await r.text();
    return { status: r.status, body: text ? JSON.parse(text) : {} };
  };
  const ok = async (token: string | null, method: string, path: string, body?: unknown): Promise<any> => { const r = await call(token, method, path, body); assert.ok(r.status < 300, `${method} ${path}: ${r.status} ${JSON.stringify(r.body)}`); return r.body; };
  const get = (token: string, path: string) => ok(token, 'GET', path);

  // ----- entrar, escolher o universo, assumir o clube -----
  const enter = async (sub: string): Promise<string> => {
    const { token } = await ok(null, 'POST', '/sessions', { loginToken: await idp.sign({ sub }), device: 'PC' });
    await ok(token, 'PATCH', '/me', { handle: sub });
    return token;
  };
  assert.equal((await call(null, 'POST', '/sessions', { loginToken: await idp.sign({ sub: 'ana' }, true), device: 'PC' })).status, 401, 'assinatura falsa não entra');
  const [ana, bia, caio] = [await enter('ana'), await enter('bia'), await enter('caio')];
  const universe = (await get(ana, '/universes')).universes.find((u: Json) => u.name === 'Fatia'), start: string = universe.currentDay;
  const offered = (await get(ana, `/universes/${universe.id}/clubs`)).clubs;
  assert.deepEqual(offered.map((c: Json) => c.control), ['ai', 'ai', 'ai', 'ai']);
  const mine: string = offered[0].id;
  await ok(ana, 'POST', `/clubs/${mine}/claim`);
  assert.equal((await call(caio, 'POST', `/clubs/${mine}/claim`)).body['code'], 'club_taken');

  // Bia aceita o cargo de treinadora; Caio assume o adversário da primeira rodada.
  const [found] = (await get(ana, `/clubs/${mine}/people?handle=bia`)).people;
  await ok(ana, 'POST', `/clubs/${mine}/invites`, { ...found, role: 'coach' });
  await ok(bia, 'POST', `/invites/${(await get(bia, '/me/invites')).invites[0].id}/accept`);
  const teamsOf = async (token: string, club: string) => new Map<string, string>((await get(token, `/clubs/${club}`)).teams.map((x: Json) => [x.category, x.id]));
  const my = await teamsOf(ana, mine);
  const round = (await get(ana, `/clubs/${mine}/fixtures?teamId=${my.get('men_first')}&limit=1`)).fixtures[0], day: string = round.day;
  const theirs: string = round.opponent.clubId, venue: 'home' | 'away' = round.venue, away = venue === 'home' ? 'away' as const : 'home' as const;
  await ok(caio, 'POST', `/clubs/${theirs}/claim`);
  const his = await teamsOf(caio, theirs);
  assert.deepEqual((await get(ana, `/universes/${universe.id}/clubs`)).clubs.map((c: Json) => c.control).sort(), ['ai', 'ai', 'human', 'human']);
  assert.equal((await call(caio, 'GET', `/teams/${my.get('men_first')}/lineup`)).status, 403, 'a prancheta do rival é fechada');

  // ----- elenco, treino e escalação -----
  const squad = async (token: string, team: string): Promise<Json[]> => (await get(token, `/teams/${team}/squad`)).players;
  // Um garoto da base sobe para o profissional.
  let boy: Json | undefined;
  for (const category of ['men_u20', 'men_u17']) for (const p of await squad(ana, my.get(category)!)) if (!boy && p.position !== 'GK' && `${Number(p.birthDate.slice(0, 4)) + 18}${p.birthDate.slice(4)}` > day)
    if ((await call(ana, 'POST', `/clubs/${mine}/players/${p.id}/move`, { fromTeamId: my.get(category), toTeamId: my.get('men_first') })).status === 200) boy = p;
  assert.ok(boy, 'algum atleta que ainda terá 17 anos ou menos na rodada pode subir');
  const monday = (await get(bia, `/teams/${my.get('men_u20')}/training`)).next.weekStart;
  for (const [team, focus, intensity] of [['men_first', 'tactical', 20], ['men_u20', 'technical', 95]] as const) await ok(bia, 'PUT', `/teams/${my.get(team)}/training`, { weekStart: monday, focus, intensity });
  assert.equal((await call(caio, 'PUT', `/teams/${my.get('men_u20')}/training`, { weekStart: monday, focus: 'physical', intensity: 0 })).status, 403);
  /** Cada vaga com quem joga ali e, na falta, qualquer jogador de linha; `must` entra de qualquer jeito. */
  const pick = (all: Json[], must?: string) => {
    const free = all.filter((p) => !p['injury']), taken = new Set<string>(must ? [must] : []);
    const take = (test: (p: Json) => boolean) => { const p = free.find((x) => !taken.has(x['id']) && test(x)); if (p) taken.add(p['id']); return p?.['id'] as string | undefined; };
    const starters = SLOTS.map((s, i) => (must && i === 9 ? must : take((p) => p['position'] === s) ?? take((p) => p['position'] !== 'GK'))!);
    return { starters, bench: free.map((p) => p['id'] as string).filter((id) => !taken.has(id)).slice(0, 7) };
  };
  const NONE = { formation: null, line: null, width: null, intensity: null };
  const save = async (token: string, team: string, must?: string, orders: object = {}) => ok(token, 'PUT', `/teams/${team}/lineup`, { version: (await get(token, `/teams/${team}/lineup`)).version, ...pick(await squad(token, team), must), orders: { ...NONE, ...orders } });
  await save(bia, my.get('men_first')!);
  await save(bia, my.get('men_u20')!);
  lap('contas, clubes, treino e escalações');

  // ----- o mundo anda -----
  await cli('world/run.ts', '--universe', universe.id, '--days', String((Date.parse(day) - Date.parse(start)) / 86_400_000 - 1));
  const eve = { first: await squad(ana, my.get('men_first')!), u20: await squad(ana, my.get('men_u20')!) };
  const condition = (x: Json[]) => median(x.map((p) => p['condition']));
  assert.ok(condition(eve.u20) < condition(eve.first) - 0.05, `três semanas de treino forte cansam mais que as de treino leve: ${condition(eve.u20)} e ${condition(eve.first)}`);
  // Na véspera, com os lesionados já conhecidos, cada um refaz a escalação: o garoto é titular.
  await save(bia, my.get('men_first')!, boy['id'], { line: 62 });
  const youth = await save(bia, my.get('men_u20')!);
  await save(caio, his.get('men_first')!, undefined, { formation: '4-3-3' });
  await inTx(db, (tx) => setPace(tx, universe.id, { daySeconds: 5, lineupSeconds: 1, kickoffSeconds: [4], speed: 8 }));
  lap(`véspera, ${shift(day, -1)}`);
  const gameOf = async (token: string, club: string, team: string): Promise<Json> => (await get(token, `/clubs/${club}/fixtures?from=${day}&to=${day}&teamId=${team}`)).fixtures[0];
  const booked = await until('a rodada abrir', async () => (await gameOf(ana, mine, my.get('men_first')!)).match);
  assert.equal(booked['status'], 'live');
  assert.ok(booked['kickoffAt'], 'com hora marcada');
  const id: string = booked['id'], sheet = await get(bia, `/matches/${id}`);
  assert.ok(sheet[venue].lineup.slice(0, 11).some((p: Json) => p.playerId === boy['id']));
  lap('rodada aberta');

  // ----- a partida ao vivo, assistida pelos dois lados -----
  /** Assiste até o fim e guarda tudo o que recebeu. */
  const watch = (token: string) => {
    const got = { state: undefined as Json | undefined, plays: [] as Json[], frames: [] as Frame[], events: [] as Json[], end: undefined as Json | undefined };
    const done = (async () => {
      const r = await until('a transmissão abrir', async () => { const x = await fetch(`${server.url}/v1/matches/${id}/live`, { headers: { authorization: `Bearer ${token}` } }); if (x.ok) return x; await x.body?.cancel(); return undefined; });
      let rest = '';
      for await (const chunk of r.body!.pipeThrough(new TextDecoderStream())) {
        const parts = (rest + chunk).split('\n\n');
        rest = parts.pop()!;
        for (const m of parts) {
          const kind = /^event: (.+)$/m.exec(m)?.[1], data = JSON.parse(/^data: (.+)$/m.exec(m)?.[1] ?? 'null') as Json;
          if (kind === 'state') { got.state = data; got.events.push(...data['events']); }
          if (kind === 'play') { got.plays.push(data); got.events.push(...data['events']); if (data['count']) got.frames.push(...framesOf(data['frames'], data['count'])); }
          if (kind === 'end') got.end = data;
        }
      }
    })();
    return { got, done };
  };
  const [w1, w2] = [watch(bia), watch(caio)];
  await until('o apito inicial', async () => w1.got.plays.length > 3 && w2.got.plays.length > 3);
  await ok(bia, 'PUT', `/matches/${id}/attendance`, { side: venue });
  await ok(caio, 'PUT', `/matches/${id}/attendance`, { side: away });
  const order = (token: string, side: string, o: object) => call(token, 'POST', `/matches/${id}/commands`, { clientKey: randomUUID(), side, ...o });
  // O garoto está na vaga 9 e fica em campo. Trocas pedidas agora entram na primeira bola parada, no mais tardar no intervalo.
  for (const [token, side, orders] of [[bia, venue, [{ type: 'set_intensity', value: 81 }, { type: 'substitute', outIndex: 6, inIndex: 12 }]], [caio, away, [{ type: 'set_width', value: 73 }, { type: 'substitute', outIndex: 7, inIndex: 13 }]]] as const)
    for (const o of orders) assert.equal((await order(token, side, o)).status, 202);
  assert.equal((await order(caio, venue, { type: 'set_line', value: 0 })).status, 403, 'ninguém manda no time do outro');

  // Enquanto isso, as partidas da base já foram jogadas, e quem quiser as assiste.
  const replay = async (category: string) => {
    const g = await until(`${category} terminar`, async () => { const m = (await gameOf(ana, mine, my.get(category)!)).match; return m?.status === 'completed' && m; });
    const r = await get(ana, `/matches/${g.id}/replay`), shot = r.events.find((e: Json) => e.type === 'shot'), of = (type: string) => r.events.filter((e: Json) => e.type === type);
    assert.ok(shot && of('save').length + of('goal').length > 0, 'houve finalização, e defesa ou gol');
    assert.deepEqual([of('goal').filter((e: Json) => e.side === 'home').length, of('goal').filter((e: Json) => e.side === 'away').length], [g.score.home, g.score.away]);
    const clip = await get(ana, `/matches/${g.id}/replay/${shot.clip.fromTick}/${shot.clip.toTick}`), frames = framesOf(clip.frames, clip.count);
    assert.ok(frames[0]!.tick <= shot.tick && frames.at(-1)!.tick >= shot.tick && frames.length > 100);
    assert.ok(Math.max(...frames.map((f) => Math.hypot(f.ball.x - frames[0]!.ball.x, f.ball.y - frames[0]!.ball.y))) > 5, 'a bola anda');
    return { id: g.id as string, replay: r, sheet: await get(ana, `/matches/${g.id}`), side: (await gameOf(ana, mine, my.get(category)!))['venue'] as 'home' | 'away' };
  };
  const [u20, u17] = await Promise.all([replay('men_u20'), replay('men_u17')]);
  assert.ok(u20.replay.totalTicks > 270_000 && u17.replay.totalTicks > 240_000 && u17.replay.totalTicks < 270_000 + 24_000, 'a base joga o regulamento inteiro, 90 e 80 minutos, mais os acréscimos');
  const usable = (await get(bia, `/teams/${my.get('men_u20')}/lineup`)).starters as Json[];
  for (const [i, p] of youth.starters.entries()) if (!usable[i]!['problem']) assert.equal(u20.sheet[u20.side].lineup[i].playerId, p.playerId, 'jogou quem a treinadora escolheu');
  lap('base jogada e assistida');

  await Promise.all([w1.done, w2.done]);
  lap('fim da partida ao vivo');
  const final = await get(ana, `/matches/${id}`), subs = (x: Json[]) => x.filter((e) => e['type'] === 'substitution').map((e) => [e['side'], e['detail']]).sort();
  assert.deepEqual([final.status, w1.got.end?.['status'], w2.got.end?.['status']], ['completed', 'completed', 'completed']);
  // As ordens entram na hora em que chegam, então a partida muda a cada execução: troca a mais só vale para quem se machucou.
  const wanted = [[venue, 'out=6 in=12'], [away, 'out=7 in=13']].sort(), key = (x: unknown[]) => x.join(' ');
  const hurt = new Set((final.events as Json[]).filter((e) => e['type'] === 'injury').map((e) => `${e['side']} ${/player=(\d+)/.exec(e['detail'])![1]}`));
  assert.deepEqual(subs(final.events).filter((x) => wanted.some((w) => key(w) === key(x)) || !hurt.has(`${x[0]} ${/out=(\d+)/.exec(x[1] as string)![1]}`)), wanted);
  for (const { got } of [w1, w2]) {
    const open = (x: Json[]) => x.filter((e) => !e['type'].startsWith('command_')).map((e) => [e['tick'], e['type'], e['side'], e['detail']]);
    assert.deepEqual(open(got.events), open(final.events), 'a transmissão mostrou os lances da súmula, um por um');
    const last = got.frames.at(-1)!;
    assert.deepEqual(last.score, [final.score.home, final.score.away]);
    assert.ok(got.frames.length > 1000, `${got.frames.length} quadros`);
  }
  const eyes = seen(w1.got.frames);
  // Dois minutos e ordens que chegam em instantes diferentes a cada execução: conduções são procuradas no sub-20, que é sempre o mesmo jogo, em dez minutos dele: sai perto de uma condução longa a cada dois.
  const base: ReturnType<typeof seen>[] = [];
  for (let from = 0; from < 30_000; from += 1500) { const p = await get(ana, `/matches/${u20.id}/replay/${from}/${from + 1500}`); base.push(seen(framesOf(p.frames, p.count))); }
  t.diagnostic(`ao vivo, 120 s de jogo: ${JSON.stringify(eyes)}, placar ${final.score.home} a ${final.score.away}, ${final.events.map((e: Json) => `${e.tick} ${e.type} ${e.detail}`).join('; ')}; dez minutos do sub-20: ${JSON.stringify(base)}`);
  assert.ok(eyes.passes >= 3 && base.reduce((n, b) => n + b.passes, 0) >= 5 && base.reduce((n, b) => n + b.carries, 0) >= 1);
  // Cada lado viu as próprias ordens valerem e nada da prancheta do outro.
  const last = (g: typeof w1.got) => g.plays.map((p) => p['orders']).filter(Boolean).at(-1) ?? g.state!['orders'];
  assert.deepEqual([last(w1.got)[venue].line, last(w1.got)[venue].intensity, last(w1.got)[away]], [62, 81, null]);
  assert.deepEqual([last(w2.got)[away].formation, last(w2.got)[away].width, last(w2.got)[venue]], ['4-3-3', 73, null]);

  // ----- o dia fecha, e o resultado chega a todo lado -----
  await until('o dia fechar', async () => (await get(ana, `/clubs/${mine}`)).currentDay > day);
  await cli('world/pace.ts', '--universe', universe.id, '--pause');
  const host = venue === 'home' ? [ana, mine] as const : [caio, theirs] as const;
  const { score } = final, points = (f: number, a: number) => (f > a ? 3 : f === a ? 1 : 0), [gh, ga] = [score.home, score.away];
  const standings = await get(ana, `/editions/${round.competition.editionId}/standings`), row = (club: string) => standings.table.find((r: Json) => r.team.clubId === club);
  const [h, a] = [row(final.home.clubId), row(final.away.clubId)];
  assert.deepEqual([h.played, h.points, h.goalsFor, h.goalsAgainst, a.played, a.points, a.goalsFor, a.goalsAgainst], [1, points(gh, ga), gh, ga, 1, points(ga, gh), ga, gh]);
  assert.equal(standings.table.reduce((n: number, r: Json) => n + r.played, 0), 4, 'os dois clubes da IA também jogaram');
  const gate = (await get(host[0], `/clubs/${host[1]}/finance`)).transactions.filter((x: Json) => x.code === 'gate' && x.worldDay === day);
  assert.ok(gate.length === 1 && gate[0].entries.some((e: Json) => e.account === 'cash' && BigInt(e.cents) > 0n), 'bilheteria no caixa do mandante');
  const news = (await get(ana, `/clubs/${mine}/news`)).news;
  assert.ok(news.some((n: Json) => n.day === day && n.code === 'youth_debut' && n.headline.includes(boy!['name'])), 'a estreia do garoto virou notícia');
  assert.deepEqual((await gameOf(ana, mine, my.get('men_first')!))['match'].score, score);
  assert.equal((await get(ana, `/clubs/${mine}/competitions`)).competitions.find((c: Json) => c.edition.id === round.competition.editionId).league.played, 1);
  // Quem jogou 90 minutos no sub-20 está mais cansado do que quem ficou fora, e os minutos ficaram na ficha.
  const tired = new Map((await squad(ana, my.get('men_u20')!)).map((p) => [p['id'] as string, p['condition'] as number])), before = new Map(eve.u20.map((p) => [p['id'] as string, p['condition'] as number]));
  const played = u20.sheet[u20.side].lineup.slice(0, 11).map((p: Json) => p.playerId) as string[], rested = [...tired.keys()].filter((p) => !played.includes(p));
  const change = (ids: string[]) => median(ids.filter((p) => tired.has(p) && before.has(p)).map((p) => tired.get(p)! - before.get(p)!));
  assert.ok(change(played) < change(rested) - 0.1, `${change(played)} e ${change(rested)}`);
  assert.deepEqual((await get(ana, `/players/${played[0]}`)).season, { year: 2027, matches: 1, minutes: Math.round(u20.replay.totalTicks / 3000) }, '90 minutos e os acréscimos');
  assert.equal((await get(ana, `/players/${boy['id']}`)).season.matches, 1);

  // ----- matar o servidor: tudo continua lá -----
  const photo = async () => {
    const out: Json = {};
    for (const [who, path] of [[ana, '/me/clubs'], [bia, '/me/clubs'], [caio, '/me/clubs'], [ana, `/clubs/${mine}`], [ana, `/clubs/${mine}/members`], [ana, `/clubs/${mine}/fixtures`], [ana, `/clubs/${mine}/finance`], [ana, `/clubs/${mine}/news`], [ana, `/clubs/${mine}/competitions`],
      [ana, `/editions/${round.competition.editionId}/standings`], [ana, `/matches/${id}`], [ana, `/matches/${id}/replay`], [caio, `/matches/${id}/replay`], [ana, `/matches/${u20.id}`], [ana, `/matches/${u17.id}`], [bia, `/teams/${my.get('men_first')}/lineup`], [bia, `/teams/${my.get('men_u20')}/training`],
      [ana, `/teams/${my.get('men_first')}/squad`], [ana, `/teams/${my.get('men_u20')}/squad`], [caio, `/teams/${his.get('men_first')}/lineup`]] as const) out[`${[ana, bia, caio].indexOf(who)} ${path}`] = await get(who, path);
    return out;
  };
  const past = await photo();
  await server.kill();
  server = await boot(t, env);
  assert.deepEqual(await photo(), past, 'as mesmas sessões leem o mesmo mundo');
  const swap = final.events.find((e: Json) => e.type === 'substitution'), clip = await get(caio, `/matches/${id}/replay/${swap.tick}/${swap.tick + 100}`);
  const again = framesOf(clip.frames, clip.count), live = new Map(w2.got.frames.map((f) => [f.tick, f]));
  assert.ok(again.filter((f) => live.has(f.tick)).length > 5);
  for (const f of again) if (live.has(f.tick)) assert.deepEqual(f, live.get(f.tick), 'o replay é a partida que passou ao vivo');
  lap('servidor morto e religado');

  // ----- as semanas passam, e os jovens evoluem -----
  await cli('world/run.ts', '--universe', universe.id, '--days', '56');
  const grown: string[] = [];
  for (const p of eve.u20) {
    const history = (await get(ana, `/players/${p['id']}`)).attributeHistory as Json[] | null; // do mais novo ao mais antigo
    if (!history || history.length < 2) continue;
    const { effectiveOn: _, ...now } = history[0]!, { effectiveOn: born, ...then } = history.at(-1)!;
    assert.equal(born, start);
    const up = Object.keys(now).filter((k) => now[k] > then[k]);
    if (up.length) grown.push(`${p['name']}, ${p['age']} anos: ${up.map((k) => `${k} ${then[k]} para ${now[k]}`).join(', ')}`);
  }
  t.diagnostic(`evoluíram ${grown.length} de ${eve.u20.length} do sub-20; ${grown[0]}`);
  assert.ok(grown.length > 0, 'algum jovem melhorou em onze semanas');
  await server.kill();
  lap('fim');
});
