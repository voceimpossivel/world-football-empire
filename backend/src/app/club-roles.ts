import { inTx, type Db, type Tx } from '../platform/db.ts';
import { audit } from '../platform/audit.ts';
import { AppError } from '../platform/errors.ts';
import { findHandles, handlesOf, lockPerson, lockUser } from '../modules/identity/contract.ts';
import { clubControl, clubHeads } from '../modules/clubs/contract.ts';
import {
  actingAs, cancelInvites, canGrant, clubStaff, enterWorld, grantable, grantRole, invite, inviteById, lockClubRoles, lockWorld, MAX_PENDING, moveOn, pendingOfClub, pendingOfUser, recordDeparture, revokeRole, setReady,
  rolesInUniverse, settleInvite, type Invite, type Role,
} from '../modules/permissions/contract.ts';
import { mayJoin } from './claims.ts';
import { mustSee, snapshot } from './reads.ts';

/**
 * Cargos do clube. Ninguém é posto num clube sem querer: um cargo o tira da disputa por outro clube do universo e o faz responder
 * por este. Por isso dar é convidar, e o convite de proprietário é a transferência. Travas sempre na ordem conta, depois clube.
 */
const FOUND = 5;

async function universeOf(tx: Tx, clubId: string): Promise<string> {
  const c = await clubControl(tx, clubId);
  if (!c) throw new AppError('club_not_found');
  return c.universeId;
}
/** Os cargos que a pessoa pode dar neste clube; nenhum é o mesmo que não gerir cargos. */
async function manages(tx: Tx, userId: string, clubId: string, role?: Role): Promise<void> {
  await mustSee(tx, userId, await universeOf(tx, clubId), 'club_not_found');
  const can = await grantable(tx, userId, clubId);
  if (role ? !can.includes(role) : !can.length) throw new AppError('forbidden');
}

const inviteView = (i: Invite, handles: Map<string, string>) =>
  ({ id: i.id, userId: i.userId, handle: handles.get(i.userId)!, role: i.role, invitedBy: handles.get(i.invitedBy) ?? null, createdAt: i.createdAt, expiresAt: i.expiresAt });

/** Quem trabalha no clube vê os colegas; os convites, só quem gere cargos. Conta apagada some já, antes de o consumidor tirar os cargos dela. */
export const members = (db: Db, userId: string, clubId: string) => snapshot(db, async (tx) => {
  await mustSee(tx, userId, await universeOf(tx, clubId), 'club_not_found');
  const staff = await clubStaff(tx, clubId);
  if (!staff.some((m) => m.userId === userId)) throw new AppError('forbidden');
  const can = await grantable(tx, userId, clubId), pending = can.length ? await pendingOfClub(tx, clubId) : null;
  const handles = await handlesOf(tx, [...staff.map((m) => m.userId), ...(pending ?? []).flatMap((i) => [i.userId, i.invitedBy])], true);
  return {
    members: staff.filter((m) => handles.has(m.userId)).map((m) => ({ userId: m.userId, handle: handles.get(m.userId)!, roles: m.roles })), grantable: can,
    invites: pending && pending.filter((i) => handles.has(i.userId)).map((i) => inviteView(i, handles)),
  };
});

export const searchPeople = (db: Db, userId: string, clubId: string, prefix: string) => snapshot(db, async (tx) => {
  await manages(tx, userId, clubId);
  return { people: await findHandles(tx, prefix, FOUND) };
});

/** Repetir com o convite ainda aberto devolve o mesmo, sem estender o prazo. */
export function inviteMember(db: Db, userId: string, clubId: string, p: { userId: string; handle: string; role: Role }) {
  return inTx(db, async (tx) => {
    // Antes de qualquer trava: quem não gere o clube não faz a conta de ninguém esperar.
    await manages(tx, userId, clubId, p.role);
    if (p.userId === userId) throw new AppError('invalid_request', ['userId']);
    const found = await lockPerson(tx, p.userId, p.handle);
    await lockClubRoles(tx, clubId, 'change');
    await manages(tx, userId, clubId, p.role);
    // Número e apelido precisam ser da mesma conta: só o número, que é sequencial, revelaria o apelido de todos.
    if (!found) throw new AppError('user_not_found');
    const staff = (await clubStaff(tx, clubId)).find((m) => m.userId === p.userId);
    if (staff?.roles.some((r) => r.role === p.role)) throw new AppError('role_already_held');
    const pending = await pendingOfClub(tx, clubId), same = pending.find((i) => i.userId === p.userId && i.role === p.role);
    if (!same && p.role === 'owner' && pending.some((i) => i.role === 'owner')) throw new AppError('transfer_pending');
    if (!same && pending.length >= MAX_PENDING) throw new AppError('invite_limit');
    // Se a pessoa já tem outro clube no universo, quem convida não fica sabendo: a recusa vem quando ela aceitar.
    const i = same ?? await invite(tx, { clubId, userId: p.userId, role: p.role, invitedBy: userId });
    return { invite: inviteView(i, await handlesOf(tx, [i.userId, i.invitedBy])), replayed: !!same };
  });
}

