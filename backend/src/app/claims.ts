import { inShortTx, inTx, type Db, type Tx } from '../platform/db.ts';
import { audit } from '../platform/audit.ts';
import { AppError } from '../platform/errors.ts';
import { lockUser } from '../modules/identity/contract.ts';
import { clubControl, setControl } from '../modules/clubs/contract.ts';
import { actingAs, cancelInvites, dropMember, dropRoles, grantRole, isWorldMember, lockClubRoles, lockWorld, moveOn, ownedClubs, recordDeparture, removeUser, revokeRole, rolesInUniverse, seesUniverse, setReady, waitsUntil, worldsOf, type PrivateWorld, parkWorld, unparkWorld } from '../modules/permissions/contract.ts';
import { forgetLineups } from '../modules/matches/contract.ts';
import { dropNegotiations } from '../modules/transfers/contract.ts';
import { investmentOf, setInvestment, USUAL_LEVEL } from '../modules/academy/contract.ts';
import { endSpell, openSpell, forgetManager, sackedFrom } from '../modules/board/contract.ts';
import { endCrew, endTerms } from '../modules/staff/contract.ts';
import { lockDay } from '../modules/world/contract.ts';
import { closeAcademy } from './world/academy-founding.ts';

/** Primeiro dia do mês seguinte. */
export const monthAfter = (day: string): string => new Date(Date.UTC(Number(day.slice(0, 4)), Number(day.slice(5, 7)), 1)).toISOString().slice(0, 10);

/** Assume um clube da IA em universo oficial ou em mundo de pessoas de que se é membro. Repetir devolve o mesmo resultado, sem nova auditoria. */
export function claimClub(db: Db, userId: string, clubId: string): Promise<{ clubId: string; replayed: boolean }> {
  return inTx(db, async (tx) => {
    // Sempre usuário e depois clube: dois pedidos cruzados não se travam.
    await lockUser(tx, userId);
    await lockClubRoles(tx, clubId, 'change');
    const c = await clubControl(tx, clubId);
    if (!c) throw new AppError('club_not_found');
    const roles = await rolesInUniverse(tx, userId, c.universeId);
    if (c.control === 'human' && roles.some((r) => r.clubId === clubId && r.role === 'owner')) return { clubId, replayed: true };
    // Universo particular de que a pessoa não faz parte não existe para ela.
    if (c.universeKind !== 'official' && !(await isWorldMember(tx, userId, c.universeId))) throw new AppError(roles.length ? 'club_not_claimable' : 'club_not_found');
    if (roles.length) throw new AppError('already_has_club');
    if (c.control !== 'ai') throw new AppError('club_taken');
    await take(tx, userId, c.universeId, clubId);
    return { clubId, replayed: false };
  });
}

/** A pessoa passa a dirigir o clube. Quem chama já travou a pessoa e o clube e conferiu que ele está livre. */
export async function take(tx: Tx, userId: string, universeId: string, clubId: string): Promise<void> {
  if (await sackedFrom(tx, userId, clubId)) throw new AppError('club_not_claimable'); // a diretoria que demitiu não chama de volta tão cedo
  await mayJoin(tx, userId, clubId);
  await setControl(tx, clubId, 'human');
  await actingAs(tx, userId, 'claimed');
  await grantRole(tx, universeId, clubId, userId, 'owner');
  await setReady(tx, universeId, userId, null); // quem acabou de chegar ainda não disse que está pronto, e tem o prazo inteiro para dizer
  await moveOn(tx, universeId);
  const { day } = (await tx.query<{ day: string }>('SELECT current_day::text "day" FROM world.universe WHERE id = $1', [universeId])).rows[0]!;
  await openSpell(tx, { universeId, userId, clubId, fromDay: day });
  await audit(tx, userId, 'clubs.claim', `club:${clubId}`, { universeId });
}

/** Quem largou outro clube deste universo espera alguns dias dele: senão bastava propor por um, largá-lo e aceitar pelo outro. */
export async function mayJoin(tx: Tx, userId: string, clubId: string): Promise<void> {
  const day = await waitsUntil(tx, userId, clubId);
  if (day) throw new AppError('club_cooldown', [`retry_on:${day}`]);
}

