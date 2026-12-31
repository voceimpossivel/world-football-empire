// Web Push sem conteúdo: o serviço do navegador (Google, Mozilla, Apple, Microsoft) só recebe "acorde", nada sobre o jogo ou a pessoa.
import { createPrivateKey, generateKeyPairSync, sign, type JsonWebKey } from 'node:crypto';
import type { Db, Tx } from '../../platform/db.ts';
import { AppError } from '../../platform/errors.ts';

/** O servidor faz POST no endereço que o navegador informa: só os serviços de aviso conhecidos, para ninguém apontá-lo para outro lugar. */
const HOSTS = ['fcm.googleapis.com', '.push.services.mozilla.com', '.push.apple.com', '.notify.windows.com'];
/** Aparelhos por pessoa; o mais antigo sai. */
const DEVICES = 5;

export function pushEndpoint(value: string): URL {
  let url: URL;
  try { url = new URL(value); } catch { throw new AppError('invalid_request'); }
  if (url.protocol !== 'https:' || url.port || url.username || !HOSTS.some((h) => (h.startsWith('.') ? url.hostname.endsWith(h) : url.hostname === h))) throw new AppError('invalid_request');
  return url;
}

async function privateJwk(db: Db | Tx): Promise<JsonWebKey> {
  const read = async () => (await db.query<{ private_jwk: JsonWebKey }>('SELECT private_jwk FROM notifications.sender')).rows[0]?.private_jwk;
  const stored = await read();
  if (stored) return stored;
  const made = generateKeyPairSync('ec', { namedCurve: 'P-256' }).privateKey.export({ format: 'jwk' });
  await db.query('INSERT INTO notifications.sender (private_jwk) VALUES ($1) ON CONFLICT DO NOTHING', [made]);
  return (await read())!;
}
const b64 = (v: Buffer | string): string => Buffer.from(v).toString('base64url');
const publicOf = (k: JsonWebKey): string => b64(Buffer.concat([Buffer.from([4]), Buffer.from(k.x!, 'base64url'), Buffer.from(k.y!, 'base64url')]));
export const pushKey = async (db: Db): Promise<string> => publicOf(await privateJwk(db));

export async function subscribe(db: Db, userId: string, endpoint: string, origin: string): Promise<void> {
  pushEndpoint(endpoint);
  await db.query(`INSERT INTO notifications.push (endpoint, user_id, origin) VALUES ($1,$2,$3) ON CONFLICT (endpoint) DO UPDATE SET user_id = excluded.user_id, origin = excluded.origin, added_at = now()`, [endpoint, userId, origin]);
  await db.query(`DELETE FROM notifications.push WHERE user_id = $1 AND endpoint NOT IN (SELECT endpoint FROM notifications.push WHERE user_id = $1 ORDER BY added_at DESC LIMIT ${DEVICES})`, [userId]);
}
export async function unsubscribe(db: Db, userId: string, endpoint: string): Promise<void> {
  await db.query('DELETE FROM notifications.push WHERE endpoint = $1 AND user_id = $2', [endpoint, userId]);
}
export async function forgetPush(tx: Tx, userId: string): Promise<void> {
  await tx.query('DELETE FROM notifications.push WHERE user_id = $1', [userId]);
  await tx.query('DELETE FROM notifications.sent WHERE user_id = $1', [userId]);
}
export const subscribedUsers = async (db: Db): Promise<string[]> => (await db.query<{ u: string }>('SELECT DISTINCT user_id u FROM notifications.push')).rows.map((r) => r.u);

export type Post = (url: URL, headers: Record<string, string>) => Promise<number>;
const post: Post = async (url, headers) => (await fetch(url, { method: 'POST', headers, redirect: 'error', signal: AbortSignal.timeout(10_000) })).status;

/** Avisa a pessoa uma vez do que ainda não foi avisado. Devolve se mandou. Falha de rede não repete: o jogo mostra a pendência quando ela abrir. */
export async function tell(db: Db, userId: string, keys: string[], send: Post = post): Promise<boolean> {
  const fresh = await db.query('INSERT INTO notifications.sent (user_id, key) SELECT $1, unnest($2::text[]) ON CONFLICT DO NOTHING', [userId, keys]);
  if (!fresh.rowCount) return false;
  const jwk = await privateJwk(db), key = createPrivateKey({ key: jwk, format: 'jwk' });
  for (const s of (await db.query<{ endpoint: string; origin: string }>('SELECT endpoint, origin FROM notifications.push WHERE user_id = $1', [userId])).rows) {
    const url = pushEndpoint(s.endpoint);
    const body = `${b64(JSON.stringify({ typ: 'JWT', alg: 'ES256' }))}.${b64(JSON.stringify({ aud: url.origin, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: s.origin }))}`;
    const jwt = `${body}.${b64(sign('sha256', Buffer.from(body), { key, dsaEncoding: 'ieee-p1363' }))}`;
    const status = await send(url, { authorization: `vapid t=${jwt}, k=${publicOf(jwk)}`, ttl: '86400', urgency: 'normal' }).catch(() => 0);
    // O navegador desfez a inscrição.
    if (status === 404 || status === 410) await db.query('DELETE FROM notifications.push WHERE endpoint = $1', [s.endpoint]);
  }
  return true;
}
