import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { inTx, type Db } from '../src/platform/db.ts';
import { RateLimiter } from '../src/platform/rate-limit.ts';
import { runConsumers } from '../src/app/consumers.ts';
import { purgeInvites } from '../src/modules/permissions/contract.ts';
import { start } from './api-support.ts';
import { walkTo } from './support.ts';

const one = async (db: Db, sql: string, args: unknown[] = []): Promise<string> => (await db.query<{ id: string }>(sql, args)).rows[0]!.id;
const ROLES = ['owner', 'coach', 'sporting_director', 'finance_director', 'youth_coordinator'];

/** Clube 0 com uma pessoa por cargo (o nome dela é o cargo); 'rival' trabalha no clube 1; ana, bia e caio estão livres. */
async function setup(t: TestContext, over = {}) {
  const x = await start(t, { peopleLimit: new RateLimiter(1000, 1000), ...over }), { db, s } = x;
  const tokens: Record<string, string> = { rival: await x.login('coach1') }, ids: Record<string, string> = { rival: s.users[1]! };
  for (const who of [...ROLES, 'ana', 'bia', 'caio']) {
    const token = tokens[who] = await x.login(who);
    ids[who] = (await x.call('PATCH', '/v1/me', { token, body: { handle: `${who}_x` } })).body['id'];
    if (ROLES.includes(who)) await db.query('INSERT INTO permissions.club_role (user_id, club_id, role) VALUES ($1,$2,$3)', [ids[who], s.clubs[0], who]);
  }
  await db.query(`DELETE FROM permissions.club_role WHERE user_id = $1`, [s.users[0]]);
  const club = `/v1/clubs/${s.clubs[0]}`;
  const send = (method: string, path: string, who: string, body?: unknown) => x.call(method, path, { token: tokens[who]!, body });
  const fails = async (r: ReturnType<typeof send>, status: number, code: string, note = '') => { const { status: got, body } = await r; assert.deepEqual([got, body['code']], [status, code], note); };
  const person = (who: string, role: string) => ({ userId: ids[who], handle: `${who}_x`, role });
  const ask = (who: string, role: string, by = 'owner', at = club) => send('POST', `${at}/invites`, by, person(who, role));
  const invited = async (who: string, role: string, by = 'owner'): Promise<string> => { const r = await ask(who, role, by); assert.equal(r.status, 200, JSON.stringify(r.body)); return r.body['invite'].id; };
  const accept = (who: string, id: string) => send('POST', `/v1/invites/${id}/accept`, who);
  const drop = (by: string, who: string, role: string) => send('DELETE', `${club}/members/${ids[who]}/roles/${role}`, by);
  const roles = async (who: string) => (await db.query<{ r: string }>(`SELECT club_id || ':' || role r FROM permissions.club_role WHERE user_id = $1 ORDER BY role`, [ids[who]])).rows.map((r) => r.r);
  const states = async () => (await db.query<{ state: string }>('SELECT state FROM permissions.role_invite ORDER BY id')).rows.map((r) => r.state);
  const trail = async () => (await db.query(`SELECT actor_user_id actor, action, detail->'after'->>'state' state, detail->>'reason' reason FROM platform.audit WHERE action ~ 'role_invite|club_role|clubs' AND id > 0 ORDER BY id`)).rows;
  /** Um clube da IA, livre, no mesmo universo. */
  const free = (name = 'Livre') => one(db, `INSERT INTO clubs.club (universe_id, country_id, name, short_name, control, content_origin) VALUES ($1,$2,$3,'LV','ai','procedural') RETURNING id`, [s.universe, s.country, name]);
  return { ...x, tokens, ids, club, send, fails, person, ask, invited, accept, drop, roles, states, trail, free };
}

/** Segura os cargos do clube até n pedidos estarem parados, e então solta todos juntos. */
async function together<T>(db: Db, clubId: string, n: number, go: () => Promise<T>[]): Promise<T[]> {
  const lock = await db.connect();
  await lock.query('SELECT pg_advisory_lock(hashtextextended($1, 0))', [`club-roles:${clubId}`]);
  const all = Promise.all(go());
  const until = Date.now() + 5000;
  try {
    while ((await db.query(`SELECT 1 FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'`)).rowCount !== n) {
      assert.ok(Date.now() < until, `esperava ${n} pedidos parados`);
      await new Promise((r) => setTimeout(r, 5));
    }
  } finally { await lock.query('SELECT pg_advisory_unlock_all()'); lock.release(); }
  return all;
}

