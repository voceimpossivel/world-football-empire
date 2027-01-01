import test from 'node:test';
import assert from 'node:assert/strict';
import { createPublicKey, verify } from 'node:crypto';
import { pushEndpoint, type Post } from '../src/modules/notifications/contract.ts';
import { notifyAway } from '../src/app/notify.ts';
import { start } from './api-support.ts';

test('aviso fora do jogo só vai para os serviços de navegador', () => {
  for (const ok of ['https://fcm.googleapis.com/fcm/send/a', 'https://updates.push.services.mozilla.com/wpush/v2/a', 'https://web.push.apple.com/a']) assert.ok(pushEndpoint(ok));
  for (const no of ['http://fcm.googleapis.com/a', 'https://127.0.0.1/a', 'https://fcm.googleapis.com.example.com/a', 'https://fcm.googleapis.com:8443/a', 'nada'])
    assert.throws(() => pushEndpoint(no), no);
});

test('quem está fora recebe um aviso assinado, uma vez, quando um amigo espera por ele', async (t) => {
  const x = await start(t);
  const token = await x.login('coach0');
  const sent: { url: string; headers: Record<string, string> }[] = [];
  let status = 201;
  const send: Post = async (url, headers) => { sent.push({ url: url.href, headers }); return status; };
  const { publicKey } = (await x.call('GET', '/v1/me/push', { token })).body as { publicKey: string };
  const endpoint = 'https://fcm.googleapis.com/fcm/send/aparelho';
  assert.equal((await x.call('PUT', '/v1/me/push', { token, body: { endpoint, origin: 'https://jogo.example', on: true } })).status, 204);
  assert.equal(await notifyAway(x.db, send), 0, 'nada pendente');

  // Um mundo com um amigo que já pediu para andar, e a pessoa não.
  const me = x.s.users[0]!, friend = x.s.users[1]!, club = x.s.clubs[0]!;
  const u = (await x.db.query<{ u: string }>('SELECT universe_id u FROM clubs.club WHERE id = $1', [club])).rows[0]!.u;
  await x.db.query(`INSERT INTO permissions.private_world (universe_id, mode, host_user_id, max_members) VALUES ($1,'shared',$2,3)`, [u, me]);
  await x.db.query('INSERT INTO permissions.world_member (universe_id, user_id) VALUES ($1,$2), ($1,$3)', [u, me, friend]);
  await x.db.query('DELETE FROM permissions.club_role WHERE user_id = $1', [me]);
  await x.db.query(`INSERT INTO permissions.club_role (user_id, club_id, role) VALUES ($1,$2,'owner')`, [me, club]);
  await x.db.query('UPDATE permissions.world_member SET ready_until = (SELECT current_day + 1 FROM world.universe WHERE id = $2) WHERE user_id = $1', [friend, u]);
  await x.db.query('DELETE FROM multiplayer.presence');
  assert.equal(await notifyAway(x.db, send), 1);
  assert.equal(await notifyAway(x.db, send), 0, 'a mesma espera não toca duas vezes');

  const { authorization } = sent[0]!.headers, [, jwt, k] = /^vapid t=([^,]+), k=(.+)$/.exec(authorization!)!;
  assert.equal(k, publicKey);
  const [head, claims, signature] = jwt!.split('.') as [string, string, string];
  const raw = Buffer.from(publicKey, 'base64url');
  const key = createPublicKey({ key: { kty: 'EC', crv: 'P-256', x: raw.subarray(1, 33).toString('base64url'), y: raw.subarray(33).toString('base64url') }, format: 'jwk' });
  assert.ok(verify('sha256', Buffer.from(`${head}.${claims}`), { key, dsaEncoding: 'ieee-p1363' }, Buffer.from(signature, 'base64url')));
  assert.equal((JSON.parse(Buffer.from(claims, 'base64url').toString()) as { aud: string }).aud, 'https://fcm.googleapis.com');

  // Inscrição desfeita no navegador: o servidor esquece o aparelho.
  status = 410;
  await x.db.query('DELETE FROM notifications.sent');
  await notifyAway(x.db, send);
  assert.equal((await x.db.query('SELECT 1 FROM notifications.push')).rowCount, 0);
});
test('quem volta e encontra dias andados sem ela recebe um aviso, uma vez por dia', async (t) => {
  const x = await start(t);
  const token = await x.login('coach0');
  const send: Post = async () => 201;
  const endpoint = 'https://fcm.googleapis.com/fcm/send/volta';
  assert.equal((await x.call('PUT', '/v1/me/push', { token, body: { endpoint, origin: 'https://jogo.example', on: true } })).status, 204);
  const me = x.s.users[0]!, friend = x.s.users[1]!, club = x.s.clubs[0]!;
  const u = (await x.db.query<{ u: string }>('SELECT universe_id u FROM clubs.club WHERE id = $1', [club])).rows[0]!.u;
  await x.db.query(`INSERT INTO permissions.private_world (universe_id, mode, host_user_id, max_members) VALUES ($1,'shared',$2,3)`, [u, me]);
  await x.db.query('INSERT INTO permissions.world_member (universe_id, user_id) VALUES ($1,$2), ($1,$3)', [u, me, friend]);
  await x.db.query('DELETE FROM permissions.club_role WHERE user_id = $1', [me]);
  await x.db.query(`INSERT INTO permissions.club_role (user_id, club_id, role) VALUES ($1,$2,'owner')`, [me, club]);
  // Ela estava fora desde dois dias atrás, e acabou de voltar.
  await x.db.query('UPDATE permissions.world_member SET missed_from = (SELECT current_day - 2 FROM world.universe WHERE id = $2), answered_at = now() WHERE user_id = $1', [me, u]);
  await x.db.query('DELETE FROM multiplayer.presence');
  await notifyAway(x.db, send);
  const keys = (await x.db.query<{ key: string }>(`SELECT key FROM notifications.sent WHERE user_id = $1 AND key LIKE 'missed:%'`, [me])).rows;
  assert.equal(keys.length, 1, 'um aviso de volta');
  await notifyAway(x.db, send);
  assert.equal((await x.db.query(`SELECT 1 FROM notifications.sent WHERE user_id = $1 AND key LIKE 'missed:%'`, [me])).rowCount, 1, 'não repete no mesmo dia');
});
