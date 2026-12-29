import { createHash, randomBytes } from 'node:crypto';
import { inTx, type Db, type Tx } from '../../platform/db.ts';
import { audit } from '../../platform/audit.ts';
import { AppError } from '../../platform/errors.ts';
import { publish } from '../../platform/events.ts';
import type { LoginVerifier } from './oidc.ts';

const IDLE = '30 days';
const ABSOLUTE = '180 days';
const PREFIX = 'wfe_s_';
const sha = (s: string): Buffer => createHash('sha256').update(s).digest();

/**
 * Uso único pelo conteúdo assinado, sem a assinatura: a mesma assinatura tem várias grafias em base64url, e a
 * de curva elíptica tem um par igualmente válido. Pelo texto inteiro, um token capturado valeria de novo.
 */
const once = (token: string): string => { const p = token.split('.'); return p.length === 3 ? `${p[0]}.${p[1]}` : token; };

export interface Session { userId: string; sessionId: string }

export async function login(db: Db, verify: LoginVerifier, loginToken: string, device: string): Promise<{ token: string; userId: string; created: boolean }> {
  const who = await verify(loginToken); // rede fora da transação
  const token = PREFIX + randomBytes(32).toString('base64url');
  return inTx(db, async (tx) => {
    if (!(await tx.query('INSERT INTO identity.used_login_token (hash) VALUES ($1) ON CONFLICT DO NOTHING', [sha(once(loginToken))])).rowCount) throw new AppError('login_token_used');
    // Dois aparelhos no primeiro acesso não podem criar duas contas.
    await tx.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 1))', [`${who.issuer}\n${who.subject}`]);
    const found = await tx.query<{ user_id: string }>('SELECT user_id FROM identity.external_identity WHERE issuer = $1 AND subject = $2', [who.issuer, who.subject]);
    let userId = found.rows[0]?.user_id;
    const created = !userId;
    // Trava a conta: apagá-la ao mesmo tempo não pode deixar uma sessão viva para trás.
    if (userId && !(await tx.query('SELECT 1 FROM identity.app_user WHERE id = $1 AND deleted_at IS NULL FOR SHARE', [userId])).rowCount) throw new AppError('conflict');
    if (!userId) {
      const u = await tx.query<{ id: string }>('INSERT INTO identity.app_user (handle) VALUES ($1) RETURNING id', [`treinador-${randomBytes(5).toString('hex')}`]);
      userId = u.rows[0]!.id;
      await tx.query('INSERT INTO identity.external_identity (issuer, subject, user_id) VALUES ($1,$2,$3)', [who.issuer, who.subject, userId]);
      await publish(tx, { type: 'identity.user_created', version: 1, source: 'identity', data: { userId } });
    }
    const s = await tx.query<{ id: string }>(
      `INSERT INTO identity.session (user_id, token_hash, login_token_hash, device, expires_at)
       VALUES ($1,$2,$3,$4, now() + $5::interval) ON CONFLICT (login_token_hash) DO NOTHING RETURNING id`,
      [userId, sha(token), sha(once(loginToken)), device, ABSOLUTE]);
    if (!s.rows[0]) throw new AppError('login_token_used');
    await audit(tx, userId, 'identity.login', `session:${s.rows[0].id}`);
    return { token, userId, created };
  });
}

/** Sessões que já não valem há 30 dias e tokens de login usados há mais de 7, muito além da validade deles. */
export async function purgeSessions(db: Db): Promise<number> {
  await db.query(`DELETE FROM identity.used_login_token WHERE used_at < now() - interval '7 days'`);
  return (await db.query(`DELETE FROM identity.session WHERE least(expires_at, revoked_at, last_seen_at + $1::interval) < now() - interval '30 days'`, [IDLE])).rowCount ?? 0;
}

export async function authenticate(db: Db, token: string): Promise<Session | null> {
  if (!token.startsWith(PREFIX) || token.length > 100) return null;
  const { rows } = await db.query<{ id: string; user_id: string; stale: boolean }>(
    `SELECT id, user_id, last_seen_at < now() - interval '5 minutes' stale FROM identity.session
     WHERE token_hash = $1 AND revoked_at IS NULL AND expires_at > now() AND last_seen_at > now() - $2::interval`, [sha(token), IDLE]);
  const s = rows[0];
  if (!s) return null;
  if (s.stale) await db.query('UPDATE identity.session SET last_seen_at = now() WHERE id = $1', [s.id]);
  return { userId: s.user_id, sessionId: s.id };
}

/** Só encerra sessão do próprio usuário; a de outro responde como inexistente. */
export function logout(db: Db, userId: string, sessionId: string): Promise<void> {
  return inTx(db, async (tx) => {
    const r = await tx.query('UPDATE identity.session SET revoked_at = now() WHERE id = $1 AND user_id = $2 AND revoked_at IS NULL', [sessionId, userId]);
    if (r.rowCount !== 1) throw new AppError('session_not_found');
    await audit(tx, userId, 'identity.logout', `session:${sessionId}`);
  });
}