/** O clube volta à IA e ninguém mais decide por ele: saem todos os papéis, os convites e as escalações preferidas, e as negociações abertas acabam. */
export async function release(tx: Tx, userId: string, clubId: string, reason: 'released' | 'account_deleted' | 'dismissed' | 'moved'): Promise<void> {
  const { universeId } = (await clubControl(tx, clubId))!;
  await actingAs(tx, userId, reason);
  const removed = await dropRoles(tx, universeId, clubId);
  await cancelInvites(tx, clubId);
  await forgetLineups(tx, clubId);
  // O universo antes do clube, como todo mundo: o fechamento do dia segura os dois.
  const day = await lockDay(tx, universeId);
  await dropNegotiations(tx, clubId, day);
  await endTerms(tx, clubId, day); // a IA não mantém ídolos em cargos
  await endCrew(tx, clubId, day); // nem comissão contratada
  const base = await investmentOf(tx, clubId, day);
  if (base.level !== USUAL_LEVEL || base.next) await setInvestment(tx, { universeId, clubId, startsOn: monthAfter(day), level: USUAL_LEVEL }); // nem investimento que ninguém decidiu
  await closeAcademy(tx, { id: universeId, day }, clubId); // a base enxuta só existe enquanto uma pessoa a quer
  if (reason === 'released') await recordDeparture(tx, userId, universeId, clubId);
  await endSpell(tx, clubId, day, reason === 'dismissed' || reason === 'moved' ? reason : 'left');
  await setControl(tx, clubId, 'ai');
  await moveOn(tx, universeId);
  await audit(tx, userId, 'clubs.release', `club:${clubId}`, { universeId, reason, removed });
}

export function releaseClub(db: Db, userId: string, clubId: string): Promise<void> {
  return inShortTx(db, async (tx) => {
    await lockClubRoles(tx, clubId, 'change');
    const c = await clubControl(tx, clubId);
    if (!c || !(await seesUniverse(tx, userId, c.universeId))) throw new AppError('club_not_found');
    if (!(await ownedClubs(tx, userId)).includes(clubId)) throw new AppError('forbidden');
    await release(tx, userId, clubId, 'released');
  });
}

/** Sai do mundo: o clube volta à IA, os cargos nos clubes dos outros acabam. A conta de quem sai já está travada, como em claimClub. */
export async function quitWorld(tx: Tx, w: PrivateWorld, userId: string, removed = false): Promise<{ closed: boolean; host: string | null }> {
  for (const { clubId, role } of await rolesInUniverse(tx, userId, w.universeId)) {
    await lockClubRoles(tx, clubId, 'change');
    if (role === 'owner') await release(tx, userId, clubId, 'released');
    else { await actingAs(tx, userId, 'left_world'); await revokeRole(tx, w.universeId, clubId, userId, role); }
  }
  // O mundo por último: quem fecha o dia ou assume clube nunca espera por esta linha com o universo travado.
  const now = await lockWorld(tx, w.universeId);
  return now ? dropMember(tx, now, userId, removed) : { closed: true, host: null };
}

/** Fecha para todos sem desfazer nada: os clubes passam à IA, que não age porque o relógio para, e voltam iguais se o anfitrião reabrir. */
export async function parkRoles(tx: Tx, universeId: string, userIds: readonly string[], actorId: string): Promise<void> {
  const clubs = new Map<string, string[]>();
  for (const userId of userIds) for (const { clubId } of await rolesInUniverse(tx, userId, universeId)) clubs.set(clubId, [...(clubs.get(clubId) ?? []), userId]);
  for (const clubId of [...clubs.keys()].sort()) await lockClubRoles(tx, clubId, 'change');
  await actingAs(tx, actorId, 'world_closed');
  await parkWorld(tx, universeId);
  for (const clubId of clubs.keys()) {
    await cancelInvites(tx, clubId);
    await setControl(tx, clubId, 'ai');
    await dropRoles(tx, universeId, clubId);
  }
}

export async function unparkRoles(tx: Tx, universeId: string, hostId: string): Promise<boolean> {
  const roles = await unparkWorld(tx, universeId, hostId);
  if (!roles) return false;
  for (const { userId, clubId, role } of roles) {
    await lockClubRoles(tx, clubId, 'change');
    await actingAs(tx, hostId, 'world_reopened');
    if (role === 'owner') await setControl(tx, clubId, 'human');
    else if ((await clubControl(tx, clubId))?.control !== 'human') continue; // o dono não existe mais
    await grantRole(tx, universeId, clubId, userId, role);
  }
  return true;
}

/** Conta apagada: os clubes dela voltam à IA, em vez de ficarem sem ninguém. */
export async function retireUser(tx: Tx, userId: string): Promise<void> {
  for (const clubId of await ownedClubs(tx, userId)) {
    await lockClubRoles(tx, clubId, 'change');
    if ((await ownedClubs(tx, userId)).includes(clubId)) await release(tx, userId, clubId, 'account_deleted');
  }
  for (const w of await worldsOf(tx, userId)) { const now = await lockWorld(tx, w.universeId); if (now) await dropMember(tx, now, userId); }
  await forgetManager(tx, userId);
  await removeUser(tx, userId);
}
