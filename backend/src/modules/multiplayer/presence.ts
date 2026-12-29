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

/** Só quem administra o clube vê a presença dos colegas. */
export async function clubPresence(db: Db, viewerId: string, clubId: string): Promise<{ userId: string; handle: string; status: string }[]> {
  const members = await clubMembers(db, clubId);
  if (!members.includes(viewerId)) throw new AppError('forbidden');
  const { rows } = await db.query<{ user_id: string; status: string }>(
    `SELECT user_id, status FROM multiplayer.presence WHERE user_id = ANY($1) AND seen_at > now() - $2::interval`, [members, TTL]);
  const on = new Map(rows.map((r) => [r.user_id, r.status]));
  const handles = await handlesOf(db, members);
  return members.map((m) => ({ userId: m, handle: handles.get(m)!, status: on.get(m) ?? 'offline' }));
}

export async function forgetPresence(tx: Tx, userId: string): Promise<void> {
  await tx.query('DELETE FROM multiplayer.presence WHERE user_id = $1', [userId]);
}
