import type { Db, Tx } from '../../platform/db.ts';

export async function userCan(tx: Tx, userId: string, clubId: string, permission: string): Promise<boolean> {
  const { rowCount } = await tx.query(
    `SELECT 1 FROM permissions.club_role r JOIN permissions.role_permission p USING (role)
     WHERE r.user_id = $1 AND r.club_id = $2 AND p.permission = $3 LIMIT 1`, [userId, clubId, permission]);
  return rowCount === 1;
}

export async function clubMembers(db: Db | Tx, clubId: string): Promise<string[]> {
  const { rows } = await db.query<{ user_id: string }>('SELECT DISTINCT user_id FROM permissions.club_role WHERE club_id = $1 ORDER BY user_id', [clubId]);
  return rows.map((r) => r.user_id);
}

export async function rolesOf(db: Db | Tx, userId: string): Promise<{ clubId: string; role: string }[]> {
  const { rows } = await db.query<{ clubId: string; role: string }>('SELECT club_id "clubId", role FROM permissions.club_role WHERE user_id = $1 ORDER BY club_id, role', [userId]);
  return rows;
}

/** Papéis e permissões efetivas em cada clube que o usuário administra. */
export async function administered(db: Db | Tx, userId: string): Promise<{ clubId: string; roles: string[]; permissions: string[] }[]> {
  const { rows } = await db.query<{ clubId: string; roles: string[]; permissions: string[] }>(
    `SELECT r.club_id "clubId", array_agg(DISTINCT r.role ORDER BY r.role) roles,
       coalesce(array_agg(DISTINCT p.permission ORDER BY p.permission) FILTER (WHERE p.permission IS NOT NULL), '{}') permissions
     FROM permissions.club_role r LEFT JOIN permissions.role_permission p USING (role) WHERE r.user_id = $1 GROUP BY r.club_id ORDER BY r.club_id`, [userId]);
  return rows;
}

export async function permissionsOf(db: Db | Tx, userId: string, clubId: string): Promise<string[]> {
  const { rows } = await db.query<{ permission: string }>(
    `SELECT DISTINCT p.permission FROM permissions.club_role r JOIN permissions.role_permission p USING (role)
     WHERE r.user_id = $1 AND r.club_id = $2 ORDER BY p.permission`, [userId, clubId]);
  return rows.map((r) => r.permission);
}

export async function removeUser(tx: Tx, userId: string): Promise<void> {
  await tx.query('DELETE FROM permissions.club_role WHERE user_id = $1', [userId]);
}
