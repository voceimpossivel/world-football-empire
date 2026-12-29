import { inTx, type Db, type Tx } from '../platform/db.ts';
import { audit } from '../platform/audit.ts';
import { AppError } from '../platform/errors.ts';
import { lockUser } from '../modules/identity/contract.ts';
import { clubControl, setControl } from '../modules/clubs/contract.ts';
import { actingAs, cancelInvites, dropRoles, grantRole, lockClubRoles, ownedClubs, removeUser, rolesInUniverse } from '../modules/permissions/contract.ts';
import { forgetLineups } from '../modules/matches/contract.ts';

/** Assume um clube da IA em universo oficial. Repetir devolve o mesmo resultado, sem nova auditoria. */
export function claimClub(db: Db, userId: string, clubId: string): Promise<{ clubId: string; replayed: boolean }> {
  return inTx(db, async (tx) => {
    // Sempre usuário e depois clube: dois pedidos cruzados não se travam.
    await lockUser(tx, userId);
    await lockClubRoles(tx, clubId, 'change');
    const c = await clubControl(tx, clubId);
    if (!c) throw new AppError('club_not_found');
    const roles = await rolesInUniverse(tx, userId, c.universeId);
    if (c.control === 'human' && roles.some((r) => r.clubId === clubId && r.role === 'owner')) return { clubId, replayed: true };
    if (c.universeKind !== 'official') throw new AppError('club_not_claimable');
    if (roles.length) throw new AppError('already_has_club');
    if (c.control !== 'ai') throw new AppError('club_taken');
    await setControl(tx, clubId, 'human');
    await actingAs(tx, userId, 'claimed');
    await grantRole(tx, c.universeId, clubId, userId, 'owner');
    await audit(tx, userId, 'clubs.claim', `club:${clubId}`, { universeId: c.universeId });
    return { clubId, replayed: false };
  });
}

/** O clube volta à IA e ninguém mais decide por ele: saem todos os papéis, os convites e as escalações preferidas. */
async function release(tx: Tx, userId: string, clubId: string, reason: 'released' | 'account_deleted'): Promise<void> {
  const { universeId } = (await clubControl(tx, clubId))!;
  await actingAs(tx, userId, reason);
  const removed = await dropRoles(tx, universeId, clubId);
  await cancelInvites(tx, clubId);
  await forgetLineups(tx, clubId);
  await setControl(tx, clubId, 'ai');
  await audit(tx, userId, 'clubs.release', `club:${clubId}`, { universeId, reason, removed });
}

export function releaseClub(db: Db, userId: string, clubId: string): Promise<void> {
  return inTx(db, async (tx) => {
    await lockClubRoles(tx, clubId, 'change');
    if (!(await clubControl(tx, clubId))) throw new AppError('club_not_found');
    if (!(await ownedClubs(tx, userId)).includes(clubId)) throw new AppError('forbidden');
    await release(tx, userId, clubId, 'released');
  });
}

/** Conta apagada: os clubes dela voltam à IA, em vez de ficarem sem ninguém. */
export async function retireUser(tx: Tx, userId: string): Promise<void> {
  for (const clubId of await ownedClubs(tx, userId)) {
    await lockClubRoles(tx, clubId, 'change');
    if ((await ownedClubs(tx, userId)).includes(clubId)) await release(tx, userId, clubId, 'account_deleted');
  }
  await removeUser(tx, userId);
}
