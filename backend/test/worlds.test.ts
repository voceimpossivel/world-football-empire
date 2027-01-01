import { adoptWorld } from '../src/app/universe/adopt.ts';
import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { inTx, type Db } from '../src/platform/db.ts';
import { smallUniverse } from '../src/app/universe/generate.ts';
import { foundUniverse } from '../src/app/world/found.ts';
import { Pacer, stepUniverse } from '../src/app/world/pacer.ts';
import { playResultsFirst } from '../src/app/world/clock.ts';
import { lockDayStart } from '../src/modules/world/contract.ts';
import { paceFor } from '../src/app/universe/requests.ts';
import { runConsumers } from '../src/app/consumers.ts';
import { haltOnNews, watchAdvance } from '../src/app/happenings.ts';
import { moveOn, registerWorld, type WorldMode, resultOnlyClubs } from '../src/modules/permissions/contract.ts';
import { setPace } from '../src/modules/world/contract.ts';
import { start } from './api-support.ts';
import { concludeUnwatched } from '../src/app/unwatched.ts';
import { LiveMatches } from '../src/modules/matches/contract.ts';
import { fakeEngine, today } from './world-support.ts';

const TINY = { ...smallUniverse, countries: 1, confederations: 1 };
const one = async <T = string>(db: Db, sql: string, args: unknown[] = []): Promise<T> => Object.values((await db.query(sql, args)).rows[0]!)[0] as T;

/** Um mundo de pessoas pequeno, pronto, criado por coach0 pelo mesmo caminho do processo de criação. */
async function setup(t: TestContext, mode: WorldMode, maxMembers = 3, dayMinutes: number | null = null) {
  fakeEngine(t);
  const x = await start(t), { db, s } = x;
  const u = (await foundUniverse(db, TINY, 5, { name: 'Mundo da turma', kind: 'custom' })).universeId;
  await inTx(db, async (tx) => { await registerWorld(tx, { universeId: u, mode, hostUserId: s.users[0]!, maxMembers }); await setPace(tx, u, paceFor(dayMinutes)); });
  const tokens: Record<string, string> = {};
  const as = async (who: string, method: string, path: string, body?: unknown) => x.call(method, path, { token: (tokens[who] ??= await x.login(who)), ...(body === undefined ? {} : { body }) });
  const clubs = (await db.query<{ id: string }>(`SELECT c.id FROM clubs.club c JOIN clubs.team t ON t.club_id = c.id AND t.category = 'men_first' JOIN calendar.fixture f ON t.id IN (f.home_team_id, f.away_team_id) WHERE c.universe_id = $1 GROUP BY c.id ORDER BY c.id`, [u])).rows.map((r) => r.id);
  return { ...x, u, as, clubs, world: `/v1/worlds/${u}` };
}
const failure = (r: { status: number; body: Record<string, any> }) => [r.status, r.body['code'], ...(r.body['fields'] ? [r.body['fields']] : [])];

test('mundo com amigos: convite por código, vagas, clube, saída e troca de anfitrião', async (t) => {
  const { db, as, call, u, world, clubs, s } = await setup(t, 'shared', 2);
  // Quem está de fora não sabe que o mundo existe, em nenhuma rota dele.
  for (const [m, p, b] of [['PATCH', world, { maxMembers: 5 }], ['DELETE', world], ['POST', `${world}/invite`], ['DELETE', `${world}/invite`], ['PUT', `${world}/ready`, { to: 'day' }], ['DELETE', `${world}/members/${s.users[0]}`]] as const) assert.deepEqual(failure(await as('ana', m, p, b)), [404, 'universe_not_found'], p);
  assert.equal((await as('ana', 'GET', '/v1/universes')).body['universes'].some((x: any) => x.id === u), false);
  assert.deepEqual(failure(await as('ana', 'POST', `/v1/clubs/${clubs[0]}/claim`)), [404, 'club_not_found']);

  const opened = (await as('coach0', 'POST', `${world}/invite`)).body, code = opened['invite'].code as string;
  assert.match(code, /^[2-9A-Z]{8}$/);
  const seen = (await as('ana', 'GET', `/v1/world-invites/${code.slice(0, 4).toLowerCase()}-${code.slice(4)}`)).body;
  assert.deepEqual([seen['name'], seen['host'], seen['members'], seen['maxMembers'], seen['joined']], ['Mundo da turma', 'coach0', 1, 2, false]);
  assert.deepEqual(failure(await as('ana', 'GET', '/v1/world-invites/AAAAAAAA')), [404, 'world_invite_not_found']);
  // Sem conta: o nome do mundo e de quem chamou, e nada mais.
  assert.deepEqual((await call('GET', `/v1/world-invite-cards/${code}`, { token: null })).body, { name: 'Mundo da turma', host: 'coach0' });

  // Uma vaga e três pessoas ao mesmo tempo: uma entra.
  await Promise.all(['ana', 'bia', 'caio'].map((w) => as(w, 'GET', '/v1/me')));
  const tries = await Promise.all(['ana', 'bia', 'caio'].map((w) => as(w, 'POST', `/v1/world-invites/${code}/join`)));
  assert.deepEqual(tries.map((r) => r.status).sort(), [200, 409, 409]);
  assert.equal(tries.find((r) => r.status === 409)!.body['code'], 'world_full');
  const guest = ['ana', 'bia', 'caio'][tries.findIndex((r) => r.status === 200)]!, other = guest === 'ana' ? 'bia' : 'ana';
  assert.equal((await as(guest, 'POST', `/v1/world-invites/${code}/join`)).status, 200, 'entrar de novo não gasta vaga');
  const card = async (c: string) => failure(await call('GET', `/v1/world-invite-cards/${c}`, { token: null }));
  assert.deepEqual(await card(code), [404, 'world_invite_not_found'], 'mundo cheio');
  const inside = (await as(guest, 'GET', '/v1/worlds')).body['worlds'][0];
  assert.deepEqual([inside.host, inside.invite, inside.members.length], [false, null, 2], 'o código é só do anfitrião');
  assert.equal((await as(guest, 'GET', '/v1/universes')).body['universes'].find((x: any) => x.id === u).access, 'shared');
  for (const [m, p, b] of [['PATCH', world, { maxMembers: 5 }], ['DELETE', world], ['POST', `${world}/invite`], ['DELETE', `${world}/members/${s.users[0]}`]] as const) assert.deepEqual(failure(await as(guest, m, p, b)), [403, 'forbidden'], p);
  assert.deepEqual(failure(await as('coach0', 'PATCH', world, { maxMembers: 1 })).slice(0, 2), [400, 'invalid_request']);

  // Cada um com um clube; o do outro está ocupado.
  assert.equal((await as('coach0', 'POST', `/v1/clubs/${clubs[0]}/claim`)).status, 200);
  assert.deepEqual(failure(await as(guest, 'POST', `/v1/clubs/${clubs[0]}/claim`)), [409, 'club_taken']);
  assert.equal((await as(guest, 'POST', `/v1/clubs/${clubs[1]}/claim`)).status, 200);

  // Tirado pelo anfitrião: o clube volta à IA, o mundo some para ele, e o código que ele conhece não serve mais.
  const gid = inside.members.find((m: any) => m.you).userId;
  assert.equal((await as('coach0', 'DELETE', `${world}/members/${gid}`)).status, 204);
  assert.equal(await one(db, 'SELECT control FROM clubs.club WHERE id = $1', [clubs[1]]), 'ai');
  assert.deepEqual([(await as(guest, 'GET', `/v1/clubs/${clubs[1]}`)).status, (await as(guest, 'GET', '/v1/worlds')).body['worlds']], [404, []]);
  assert.deepEqual(failure(await as(guest, 'POST', `/v1/world-invites/${code}/join`)), [404, 'world_invite_not_found']);

  // Sai o anfitrião: quem ficou assume. Sai o último: fecha, e o relógio para.
  const code2 = (await as('coach0', 'GET', '/v1/worlds')).body['worlds'][0].invite.code;
  assert.equal((await as(other, 'POST', `/v1/world-invites/${code2}/join`)).status, 200);
  assert.equal((await as('coach0', 'DELETE', `${world}/members/${s.users[0]}`)).status, 204);
  const left = (await as(other, 'GET', '/v1/worlds')).body['worlds'][0];
  assert.deepEqual([left.host, left.members.length], [true, 1]);
  assert.deepEqual([left.departures.at(-1).youHost, left.departures.at(-1).removed], [true, false], 'quem fica sabe que o anfitrião saiu e que agora é ele');
  await db.query(`UPDATE permissions.private_world SET invite_expires_at = now() - interval '1 second' WHERE universe_id = $1`, [u]);
  assert.deepEqual(failure(await as('caio', 'POST', `/v1/world-invites/${code2}/join`)), [404, 'world_invite_not_found'], 'código vencido');
  assert.deepEqual(await card(code2), await card('AAAAAAAA'), 'vencido responde como inexistente');
  // O mesmo código escrito de outro jeito gasta do mesmo limite.
  let last = 0;
  for (let i = 0; i < 40 && last !== 429; i++) last = (await call('GET', `/v1/world-invite-cards/${i % 2 ? 'zzzz-zzzz' : 'ZZZZZZZZ'}`, { token: null })).status;
  assert.equal(last, 429);
  assert.equal((await as(other, 'DELETE', `${world}/members/${left.members[0].userId}`)).status, 204);
  assert.deepEqual([await one(db, 'SELECT closed_at IS NOT NULL FROM permissions.private_world'), await one(db, 'SELECT count(*)::int FROM world.pace')], [true, 0]);
});

