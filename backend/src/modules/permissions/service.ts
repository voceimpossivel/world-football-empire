import type { Db, Tx } from '../../platform/db.ts';

export async function userCan(tx: Tx, userId: string, clubId: string, permission: string): Promise<boolean> {
  const { rowCount } = await tx.query(
    `SELECT 1 FROM permissions.club_role r JOIN permissions.role_permission p USING (role)
     WHERE r.user_id = $1 AND r.club_id = $2 AND p.permission = $3 LIMIT 1`, [userId, clubId, permission]);
  return rowCount === 1;
}

export async function clubMembers(db: Db | Tx, clubId: string): Promise<string[]> {
  const { rows } = await db.query<{ user_id: string }>('SELECT DISTINCT user_id FROM permissions.club_role WHERE club_id = $1', [clubId]);
  return rows.map((r) => r.user_id);
}

export async function rolesOf(db: Db | Tx, userId: string): Promise<{ clubId: string; role: string }[]> {
  const { rows } = await db.query<{ clubId: string; role: string }>('SELECT club_id "clubId", role FROM permissions.club_role WHERE user_id = $1 ORDER BY club_id, role', [userId]);
  return rows;
}

/** Papel de operação do jogo, sem relação com cargos em clubes. */
export async function isOperator(db: Db | Tx, userId: string): Promise<boolean> {
  return (await db.query('SELECT 1 FROM permissions.operator WHERE user_id = $1', [userId])).rowCount === 1;
}

export async function removeUser(tx: Tx, userId: string): Promise<void> {
  // O gatilho do banco audita cada cargo retirado; isto diz a ele quem pediu e por quê.
  await tx.query(`SELECT set_config('wfe.actor_user_id', $1, true), set_config('wfe.reason', 'account_deleted', true)`, [userId]);
  await tx.query('DELETE FROM permissions.club_role WHERE user_id = $1', [userId]);
  await tx.query('DELETE FROM permissions.operator WHERE user_id = $1', [userId]);
}