test('matriz: quem lista, busca, convida, cancela e tira', async (t) => {
  const { s, club, send, fails, person, ids, invited, drop, states, roles } = await setup(t);
  const id = await invited('ana', 'coach');
  const actions: [string, (who: string) => ReturnType<typeof send>][] = [
    ['buscar', (who) => send('GET', `${club}/people?handle=ana`, who)],
    ['convidar', (who) => send('POST', `${club}/invites`, who, person('bia', 'coach'))],
    ['convidar inexistente', (who) => send('POST', `${club}/invites`, who, { userId: '999999', handle: 'ninguem', role: 'coach' })],
    ['cancelar', (who) => send('DELETE', `${club}/invites/${id}`, who)],
    ['cancelar inexistente', (who) => send('DELETE', `${club}/invites/999999`, who)],
    ['tirar', (who) => send('DELETE', `${club}/members/${ids['caio']}/roles/coach`, who)],
    ['tirar o proprietário', (who) => send('DELETE', `${club}/members/${ids['owner']}/roles/owner`, who)],
    ['tirar de inexistente', (who) => send('DELETE', `${club}/members/999999/roles/coach`, who)],
  ];
  // Quem não gere cargos recebe a mesma recusa, exista ou não o alvo.
  for (const who of ['coach', 'sporting_director', 'finance_director', 'youth_coordinator', 'rival', 'ana'])
    for (const [name, act] of actions) await fails(act(who), 403, 'forbidden', `${who}: ${name}`);
  for (const [name, act] of actions) assert.equal((await act('sem sessão')).status, 401, name);
  assert.deepEqual([await states(), await roles('owner')], [['pending'], [`${s.clubs[0]}:owner`]]);

  const list = async (who: string) => (await send('GET', `${club}/members`, who)).body;
  const seen = await list('owner');
  assert.deepEqual(seen['members'].map((m: any) => [m.userId, m.handle, m.roles.map((r: any) => r.role)]), ROLES.map((r) => [ids[r], `${r}_x`, [r]]));
  assert.deepEqual([seen['grantable'], seen['invites'].map((i: any) => [i.id, i.handle, i.role, i.invitedBy])], [ROLES, [[id, 'ana_x', 'coach', 'owner_x']]]);
  assert.deepEqual([(await list('coach'))['members'], (await list('coach'))['grantable'], (await list('coach'))['invites']], [seen['members'], [], null]);
  for (const who of ['rival', 'ana']) await fails(send('GET', `${club}/members`, who), 403, 'forbidden');

  // Convite de outra pessoa não existe para os demais, nem para quem convidou.
  for (const who of ['owner', 'bia', 'coach']) for (const act of ['accept', 'decline']) await fails(send('POST', `/v1/invites/${id}/${act}`, who), 404, 'invite_not_found');
  await fails(send('POST', '/v1/invites/999999/accept', 'ana'), 404, 'invite_not_found');
  await fails(send('DELETE', `/v1/clubs/${s.clubs[1]}/invites/${id}`, 'rival'), 403, 'forbidden');
  for (const [m, p, b] of [['GET', 'members'], ['GET', 'people?handle=ana'], ['POST', 'invites', person('ana', 'coach')], ['DELETE', `invites/${id}`], ['DELETE', `members/${ids['ana']}/roles/coach`]] as const)
    await fails(send(m, `/v1/clubs/999999/${p}`, 'owner', b), 404, 'club_not_found', p);
  for (const role of ['admin', 'OWNER']) await fails(send('DELETE', `${club}/members/${ids['coach']}/roles/${role}`, 'owner'), 400, 'invalid_request');
  await fails(send('POST', `${club}/invites`, 'owner', { ...person('ana', 'coach'), force: true }), 400, 'invalid_request');
  assert.equal((await drop('coach', 'coach', 'coach')).status, 204); // o próprio cargo qualquer um larga
  assert.deepEqual(await roles('coach'), []);
});

