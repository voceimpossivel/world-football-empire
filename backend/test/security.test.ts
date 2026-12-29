import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { connect as dial, type AddressInfo } from 'node:net';
import { exportJWK, generateKeyPair, SignJWT } from 'jose';
import { createApi, type Deps } from '../src/api/server.ts';
import { runConsumers } from '../src/app/consumers.ts';
import { inTx, type Db } from '../src/platform/db.ts';
import { AppError } from '../src/platform/errors.ts';
import { render } from '../src/platform/metrics.ts';
import { addressKey, RateLimiter } from '../src/platform/rate-limit.ts';
import { deleteAccount, login, oidcVerifier } from '../src/modules/identity/contract.ts';
import { kickOff, LiveMatch } from '../src/modules/matches/contract.ts';
import { start } from './api-support.ts';
import { freshDb, seed } from './support.ts';

const code = (c: string) => (e: unknown) => e instanceof AppError && e.code === c;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function liveMatch(t: TestContext, o = {}) {
  const db = await freshDb(t), s = await seed(db);
  await kickOff(db, s.match);
  const live = await LiveMatch.open(db, s.match, o);
  t.after(() => live.stop()); // corre depois do banco sair: stop tolera
  return { db, s, live, order: (user = s.users[0]!) => ({ matchId: s.match, userId: user, side: 0 as const, clientKey: randomUUID(), type: 1, a: 50 }) };
}
const trail = async (db: Db) => (await db.query(`SELECT actor_user_id actor, action, target, detail FROM platform.audit WHERE action LIKE 'permissions.%' ORDER BY id`)).rows;

test('quem perde o cargo no meio da partida perde o comando na hora', async (t) => {
  const { db, s, live, order } = await liveMatch(t);
  await live.advanceTo(200);
  assert.equal((await live.submit(order())).seq, 1);
  const sent = order();
  await live.submit(sent);
  await db.query('DELETE FROM permissions.club_role WHERE user_id = $1', [s.users[0]]);
  await assert.rejects(live.submit(order()), code('forbidden'));
  await assert.rejects(live.submit(sent), code('forbidden'));                  // nem repetindo uma ordem antiga
  await assert.rejects(live.attend(s.users[0]!, 0), code('forbidden'));
  await db.query(`INSERT INTO permissions.club_role VALUES ($1,$2,'youth_coordinator')`, [s.users[0], s.clubs[0]]);
  await assert.rejects(live.submit(order()), code('forbidden'));               // cargo sem esse poder
  assert.equal(live.failed, undefined);
  assert.equal((await db.query('SELECT 1 FROM matches.command')).rowCount, 2);
});

test('quem não comanda o clube não segura a simulação', async (t) => {
  const { db, s, live, order } = await liveMatch(t);
  await live.advanceTo(50);                             // dentro do horizonte: seguir não depende do banco
  await inTx(db, async (tx) => {
    await tx.query('SELECT 1 FROM matches.match FOR UPDATE'); // gravação lenta
    const denied = assert.rejects(live.submit(order(s.users[1]!)), code('forbidden'));
    await live.advanceTo(100);
    await denied;
    assert.equal(live.last!.tick, 100);
  });
});

test('oficializar renova o prazo, para outro servidor não tomar a partida no meio da conferência', async (t) => {
  const { db, live } = await liveMatch(t, { leaseMs: 100 });
  await live.advanceTo(1e9);
  await sleep(150);
  await db.query(`CREATE TABLE public.seen (ok boolean);
    CREATE FUNCTION public.note() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN INSERT INTO public.seen VALUES (OLD.lease_until < clock_timestamp() AND NEW.lease_until > clock_timestamp()); RETURN NEW; END $$;
    CREATE TRIGGER note BEFORE UPDATE ON matches.live FOR EACH ROW EXECUTE FUNCTION public.note()`);
  await live.finish();
  assert.equal((await db.query('SELECT ok FROM public.seen LIMIT 1')).rows[0].ok, true);
});