test('o mundo à mão só anda quando todos os donos de clube estão prontos, e para no dia do jogo', async (t) => {
  const { db, as, u, world, clubs } = await setup(t, 'shared', 3);
  const code = (await as('coach0', 'POST', `${world}/invite`)).body['invite'].code;
  await as('ana', 'POST', `/v1/world-invites/${code}/join`);
  assert.deepEqual(failure(await as('coach0', 'PUT', `${world}/ready`, { to: 'day' })), [409, 'not_your_pace'], 'sem clube não decide');
  assert.equal(await stepUniverse(db, u), 'idle');
  await as('coach0', 'POST', `/v1/clubs/${clubs[0]}/claim`);
  const first = await today(db, u);

  // Ana é membro mas ainda não tem clube: não segura ninguém.
  const mine = (await as('coach0', 'PUT', `${world}/ready`, { to: 'match' })).body;
  assert.equal(mine['goingTo'], mine['nextMatchOn']);
  assert.ok(mine['nextMatchOn'] > first);
  assert.equal(await stepUniverse(db, u), 'closed');
  assert.ok((await today(db, u)) > first);
  // Ela assume um clube no meio: o mundo espera por ela.
  await as('ana', 'POST', `/v1/clubs/${clubs[1]}/claim`);
  const held = await today(db, u);
  assert.equal(await stepUniverse(db, u), 'idle');
  const ready = (await as('ana', 'PUT', `${world}/ready`, { to: 'day' })).body;
  assert.equal(ready['goingTo'], new Date(Date.parse(held) + 86_400_000).toISOString().slice(0, 10), 'vai até onde os dois concordam');
  assert.equal(await stepUniverse(db, u), 'closed');
  assert.equal(await stepUniverse(db, u), 'idle');
  // Desistir vale.
  await as('ana', 'PUT', `${world}/ready`, { to: 'match' });
  assert.equal((await as('ana', 'PUT', `${world}/ready`, { to: null })).body['goingTo'], null);
  assert.equal(await stepUniverse(db, u), 'idle');

  // Até o jogo: para no dia dele, sem jogar. Daí, jogar abre a partida ao vivo dali a segundos, e o dia espera por ela.
  await as('ana', 'PUT', `${world}/ready`, { to: 'match' });
  let w: any;
  for (let n = 0; n < 60; n++) {
    w = (await as('coach0', 'GET', '/v1/worlds')).body['worlds'][0];
    if (w.matchToday) break;
    for (const who of ['coach0', 'ana']) if (!(await as(who, 'GET', '/v1/worlds')).body['worlds'][0].members.find((m: any) => m.you).readyUntil) await as(who, 'PUT', `${world}/ready`, { to: 'match' });
    await stepUniverse(db, u);
  }
  assert.ok(w.matchToday, 'chegou a um dia de jogo');
  assert.equal(await one(db, 'SELECT count(*)::int FROM matches.kickoff'), 0);
  for (const who of ['coach0', 'ana']) await as(who, 'PUT', `${world}/ready`, { to: 'day' });
  assert.equal(await stepUniverse(db, u), 'waiting');
  const lead = await one<number>(db, 'SELECT extract(epoch FROM min(kickoff_at) - clock_timestamp())::float8 FROM matches.kickoff');
  assert.ok(lead > 5 && lead <= 20, String(lead));
  // Desistir depois de aberto não deixa o dia pela metade: acabou a partida, ele fecha.
  await as('ana', 'PUT', `${world}/ready`, { to: null });
  assert.equal(await stepUniverse(db, u), 'waiting');
  await inTx(db, async (tx) => { await tx.query('SET LOCAL session_replication_role = replica'); await tx.query(`UPDATE matches.kickoff SET kickoff_at = kickoff_at - interval '1 hour', deadline_at = clock_timestamp()`); });
  const before = await today(db, u);
  assert.equal(await stepUniverse(db, u), 'closed');
  assert.ok((await today(db, u)) > before);
  assert.equal(await stepUniverse(db, u), 'idle');

  // O anfitrião põe hora marcada: "pronto" deixa de existir, e dá para pausar.
  const timed = (await as('coach0', 'PATCH', world, { dayMinutes: 60 })).body;
  assert.deepEqual([timed['dayMinutes'], timed['goingTo'], timed['paused']], [60, null, false]);
  assert.deepEqual(failure(await as('ana', 'PUT', `${world}/ready`, { to: 'day' })), [409, 'not_your_pace']);
  assert.equal((await as('coach0', 'PATCH', world, { paused: true })).body['paused'], true);
  assert.equal((await as('coach0', 'PATCH', world, { paused: false, dayMinutes: null })).status, 409, 'à mão não se pausa');
  assert.equal((await as('coach0', 'PATCH', world, { dayMinutes: null })).body['dayMinutes'], null);

  // Fechar tira todos e devolve os clubes; por alguns dias o anfitrião reabre, e cada um volta com o seu.
  const owners = () => db.query<{ user_id: string; club_id: string }>(`SELECT user_id, club_id FROM permissions.club_role WHERE universe_id = $1 AND role = 'owner' ORDER BY club_id`, [u]).then((r) => r.rows);
  const owned = await owners();
  assert.equal((await as('coach0', 'DELETE', world)).status, 204);
  const shut = (await as('coach0', 'GET', '/v1/worlds')).body;
  assert.deepEqual([shut['worlds'], shut['closed'].map((w: any) => w.universeId), (await as('ana', 'GET', '/v1/worlds')).body['closed']], [[], [u], []]);
  assert.deepEqual(failure(await as('ana', 'POST', `${world}/reopen`)), [404, 'universe_not_found'], 'só o anfitrião');
  assert.equal((await as('coach0', 'POST', `${world}/reopen`)).status, 200);
  assert.deepEqual(await owners(), owned);
  assert.equal((await as('ana', 'GET', `/v1/clubs/${clubs[1]}`)).status, 200);
  assert.equal((await as('coach0', 'PUT', `${world}/ready`, { to: 'day' })).status, 200);
  assert.equal((await as('coach0', 'DELETE', world)).status, 204);
  assert.deepEqual([await one(db, `SELECT count(*)::int FROM clubs.club WHERE universe_id = $1 AND control = 'human'`, [u]), (await as('ana', 'GET', '/v1/worlds')).body['worlds'], (await as('ana', 'GET', `/v1/clubs/${clubs[1]}`)).status], [0, [], 404]);
  // Passado o prazo, não volta.
  await db.query(`UPDATE permissions.private_world SET reopen_until = now() - interval '1 second' WHERE universe_id = $1`, [u]);
  assert.deepEqual([(await as('coach0', 'GET', '/v1/worlds')).body['closed'], failure(await as('coach0', 'POST', `${world}/reopen`))], [[], [404, 'universe_not_found']]);
});