test('ninguém dá nem tira cargo maior do que o seu, nem direto no banco', async (t) => {
  const { db, s, fails, ask, drop, invited, accept, send, club, ids, roles } = await setup(t);
  // Cargo intermediário, que hoje não existe: o treinador só passa a base adiante se puder tudo o que o coordenador pode.
  await db.query(`INSERT INTO permissions.role_permission VALUES ('coach','roles.manage'),('coach','squad.move'),('coach','academy.scout')`);
  assert.deepEqual((await send('GET', `${club}/members`, 'coach')).body['grantable'], ['coach', 'youth_coordinator']);
  for (const role of ['owner', 'sporting_director', 'finance_director']) {
    await fails(ask('ana', role, 'coach'), 403, 'forbidden', role);
    await fails(drop('coach', role, role), 403, 'forbidden', role);
    await assert.rejects(db.query(`INSERT INTO permissions.role_invite (club_id, user_id, role, invited_by) VALUES ($1,$2,$3,$4)`, [s.clubs[0], ids['ana'], role, ids['coach']]), /cannot grant/);
  }
  await fails(send('POST', `${club}/invites`, 'coach', { userId: ids['coach'], handle: 'coach_x', role: 'youth_coordinator' }), 400, 'invalid_request');
  const higher = await invited('bia', 'finance_director');
  await fails(send('DELETE', `${club}/invites/${higher}`, 'coach'), 403, 'forbidden');
  const id = await invited('ana', 'youth_coordinator', 'coach');
  assert.equal((await drop('coach', 'youth_coordinator', 'youth_coordinator')).status, 204);
  // O convite não sobrevive ao poder de quem convidou.
  assert.equal((await drop('owner', 'coach', 'coach')).status, 204);
  await fails(accept('ana', id), 409, 'invite_closed');
  await assert.rejects(db.query(`UPDATE permissions.role_invite SET state = 'accepted' WHERE id = $1`, [id]), /cannot grant/);
  await assert.rejects(db.query(`UPDATE permissions.role_invite SET role = 'owner', state = 'accepted' WHERE id = $1`, [id]), /decided once/);
  assert.deepEqual(await roles('ana'), []);
});