export async function listSessions(db: Db | Tx, userId: string): Promise<{ id: string; device: string; createdAt: string; lastSeenAt: string }[]> {
  const { rows } = await db.query<{ id: string; device: string; c: Date; l: Date }>(
    `SELECT id, device, created_at c, last_seen_at l FROM identity.session
     WHERE user_id = $1 AND revoked_at IS NULL AND expires_at > now() AND last_seen_at > now() - $2::interval ORDER BY last_seen_at DESC`, [userId, IDLE]);
  return rows.map((r) => ({ id: r.id, device: r.device, createdAt: r.c.toISOString(), lastSeenAt: r.l.toISOString() }));
}

export interface Profile { id: string; handle: string; locale: string; createdAt: string }
export async function getProfile(db: Db | Tx, userId: string): Promise<Profile> {
  const { rows } = await db.query<{ id: string; handle: string; locale: string; c: Date }>('SELECT id, handle, locale, created_at c FROM identity.app_user WHERE id = $1 AND deleted_at IS NULL', [userId]);
  const r = rows[0];
  if (!r) throw new AppError('unauthenticated');
  return { id: r.id, handle: r.handle, locale: r.locale, createdAt: r.c.toISOString() };
}

/** activeOnly: conta apagada não aparece. */
export async function handlesOf(db: Db | Tx, userIds: string[], activeOnly = false): Promise<Map<string, string>> {
  const { rows } = await db.query<{ id: string; handle: string }>('SELECT id, handle FROM identity.app_user WHERE id = ANY($1) AND (deleted_at IS NULL OR NOT $2)', [userIds, activeOnly]);
  return new Map(rows.map((r) => [r.id, r.handle]));
}

/**
 * Contas cujo apelido começa por prefix, sem diferenciar maiúsculas; o apelido exato vem primeiro. Quem chama decide quem pode buscar.
 * Apelido automático só aparece por inteiro: senão o prefixo dele listaria todos os que nunca escolheram um.
 */
export async function findHandles(db: Db | Tx, prefix: string, limit: number): Promise<{ userId: string; handle: string }[]> {
  const { rows } = await db.query<{ userId: string; handle: string }>(
    `SELECT id "userId", handle FROM identity.app_user WHERE lower(handle) ^@ lower($1) AND deleted_at IS NULL AND (handle !~* '^treinador-' OR lower(handle) = lower($1))
     ORDER BY lower(handle) <> lower($1), length(handle), lower(handle) LIMIT $2`, [prefix, limit]);
  return rows;
}

export async function updateProfile(db: Db, userId: string, p: { handle?: string | undefined; locale?: string | undefined }): Promise<Profile> {
  try {
    await db.query('UPDATE identity.app_user SET handle = coalesce($2, handle), locale = coalesce($3, locale) WHERE id = $1 AND deleted_at IS NULL', [userId, p.handle ?? null, p.locale ?? null]);
  } catch (e) {
    if ((e as { constraint?: string }).constraint === 'app_user_handle') throw new AppError('handle_taken');
    throw e;
  }
  return getProfile(db, userId);
}

/** Apaga vínculo, sessões e apelido. O número permanece porque o histórico do mundo aponta para ele. */
export function deleteAccount(db: Db, userId: string): Promise<void> {
  return inTx(db, async (tx) => {
    const r = await tx.query(`UPDATE identity.app_user SET deleted_at = now(), handle = 'apagado-' || id, locale = 'pt-BR' WHERE id = $1 AND deleted_at IS NULL`, [userId]);
    if (r.rowCount !== 1) throw new AppError('unauthenticated');
    await tx.query('DELETE FROM identity.session WHERE user_id = $1', [userId]);
    await tx.query('DELETE FROM identity.external_identity WHERE user_id = $1', [userId]);
    await publish(tx, { type: 'identity.user_deleted', version: 1, source: 'identity', data: { userId }, dedupeKey: `user-deleted:${userId}` });
    await audit(tx, userId, 'identity.delete_account', `user:${userId}`);
  });
}

export async function exportAccount(db: Db, userId: string) {
  const links = await db.query<{ issuer: string; subject: string }>('SELECT issuer, subject FROM identity.external_identity WHERE user_id = $1', [userId]);
  const log = await db.query<{ action: string; target: string; at: Date }>('SELECT action, target, at FROM platform.audit WHERE actor_user_id = $1 ORDER BY id', [userId]);
  return {
    profile: await getProfile(db, userId), sessions: await listSessions(db, userId), identities: links.rows,
    activity: log.rows.map((a) => ({ action: a.action, target: a.target, at: a.at.toISOString() })),
  };
}

/** Trava a conta com este número e este apelido, para que não seja apagada até o fim. false: não há conta ativa com os dois. */
export async function lockPerson(tx: Tx, userId: string, handle: string): Promise<boolean> {
  return (await tx.query('SELECT 1 FROM identity.app_user WHERE id = $1 AND lower(handle) = lower($2) AND deleted_at IS NULL FOR NO KEY UPDATE', [userId, handle])).rowCount === 1;
}

/** Um usuário por vez assume clubes, e apagar a conta espera. Conta apagada não passa daqui. */
export async function lockUser(tx: Tx, userId: string): Promise<void> {
  const { rowCount } = await tx.query('SELECT 1 FROM identity.app_user WHERE id = $1 AND deleted_at IS NULL FOR NO KEY UPDATE', [userId]);
  if (!rowCount) throw new AppError('unauthenticated');
}