test('só o resultado: no dia do jogo, o mundo joga na hora e fecha o dia, sem partida ao vivo', async (t) => {
  const { db, as, u, world, clubs } = await setup(t, 'solo', 1);
  await as('coach0', 'POST', `/v1/clubs/${clubs[0]}/claim`);
  let w: any;
  for (let n = 0; n < 60; n++) {
    w = (await as('coach0', 'GET', '/v1/worlds')).body['worlds'][0];
    if (w.matchToday) break;
    if (!w.goingTo) await as('coach0', 'PUT', `${world}/ready`, { to: 'match' });
    await stepUniverse(db, u);
  }
  assert.ok(w.matchToday, 'chegou a um dia de jogo');
  const before = await today(db, u);
  await as('coach0', 'PUT', `${world}/ready`, { to: 'day', live: false });
  // O jogo de quem pediu sai antes do resto do dia: o placar aparece com o dia ainda aberto.
  assert.ok(await playResultsFirst(db, u, (tx, clock) => resultOnlyClubs(tx, clock.id, clock.day)) >= 1);
  w = (await as('coach0', 'GET', '/v1/worlds')).body['worlds'][0];
  assert.equal(await today(db, u), before);
  assert.ok(w.closing.locked && w.closing.mine && w.closing.played >= 1 && w.closing.played <= w.closing.total, 'placar do meu jogo com o dia fechando');
  const early = w.closing.mine;
  assert.equal(await stepUniverse(db, u), 'closed');
  assert.ok((await today(db, u)) > before);
  assert.equal((await as('coach0', 'GET', '/v1/worlds')).body['worlds'][0].closing, null);
  assert.deepEqual(await one(db, 'SELECT ARRAY[home_score, away_score] FROM matches.match WHERE id = $1', [early.id]), [early.homeScore, early.awayScore], 'o fechamento não joga de novo');
  assert.equal(await one(db, 'SELECT count(*)::int FROM matches.kickoff'), 0);
  assert.equal(await one(db, `SELECT count(*)::int FROM matches.match m JOIN calendar.fixture f ON f.id = m.fixture_id WHERE f.universe_id = $1 AND f.world_day = $2 AND m.status <> 'completed'`, [u, before]), 0);
});

test('terminar agora: no solo, a partida ao vivo é jogada até o fim na hora e o dia fecha', async (t) => {
  const { db, as, u, world, clubs } = await setup(t, 'solo', 1);
  await as('coach0', 'POST', `/v1/clubs/${clubs[0]}/claim`);
  let w: any;
  for (let n = 0; n < 60; n++) {
    w = (await as('coach0', 'GET', '/v1/worlds')).body['worlds'][0];
    if (w.matchToday) break;
    if (!w.goingTo) await as('coach0', 'PUT', `${world}/ready`, { to: 'match' });
    await stepUniverse(db, u);
  }
  await as('coach0', 'PUT', `${world}/ready`, { to: 'day' });
  assert.equal(await stepUniverse(db, u), 'waiting');
  const match = await one<string>(db, 'SELECT match_id::text FROM matches.kickoff');
  assert.equal((await as('coach0', 'GET', '/v1/worlds')).body['worlds'][0].closing.locked, false, 'esperar a partida ao vivo não tranca o clube');
  assert.deepEqual(failure(await as('ana', 'POST', `/v1/matches/${match}/finish`)), [404, 'match_not_found'], 'de fora, a partida não existe');
  assert.deepEqual(failure(await as('ana', 'PUT', `/v1/matches/${match}/speed`, { times: 4 })), [404, 'match_not_found']);
  const booked = await one<number>(db, 'SELECT speed FROM matches.kickoff WHERE match_id = $1', [match]);
  assert.deepEqual((await as('coach0', 'PUT', `/v1/matches/${match}/speed`, { times: 4 })).body, { speed: booked * 4 });
  assert.equal(await one(db, 'SELECT speed FROM matches.live WHERE match_id = $1', [match]), booked * 4);
  assert.equal((await as('coach0', 'PUT', `/v1/matches/${match}/speed`, { times: 3 })).status, 400);
  assert.deepEqual((await as('coach0', 'POST', `/v1/matches/${match}/finish`)).body, { status: 'completed' });
  assert.equal(await one(db, 'SELECT status FROM matches.match WHERE id = $1', [match]), 'completed');
  assert.equal(await one(db, 'SELECT count(*)::int FROM matches.live'), 0);
  assert.equal(await stepUniverse(db, u), 'closed');
});

test('solo é de uma pessoa só; conta apagada fecha o mundo dela', async (t) => {
  const { db, as, u, world, clubs, s } = await setup(t, 'solo', 1);
  assert.deepEqual(failure(await as('coach0', 'POST', `${world}/invite`)), [403, 'forbidden']);
  assert.deepEqual(failure(await as('coach0', 'PATCH', world, { maxMembers: 5 })).slice(0, 2), [400, 'invalid_request']);
  await assert.rejects(db.query('INSERT INTO permissions.world_member (universe_id, user_id) VALUES ($1,$2)', [u, s.users[1]]), /takes no more members/);
  // Nem um convite de cargo no clube põe outra pessoa dentro.
  await as('coach0', 'POST', `/v1/clubs/${clubs[0]}/claim`);
  assert.equal((await as('coach0', 'POST', `/v1/clubs/${clubs[0]}/invites`, { userId: s.users[1], handle: 'coach1', role: 'coach' })).status, 200);
  const invite = (await as('coach1', 'GET', '/v1/me/invites')).body['invites'][0].id;
  assert.deepEqual(failure(await as('coach1', 'POST', `/v1/invites/${invite}/accept`)), [409, 'world_full']);
  assert.equal((await as('coach0', 'DELETE', '/v1/me')).status, 204);
  await runConsumers(db);
  assert.deepEqual([await one(db, 'SELECT closed_at IS NOT NULL FROM permissions.private_world'), await one(db, 'SELECT control FROM clubs.club WHERE id = $1', [clubs[0]]), await one(db, 'SELECT count(*)::int FROM world.pace')], [true, 'ai', 0]);
});

test('qualquer pessoa cria o próprio mundo, dentro dos limites, sem virar mundo de todos', async (t) => {
  const { db, call, login } = await start(t), token = await login('coach0'), stranger = await login('coach1');
  const ask = (body: object = {}) => call('POST', '/v1/worlds', { token, body: { name: 'Só meu', mode: 'solo', maxMembers: 1, leagues: [], dayMinutes: null, ...body } });
  for (const bad of [{ maxMembers: 4 }, { mode: 'shared' }, { mode: 'shared', maxMembers: 21 }, { leagues: ['XXX'] }, { dayMinutes: 5 }]) assert.equal((await ask(bad)).status, 400, JSON.stringify(bad));
  assert.equal((await ask({ summaryMatches: true })).status, 202);
  assert.deepEqual(failure(await ask()), [409, 'world_being_created']);
  const mine = async () => (await call('GET', '/v1/worlds', { token })).body;
  let m = await mine();
  for (const until = Date.now() + 90_000; m['latest'].status === 'creating' && Date.now() < until; m = await mine()) await new Promise((ok) => setTimeout(ok, 500));
  assert.deepEqual([m['latest'].status, m['latest'].error, m['worlds'].length], ['created', null, 1]);
  const w = m['worlds'][0];
  assert.deepEqual([w.name, w.mode, w.host, w.dayMinutes, w.goingTo, w.members.length], ['Só meu', 'solo', true, null, null, 1]);
  assert.equal(await one(db, 'SELECT kind FROM world.universe WHERE id = $1', [w.universeId]), 'custom');
  assert.equal(await one(db, 'SELECT summary_matches FROM world.universe WHERE id = $1', [w.universeId]), true);
  const theirs = (await call('GET', '/v1/worlds', { token: stranger })).body;
  assert.deepEqual([theirs['worlds'], theirs['latest']], [[], null], 'o pedido de um não aparece para o outro');
  assert.equal((await call('GET', `/v1/universes/${w.universeId}/clubs`, { token: stranger })).status, 404);

  await db.query(`INSERT INTO world.universe (name, kind, current_day) VALUES ('b','custom','2027-01-01')`);
  await db.query(`INSERT INTO permissions.private_world (universe_id, mode, host_user_id, max_members) SELECT max(id), 'solo', $1, 1 FROM world.universe`, [await one(db, 'SELECT host_user_id FROM permissions.private_world')]);
  assert.deepEqual(failure(await ask()), [409, 'world_limit', ['person']]);
  await db.query('UPDATE permissions.private_world SET closed_at = now() WHERE universe_id <> $1', [w.universeId]);
  await db.query(`INSERT INTO platform.audit (actor_user_id, action, target, detail) SELECT host_user_id, 'operations.world_requested', 'request:' || n, '{"owned":{}}' FROM permissions.private_world, generate_series(1,4) n WHERE closed_at IS NULL`);
  await db.query(`INSERT INTO platform.audit (action, target) SELECT 'operations.world_created', 'request:' || n FROM generate_series(1,4) n`);
  assert.deepEqual(failure(await ask()), [409, 'world_limit', ['week']]);
});