test('convite: aceite, recusa, cancelamento, prazo, repetição e auditoria', async (t) => {
  const { db, s, ids, club, send, fails, ask, invited, accept, drop, roles, states, trail, person } = await setup(t);
  const before = (await trail()).length;
  const [a, b] = [(await ask('ana', 'coach')).body, (await ask('ana', 'coach')).body];
  assert.deepEqual([a['replayed'], b['replayed'], b['invite']], [false, true, a['invite']]);
  assert.equal(Date.parse(a['invite'].expiresAt) - Date.parse(a['invite'].createdAt), 7 * 86_400_000);
  assert.deepEqual(await roles('ana'), [], 'convite não é cargo');
  await fails(send('GET', `/v1/teams/${s.teams[0]}/squad`, 'ana'), 403, 'forbidden');
  const id = a['invite'].id, mine = (await send('GET', '/v1/me/invites', 'ana')).body['invites'];
  assert.deepEqual(mine.map((i: any) => [i.id, i.club.id, i.club.name, i.role, i.invitedBy]), [[id, s.clubs[0], 'Atlético Farol', 'coach', 'owner_x']]);
  assert.deepEqual((await accept('ana', id)).body, { clubId: s.clubs[0], role: 'coach', replayed: false });
  assert.deepEqual((await accept('ana', id)).body, { clubId: s.clubs[0], role: 'coach', replayed: true });
  assert.equal((await send('GET', `/v1/teams/${s.teams[0]}/squad`, 'ana')).status, 200);
  await fails(ask('ana', 'coach'), 409, 'role_already_held');
  await fails(send('POST', `/v1/invites/${id}/decline`, 'ana'), 409, 'invite_closed');
  await fails(send('DELETE', `${club}/invites/${id}`, 'owner'), 409, 'invite_closed');
  assert.equal((await send('GET', '/v1/me/export', 'ana')).body['invites'][0].state, 'accepted');
  // Tirar vale na hora; repetir não muda nada; o convite usado não devolve o cargo.
  for (let i = 0; i < 2; i++) assert.equal((await drop('owner', 'ana', 'coach')).status, 204);
  await fails(send('GET', `/v1/teams/${s.teams[0]}/squad`, 'ana'), 403, 'forbidden');
  await fails(accept('ana', id), 409, 'invite_closed');
  assert.deepEqual((await trail()).slice(before).map((r: any) => [r.actor, r.action.split('.')[1], r.state, r.reason]), [
    [ids['owner'], 'role_invite_added', 'pending', 'invited'], [ids['ana'], 'role_invite_changed', 'accepted', `invite:${id}`],
    [ids['ana'], 'club_role_added', null, `invite:${id}`], [ids['owner'], 'club_role_removed', null, 'removed']]);
  const events = await db.query(`SELECT data->>'role' role, data->'granted' granted FROM platform.event WHERE type = 'permissions.role_changed' ORDER BY position`);
  assert.deepEqual(events.rows, [{ role: 'coach', granted: true }, { role: 'coach', granted: false }]);

  const no = await invited('bia', 'coach');
  for (let i = 0; i < 2; i++) assert.equal((await send('POST', `/v1/invites/${no}/decline`, 'bia')).status, 204);
  await fails(accept('bia', no), 409, 'invite_closed');
  const undone = await invited('bia', 'coach');
  for (let i = 0; i < 2; i++) assert.equal((await send('DELETE', `${club}/invites/${undone}`, 'owner')).status, 204);
  await fails(accept('bia', undone), 409, 'invite_closed');

  // Vencido: some das listas, não pode ser aceito nem direto no banco, e não impede outro convite.
  const old = await one(db, `INSERT INTO permissions.role_invite (club_id, user_id, role, invited_by, created_at, expires_at) VALUES ($1,$2,'coach',$3, now() - interval '8 days', now() - interval '1 day') RETURNING id`, [s.clubs[0], ids['bia'], ids['owner']]);
  assert.deepEqual([(await send('GET', '/v1/me/invites', 'bia')).body['invites'], (await send('GET', `${club}/members`, 'owner')).body['invites']], [[], []]);
  await fails(accept('bia', old), 409, 'invite_closed');
  await assert.rejects(db.query(`UPDATE permissions.role_invite SET state = 'accepted' WHERE id = $1`, [old]), /expired/);
  await assert.rejects(db.query(`UPDATE permissions.role_invite SET expires_at = now() + interval '1 day', state = 'cancelled' WHERE id = $1`, [old]), /decided once/);
  await invited('bia', 'coach');
  assert.deepEqual(await states(), ['accepted', 'declined', 'cancelled', 'expired', 'pending']);

  // Limpeza: vence os atrasados e apaga só o que foi encerrado há muito tempo.
  await db.query(`ALTER TABLE permissions.role_invite DISABLE TRIGGER check_invite`);
  await db.query(`UPDATE permissions.role_invite SET decided_at = now() - interval '31 days' WHERE id = ANY($1)`, [[id, no]]);
  await db.query(`UPDATE permissions.role_invite SET created_at = now() - interval '8 days', expires_at = now() - interval '1 day' WHERE state = 'pending'`);
  await db.query(`ALTER TABLE permissions.role_invite ENABLE TRIGGER check_invite`);
  assert.equal(await purgeInvites(db), 2);
  assert.deepEqual(await states(), ['cancelled', 'expired', 'expired']);

  // Teto de convites abertos por clube.
  await db.query(`WITH u AS (INSERT INTO identity.app_user (handle) SELECT 'lote' || n FROM generate_series(1, 20) n RETURNING id) INSERT INTO permissions.role_invite (club_id, user_id, role, invited_by) SELECT $1, id, 'coach', $2 FROM u`, [s.clubs[0], ids['owner']]);
  await fails(send('POST', `${club}/invites`, 'owner', person('caio', 'coach')), 409, 'invite_limit');
});

