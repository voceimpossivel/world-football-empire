import type { Tx } from '../../platform/db.ts';

export async function userCan(tx: Tx, userId: string, clubId: string, permission: string): Promise<boolean> {
  const { rowCount } = await tx.query(
    `SELECT 1 FROM permissions.club_role r JOIN permissions.role_permission p USING (role)
     WHERE r.user_id = $1 AND r.club_id = $2 AND p.permission = $3 LIMIT 1`, [userId, clubId, permission]);
  return rowCount === 1;
}