test('pedidos de espera não passam de duas vezes o prazo contado do primeiro pronto; entrar não recomeça', async (t) => {
  const { db, as, u, world, clubs } = await setup(t, 'shared', 3);
  const code = (await as('coach0', 'POST', `${world}/invite`)).body['invite'].code;
  for (const [i, who] of ['coach0', 'ana'].entries()) { if (i) await as(who, 'POST', `/v1/world-invites/${code}/join`); await as(who, 'POST', `/v1/clubs/${clubs[i]}/claim`); }
  const tick = async () => { const p = new Pacer(db); await p.poll(); await p.stop(); };
  const mine = async () => (await as('coach0', 'GET', '/v1/worlds')).body['worlds'][0];
  const age = (minutes: number) => db.query('UPDATE permissions.world_member SET answered_at = answered_at - make_interval(mins => $1), wait_asked_at = wait_asked_at - make_interval(mins => $1)', [minutes]).then(() => db.query('UPDATE permissions.private_world SET moves_at = moves_at - make_interval(mins => $1)', [minutes]));
  const first = await today(db, u);
  await as('coach0', 'PUT', `${world}/ready`, { to: 'day' });
  // Ana pede espera duas vezes, de 29 em 29 minutos: o teto é 60 minutos a partir do primeiro pronto.
  await age(29); await as('ana', 'PUT', `${world}/ready`, { to: null });
  await age(29); await as('ana', 'PUT', `${world}/ready`, { to: null });
  const cap = (await db.query<{ cap: Date }>(`SELECT (min(answered_at) FILTER (WHERE ready_until > $2::date) + interval '60 minutes') cap FROM permissions.world_member WHERE universe_id = $1`, [u, first])).rows[0]!.cap;
  assert.ok(Math.abs(Date.parse((await mine()).movesAt) - new Date(cap).getTime()) < 2000, `teto: ${(await mine()).movesAt} contra ${new Date(cap).toISOString()}`);
  await tick();
  assert.equal(await today(db, u), first, 'ainda não chegou ao teto');
  await age(2); await tick();
  assert.ok((await today(db, u)) > first, 'ao chegar ao teto, o dia anda mesmo com quem pediu espera');
});

test('amigo que some segura o mundo só até o prazo; quem responde ganha o prazo inteiro', async (t) => {
  const { db, as, u, world, clubs, s } = await setup(t, 'shared', 3);
  const code = (await as('coach0', 'POST', `${world}/invite`)).body['invite'].code;
  for (const [i, who] of ['coach0', 'ana'].entries()) { if (i) await as(who, 'POST', `/v1/world-invites/${code}/join`); await as(who, 'POST', `/v1/clubs/${clubs[i]}/claim`); }
  const tick = async () => { const p = new Pacer(db); await p.poll(); await p.stop(); };
  const mine = async () => (await as('coach0', 'GET', '/v1/worlds')).body['worlds'][0];
  const age = (minutes: number) => db.query('UPDATE permissions.world_member SET answered_at = answered_at - make_interval(mins => $1), wait_asked_at = wait_asked_at - make_interval(mins => $1)', [minutes]).then(() => db.query('UPDATE permissions.private_world SET moves_at = moves_at - make_interval(mins => $1)', [minutes]));
  assert.deepEqual([(await mine()).waitMinutes, (await mine()).movesAt], [30, null], 'ninguém pronto, ninguém esperando');
  const first = await today(db, u);
  await as('coach0', 'PUT', `${world}/ready`, { to: 'day' });
  const left = (Date.parse((await mine()).movesAt) - Date.now()) / 60_000;
  assert.ok(left > 29 && left <= 30, String(left));
  await age(29); await tick();
  assert.equal(await today(db, u), first);
  // Ela aparece e pede para esperar: o prazo recomeça.
  await as('ana', 'PUT', `${world}/ready`, { to: null });
  await age(29); await tick();
  assert.equal(await today(db, u), first);
  await age(2); await tick();
  assert.ok((await today(db, u)) > first, 'vencido o prazo, o dia anda sem ela');
  assert.deepEqual([(await mine()).goingTo, (await mine()).movesAt], [null, null], 'e só até onde quem ficou pediu');
  assert.equal(await one(db, 'SELECT count(*)::int FROM permissions.club_role WHERE user_id <> $1 AND club_id = $2', [s.users[0], clubs[1]]), 1, 'o clube continua dela');
  const away = async () => (await mine()).members.filter((m: any) => m.absent).length;
  assert.equal(await away(), 1);
  assert.deepEqual([...(await inTx(db, (tx) => resultOnlyClubs(tx, u, first)))], [clubs[1]], 'o jogo de quem sumiu não fica ao vivo segurando os outros');
  // Quem ficou fora vê o que aconteceu com o clube enquanto o mundo seguia.
  await db.query('INSERT INTO squad.quarrel (universe_id, club_id, player_id, happened_on) SELECT c.universe_id, c.club_id, c.player_id, $2::date FROM contracts.contract c WHERE c.club_id = $1 LIMIT 1', [clubs[1], first]);
  const missed = (await as('ana', 'GET', '/v1/worlds')).body['worlds'][0].arrived;
  assert.equal(missed.since, first);
  assert.ok(missed.items.some((x: any) => x.kind === 'quarrel'));
  assert.ok(Array.isArray(missed.away.returned) && missed.away.cash.netCents !== undefined, 'o que mudou no clube vem junto');
  // Daí em diante o mundo não espera o prazo inteiro por ela a cada dia.
  await as('coach0', 'PUT', `${world}/ready`, { to: 'day' });
  assert.deepEqual([(await mine()).goingTo !== null, (await mine()).movesAt], [true, null]);
  await as('coach0', 'PUT', `${world}/ready`, { to: null });
  await as('ana', 'PUT', `${world}/ready`, { to: null });
  assert.equal(await away(), 0, 'quem responde volta a ser esperado');
  // Responder não apaga o que ela perdeu: fica até dizer que leu.
  const back = async () => (await as('ana', 'GET', '/v1/worlds')).body['worlds'][0].arrived;
  assert.deepEqual([(await back()).since, (await back()).unread], [first, true]);
  await as('ana', 'PUT', `${world}/seen`, { dismiss: true });
  assert.notEqual((await back())?.unread, true);
  await as('coach0', 'PUT', `${world}/ready`, { to: 'day' });
  assert.deepEqual([(await mine()).goingTo, (await mine()).movesAt !== null], [null, true]);
  await as('coach0', 'PUT', `${world}/ready`, { to: null });
  // Vencido o prazo no meio do caminho, a volta dela segura o mundo de novo.
  await as('coach0', 'PUT', `${world}/ready`, { to: 'match' });
  await age(31);
  await inTx(db, (tx) => moveOn(tx, u));
  assert.notEqual((await mine()).goingTo, null);
  await as('ana', 'PUT', `${world}/ready`, { to: null });
  assert.equal((await mine()).goingTo, null);
  // Sempre há um limite, que só o anfitrião escolhe.
  assert.equal((await as('ana', 'PATCH', world, { waitMinutes: 60 })).status, 403);
  assert.equal((await as('coach0', 'PATCH', world, { waitMinutes: null })).status, 400);
  assert.equal((await as('coach0', 'PATCH', world, { waitMinutes: 4320 })).body['waitMinutes'], 4320);
  await age(90); await tick();
  assert.equal((await mine()).goingTo, null);
  assert.equal((await as('coach0', 'PATCH', world, { waitMinutes: 60 })).body['waitMinutes'], 60);
  assert.notEqual((await mine()).goingTo, null, 'prazo menor que a espera já feita vale na hora');
});