test('toda mudança de cargo deixa rastro, mesmo feita direto no banco', async (t) => {
  const db = await freshDb(t), s = await seed(db);
  const [u, c] = [s.users[0]!, s.clubs[0]!];
  const before = (await trail(db)).length;
  await inTx(db, async (tx) => {
    await tx.query(`SET LOCAL wfe.actor_user_id = '${s.users[1]}'`);
    await tx.query(`UPDATE permissions.club_role SET role = 'owner' WHERE user_id = $1`, [u]);
  });
  await db.query(`INSERT INTO permissions.role_permission VALUES ('youth_coordinator', 'match.command')`); // dar poder ao cargo também conta
  await inTx(db, async (tx) => { await tx.query('DELETE FROM permissions.club_role WHERE user_id = $1', [u]); throw new Error('x'); }).catch(() => {}); // desfeito: sem rastro
  const rows = (await trail(db)).slice(before);
  assert.deepEqual(rows.map((r) => [r.actor, r.action, r.target]), [[s.users[1], 'permissions.club_role_changed', `club:${c}`], [null, 'permissions.role_permission_added', 'role:youth_coordinator']]);
  assert.deepEqual([rows[0].detail.before.role, rows[0].detail.after.role, rows[0].detail.after.user_id, rows[0].detail.dbUser], ['coach', 'owner', Number(u), 'wfe']);
  await assert.rejects(db.query('TRUNCATE permissions.club_role'), /append-only/);

  // Exclusão de conta: o cargo sai pelo consumidor, e o rastro diz por quê.
  await deleteAccount(db, u);
  await runConsumers(db);
  const last = (await trail(db)).at(-1);
  assert.deepEqual([last.actor, last.action, last.detail.reason], [u, 'permissions.club_role_removed', 'account_deleted']);
});

test('token de login regravado com outra assinatura equivalente não vale de novo', async (t) => {
  const { publicKey, privateKey } = await generateKeyPair('ES256');
  const http = createServer((_, res) => void exportJWK(publicKey).then((k) => res.end(JSON.stringify({ keys: [{ ...k, kid: 'k', alg: 'ES256' }] }))));
  await new Promise<void>((ok) => http.listen(0, '127.0.0.1', ok));
  t.after(() => { http.closeAllConnections(); http.close(); });
  const verify = oidcVerifier({ issuer: 'https://i', audience: 'a', jwksUrl: `http://127.0.0.1:${(http.address() as AddressInfo).port}/` });
  const db = await freshDb(t);
  const jwt = await new SignJWT({}).setProtectedHeader({ alg: 'ES256', kid: 'k' }).setIssuer('https://i').setAudience('a').setSubject('ana').setIssuedAt().setExpirationTime('5m').sign(privateKey);
  await login(db, verify, jwt, 'PC');
  const cut = jwt.lastIndexOf('.') + 1, sig = Buffer.from(jwt.slice(cut), 'base64url');
  const n = 0xffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551n; // ordem da curva P-256
  const s = n - BigInt(`0x${sig.subarray(32).toString('hex')}`);
  const twin = jwt.slice(0, cut) + Buffer.concat([sig.subarray(0, 32), Buffer.from(s.toString(16).padStart(64, '0'), 'hex')]).toString('base64url');
  const abc = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
  const spelled = jwt.slice(0, -1) + abc[abc.indexOf(jwt.at(-1)!) + 1];         // mesmos bytes, outra grafia
  for (const copy of [twin, spelled]) {
    assert.notEqual(copy, jwt);
    assert.equal((await verify(copy)).subject, 'ana');                          // para o provedor, é válido
    await assert.rejects(login(db, verify, copy, 'PC'), code('login_token_used'));
  }
  assert.equal((await db.query('SELECT 1 FROM identity.session')).rowCount, 1);
});

test('entrar enquanto a conta é apagada não deixa sessão viva', async (t) => {
  const db = await freshDb(t), s = await seed(db);
  await db.query(`INSERT INTO identity.external_identity VALUES ('i','ana',$1)`, [s.users[0]]);
  let entering!: Promise<unknown>;
  await inTx(db, async (tx) => {                       // os passos de deleteAccount, parados no meio
    await tx.query('UPDATE identity.app_user SET deleted_at = now() WHERE id = $1', [s.users[0]]);
    entering = assert.rejects(login(db, async () => ({ issuer: 'i', subject: 'ana' }), 'x', 'PC'), code('conflict'));
    await sleep(100);
    await tx.query('DELETE FROM identity.session WHERE user_id = $1', [s.users[0]]);
    await tx.query('DELETE FROM identity.external_identity WHERE user_id = $1', [s.users[0]]);
  });
  await entering;
  assert.equal((await db.query('SELECT 1 FROM identity.session')).rowCount, 0);
});

