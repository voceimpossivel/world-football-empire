import type { Db, Tx } from '../../platform/db.ts';
import { publish } from '../../platform/events.ts';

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

/** Papel de operação do jogo, sem relação com cargos em clubes. */
export async function isOperator(db: Db | Tx, userId: string): Promise<boolean> {
  return (await db.query('SELECT 1 FROM permissions.operator WHERE user_id = $1', [userId])).rowCount === 1;
}

/** Papéis e permissões efetivas em cada clube que o usuário administra. */
export async function administered(db: Db | Tx, userId: string): Promise<{ clubId: string; roles: string[]; permissions: string[] }[]> {
  const { rows } = await db.query<{ clubId: string; roles: string[]; permissions: string[] }>(
    `SELECT r.club_id "clubId", array_agg(DISTINCT r.role ORDER BY r.role) roles,
       coalesce(array_agg(DISTINCT p.permission ORDER BY p.permission) FILTER (WHERE p.permission IS NOT NULL), '{}') permissions
     FROM permissions.club_role r LEFT JOIN permissions.role_permission p USING (role) WHERE r.user_id = $1 GROUP BY r.club_id ORDER BY r.club_id`, [userId]);
  return rows;
}

/** A pessoa que as telas mostram como treinador do clube: quem tem o cargo de treinador; sem ela, quem comanda. */
export async function managerOf(db: Db | Tx, clubId: string): Promise<string | null> {
  const { rows } = await db.query<{ user: string }>(`SELECT user_id "user" FROM permissions.club_role WHERE club_id = $1 AND role IN ('coach', 'owner') ORDER BY role <> 'coach' LIMIT 1`, [clubId]);
  return rows[0]?.user ?? null;
}

export async function permissionsOf(db: Db | Tx, userId: string, clubId: string): Promise<string[]> {
  const { rows } = await db.query<{ permission: string }>(
    `SELECT DISTINCT p.permission FROM permissions.club_role r JOIN permissions.role_permission p USING (role)
     WHERE r.user_id = $1 AND r.club_id = $2 ORDER BY p.permission`, [userId, clubId]);
  return rows.map((r) => r.permission);
}

/** O gatilho do banco audita cada cargo mudado; isto diz a ele quem pediu e por quê. */
/** Quem é o dono de cada clube de pessoa do universo. */
export async function ownersIn(db: Db | Tx, universeId: string): Promise<{ userId: string; clubId: string }[]> {
  return (await db.query<{ userId: string; clubId: string }>(`SELECT user_id "userId", club_id "clubId" FROM permissions.club_role WHERE universe_id = $1 AND role = 'owner' ORDER BY club_id`, [universeId])).rows;
}
export async function actingAs(tx: Tx, userId: string, reason: string): Promise<void> {
  await tx.query(`SELECT set_config('wfe.actor_user_id', $1, true), set_config('wfe.reason', $2, true)`, [userId, reason]);
}

/** Anota que a pessoa largou o clube por vontade própria, se nada mais a liga ao universo. */
export async function recordDeparture(tx: Tx, userId: string, universeId: string, clubId: string): Promise<void> {
  await tx.query(`INSERT INTO permissions.departure (user_id, universe_id, club_id, left_on) SELECT $1, id, $3, current_day FROM world.universe
    WHERE id = $2 AND NOT EXISTS (SELECT 1 FROM permissions.club_role WHERE user_id = $1 AND universe_id = $2) ON CONFLICT (user_id, club_id) DO UPDATE SET left_on = excluded.left_on`, [userId, universeId, clubId]);
}
/** Dia do mundo em que a pessoa pode assumir este clube; nulo se já pode. O prazo é o do banco, que confere de novo ao gravar o cargo. */
export async function waitsUntil(tx: Tx, userId: string, clubId: string): Promise<string | null> {
  return (await tx.query<{ d: string }>(`SELECT f::text d FROM permissions.free_on($1, $2) f JOIN clubs.club c ON c.id = $2 JOIN world.universe u ON u.id = c.universe_id WHERE f > u.current_day`, [userId, clubId])).rows[0]?.d ?? null;
}