test('quem pede um atleta fica sabendo que o dono aceitou, e quem largou um clube vê de quando pode pegar outro', async (t) => {
  const { as, world, clubs } = await setup(t, 'shared', 3);
  const code = (await as('coach0', 'POST', `${world}/invite`)).body['invite'].code;
  for (const [i, who] of ['coach0', 'ana'].entries()) { if (i) await as(who, 'POST', `/v1/world-invites/${code}/join`); await as(who, 'POST', `/v1/clubs/${clubs[i]}/claim`); }
  assert.deepEqual((await as('coach0', 'GET', `/v1/clubs/${clubs[0]}/loans`)).body['arrivals'], []);
  assert.equal((await as('ana', 'GET', `/v1/clubs/${clubs[2]}`)).body['claimFrom'], null);
  assert.equal((await as('ana', 'DELETE', `/v1/clubs/${clubs[1]}/claim`)).status, 204);
  assert.match((await as('ana', 'GET', `/v1/clubs/${clubs[2]}`)).body['claimFrom'], /^2027-/);
});

test('o avanço à mão para quando surge algo que pede decisão, e conta o que surgiu', async (t) => {
  const { db, as, world, clubs } = await setup(t, 'solo', 1);
  await as('coach0', 'POST', `/v1/clubs/${clubs[0]}/claim`);
  const me = () => as('coach0', 'GET', '/v1/worlds').then((r) => r.body['worlds'][0]);
  await as('coach0', 'PUT', `${world}/ready`, { to: 'match' });
  const universe = (await me()).universeId, today = (await me()).currentDay;
  await watchAdvance(db, universe);
  await haltOnNews(db, { id: universe });
  assert.notEqual((await me()).goingTo, null, 'sem novidade, segue');
  // Lesão na base não para o avanço.
  const kid = await one(db, `SELECT s.player_id FROM academy.squad_member s JOIN clubs.team t ON t.id = s.team_id AND t.category = 'men_u20' JOIN contracts.contract k ON k.player_id = s.player_id AND k.club_id = t.club_id AND k.period @> $2::date WHERE t.club_id = $1 AND s.period @> $2::date LIMIT 1`, [clubs[0], today]);
  await db.query(`INSERT INTO medical.injury (universe_id, player_id, origin, type, severity, recurrence, injured_on, expected_from, expected_to, heals_on) SELECT $1, $2, 'training', 'muscle_strain', 'moderate', false, $3::date, $3::date + 10, $3::date + 20, $3::date + 15`, [universe, kid, today]);
  await haltOnNews(db, { id: universe });
  assert.notEqual((await me()).goingTo, null, 'lesão na base não para');
  await db.query(`INSERT INTO squad.quarrel (universe_id, club_id, player_id, happened_on) SELECT c.universe_id, c.club_id, c.player_id, $2::date FROM contracts.contract c WHERE c.club_id = $1 LIMIT 1`, [clubs[0], today]);
  await haltOnNews(db, { id: universe });
  const w = await me();
  assert.equal(w.goingTo, null);
  assert.equal(w.members[0].readyUntil, null);

  // Jogo que aparece antes do dia pedido (mata-mata sorteado no meio do avanço) para o mundo.
  await as('coach0', 'PUT', `${world}/ready`, { to: 'match' });
  await watchAdvance(db, universe);
  await db.query(`UPDATE calendar.fixture SET world_day = $2::date WHERE id = (SELECT f.id FROM calendar.fixture f JOIN clubs.team t ON t.id IN (f.home_team_id, f.away_team_id) AND t.category = 'men_first' WHERE t.club_id = $1 AND f.world_day > $2::date ORDER BY f.world_day LIMIT 1)`, [clubs[0], today]);
  await haltOnNews(db, { id: universe });
  assert.equal((await me()).goingTo, null, 'jogo no dia para o avanço');
  // Respondido, sai do que espera a pessoa.
  await db.query(`UPDATE world.universe SET current_day = current_day + 1 WHERE id = $1`, [universe]);
  const quarrels = async () => ((await me()).arrived?.items ?? []).filter((x: any) => x.kind === 'quarrel').length;
  await db.query(`INSERT INTO squad.quarrel (universe_id, club_id, player_id, happened_on) SELECT c.universe_id, c.club_id, c.player_id, $2::date + 1 FROM contracts.contract c WHERE c.club_id = $1 LIMIT 1`, [clubs[0], today]);
  assert.equal(await quarrels(), 1);
  await db.query(`INSERT INTO squad.quarrel_ruling (quarrel_id, ruled_on, kind, worked) SELECT id, $1::date + 1, 'mediate', true FROM squad.quarrel`, [today]);
  assert.equal(await quarrels(), 0);
});

test('o jogo do amigo aparece para os outros, no ar e depois; o meu não', async (t) => {
  const { db, as, u, world, clubs } = await setup(t, 'shared', 3);
  const code = (await as('coach0', 'POST', `${world}/invite`)).body['invite'].code;
  for (const [i, who] of ['coach0', 'ana'].entries()) { if (i) await as(who, 'POST', `/v1/world-invites/${code}/join`); await as(who, 'POST', `/v1/clubs/${clubs[i]}/claim`); }
  const members = async () => (await as('coach0', 'GET', '/v1/worlds')).body['worlds'][0].members as any[];
  assert.deepEqual((await members()).map((m) => m.match), [null, null]);
  for (let n = 0; n < 60; n++) {
    const w = (await as('coach0', 'GET', '/v1/worlds')).body['worlds'][0];
    if (w.matchToday) break;
    for (const who of ['coach0', 'ana']) await as(who, 'PUT', `${world}/ready`, { to: 'day' });
    await stepUniverse(db, u);
  }
  for (const who of ['coach0', 'ana']) await as(who, 'PUT', `${world}/ready`, { to: 'day' });
  await stepUniverse(db, u);
  const friend = async () => { const all = await members(); assert.equal(all.find((m) => m.you).match, null); return all.find((m) => !m.you).match; };
  assert.equal(await friend(), null, 'partida marcada que ainda não começou não aparece');
  const shift = () => inTx(db, async (tx) => { await tx.query('SET LOCAL session_replication_role = replica'); await tx.query(`UPDATE matches.kickoff SET kickoff_at = kickoff_at - interval '1 hour'`); });
  await shift();
  const live = await friend();
  assert.equal(live.live, true);
  assert.ok(live.minutesLeft >= 1 && live.minutesLeft <= 12, `falta ${live.minutesLeft} min`);
  // Quem joga contra o computador pode acelerar e terminar; parar o relógio, não: seguraria o dia do amigo.
  const theirs = live.id;
  assert.deepEqual(failure(await as('coach0', 'POST', `/v1/matches/${theirs}/finish`)), [409, 'not_your_pace'], 'o jogo do amigo não é meu');
  assert.deepEqual(failure(await as('ana', 'PUT', `/v1/matches/${theirs}/speed`, { times: 0 })), [409, 'not_your_pace']);
  const versus = (await db.query(`SELECT 1 FROM matches.match m JOIN calendar.fixture f ON f.id = m.fixture_id JOIN clubs.team t ON t.id IN (f.home_team_id, f.away_team_id) WHERE m.id = $1 AND t.club_id = ANY($2::bigint[])`, [theirs, clubs.slice(0, 2)])).rowCount === 2;
  assert.equal((await as('ana', 'PUT', `/v1/matches/${theirs}/speed`, { times: 4 })).status, versus ? 409 : 200, 'com o amigo do outro lado, ninguém acelera');
  console.log('entre amigos:', versus);
  // O botão "Assistir" tem de abrir: o amigo vê a partida, sem as ordens do outro.
  const seen = await as('coach0', 'GET', `/v1/matches/${live.id}`);
  assert.equal(seen.status, 200);
  assert.equal((seen.body['events'] as { type: string }[]).some((e) => e.type.startsWith('command_')), false);
  await inTx(db, async (tx) => { await tx.query('SET LOCAL session_replication_role = replica'); await tx.query('UPDATE matches.kickoff SET deadline_at = clock_timestamp()'); });
  await stepUniverse(db, u);
  const done = await friend();
  assert.deepEqual([done.live, typeof done.homeScore, done.id], [false, 'number', live.id]);
});

