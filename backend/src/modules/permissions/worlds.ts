import { randomInt } from 'node:crypto';
import type { Db, Tx } from '../../platform/db.ts';
import { AppError } from '../../platform/errors.ts';
import { goUntil, stopPace } from '../world/contract.ts';

/** Mundos de pessoas. solo: só quem criou. shared: quem criou e quem entrou com o código. */
export type WorldMode = 'solo' | 'shared';
export interface PrivateWorld { universeId: string; mode: WorldMode; hostUserId: string; maxMembers: number; inviteCode: string | null; inviteExpiresAt: Date | null; /** O código ainda vale. */ inviteOpen: boolean }
export interface WorldMember { userId: string; joinedAt: Date; readyUntil: string | null }

const COLUMNS = `universe_id "universeId", mode, host_user_id "hostUserId", max_members "maxMembers", invite_code "inviteCode", invite_expires_at "inviteExpiresAt", coalesce(invite_expires_at > now(), false) "inviteOpen"`;
/** Sem 0, 1, I, L, O e U: ninguém troca um pelo outro ao ditar. */
const LETTERS = '23456789ABCDEFGHJKMNPQRSTVWXYZ', INVITE_DAYS = 7;
export const cleanCode = (typed: string): string => typed.toUpperCase().replace(/[^0-9A-Z]/g, '');

const one = async (db: Db | Tx, where: string, args: unknown[]): Promise<PrivateWorld | null> =>
  (await db.query<PrivateWorld>(`SELECT ${COLUMNS} FROM permissions.private_world WHERE closed_at IS NULL AND ${where}`, args)).rows[0] ?? null;
export const privateWorld = (db: Db | Tx, universeId: string): Promise<PrivateWorld | null> => one(db, 'universe_id = $1', [universeId]);
/** Quem muda os membros ou as regras do mundo passa por aqui, um de cada vez. */
export const lockWorld = (tx: Tx, universeId: string): Promise<PrivateWorld | null> => one(tx, 'universe_id = $1 FOR UPDATE', [universeId]);
export const worldByCode = (db: Db | Tx, typed: string): Promise<PrivateWorld | null> => one(db, 'invite_code = $1 AND invite_expires_at > now()', [cleanCode(typed)]);

export async function worldsOf(db: Db | Tx, userId: string): Promise<PrivateWorld[]> {
  return (await db.query<PrivateWorld>(`SELECT ${COLUMNS} FROM permissions.private_world WHERE closed_at IS NULL AND universe_id IN (SELECT universe_id FROM permissions.world_member WHERE user_id = $1) ORDER BY universe_id`, [userId])).rows;
}
export async function worldMembers(db: Db | Tx, universeId: string): Promise<WorldMember[]> {
  return (await db.query<WorldMember>('SELECT user_id "userId", joined_at "joinedAt", ready_until::text "readyUntil" FROM permissions.world_member WHERE universe_id = $1 ORDER BY joined_at, user_id', [universeId])).rows;
}
export async function isWorldMember(db: Db | Tx, userId: string, universeId: string): Promise<boolean> {
  return (await db.query('SELECT 1 FROM permissions.world_member m JOIN permissions.private_world w USING (universe_id) WHERE m.user_id = $1 AND m.universe_id = $2 AND w.closed_at IS NULL', [userId, universeId])).rowCount === 1;
}
export async function countWorlds(db: Db | Tx, hostUserId?: string): Promise<number> {
  return (await db.query<{ n: number }>('SELECT count(*)::int n FROM permissions.private_world WHERE closed_at IS NULL AND ($1::bigint IS NULL OR host_user_id = $1)', [hostUserId ?? null])).rows[0]!.n;
}

export async function registerWorld(tx: Tx, w: { universeId: string; mode: WorldMode; hostUserId: string; maxMembers: number }): Promise<void> {
  await tx.query('INSERT INTO permissions.private_world (universe_id, mode, host_user_id, max_members) VALUES ($1,$2,$3,$4)', [w.universeId, w.mode, w.hostUserId, w.mode === 'solo' ? 1 : w.maxMembers]);
  await tx.query('INSERT INTO permissions.world_member (universe_id, user_id) VALUES ($1,$2)', [w.universeId, w.hostUserId]);
}