test('proprietário: só sai largando ou transferindo, e a transferência troca um pelo outro', async (t) => {
  const { db, s, ids, club, send, fails, ask, invited, accept, drop, roles, states } = await setup(t);
  await fails(drop('owner', 'owner', 'owner'), 409, 'last_owner');
  await assert.rejects(db.query(`DELETE FROM permissions.club_role WHERE role = 'owner'`), /without an owner/);
  await assert.rejects(db.query(`UPDATE permissions.club_role SET role = 'coach' WHERE role = 'owner'`), /without an owner/);
  const other = await invited('bia', 'finance_director'), id = await invited('ana', 'owner');
  await fails(ask('caio', 'owner'), 409, 'transfer_pending');
  assert.equal((await ask('ana', 'owner')).body['replayed'], true);
  assert.deepEqual(await roles('owner'), [`${s.clubs[0]}:owner`], 'enquanto não aceita, nada muda');
  // Aceitar e largar o clube ao mesmo tempo: vale um dos dois, nunca clube sem dono nem com dono depois de largado.
  const [took, left] = await together(db, s.clubs[0]!, 2, () => [accept('ana', id), send('DELETE', `${club}/claim`, 'owner')]);
  const { control } = (await db.query('SELECT control FROM clubs.club WHERE id = $1', [s.clubs[0]])).rows[0];
  if (took!.status === 200) {
    assert.deepEqual([left!.body['code'], control, await roles('ana'), await roles('owner')], ['forbidden', 'human', [`${s.clubs[0]}:owner`], []]);
    assert.deepEqual((await db.query(`SELECT actor_user_id actor, detail->>'from' "from", detail->>'to' "to" FROM platform.audit WHERE action = 'clubs.transfer'`)).rows, [{ actor: ids['ana'], from: ids['owner'], to: ids['ana'] }]);
  } else assert.deepEqual([took!.body['code'], left!.status, control, await roles('ana')], ['invite_closed', 204, 'ai', []]);
  await fails(accept('bia', other), 409, 'invite_closed'); // convites do antigo proprietário caem nos dois casos
  assert.ok(!(await states()).includes('pending'));
});

test('transferir para quem já está no clube; o antigo dono assume outro depois da carência', async (t) => {
  const { db, s, send, invited, accept, drop, roles, free, fails } = await setup(t), next = await free();
  assert.equal((await accept('coach', await invited('coach', 'owner'))).status, 200);
  assert.deepEqual([await roles('coach'), await roles('owner')], [[`${s.clubs[0]}:coach`, `${s.clubs[0]}:owner`], []]);
  await fails(drop('owner', 'coach', 'coach'), 403, 'forbidden');
  const early = await send('POST', `/v1/clubs/${next}/claim`, 'owner');
  assert.deepEqual([early.status, early.body['code'], early.body['fields']], [409, 'club_cooldown', ['retry_on:2027-01-17']]);
  await walkTo(db, s.universe, '2027-01-17');
  assert.equal((await send('POST', `/v1/clubs/${next}/claim`, 'owner')).status, 200);
  assert.deepEqual(await roles('owner'), [`${next}:owner`]);
});