/** Universo oficial é de todos; os outros, só de quem é membro ou tem cargo neles. */
export async function seesUniverse(db: Db | Tx, userId: string, universeId: string): Promise<boolean> {
  return (await db.query(`SELECT 1 FROM world.universe u WHERE id = $2 AND (kind = 'official' OR EXISTS (SELECT 1 FROM permissions.club_role r WHERE r.user_id = $1 AND r.universe_id = u.id)
    OR EXISTS (SELECT 1 FROM permissions.world_member m JOIN permissions.private_world w USING (universe_id) WHERE m.user_id = $1 AND m.universe_id = u.id AND w.closed_at IS NULL))`, [userId, universeId])).rowCount === 1;
}

export async function removeUser(tx: Tx, userId: string): Promise<void> {
  await actingAs(tx, userId, 'account_deleted');
  await tx.query('DELETE FROM permissions.departure WHERE user_id = $1', [userId]);
  await tx.query('DELETE FROM permissions.club_role WHERE user_id = $1', [userId]);
  await tx.query('DELETE FROM permissions.operator WHERE user_id = $1', [userId]);
  await tx.query(`UPDATE permissions.role_invite SET state = 'cancelled' WHERE state = 'pending' AND (user_id = $1 OR invited_by = $1)`, [userId]);
}

/**
 * change: quem muda de mãos o clube. use: quem decide pelo clube; a decisão termina antes da troca, ou já vê o papel perdido.
 * Trava à parte da linha do clube, que o relógio do mundo pode estar atualizando.
 */
export async function lockClubRoles(tx: Tx, clubId: string, mode: 'use' | 'change'): Promise<void> {
  await tx.query(`SELECT pg_advisory_xact_lock${mode === 'use' ? '_shared' : ''}(hashtextextended($1, 0))`, [`club-roles:${clubId}`]);
}

export async function rolesInUniverse(tx: Tx, userId: string, universeId: string): Promise<{ clubId: string; role: string }[]> {
  const { rows } = await tx.query<{ clubId: string; role: string }>(
    'SELECT club_id "clubId", role FROM permissions.club_role WHERE user_id = $1 AND universe_id = $2 ORDER BY club_id, role', [userId, universeId]);
  return rows;
}

export const ownedClubs = async (tx: Tx, userId: string): Promise<string[]> =>
  (await rolesOf(tx, userId)).filter((r) => r.role === 'owner').map((r) => r.clubId);

const changed = (tx: Tx, universeId: string, clubId: string, userId: string, role: string, granted: boolean) =>
  publish(tx, { type: 'permissions.role_changed', version: 1, source: 'permissions', universeId, data: { clubId, userId, role, granted } });

export async function grantRole(tx: Tx, universeId: string, clubId: string, userId: string, role: string): Promise<void> {
  const r = await tx.query('INSERT INTO permissions.club_role (user_id, club_id, role) VALUES ($1,$2,$3) ON CONFLICT (user_id, club_id, role) DO NOTHING', [userId, clubId, role]);
  if (r.rowCount) await changed(tx, universeId, clubId, userId, role, true);
}

export async function revokeRole(tx: Tx, universeId: string, clubId: string, userId: string, role: string): Promise<void> {
  const r = await tx.query('DELETE FROM permissions.club_role WHERE user_id = $1 AND club_id = $2 AND role = $3', [userId, clubId, role]);
  if (r.rowCount) await changed(tx, universeId, clubId, userId, role, false);
}

/** Tira todos do clube e devolve quem saiu. */
export async function dropRoles(tx: Tx, universeId: string, clubId: string): Promise<{ userId: string; role: string }[]> {
  const { rows } = await tx.query<{ userId: string; role: string }>(
    `WITH d AS (DELETE FROM permissions.club_role WHERE club_id = $1 RETURNING user_id, role) SELECT user_id "userId", role FROM d ORDER BY user_id, role`, [clubId]);
  for (const r of rows) await changed(tx, universeId, clubId, r.userId, r.role, false);
  return rows;
}
