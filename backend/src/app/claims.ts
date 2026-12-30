import { inShortTx, inTx, type Db, type Tx } from '../platform/db.ts';
import { audit } from '../platform/audit.ts';
import { AppError } from '../platform/errors.ts';
import { lockUser } from '../modules/identity/contract.ts';
import { clubControl, setControl } from '../modules/clubs/contract.ts';
import { actingAs, cancelInvites, dropRoles, grantRole, lockClubRoles, ownedClubs, recordDeparture, removeUser, rolesInUniverse, seesUniverse, waitsUntil } from '../modules/permissions/contract.ts';
import { forgetLineups } from '../modules/matches/contract.ts';
import { dropNegotiations } from '../modules/transfers/contract.ts';
import { investmentOf, setInvestment, USUAL_LEVEL } from '../modules/academy/contract.ts';
import { endCrew, endTerms } from '../modules/staff/contract.ts';
import { lockDay } from '../modules/world/contract.ts';

/** Primeiro dia do mês seguinte. */
export const monthAfter = (day: string): string => new Date(Date.UTC(Number(day.slice(0, 4)), Number(day.slice(5, 7)), 1)).toISOString().slice(0, 10);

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
    // Universo particular em que a pessoa não tem cargo não existe para ela.
    if (c.universeKind !== 'official') throw new AppError(roles.length ? 'club_not_claimable' : 'club_not_found');
    if (roles.length) throw new AppError('already_has_club');
    if (c.control !== 'ai') throw new AppError('club_taken');
    await mayJoin(tx, userId, clubId);
    await setControl(tx, clubId, 'human');
    await actingAs(tx, userId, 'claimed');
    await grantRole(tx, c.universeId, clubId, userId, 'owner');
    await audit(tx, userId, 'clubs.claim', `club:${clubId}`, { universeId: c.universeId });
    return { clubId, replayed: false };
  });
}

/** Quem largou outro clube deste universo espera alguns dias dele: senão bastava propor por um, largá-lo e aceitar pelo outro. */
export async function mayJoin(tx: Tx, userId: string, clubId: string): Promise<void> {
  const day = await waitsUntil(tx, userId, clubId);
  if (day) throw new AppError('club_cooldown', [`retry_on:${day}`]);
}

/** O clube volta à IA e ninguém mais decide por ele: saem todos os papéis, os convites e as escalações preferidas, e as negociações abertas acabam. */
async function release(tx: Tx, userId: string, clubId: string, reason: 'released' | 'account_deleted'): Promise<void> {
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
  if (reason === 'released') await recordDeparture(tx, userId, universeId, clubId);
  await setControl(tx, clubId, 'ai');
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

/** Conta apagada: os clubes dela voltam à IA, em vez de ficarem sem ninguém. */
export async function retireUser(tx: Tx, userId: string): Promise<void> {
  for (const clubId of await ownedClubs(tx, userId)) {
    await lockClubRoles(tx, clubId, 'change');
    if ((await ownedClubs(tx, userId)).includes(clubId)) await release(tx, userId, clubId, 'account_deleted');
  }
  await removeUser(tx, userId);
}