test('um clube por universo para qualquer cargo, também em corrida', async (t) => {
  const { db, s, ids, ask, fails, invited, accept, roles, send, free } = await setup(t), second = await free();
  assert.equal((await send('POST', `/v1/clubs/${second}/claim`, 'bia')).status, 200);
  // Quem convida não fica sabendo que a pessoa já trabalha em outro clube; ela, sim, ao aceitar.
  const forRival = await ask('rival', 'coach');
  assert.equal(forRival.body['code'], 'user_not_found', 'o apelido dele é outro');
  const r = await send('POST', `/v1/clubs/${s.clubs[0]}/invites`, 'owner', { userId: ids['rival'], handle: 'COACH1', role: 'coach' });
  assert.equal(r.status, 200);
  await fails(accept('rival', r.body['invite'].id), 409, 'already_has_club');
  await assert.rejects(db.query(`INSERT INTO permissions.club_role (user_id, club_id, role) VALUES ($1,$2,'youth_coordinator')`, [ids['rival'], s.clubs[0]]), /one_club_per_universe/);

  // Dois convites de clubes diferentes e uma tentativa de assumir um terceiro, tudo junto: fica com um só.
  const third = await free('Terceiro'), a = await invited('ana', 'coach');
  const b = (await ask('ana', 'finance_director', 'bia', `/v1/clubs/${second}`)).body['invite'].id;
  const race = await Promise.all([accept('ana', a), accept('ana', b), send('POST', `/v1/clubs/${third}/claim`, 'ana'), accept('ana', a)]);
  const clubs = new Set((await roles('ana')).map((x) => x.split(':')[0]));
  assert.equal(clubs.size, 1);
  for (const x of race) assert.ok(x.status === 200 || x.body['code'] === 'already_has_club', JSON.stringify(x.body));

  // Em outro universo, pode.
  const u2 = await one(db, `INSERT INTO world.universe (name, kind, current_day) VALUES ('Dois','official','2027-01-01') RETURNING id`);
  const land = await one(db, `INSERT INTO world.country (universe_id, code, name) VALUES ($1,'X','X') RETURNING id`, [u2]);
  const far = await one(db, `INSERT INTO clubs.club (universe_id, country_id, name, short_name, control, content_origin) VALUES ($1,$2,'Longe','LG','ai','procedural') RETURNING id`, [u2, land]);
  assert.equal((await send('POST', `/v1/clubs/${far}/claim`, 'ana')).status, 200);
});

test('pedidos simultâneos: um convite, um cargo', async (t) => {
  const { db, s, ask, accept, roles, states, club, send } = await setup(t);
  // Um deles prende a conta convidada enquanto espera o clube; os outros três esperam a conta.
  const made = await together(db, s.clubs[0]!, 4, () => [1, 2, 3, 4].map(() => ask('ana', 'coach')));
  assert.deepEqual(made.map((r) => r.status === 200 && r.body['replayed']).sort(), [false, true, true, true]);
  assert.deepEqual([new Set(made.map((r) => r.body['invite'].id)).size, await states()], [1, ['pending']]);
  const id = made[0]!.body['invite'].id;
  const took = await together(db, s.clubs[0]!, 2, () => [accept('ana', id), send('DELETE', `${club}/invites/${id}`, 'owner')]);
  // Aceito ou cancelado, nunca os dois.
  if (took[0]!.status === 200) assert.deepEqual([took[1]!.body['code'], await roles('ana'), await states()], ['invite_closed', [`${s.clubs[0]}:coach`], ['accepted']]);
  else assert.deepEqual([took[0]!.body['code'], took[1]!.status, await roles('ana'), await states()], ['invite_closed', 204, [], ['cancelled']]);
});

test('largar o clube e apagar a conta encerram cargos e convites', async (t) => {
  const { db, ids, club, send, fails, invited, accept, roles, states, person, s } = await setup(t);
  await invited('ana', 'coach');
  // Conta apagada some das listas e da busca na hora, e o consumidor encerra o convite.
  assert.equal((await send('DELETE', '/v1/me', 'ana')).status, 204);
  assert.equal((await send('DELETE', '/v1/me', 'coach')).status, 204);
  const list = (await send('GET', `${club}/members`, 'owner')).body;
  assert.deepEqual([list['invites'], list['members'].some((m: any) => m.userId === ids['coach'])], [[], false]);
  assert.deepEqual((await send('GET', `${club}/people?handle=apagado`, 'owner')).body['people'], []);
  await fails(send('POST', `${club}/invites`, 'owner', person('ana', 'coach')), 404, 'user_not_found');
  await fails(send('POST', `${club}/invites`, 'owner', { userId: ids['ana'], handle: `apagado-${ids['ana']}`, role: 'coach' }), 404, 'user_not_found');
  await runConsumers(db);
  assert.deepEqual([await states(), await roles('coach')], [['cancelled'], []]);
  assert.deepEqual((await db.query(`SELECT actor_user_id actor, detail->>'reason' reason FROM platform.audit WHERE action = 'permissions.role_invite_changed'`)).rows, [{ actor: ids['ana'], reason: 'account_deleted' }]);

  const forBia = await invited('bia', 'coach');
  assert.equal((await send('DELETE', `${club}/claim`, 'owner')).status, 204);
  await fails(accept('bia', forBia), 409, 'invite_closed');
  assert.equal((await db.query('SELECT 1 FROM permissions.club_role WHERE club_id = $1', [s.clubs[0]])).rowCount, 0);

  // Proprietário apaga a conta com um convite aberto: o clube volta à IA e o convite cai.
  assert.equal((await send('POST', `${club}/claim`, 'caio')).status, 200);
  const last = (await send('POST', `${club}/invites`, 'caio', person('bia', 'coach'))).body['invite'].id;
  await send('DELETE', '/v1/me', 'caio');
  await runConsumers(db);
  await fails(accept('bia', last), 409, 'invite_closed');
  assert.deepEqual([await states(), (await db.query('SELECT control FROM clubs.club WHERE id = $1', [s.clubs[0]])).rows[0].control], [['cancelled', 'cancelled', 'cancelled'], 'ai']);
});