test('corpo HTTP lento é cortado e cliente que some não vira defeito interno', async (t) => {
  const db = await freshDb(t);
  const logged: unknown[] = [];
  const api = createApi({ db, logError: (_, e) => logged.push(e), verifyLogin: async () => { throw new Error('não devia chegar aqui'); }, live: {} as Deps['live'] });
  assert.deepEqual([api.headersTimeout, api.requestTimeout], [5000, 10_000]);
  api.requestTimeout = 300; api.headersTimeout = 300;  // o mesmo mecanismo, sem esperar dez segundos
  await new Promise<void>((ok) => api.listen(0, '127.0.0.1', ok));
  t.after(() => { api.closeAllConnections(); api.close(); });
  const { port } = api.address() as AddressInfo;
  const open = (text: string) => { const c = dial(port, '127.0.0.1'); c.on('error', () => {}); let got = ''; c.setEncoding('utf8').on('data', (d: string) => { got += d; }); c.write(text); return { c, closed: new Promise<string>((ok) => c.on('close', () => ok(got))) }; };
  const head = 'POST /v1/sessions HTTP/1.1\r\nHost: x\r\nContent-Length: 1000\r\n\r\n{';
  const drip = open(head), headers = open('POST /v1/sessions HTTP/1.1\r\nHost:'), t0 = performance.now();
  const drops = setInterval(() => drip.c.writable && drip.c.write(' '), 50); // mandar algo de vez em quando não prorroga o prazo
  assert.match(await drip.closed, /^HTTP\/1.1 408/);
  clearInterval(drops);
  assert.match(await headers.closed, /^HTTP\/1.1 408/);
  assert.ok(performance.now() - t0 < 3000);
  const gone = open(head);
  await sleep(50);
  gone.c.destroy();
  await sleep(100);
  assert.deepEqual(logged, []);
  assert.ok(!(await render()).includes('wfe_internal_errors_total{where="http"}'));
});

test('sessão inventada: depois do limite, nem chega ao banco', async (t) => {
  const x = await start(t, { strangerLimit: new RateLimiter(3, 0.01) });
  const good = await x.login('coach0');
  for (let i = 0; i < 5; i++) assert.equal((await x.call('GET', '/v1/me', { token: good })).status, 200); // sessão boa não gasta
  const status = [];
  for (let i = 0; i < 5; i++) status.push((await x.call('GET', '/v1/me', { token: `wfe_s_${randomUUID()}` })).status);
  assert.deepEqual(status, [401, 401, 401, 429, 429]);
});

test('limite por endereço: IPv6 conta pelo /64 e o relógio da máquina não interfere', () => {
  assert.equal(addressKey('2001:db8:1:2:aaaa::1'), addressKey('2001:DB8:0001:2:ffff:1:2:3'));
  assert.notEqual(addressKey('2001:db8:1:2::1'), addressKey('2001:db8:1:3::1'));
  assert.equal(addressKey('2001:db8::1'), '2001:db8:0:0::/64');
  assert.equal(addressKey('::1'), '0:0:0:0::/64');
  assert.equal(addressKey('::ffff:10.0.0.1'), '10.0.0.1');
  assert.equal(addressKey('10.0.0.1'), '10.0.0.1');
  assert.deepEqual([addressKey('10.0.0.1:4000'), addressKey('[2001:db8::1]:4000')], ['10.0.0.1', '2001:db8:0:0::/64']); // proxy que anexa a porta
  const l = new RateLimiter(2, 1);
  assert.deepEqual([l.peek('a', 0), l.take('a', 0), l.take('a', 0), l.peek('a', 0), l.take('a', 0), l.take('a', 1000)], [0, 0, 0, 1, 1, 0]);
});
