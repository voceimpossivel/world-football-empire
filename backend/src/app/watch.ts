import type { Db, Tx } from '../platform/db.ts';
import { audit } from '../platform/audit.ts';
import { AppError } from '../platform/errors.ts';
import { addWatch, outlookOf, spotOf, WATCH, watchBand, watchCost, watchesOf, widthAfter, type Watched } from '../modules/academy/contract.ts';
import { balance, lockAccounts, openAccounts, postTransaction, recoveries } from '../modules/finance/contract.ts';
import { manage, shift } from './academy.ts';

interface Kid { seed: string; universeId: string; playerId: string; name: string; birthDate: string; age: number; clubId: string | null; day: string }

const days = (from: string, to: string): number => Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000);
const done = (list: readonly Watched[], day: string): number => list.filter((w) => w.endsOn <= day).length;

/** O que o clube vê do potencial de um garoto, e o que custa ver mais. Null para quem já passou da idade de observar. */
export async function watchView(tx: Tx, kid: Kid, clubId: string, mayScout: boolean) {
  if (kid.age > WATCH.oldest) return null;
  const club = (await tx.query<{ name: string }>('SELECT name FROM clubs.club WHERE id = $1', [clubId])).rows[0]!;
  const list = await watchesOf(tx, clubId, kid.playerId), seen = done(list, kid.day), until = list.find((w) => w.endsOn > kid.day)?.endsOn ?? null;
  const outlook = await outlookOf(tx, kid.universeId, kid.playerId, kid.day);
  if (!outlook) return null;
  const spot = spotOf(kid.seed, club.name, `${kid.name}|${kid.birthDate}`), band = (n: number) => watchBand(outlook.ceiling, n, spot, outlook.level);
  const now = seen ? band(seen) : null, first = seen ? band(0) : null, reach = now ? outlook.reach() : null, cost = watchCost(kid.clubId === clubId, outlook.level, kid.age);
  const blocked = seen >= WATCH.periods ? 'narrowest' as const : !mayScout ? 'permission' as const : (await balance(tx, clubId, 'cash')) < cost ? 'money' as const : null;
  return {
    clubId, low: now?.low ?? null, high: now?.high ?? null, initialLow: first?.low ?? null, initialHigh: first?.high ?? null,
    daysWatched: list.reduce((n, w) => n + days(w.startedOn, w.endsOn < kid.day ? w.endsOn : kid.day), 0), periodDays: WATCH.periodDays,
    costCents: String(cost), narrowsBy: now && seen < WATCH.periods ? widthAfter(seen) - widthAfter(seen + 1) : now ? 0 : null,
    periodsToNarrowest: Math.max(0, WATCH.periods - seen), watchingUntil: until, blocked,
    onPace: now && reach! < now.low ? Math.floor(reach!) : null,
  };
}

/** Compra um período de observação. costCents é o preço que a pessoa viu. */
export const watchPotential = (db: Db, userId: string, clubId: string, playerId: string, o: { costCents: string }) => manage(db, userId, clubId, 'academy.scout', async ({ tx, universeId, day }) => {
  const kid = (await tx.query<{ name: string; birthDate: string; age: number; clubId: string | null }>(
    `SELECT p.full_name name, p.birth_date::text "birthDate", extract(year FROM age($3::date, p.birth_date))::int age,
       (SELECT c.club_id FROM contracts.contract c WHERE c.universe_id = $1 AND c.player_id = p.id AND c.period @> $3::date + 1 LIMIT 1) "clubId"
     FROM players.player p JOIN academy.growth_profile g ON g.player_id = p.id WHERE g.universe_id = $1 AND p.id = $2 AND (p.retired_on IS NULL OR p.retired_on > $3::date)`, [universeId, playerId, day])).rows[0];
  if (!kid) throw new AppError('player_not_found');
  if (kid.age > WATCH.oldest) throw new AppError('invalid_request', ['age']);
  const list = await watchesOf(tx, clubId, playerId), running = list.find((w) => w.endsOn > day);
  if (running) return { watchingUntil: running.endsOn, paidCents: '0', replayed: true };
  if (done(list, day) >= WATCH.periods) throw new AppError('invalid_request', ['narrowest']);
  // O teto, se ainda não existia, nasce agora.
  const outlook = await outlookOf(tx, universeId, playerId, day, true);
  if (!outlook) throw new AppError('player_not_found');
  const cost = watchCost(kid.clubId === clubId, outlook.level, kid.age);
  if (BigInt(o.costCents) !== cost) throw new AppError('version_conflict', [`cost:${cost}`]);
  if ((await recoveries(tx, [clubId], { open: true })).length) throw new AppError('insufficient_funds', ['debt_agreement']);
  await openAccounts(tx, [clubId]);
  await lockAccounts(tx, [clubId]);
  if ((await balance(tx, clubId, 'cash')) < cost) throw new AppError('insufficient_funds');
  const ends = shift(day, WATCH.periodDays);
  const paid = await postTransaction(tx, { clubId, worldDay: day, description: `Observação de ${kid.name}`, idempotencyKey: `watch:${day}:${kid.name}|${kid.birthDate}`, entries: [{ account: 'academy', cents: cost }, { account: 'cash', cents: -cost }] });
  if (paid.replayed) throw new Error(`watch of ${kid.name} was already paid`);
  await addWatch(tx, universeId, clubId, playerId, day, ends, cost);
  await audit(tx, userId, 'academy.watch', `player:${playerId}`, { clubId, until: ends });
  return { watchingUntil: ends, paidCents: String(cost), replayed: false };
});