test('busca de pessoas: prefixo, poucos resultados, só número e apelido, com limite', async (t) => {
  const { db, club, send, fails, ids, person } = await setup(t, { peopleLimit: new RateLimiter(12, 0.001) });
  await db.query(`INSERT INTO identity.app_user (handle) SELECT 'Zeca' || n FROM generate_series(1, 9) n UNION ALL SELECT 'zec' UNION ALL SELECT 'ze_ca' UNION ALL SELECT 'treinador-0011223344'`);
  await db.query(`INSERT INTO identity.app_user (handle, deleted_at) VALUES ('zeca-apagada', now())`);
  const find = async (q: string) => (await send('GET', `${club}/people?handle=${encodeURIComponent(q)}`, 'owner')).body['people'];
  assert.deepEqual((await find('ZEC')).map((p: any) => p.handle), ['zec', 'Zeca1', 'Zeca2', 'Zeca3', 'Zeca4']);
  assert.deepEqual(await find('ana_x'), [{ userId: ids['ana'], handle: 'ana_x' }]);
  assert.deepEqual((await find('ze_')).map((p: any) => p.handle), ['ze_ca'], 'sublinhado é letra, não curinga');
  assert.deepEqual([await find('zeca-'), await find('treinador'), (await find('treinador-0011223344')).length], [[], [], 1]);
  for (const q of ['', '?handle=ze', '?handle=ze%25', '?handle=zec&limit=100', '?email=a']) await fails(send('GET', `${club}/people${q}`, 'owner'), 400, 'invalid_request', q);
  // Número certo com apelido errado responde igual a número inexistente: varrer os números não revela apelidos.
  const wrong = { ...person('ana', 'coach'), handle: 'bia_x' };
  const [a, b] = [await send('POST', `${club}/invites`, 'owner', wrong), await send('POST', `${club}/invites`, 'owner', { ...wrong, userId: '999999' })];
  assert.deepEqual([a.status, a.body['code'], { ...a.body, requestId: 0 }], [404, 'user_not_found', { ...b.body, requestId: 0 }]);
  // Doze tentativas entre busca e convite; pedido malformado não conta, e o limite é de cada pessoa.
  for (let i = 0; i < 4; i++) await find('zec');
  const blocked = await send('GET', `${club}/people?handle=zec`, 'owner');
  assert.deepEqual([blocked.status, Number(blocked.headers.get('retry-after')) > 0], [429, true]);
  await fails(send('POST', `${club}/invites`, 'owner', person('ana', 'coach')), 429, 'rate_limited');
  await fails(send('GET', `${club}/people?handle=zec`, 'coach'), 403, 'forbidden');
  const plan = await inTx(db, async (tx) => { await tx.query('SET LOCAL enable_seqscan = off'); return (await tx.query(`EXPLAIN SELECT id FROM identity.app_user WHERE lower(handle) ^@ lower('zec') AND deleted_at IS NULL`)).rows; });
  assert.match(JSON.stringify(plan), /Index Cond.*lower\(handle\)/);
});