test('com hora marcada, quem volta depois de dias vê o que perdeu até dizer que leu', async (t) => {
  const { db, as, u, world, clubs } = await setup(t, 'shared', 3, 30);
  await as('coach0', 'POST', `/v1/clubs/${clubs[0]}/claim`);
  const see = async (dismiss?: boolean) => (await as('coach0', 'PUT', `${world}/seen`, dismiss ? { dismiss } : {})).body;
  assert.equal((await see()).arrived, null, 'primeira visita');
  const first = await today(db, u);
  for (let i = 0; i < 6; i++) await db.query('UPDATE world.universe SET current_day = current_day + 1 WHERE id = $1', [u]);
  await db.query('INSERT INTO squad.quarrel (universe_id, club_id, player_id, happened_on) SELECT c.universe_id, c.club_id, c.player_id, $2::date + 2 FROM contracts.contract c WHERE c.club_id = $1 LIMIT 1', [clubs[0], first]);
  // Pedido de empréstimo que já venceu não fica "esperando você".
  await db.query(`INSERT INTO transfers.loan_request (universe_id, player_id, owner_club_id, host_club_id, asked_on, valid_until) SELECT c.universe_id, c.player_id, c.club_id, $2, $3::date + 1, $3::date + 2 FROM contracts.contract c WHERE c.club_id = $1 LIMIT 1`, [clubs[0], clubs[1], first]);
  const back = (await see()).arrived;
  assert.equal(back.since, first);
  assert.ok(!back.items.some((x: any) => x.kind === 'loan'));
  assert.ok(back.items.some((x: any) => x.kind === 'quarrel'));
  assert.equal((await see()).arrived.since, first, 'fica até ler');
  assert.equal((await see(true)).arrived, null);
});

test('com a temporada fechada, "ir até a pré-temporada" marca o primeiro dia da próxima', async (t) => {
  const { db, as, u, world, clubs } = await setup(t, 'solo', 1);
  await as('coach0', 'POST', `/v1/clubs/${clubs[0]}/claim`);
  const mine = async () => (await as('coach0', 'GET', '/v1/worlds')).body['worlds'][0];
  assert.equal((await mine()).resumesOn, null, 'com jogo à frente não há o que pular');
  const last = await one(db, 'SELECT max(world_day)::text FROM calendar.fixture WHERE universe_id = $1', [u]);
  while (await today(db, u) <= last) await db.query('UPDATE world.universe SET current_day = current_day + 1 WHERE id = $1', [u]);
  const over = await mine();
  assert.equal(over.resumesOn, `${Number(last.slice(0, 4)) + 1}-01-01`);
  const went = (await as('coach0', 'PUT', `${world}/ready`, { to: 'preseason' })).body;
  assert.equal(went.goingTo, over.resumesOn);
});

test('nas férias a lesão não para o avanço; com jogo por perto, para', async (t) => {
  const { db, as, u, world, clubs } = await setup(t, 'solo', 1);
  await as('coach0', 'POST', `/v1/clubs/${clubs[0]}/claim`);
  const mine = async () => (await as('coach0', 'GET', '/v1/worlds')).body['worlds'][0];
  const hurt = async (n: number) => db.query(`INSERT INTO medical.injury (universe_id, player_id, origin, type, severity, recurrence, injured_on, expected_from, expected_to, heals_on) SELECT c.universe_id, c.player_id, 'training', 'fracture', 'severe', false, w.current_day, w.current_day + 50, w.current_day + 60, w.current_day + 55 FROM contracts.contract c JOIN world.universe w ON w.id = c.universe_id
    WHERE c.club_id = $1 AND c.period @> w.current_day ORDER BY c.player_id OFFSET $2 LIMIT 1`, [clubs[0], n]);
  const go = async () => { await as('coach0', 'PUT', `${world}/ready`, { to: 'match' }); await watchAdvance(db, u); };
  const first = (await mine()).nextMatchOn;
  while (await today(db, u) < first) await db.query('UPDATE world.universe SET current_day = current_day + 1 WHERE id = $1', [u]);
  await go();
  await hurt(0); await haltOnNews(db, { id: u });
  assert.equal((await mine()).goingTo, null, 'com jogo à frente, para');
  const last = await one(db, 'SELECT max(world_day)::text FROM calendar.fixture WHERE universe_id = $1', [u]);
  await as('coach0', 'PUT', `${world}/ready`, { to: null });
  while (await today(db, u) <= last) await db.query('UPDATE world.universe SET current_day = current_day + 1 WHERE id = $1', [u]);
  await as('coach0', 'PUT', `${world}/ready`, { to: 'preseason' }); await watchAdvance(db, u);
  await hurt(1); await haltOnNews(db, { id: u });
  assert.notEqual((await mine()).goingTo, null, 'parado, segue');
});

test('entre amigos, quem joga sozinho contra o computador pode terminar o jogo, e o dia vira', async (t) => {
  const { db, as, u, world, clubs } = await setup(t, 'shared', 3);
  const code = (await as('coach0', 'POST', `${world}/invite`)).body['invite'].code;
  await as('ana', 'POST', `/v1/world-invites/${code}/join`); await as('ana', 'POST', `/v1/clubs/${clubs[0]}/claim`);
  for (let n = 0; n < 60 && !(await as('ana', 'GET', '/v1/worlds')).body['worlds'][0].matchToday; n++) { await as('ana', 'PUT', `${world}/ready`, { to: 'day' }); await stepUniverse(db, u); }
  const before = await today(db, u);
  await as('ana', 'PUT', `${world}/ready`, { to: 'day' });
  await stepUniverse(db, u);
  await inTx(db, async (tx) => { await tx.query('SET LOCAL session_replication_role = replica'); await tx.query(`UPDATE matches.kickoff SET kickoff_at = kickoff_at - interval '1 minute'`); });
  const live = new LiveMatches(db);
  t.after(() => live.stop());
  live.start(20);
  const match = await one(db, `SELECT match_id FROM matches.kickoff LIMIT 1`);
  for (let i = 0; i < 100 && !live.running.has(match); i++) await new Promise((ok) => setTimeout(ok, 50));
  assert.equal((await as('ana', 'PUT', `/v1/matches/${match}/speed`, { times: 0 })).status, 409, 'parar o relógio é só do solo');
  assert.equal((await as('ana', 'PUT', `/v1/matches/${match}/speed`, { times: 4 })).status, 200);
  assert.equal((await as('ana', 'POST', `/v1/matches/${match}/finish`)).status, 200);
  await stepUniverse(db, u);
  assert.notEqual(await today(db, u), before, 'o dia virou');
});

