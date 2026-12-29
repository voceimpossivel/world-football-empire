import { inTx, type Db, type Tx } from '../platform/db.ts';
import { AppError } from '../platform/errors.ts';
import { administered, permissionsOf } from '../modules/permissions/contract.ts';
import { clubDetail, clubHeads, teamHead } from '../modules/clubs/contract.ts';
import { squadOn } from '../modules/academy/contract.ts';
import { playersOn } from '../modules/players/contract.ts';
import { contractsOn } from '../modules/contracts/contract.ts';
import { clubFixtures, type FixturePage } from '../modules/calendar/contract.ts';
import { matchesOfFixtures, matchView } from '../modules/matches/contract.ts';
import { balances, transactions } from '../modules/finance/contract.ts';
import { clubPresence } from '../modules/multiplayer/contract.ts';

/** Leituras da interface de gestão. Um instante único do banco: saldo e extrato, elenco e dia nunca discordam na mesma resposta. */
const snapshot = <T>(db: Db, work: (tx: Tx) => Promise<T>): Promise<T> => inTx(db, async (tx) => {
  await tx.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
  return work(tx);
});

async function requireClub(tx: Tx, clubId: string): Promise<void> {
  if (!(await clubHeads(tx, [clubId])).length) throw new AppError('club_not_found');
}

export const myClubs = (db: Db, userId: string) => snapshot(db, async (tx) => {
  const mine = await administered(tx, userId);
  const heads = new Map((await clubHeads(tx, mine.map((m) => m.clubId))).map((c) => [c.id, c]));
  return { clubs: mine.map(({ clubId, ...access }) => ({ ...heads.get(clubId)!, ...access })) };
});

export async function club(db: Db, clubId: string) {
  const c = await clubDetail(db, clubId);
  if (!c) throw new AppError('club_not_found');
  return c;
}

export const squad = (db: Db, userId: string, teamId: string) => snapshot(db, async (tx) => {
  const team = await teamHead(tx, teamId);
  if (!team) throw new AppError('team_not_found');
  const can = await permissionsOf(tx, userId, team.clubId);
  if (!can.includes('squad.view')) throw new AppError('forbidden');
  const ids = await squadOn(tx, teamId, team.currentDay);
  const deals = new Map((await contractsOn(tx, team.clubId, ids, team.currentDay)).map((c) => [c.playerId, c]));
  const wages = can.includes('contracts.view');
  const players = (await playersOn(tx, ids, team.currentDay)).map((p) => {
    const d = deals.get(p.id);
    return { ...p, contract: d ? { endsOn: d.endsOn, wageCentsMonth: wages ? d.wageCentsMonth : null } : null };
  });
  return { teamId: team.id, clubId: team.clubId, category: team.category, currentDay: team.currentDay, players };
});

export const fixtures = (db: Db, clubId: string, page: FixturePage) => snapshot(db, async (tx) => {
  await requireClub(tx, clubId);
  const rows = await clubFixtures(tx, clubId, { ...page, limit: page.limit + 1 }); // um a mais só para saber se há próxima página
  const list = rows.slice(0, page.limit), last = list.at(-1);
  const played = new Map((await matchesOfFixtures(tx, list.map((f) => f.id))).map(({ fixtureId, ...m }) => [fixtureId, m]));
  return { fixtures: list.map((f) => ({ ...f, match: played.get(f.id) ?? null })), nextCursor: rows.length > list.length ? `${last!.day}_${last!.id}` : null };
});

export const finance = (db: Db, userId: string, clubId: string, before: string | undefined, limit: number) => snapshot(db, async (tx) => {
  await requireClub(tx, clubId);
  if (!(await permissionsOf(tx, userId, clubId)).includes('finance.view')) throw new AppError('forbidden');
  const rows = await transactions(tx, clubId, before, limit + 1);
  const list = rows.slice(0, limit);
  return { accounts: await balances(tx, clubId), transactions: list, nextCursor: rows.length > list.length ? list.at(-1)!.id : null };
});

export async function presence(db: Db, userId: string, clubId: string) {
  if (!(await clubHeads(db, [clubId])).length) throw new AppError('club_not_found');
  return { members: await clubPresence(db, userId, clubId) };
}

export const match = (db: Db, userId: string, matchId: string) => snapshot(db, (tx) => matchView(tx, matchId, userId));
