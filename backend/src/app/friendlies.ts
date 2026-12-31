import { inShortTx, type Db, type Tx } from '../platform/db.ts';
import { audit } from '../platform/audit.ts';
import { AppError } from '../platform/errors.ts';
import { bookedFriendlies, deleteFriendly, friendlyDayRefusal, friendlyOpponents, insertFriendly, FRIENDLY_RULES } from '../modules/calendar/contract.ts';
import { clubControl, teamLabels } from '../modules/clubs/contract.ts';
import { lockClubRoles, permissionsOf } from '../modules/permissions/contract.ts';
import { lockUniverse } from '../modules/world/contract.ts';
import { mustSee, snapshot } from './reads.ts';
import { attendance, gateMoney, type Gate } from './world/economy.ts';
import { economy } from './world/finance.ts';
import { shift } from './world/stadiums.ts';

const firstTeam = async (tx: Tx, clubId: string): Promise<string> => (await tx.query<{ id: string }>(`SELECT id FROM clubs.team WHERE club_id = $1 AND category = 'men_first'`, [clubId])).rows[0]!.id;

/** Clube, dia do mundo e equipe de quem pode marcar amistoso (o mesmo cargo que cuida do estádio e da bilheteria). */
async function desk(tx: Tx, userId: string, clubId: string): Promise<{ universeId: string; teamId: string }> {
  const c = await clubControl(tx, clubId);
  if (!c) throw new AppError('club_not_found');
  await mustSee(tx, userId, c.universeId, 'club_not_found');
  if (!(await permissionsOf(tx, userId, clubId)).includes('stadium.manage')) throw new AppError('forbidden');
  return { universeId: c.universeId, teamId: await firstTeam(tx, clubId) };
}

/** Os amistosos marcados e, se `day` vier, se o dia serve e quem toparia jogar, com o público esperado em casa. */
export const friendlies = (db: Db, userId: string, clubId: string, day: string | undefined) => snapshot(db, async (tx) => {
  const { universeId, teamId } = await desk(tx, userId, clubId);
  const today = (await tx.query<{ d: string }>('SELECT current_day::text d FROM world.universe WHERE id = $1', [universeId])).rows[0]!.d;
  const booked = await bookedFriendlies(tx, clubId, teamId, today);
  const refused = day === undefined ? null : await friendlyDayRefusal(tx, clubId, teamId, today, day);
  const free = day === undefined || refused ? [] : (await friendlyOpponents(tx, clubId, day)).slice(0, FRIENDLY_RULES.options);
  const labels = await teamLabels(tx, [...booked.map((b) => b.opponentTeamId), ...free.map((o) => o.teamId)]);
  const who = (teamId: string) => { const l = labels.get(teamId)!; return { clubId: l.clubId!, name: l.name, shortName: l.shortName, colours: l.colours }; };
  const { clubs } = await economy(tx, universeId, today, false), me = clubs.get(clubId)!;
  return {
    from: shift(today, FRIENDLY_RULES.lead), to: shift(today, FRIENDLY_RULES.ahead),
    booked: booked.map((b) => ({ fixtureId: b.fixtureId, day: b.day, home: b.home, opponent: who(b.opponentTeamId), cancellable: !b.open })),
    day: day === undefined ? null : {
      day, refused,
      opponents: free.map((o) => {
        const gate: Gate = { home: me, awayReputation: o.reputation, homeForm: null, awayForm: null, friendly: true, luck: .5 };
        return { ...who(o.teamId), reputation: o.reputation, homeCrowd: me.capacity ? attendance(gate) : 0, homeGateCents: String(me.capacity ? gateMoney(gate) * 100 : 0) };
      }),
    },
  };
});

const manage = <T>(db: Db, userId: string, clubId: string, work: (tx: Tx, universeId: string, teamId: string, today: string) => Promise<T>) => inShortTx(db, async (tx) => {
  // Cargos, depois o universo: vale antes ou depois do dia, nunca no meio.
  await lockClubRoles(tx, clubId, 'use');
  const { universeId, teamId } = await desk(tx, userId, clubId);
  return work(tx, universeId, teamId, (await lockUniverse(tx, universeId)).day);
});

export const bookFriendly = (db: Db, userId: string, clubId: string, p: { day: string; opponentClubId: string; home: boolean }) => manage(db, userId, clubId, async (tx, universeId, teamId, today) => {
  // Pedir de novo o mesmo jogo não marca outro.
  const same = (await bookedFriendlies(tx, clubId, teamId, p.day)).find((b) => b.day === p.day);
  const refused = same ? null : await friendlyDayRefusal(tx, clubId, teamId, today, p.day);
  if (refused) throw new AppError('friendly_unavailable', [refused]);
  if (same) {
    if ((await teamLabels(tx, [same.opponentTeamId])).get(same.opponentTeamId)!.clubId === p.opponentClubId && same.home === p.home) return { fixtureId: same.fixtureId, replayed: true };
    throw new AppError('friendly_unavailable', ['friendly_near']);
  }
  const rival = (await friendlyOpponents(tx, clubId, p.day)).find((o) => o.clubId === p.opponentClubId);
  if (!rival) throw new AppError('friendly_unavailable', ['opponent_not_free']);
  const fixtureId = await insertFriendly(tx, { universeId, clubId, homeTeamId: p.home ? teamId : rival.teamId, awayTeamId: p.home ? rival.teamId : teamId, day: p.day });
  await audit(tx, userId, 'calendar.book_friendly', `club:${clubId}`, { ...p, fixtureId });
  return { fixtureId, replayed: false };
});

export const cancelFriendly = (db: Db, userId: string, clubId: string, fixtureId: string) => manage(db, userId, clubId, async (tx) => {
  if (!(await deleteFriendly(tx, clubId, fixtureId))) throw new AppError('fixture_not_found');
  await audit(tx, userId, 'calendar.cancel_friendly', `club:${clubId}`, { fixtureId });
  return { fixtureId };
});