test('entre amigos, a partida de quem saiu e que ninguém vê termina sem esperar', async (t) => {
  const { db, as, u, world, clubs } = await setup(t, 'shared', 3);
  const code = (await as('coach0', 'POST', `${world}/invite`)).body['invite'].code;
  await as('ana', 'POST', `/v1/world-invites/${code}/join`); await as('ana', 'POST', `/v1/clubs/${clubs[0]}/claim`);
  for (let n = 0; n < 60 && !(await as('ana', 'GET', '/v1/worlds')).body['worlds'][0].matchToday; n++) { await as('ana', 'PUT', `${world}/ready`, { to: 'day' }); await stepUniverse(db, u); }
  const before = await today(db, u);
  await as('ana', 'PUT', `${world}/ready`, { to: 'day' });
  await stepUniverse(db, u);
  const match = await one(db, `SELECT match_id FROM matches.kickoff LIMIT 1`);
  const move = (interval: string) => inTx(db, async (tx) => { await tx.query('SET LOCAL session_replication_role = replica'); await tx.query(`UPDATE matches.kickoff SET kickoff_at = clock_timestamp() - $1::interval`, [interval]); });
  const seen = (ago: string) => db.query(`INSERT INTO multiplayer.presence (user_id, status, seen_at) SELECT user_id, 'online', now() - $1::interval FROM permissions.club_role WHERE role = 'owner' AND club_id = $2
    ON CONFLICT (user_id) DO UPDATE SET seen_at = excluded.seen_at`, [ago, clubs[0]]);
  const nobody = { running: new Map<string, { watchers: number }>() };
  await db.query('DELETE FROM multiplayer.presence');
  await move('5 seconds');
  assert.equal(await concludeUnwatched(db, nobody), 0, 'acabou de começar');
  await move('1 minute');
  await seen('90 seconds');
  assert.equal(await concludeUnwatched(db, nobody), 0, 'o dono saiu há pouco');
  // Quem abriu a partida e foi para outra tela continua sendo esperado enquanto está no jogo.
  const opened = new Set<string>();
  await move('5 minutes');
  await seen('1 second');
  assert.equal(await concludeUnwatched(db, { running: new Map([[match, { watchers: 1 }]]) }, opened), 0, 'alguém assiste');
  assert.equal(await concludeUnwatched(db, nobody, opened), 0, 'abriu e o dono segue no jogo');
  await move('1 minute');
  assert.equal(await concludeUnwatched(db, nobody), 0, 'ninguém abriu, mas ainda está no prazo');
  await move('2 minutes');
  assert.equal(await concludeUnwatched(db, nobody), 1, 'ninguém abriu no prazo: não segura o dia nem com o dono online');
  assert.equal(await one(db, 'SELECT status FROM matches.match WHERE id = $1', [match]), 'completed');
  await stepUniverse(db, u);
  assert.notEqual(await today(db, u), before, 'o dia virou');
});

test('quando o avanço para pelo assunto de um, os outros sabem de quem é', async (t) => {
  const { db, as, u, world, clubs } = await setup(t, 'shared', 3);
  const code = (await as('coach0', 'POST', `${world}/invite`)).body['invite'].code;
  await as('ana', 'POST', `/v1/world-invites/${code}/join`); await as('ana', 'POST', `/v1/clubs/${clubs[0]}/claim`);
  await as('coach0', 'POST', `/v1/clubs/${clubs[1]}/claim`);
  const of = (who: string) => as(who, 'GET', '/v1/worlds').then((r) => r.body['worlds'][0]);
  await as('ana', 'PUT', `${world}/ready`, { to: 'match' }); await as('coach0', 'PUT', `${world}/ready`, { to: 'match' });
  await watchAdvance(db, u);
  await db.query(`INSERT INTO squad.quarrel (universe_id, club_id, player_id, happened_on) SELECT c.universe_id, c.club_id, c.player_id, w.current_day FROM contracts.contract c JOIN world.universe w ON w.id = c.universe_id WHERE c.club_id = $1 LIMIT 1`, [clubs[0]]);
  await haltOnNews(db, { id: u });
  const ana = await of('ana'), host = await of('coach0');
  assert.equal(host.goingTo, null);
  assert.deepEqual(ana.stoppedFor, [], 'o assunto é dela: o resumo já conta');
  assert.deepEqual(host.stoppedFor, [host.members.find((m: { you: boolean }) => !m.you).handle]);
  await as('ana', 'PUT', `${world}/ready`, { to: 'match' }); await as('coach0', 'PUT', `${world}/ready`, { to: 'match' });
  assert.deepEqual((await of('coach0')).stoppedFor, [], 'novo pedido esquece');
});

test('entre amigos, o resumo é escolha de quem cria, e uma parada só desfaz o pedido de quem tem o assunto', async (t) => {
  const { db, as, u, world, clubs } = await setup(t, 'shared', 3);
  const code = (await as('coach0', 'POST', `${world}/invite`)).body['invite'].code;
  await as('ana', 'POST', `/v1/world-invites/${code}/join`); await as('ana', 'POST', `/v1/clubs/${clubs[0]}/claim`);
  await as('coach0', 'POST', `/v1/clubs/${clubs[1]}/claim`);
  const of = (who: string) => as(who, 'GET', '/v1/worlds').then((r) => r.body['worlds'][0]);
  assert.equal((await as('ana', 'PATCH', world, { summaryMatches: true })).status, 403, 'só o anfitrião');
  assert.equal((await as('coach0', 'PATCH', world, { summaryMatches: true })).status, 200);
  assert.equal((await of('ana')).summaryMatches, true, 'todos veem');
  await as('ana', 'PUT', `${world}/ready`, { to: 'match' }); await as('coach0', 'PUT', `${world}/ready`, { to: 'match' });
  await watchAdvance(db, u);
  await db.query(`INSERT INTO squad.quarrel (universe_id, club_id, player_id, happened_on) SELECT c.universe_id, c.club_id, c.player_id, w.current_day FROM contracts.contract c JOIN world.universe w ON w.id = c.universe_id WHERE c.club_id = $1 LIMIT 1`, [clubs[0]]);
  await haltOnNews(db, { id: u });
  const host = await of('coach0'), mine = (w: { members: { you: boolean; readyUntil: string | null }[] }) => w.members.find((m) => m.you)!.readyUntil;
  assert.equal(host.goingTo, null);
  assert.notEqual(mine(host), null, 'quem não tem o assunto continua pronto');
  assert.equal(mine(await of('ana')), null);
  await as('ana', 'PUT', `${world}/ready`, { to: 'match' });
  assert.notEqual((await of('ana')).goingTo, null, 'bastou o pedido de quem tinha o assunto');
});

test('no dia de jogo, um toque dá o resultado e segue até o próximo jogo', async (t) => {
  const { db, as, u, world, clubs } = await setup(t, 'shared', 3);
  const code = (await as('coach0', 'POST', `${world}/invite`)).body['invite'].code;
  await as('ana', 'POST', `/v1/world-invites/${code}/join`); await as('ana', 'POST', `/v1/clubs/${clubs[0]}/claim`);
  const of = () => as('ana', 'GET', '/v1/worlds').then((r) => r.body['worlds'][0]);
  for (let n = 0; n < 60 && !(await of()).matchToday; n++) { await as('ana', 'PUT', `${world}/ready`, { to: 'day' }); await stepUniverse(db, u); }
  const first = await today(db, u), next = (await of()).nextMatchOn;
  await as('ana', 'PUT', `${world}/ready`, { to: 'match', live: false });
  for (let n = 0; n < 60 && (await today(db, u)) < next; n++) await stepUniverse(db, u);
  assert.equal(await today(db, u), next, 'chegou ao próximo jogo sem outro toque');
  assert.equal(await one<number>(db, `SELECT count(*)::int FROM matches.match m JOIN calendar.fixture f ON f.id = m.fixture_id JOIN clubs.team t ON t.id IN (f.home_team_id, f.away_team_id) WHERE t.club_id = $1 AND t.category = 'men_first' AND f.world_day = $2::date AND m.status = 'completed'`, [clubs[0], first]), 1);
});

test('no solo já criado, o resumo dos jogos sem pessoas liga e desliga', async (t) => {
  const { as, world } = await setup(t, 'solo', 1);
  for (const on of [true, false]) {
    const r = await as('coach0', 'PATCH', world, { summaryMatches: on });
    assert.deepEqual([r.status, r.body['summaryMatches']], [200, on]);
  }
});