/** Repetir não tem efeito. Convite aceito não se cancela: tira-se o cargo. */
export function cancelInvite(db: Db, userId: string, clubId: string, inviteId: string): Promise<void> {
  return inTx(db, async (tx) => {
    await lockClubRoles(tx, clubId, 'change');
    await manages(tx, userId, clubId);
    const i = await inviteById(tx, inviteId);
    if (i?.clubId !== clubId) throw new AppError('invite_not_found');
    if (!(await canGrant(tx, userId, clubId, i.role))) throw new AppError('forbidden');
    if (i.state === 'accepted') throw new AppError('invite_closed');
    await actingAs(tx, userId, 'invite_cancelled');
    await settleInvite(tx, inviteId, 'cancelled');
  });
}

export const myInvites = (db: Db, userId: string) => snapshot(db, async (tx) => {
  const list = await pendingOfUser(tx, userId), handles = await handlesOf(tx, list.map((i) => i.invitedBy), true);
  const clubs = new Map((await clubHeads(tx, list.map((i) => i.clubId))).map((c) => [c.id, c]));
  return { invites: list.map((i) => ({ id: i.id, club: clubs.get(i.clubId)!, role: i.role, invitedBy: handles.get(i.invitedBy) ?? null, createdAt: i.createdAt, expiresAt: i.expiresAt })) };
});

/** Convite de outra pessoa responde como inexistente. A conta fica travada: quem chama já pode seguir para o clube. */
async function myInvite(tx: Tx, userId: string, inviteId: string): Promise<Invite> {
  await lockUser(tx, userId);
  const first = await inviteById(tx, inviteId);
  if (first?.userId !== userId) throw new AppError('invite_not_found');
  await lockClubRoles(tx, first.clubId, 'change');
  return (await inviteById(tx, inviteId))!; // pode ter sido encerrado durante a espera
}

/** Aceitar de novo devolve o mesmo resultado enquanto o cargo durar. */
export function acceptInvite(db: Db, userId: string, inviteId: string): Promise<{ clubId: string; role: Role; replayed: boolean }> {
  return inTx(db, async (tx) => {
    const { clubId, universeId, role, ...i } = await myInvite(tx, userId, inviteId);
    const mine = await rolesInUniverse(tx, userId, universeId);
    if (i.state === 'accepted' && mine.some((r) => r.clubId === clubId && r.role === role)) return { clubId, role, replayed: true };
    if (!i.open || !(await canGrant(tx, i.invitedBy, clubId, role))) throw new AppError('invite_closed');
    if (mine.some((r) => r.clubId !== clubId)) throw new AppError('already_has_club');
    if (!mine.length) await mayJoin(tx, userId, clubId);
    // Em mundo de pessoas, aceitar um cargo é também entrar no mundo, se houver vaga.
    const world = await lockWorld(tx, universeId);
    if (world) await enterWorld(tx, world, userId);
    await actingAs(tx, userId, `invite:${inviteId}`);
    await settleInvite(tx, inviteId, 'accepted');
    if (role === 'owner') {
      // Só quem é proprietário convida para proprietário, e há um por clube: quem convidou é quem sai. O novo escolhe a própria equipe.
      await revokeRole(tx, universeId, clubId, i.invitedBy, 'owner');
      await recordDeparture(tx, i.invitedBy, universeId, clubId);
      await cancelInvites(tx, clubId);
      await audit(tx, userId, 'clubs.transfer', `club:${clubId}`, { universeId, from: i.invitedBy, to: userId });
    }
    await grantRole(tx, universeId, clubId, userId, role);
    // Quem assume um clube ainda não disse que está pronto, e volta a ser esperado.
    if (world && role === 'owner') await setReady(tx, universeId, userId, null);
    if (world) await moveOn(tx, universeId);
    return { clubId, role, replayed: false };
  });
}

export function declineInvite(db: Db, userId: string, inviteId: string): Promise<void> {
  return inTx(db, async (tx) => {
    const i = await myInvite(tx, userId, inviteId);
    if (i.state === 'accepted') throw new AppError('invite_closed');
    await actingAs(tx, userId, 'invite_declined');
    await settleInvite(tx, inviteId, 'declined');
  });
}

/** Tira um cargo de alguém, ou larga o próprio. Vale para o próximo pedido da pessoa; tirar o que ela não tem não tem efeito nem revela nada. */
export function removeRole(db: Db, userId: string, clubId: string, memberId: string, role: Role): Promise<void> {
  return inTx(db, async (tx) => {
    await lockClubRoles(tx, clubId, 'change');
    const universeId = await universeOf(tx, clubId);
    await mustSee(tx, userId, universeId, 'club_not_found');
    if (userId !== memberId && !(await canGrant(tx, userId, clubId, role))) throw new AppError('forbidden');
    const held = (await clubStaff(tx, clubId)).some((m) => m.userId === memberId && m.roles.some((r) => r.role === role));
    if (!held) return;
    if (role === 'owner') throw new AppError('last_owner');
    await actingAs(tx, userId, userId === memberId ? 'resigned' : 'removed');
    await revokeRole(tx, universeId, clubId, memberId, role);
    // Quem foi tirado não escolheu sair, e não espera.
    if (userId === memberId) await recordDeparture(tx, userId, universeId, clubId);
  });
}