/** Entrar de novo não tem efeito. Devolve se a pessoa é nova no mundo. */
export async function enterWorld(tx: Tx, w: PrivateWorld, userId: string): Promise<boolean> {
  const members = await worldMembers(tx, w.universeId);
  if (members.some((m) => m.userId === userId)) return false;
  if (members.length >= w.maxMembers) throw new AppError('world_full');
  await tx.query('INSERT INTO permissions.world_member (universe_id, user_id) VALUES ($1,$2)', [w.universeId, userId]);
  return true;
}

/** Tira a pessoa, que já não pode ter cargo no universo. Sai o anfitrião: assume quem entrou antes. Sai o último: o mundo fecha. */
export async function dropMember(tx: Tx, w: PrivateWorld, userId: string): Promise<{ closed: boolean; host: string | null }> {
  await tx.query('DELETE FROM permissions.world_member WHERE universe_id = $1 AND user_id = $2', [w.universeId, userId]);
  const next = (await worldMembers(tx, w.universeId))[0];
  if (!next) { await shutWorld(tx, w.universeId); return { closed: true, host: null }; }
  if (w.hostUserId === userId) await tx.query('UPDATE permissions.private_world SET host_user_id = $2 WHERE universe_id = $1', [w.universeId, next.userId]);
  await moveOn(tx, w.universeId);
  return { closed: false, host: w.hostUserId === userId ? next.userId : null };
}

/** O mundo para e some para todos. A história continua no banco: nada do que aconteceu é apagado. */
async function shutWorld(tx: Tx, universeId: string): Promise<void> {
  await tx.query('UPDATE permissions.private_world SET closed_at = now(), invite_code = NULL, invite_expires_at = NULL WHERE universe_id = $1', [universeId]);
  await stopPace(tx, universeId);
}

export async function setMaxMembers(tx: Tx, w: PrivateWorld, max: number): Promise<void> {
  if (w.mode === 'solo' || max < (await worldMembers(tx, w.universeId)).length) throw new AppError('invalid_request', ['maxMembers']);
  await tx.query('UPDATE permissions.private_world SET max_members = $2 WHERE universe_id = $1', [w.universeId, max]);
}

/** Código novo, ou nenhum. O anterior deixa de valer na hora. */
export async function setInvite(tx: Tx, universeId: string, open: boolean): Promise<void> {
  const code = open ? Array.from({ length: 8 }, () => LETTERS[randomInt(LETTERS.length)]).join('') : null;
  await tx.query(`UPDATE permissions.private_world SET invite_code = $2, invite_expires_at = CASE WHEN $2::text IS NOT NULL THEN now() + make_interval(days => $3) END WHERE universe_id = $1`, [universeId, code, INVITE_DAYS]);
}

export async function setReady(tx: Tx, universeId: string, userId: string, until: string | null): Promise<void> {
  await tx.query('UPDATE permissions.world_member SET ready_until = $3 WHERE universe_id = $1 AND user_id = $2', [universeId, userId, until]);
}

/**
 * Deixa o mundo andar até onde todos os donos de clube já concordaram. Chamado sempre que muda quem precisa concordar: alguém fica pronto, desiste,
 * assume ou larga um clube. Em mundo com hora marcada, não faz nada.
 */
export async function moveOn(tx: Tx, universeId: string): Promise<void> {
  const { rows } = await tx.query<{ until: string | null }>(
    `SELECT CASE WHEN bool_and(coalesce(m.ready_until > u.current_day, false)) THEN min(m.ready_until)::text END until
     FROM permissions.club_role r JOIN permissions.world_member m ON m.universe_id = r.universe_id AND m.user_id = r.user_id JOIN world.universe u ON u.id = r.universe_id
     WHERE r.universe_id = $1 AND r.role = 'owner'`, [universeId]);
  await goUntil(tx, universeId, rows[0]!.until);
}