test('o anfitrião vê quem sumiu, marca como ausente e desmarca; quem volta a responder sai da ausência', async (t) => {
  const { db, as, u, world, clubs } = await setup(t, 'shared', 3);
  const code = (await as('coach0', 'POST', `${world}/invite`)).body['invite'].code;
  await as('ana', 'POST', `/v1/world-invites/${code}/join`); await as('ana', 'POST', `/v1/clubs/${clubs[0]}/claim`);
  await as('coach0', 'POST', `/v1/clubs/${clubs[1]}/claim`);
  const of = (who: string) => as(who, 'GET', '/v1/worlds').then((r) => r.body['worlds'][0]);
  const other = (w: { members: { you: boolean; userId: string; absent: boolean; lastSeenAt: string | null }[] }) => w.members.find((m) => !m.you)!;
  const ana = other(await of('coach0')).userId, host = other(await of('ana')).userId;
  await db.query(`INSERT INTO multiplayer.presence (user_id, status, seen_at) VALUES ($1, 'online', now() - interval '3 days'), ($2, 'online', now()) ON CONFLICT (user_id) DO UPDATE SET seen_at = excluded.seen_at`, [ana, host]);
  assert.ok(Date.parse(other(await of('coach0')).lastSeenAt!) < Date.now() - 2 * 86_400_000);
  assert.equal(other(await of('ana')).lastSeenAt, null, 'só o anfitrião vê');
  await as('coach0', 'PUT', `${world}/ready`, { to: 'day' });
  assert.equal((await of('coach0')).goingTo, null, 'espera por ela');
  assert.equal((await as('ana', 'PUT', `${world}/members/${host}/away`, { away: true })).status, 403);
  assert.equal((await as('coach0', 'PUT', `${world}/members/${host}/away`, { away: true })).status, 400, 'não a si mesmo');
  const marked = await as('coach0', 'PUT', `${world}/members/${ana}/away`, { away: true });
  assert.equal(marked.status, 200);
  assert.equal(other(marked.body as never).absent, true);
  assert.notEqual((await of('ana')).goingTo, null, 'o mundo segue sem ela');
  await stepUniverse(db, u);
  assert.equal((await as('coach0', 'PUT', `${world}/members/${ana}/away`, { away: false })).status, 200);
  assert.equal(other(await of('coach0')).absent, false);
  await as('coach0', 'PUT', `${world}/members/${ana}/away`, { away: true });
  await as('ana', 'PUT', `${world}/ready`, { to: null });
  assert.equal(other(await of('coach0')).absent, false, 'respondeu, voltou');
});

test('relógio só com amigos: sozinho não há hora marcada, e sobrando uma pessoa o mundo volta para o botão', async (t) => {
  const { as, world, clubs } = await setup(t, 'shared', 3);
  const code = (await as('coach0', 'POST', `${world}/invite`)).body['invite'].code;
  await as('coach0', 'POST', `/v1/clubs/${clubs[0]}/claim`);
  assert.deepEqual(failure(await as('coach0', 'PATCH', world, { dayMinutes: 60 })), [400, 'invalid_request', ['dayMinutes']]);
  await as('ana', 'POST', `/v1/world-invites/${code}/join`);
  assert.equal((await as('coach0', 'PATCH', world, { dayMinutes: 60 })).body['dayMinutes'], 60);
  assert.equal((await as('ana', 'DELETE', `${world}/members/${(await as('ana', 'GET', '/v1/worlds')).body['worlds'][0].members.find((m: any) => m.you).userId}`)).status, 204);
  assert.equal((await as('coach0', 'GET', '/v1/worlds')).body['worlds'][0].dayMinutes, null);
});

test('mundo criado por fora entra em Mundos com anfitrião, configurações e sem relógio', async (t) => {
  const { db, as, u, world } = await setup(t, 'solo', 1);
  // Como o create.ts deixa: oficial, sem dono.
  await db.query('DELETE FROM permissions.world_member WHERE universe_id = $1', [u]);
  await db.query('DELETE FROM permissions.private_world WHERE universe_id = $1', [u]);
  await db.query(`UPDATE world.universe SET kind = 'official' WHERE id = $1`, [u]);
  await as('coach0', 'GET', '/v1/worlds');
  const handle = (await db.query<{ handle: string }>(`SELECT handle FROM identity.app_user ORDER BY id LIMIT 1`)).rows[0]!.handle;
  await adoptWorld(db, u, handle);
  const w = (await as('coach0', 'GET', '/v1/worlds')).body['worlds'][0];
  assert.deepEqual([w.universeId, w.host, w.mode, w.dayMinutes], [u, true, 'shared', null]);
  assert.equal((await as('coach0', 'POST', `${world}/invite`)).status, 200);
  await assert.rejects(adoptWorld(db, u, handle), /já está em Mundos/);
});

test('relógio só com amigos: mundo solo nunca tem hora marcada', async (t) => {
  const { as, world } = await setup(t, 'solo', 1);
  assert.deepEqual(failure(await as('coach0', 'PATCH', world, { dayMinutes: 60 })), [400, 'invalid_request', ['dayMinutes']]);
});

test('entre amigos, enquanto o dia fecha ninguém decide no clube nem pede outro avanço; depois volta tudo', async (t) => {
  const { db, as, u, world, clubs } = await setup(t, 'shared', 3);
  const code = (await as('coach0', 'POST', `${world}/invite`)).body['invite'].code;
  await as('ana', 'POST', `/v1/world-invites/${code}/join`); await as('ana', 'POST', `/v1/clubs/${clubs[0]}/claim`);
  await as('coach0', 'POST', `/v1/clubs/${clubs[1]}/claim`);
  const of = (who: string) => as(who, 'GET', '/v1/worlds').then((r) => r.body['worlds'][0]);
  const both = (to: string | null, live = false) => Promise.all(['ana', 'coach0'].map((who) => as(who, 'PUT', `${world}/ready`, { to, live })));
  for (let n = 0; n < 60 && !(await of('ana')).matchToday; n++) { await both('day'); await stepUniverse(db, u); }
  const before = await today(db, u);
  await both('day');
  // Pedido que chega no meio do começo do dia: espera ele terminar e é recusado, em vez de passar pela brecha.
  let meanwhile: ReturnType<typeof as> | undefined, answered = false;
  assert.ok(await playResultsFirst(db, u, async (tx, clock) => {
    const asked = await resultOnlyClubs(tx, clock.id, clock.day);
    meanwhile = as('coach0', 'DELETE', `/v1/clubs/${clubs[1]}/claim`);
    void meanwhile.then(() => { answered = true; });
    await new Promise((ok) => setTimeout(ok, 500));
    assert.equal(answered, false, 'o pedido espera o começo do dia');
    return asked;
  }) >= 1);
  assert.deepEqual(failure(await meanwhile!), [409, 'day_closing']);
  // As duas agem no mesmo instante, com o placar de uma já na tela.
  const acts = await Promise.all([
    as('ana', 'DELETE', `/v1/clubs/${clubs[0]}/claim`), as('coach0', 'DELETE', `/v1/clubs/${clubs[1]}/claim`),
    as('ana', 'PUT', `${world}/ready`, { to: 'match' }), as('coach0', 'PUT', `${world}/ready`, { to: 'day' }),
  ]);
  assert.deepEqual(acts.map(failure), Array(4).fill([409, 'day_closing']));
  assert.equal((await as('nobody', 'DELETE', `/v1/clubs/${clubs[0]}/claim`)).body['code'] === 'day_closing', false, 'de fora, nada muda');
  assert.equal(await stepUniverse(db, u), 'closed');
  assert.ok((await today(db, u)) > before);
  assert.equal((await of('ana')).closing, null);
  await both('day');
  let started: Promise<number> | undefined, done = false;
  await inTx(db, async (tx) => {
    await lockDayStart(tx, u, 'act');
    started = playResultsFirst(db, u, (x, clock) => resultOnlyClubs(x, clock.id, clock.day));
    void started.then(() => { done = true; });
    await new Promise((ok) => setTimeout(ok, 500));
    assert.equal(done, false, 'o começo do dia espera quem está agindo');
  });
  await started;
  await stepUniverse(db, u);
  assert.equal((await as('coach0', 'DELETE', `/v1/clubs/${clubs[1]}/claim`)).status, 204);
});
