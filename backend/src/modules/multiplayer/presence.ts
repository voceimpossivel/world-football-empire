import type { Db, Tx } from '../../platform/db.ts';
import { AppError } from '../../platform/errors.ts';
import { handlesOf } from '../identity/contract.ts';
import { clubMembers } from '../permissions/contract.ts';

const TTL = '60 seconds';

/** O cliente repete a cada 20 s. Sem repetição, o usuário passa a offline em um minuto. */
export async function beat(db: Db, userId: string, status: string): Promise<void> {
  await db.query(`INSERT INTO multiplayer.presence (user_id, status) VALUES ($1,$2)
    ON CONFLICT (user_id) DO UPDATE SET status = excluded.status, seen_at = now()`, [userId, status]);
}

/** Quem não está no mapa está fora do ar. */
export async function statusOf(db: Db | Tx, userIds: readonly string[]): Promise<Map<string, string>> {
  const { rows } = await db.query<{ user_id: string; status: string }>(
    `SELECT user_id, status FROM multiplayer.presence WHERE user_id = ANY($1) AND seen_at > now() - $2::interval`, [userIds, TTL]);
  return new Map(rows.map((r) => [r.user_id, r.status]));
}

/** Quando cada um deu o último sinal; quem nunca deu não está no mapa. */
export async function lastSeen(db: Db | Tx, userIds: readonly string[]): Promise<Map<string, Date>> {
  return new Map((await db.query<{ user_id: string; seen_at: Date }>('SELECT user_id, seen_at FROM multiplayer.presence WHERE user_id = ANY($1)', [userIds])).rows.map((r) => [r.user_id, r.seen_at]));
}

/** Quais deram sinal dentro do intervalo. */
export async function seenWithin(db: Db, userIds: readonly string[], interval: string): Promise<Set<string>> {
  return new Set((await db.query<{ user_id: string }>('SELECT user_id FROM multiplayer.presence WHERE user_id = ANY($1) AND seen_at > now() - $2::interval', [userIds, interval])).rows.map((r) => r.user_id));
}

/** Só quem administra o clube vê a presença dos colegas. */
export async function clubPresence(db: Db, viewerId: string, clubId: string): Promise<{ userId: string; handle: string; status: string }[]> {
  const members = await clubMembers(db, clubId);
  if (!members.includes(viewerId)) throw new AppError('forbidden');
  const on = await statusOf(db, members), handles = await handlesOf(db, members);
  return members.map((m) => ({ userId: m, handle: handles.get(m)!, status: on.get(m) ?? 'offline' }));
}

export async function forgetPresence(tx: Tx, userId: string): Promise<void> {
  await tx.query('DELETE FROM multiplayer.presence WHERE user_id = $1', [userId]);
}
