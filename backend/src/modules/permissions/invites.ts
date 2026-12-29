import { inTx, type Db, type Tx } from '../../platform/db.ts';
import { actingAs } from './service.ts';

export const ROLES = ['owner', 'coach', 'sporting_director', 'finance_director', 'youth_coordinator'] as const;
export type Role = (typeof ROLES)[number];
/** Convites pendentes por clube: acima do uso real, e o que impede um clube de incomodar todo mundo. */
export const MAX_PENDING = 20;

/** open: pendente e no prazo. */
export interface Invite { id: string; universeId: string; clubId: string; userId: string; role: Role; invitedBy: string; state: string; open: boolean; createdAt: string; expiresAt: string }
const COLUMNS = `id, universe_id "universeId", club_id "clubId", user_id "userId", role, invited_by "invitedBy", state, state = 'pending' AND expires_at > now() "open", created_at c, expires_at e`;
type Row = Omit<Invite, 'createdAt' | 'expiresAt'> & { c: Date; e: Date };
const invites = async (db: Db | Tx, where: string, args: unknown[]): Promise<Invite[]> =>
  (await db.query<Row>(`SELECT ${COLUMNS} FROM permissions.role_invite WHERE ${where} ORDER BY id`, args)).rows.map(({ c, e, ...r }) => ({ ...r, createdAt: c.toISOString(), expiresAt: e.toISOString() }));

export const inviteById = async (tx: Tx, id: string): Promise<Invite | null> => (await invites(tx, 'id = $1', [id]))[0] ?? null;
export const pendingOfClub = (db: Db | Tx, clubId: string): Promise<Invite[]> => invites(db, `club_id = $1 AND state = 'pending' AND expires_at > now()`, [clubId]);
export const pendingOfUser = (db: Db | Tx, userId: string): Promise<Invite[]> => invites(db, `user_id = $1 AND state = 'pending' AND expires_at > now()`, [userId]);
/** Todos os que a pessoa recebeu e ainda estão guardados, para a exportação da conta. */
export const invitesTo = (db: Db | Tx, userId: string): Promise<Invite[]> => invites(db, 'user_id = $1', [userId]);

/** Cargos que a pessoa pode dar e tirar no clube. A regra é a do banco, que confere de novo ao gravar. */
export async function grantable(db: Db | Tx, userId: string, clubId: string): Promise<Role[]> {
  const { rows } = await db.query<{ role: Role }>('SELECT role FROM unnest($3::text[]) WITH ORDINALITY x(role, n) WHERE permissions.can_grant($1, $2, role) ORDER BY n', [userId, clubId, ROLES]);
  return rows.map((r) => r.role);
}
export const canGrant = async (db: Db | Tx, userId: string, clubId: string, role: Role): Promise<boolean> => (await grantable(db, userId, clubId)).includes(role);

export async function clubStaff(db: Db | Tx, clubId: string): Promise<{ userId: string; roles: { role: string; since: string }[] }[]> {
  const { rows } = await db.query<{ u: string; role: string; at: Date }>('SELECT user_id u, role, granted_at at FROM permissions.club_role WHERE club_id = $1 ORDER BY user_id, role', [clubId]);
  const out = new Map<string, { role: string; since: string }[]>();
  for (const r of rows) out.set(r.u, [...(out.get(r.u) ?? []), { role: r.role, since: r.at.toISOString() }]);
  return [...out].map(([userId, roles]) => ({ userId, roles }));
}

/** Quem chama segura o clube e já conferiu cargo, limite e repetição entre os abertos. */
export async function invite(tx: Tx, i: { clubId: string; userId: string; role: Role; invitedBy: string }): Promise<Invite> {
  // Vencido ainda ocupa a vaga de pendente. Quem encerra é o prazo, não a pessoa.
  await actingAs(tx, '', 'expired');
  await tx.query(`UPDATE permissions.role_invite SET state = 'expired' WHERE club_id = $1 AND state = 'pending' AND expires_at <= now()`, [i.clubId]);
  await actingAs(tx, i.invitedBy, 'invited');
  const { rows } = await tx.query<{ id: string }>('INSERT INTO permissions.role_invite (club_id, user_id, role, invited_by) VALUES ($1,$2,$3,$4) RETURNING id', [i.clubId, i.userId, i.role, i.invitedBy]);
  return (await inviteById(tx, rows[0]!.id))!;
}

/** Encerra um convite pendente. Sem efeito se já foi decidido. */
export async function settleInvite(tx: Tx, id: string, state: 'accepted' | 'declined' | 'cancelled'): Promise<void> {
  await tx.query(`UPDATE permissions.role_invite SET state = $2 WHERE id = $1 AND state = 'pending'`, [id, state]);
}

export async function cancelInvites(tx: Tx, clubId: string): Promise<void> {
  await tx.query(`UPDATE permissions.role_invite SET state = 'cancelled' WHERE club_id = $1 AND state = 'pending'`, [clubId]);
}

/** Vence os que passaram do prazo e apaga os encerrados há 30 dias; o rastro fica na auditoria. */
export function purgeInvites(db: Db): Promise<number> {
  return inTx(db, async (tx) => {
    await actingAs(tx, '', 'expired');
    await tx.query(`UPDATE permissions.role_invite SET state = 'expired' WHERE state = 'pending' AND expires_at <= now()`);
    return (await tx.query(`DELETE FROM permissions.role_invite WHERE decided_at < now() - interval '30 days'`)).rowCount ?? 0;
  });
}
