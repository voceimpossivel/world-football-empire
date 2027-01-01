import { inTx, type Db, type Tx } from '../platform/db.ts';
import { AppError } from '../platform/errors.ts';
import { audit } from '../platform/audit.ts';
import { clubHeads } from '../modules/clubs/contract.ts';
import { permissionsOf, seesUniverse } from '../modules/permissions/contract.ts';
import { playersOn } from '../modules/players/contract.ts';
import { addWatch, changesOf, listedOf, offeredByOthers, recordChange, removeWatch, saveSeen, watchedBy, watchedIn, type Seen } from '../modules/transfers/contract.ts';
import { guideFee, sighted, wageRate, type MarketPlayer } from './world/market-rules.ts';
import { injuriesOn } from '../modules/medical/read.ts';

/** Lesão com previsão de volta a mais de tantos dias é longa: quem acompanha é avisado quando ela começa. */
export const LONG_INJURY_DAYS = 60;
/** Mudança de preço menor que isto não vale aviso. */
export const PRICE_STEP = 0.1;
import { contractEnd, marketClubs, marketPlayers } from './world/market.ts';

/** Quantos atletas um clube acompanha de uma vez. */
export const WATCH_MOST = 50;

/** Como cada atleta está hoje aos olhos de cada clube que o acompanha. */
async function looker(tx: Tx, universeId: string, day: string, playerIds: readonly string[]) {
  const all = await marketPlayers(tx, universeId, day), players = new Map(all.map((p) => [p.id, p])), clubs = await marketClubs(tx, universeId, false);
  const { seed } = (await tx.query<{ seed: string }>('SELECT seed::text seed FROM world.universe WHERE id = $1', [universeId])).rows[0]!;
  const rates = new Map<string, number>(), year = Number(day.slice(0, 4));
  const rate = (p: MarketPlayer) => rates.get(p.position) ?? rates.set(p.position, wageRate(all.filter((x) => x.position === p.position))).get(p.position)!;
  const listed = await listedOf(tx, [...new Set(playerIds.flatMap((id) => players.get(id)?.clubId ?? []))]), offers = await offeredByOthers(tx, playerIds);
  const hurt = await injuriesOn(tx, playerIds, day), daysOut = (to: string) => (Date.parse(to) - Date.parse(day)) / 864e5;
  return {
    players, clubs,
    seen(clubId: string, playerId: string): Seen & { band: { level: number; low: number; high: number } | null } {
      const p = players.get(playerId);
      return {
        listed: !!p && !!listed.get(p.clubId)?.has(playerId),
        lastYear: !!p && p.until <= contractEnd(year, 1),
        offered: offers.some((o) => o.playerId === playerId && o.buyerClubId !== clubId),
        longInjury: !!hurt.get(playerId) && daysOut(hurt.get(playerId)!.expectedTo) >= LONG_INJURY_DAYS,
        guideCents: p && clubs.has(clubId) ? String(guideFee(rate(p), seed, clubs.get(clubId)!, p, year)) : null,
        // A faixa que este clube lê do atleta: o mesmo erro de observador de todo o ano.
        band: p && clubs.has(clubId) ? sighted(seed, clubs.get(clubId)!, p, year) : null,
      };
    },
  };
}

async function viewer(tx: Tx, userId: string, clubId: string, writing: boolean) {
  const c = (await clubHeads(tx, [clubId]))[0];
  if (!c) throw new AppError('club_not_found');
  if (!await seesUniverse(tx, userId, c.universeId)) throw new AppError('club_not_found');
  const can = await permissionsOf(tx, userId, clubId);
  if (!can.includes(writing ? 'transfers.negotiate' : 'transfers.view')) throw new AppError('forbidden');
  return { universeId: c.universeId, day: c.currentDay };
}

async function view(tx: Tx, universeId: string, day: string, clubId: string) {
  const list = await watchedBy(tx, clubId), ids = list.map((w) => w.playerId);
  if (!ids.length) return { currentDay: day, most: WATCH_MOST, items: [] };
  const now = await looker(tx, universeId, day, ids), changes = await changesOf(tx, clubId);
  const people = new Map((await playersOn(tx, ids, day)).map((p) => [p.id, p]));
  const heads = new Map((await clubHeads(tx, [...new Set(ids.flatMap((id) => now.players.get(id)?.clubId ?? []))])).map((c) => [c.id, c]));
  return {
    currentDay: day, most: WATCH_MOST,
    items: list.map((w) => {
      const p = people.get(w.playerId)!, at = now.players.get(w.playerId), seen = now.seen(clubId, w.playerId), c = at && heads.get(at.clubId);
      return {
        player: { id: p.id, name: p.name, position: p.position, age: p.age, birthDate: p.birthDate }, addedOn: w.addedOn,
        // Sem clube: ficou livre ou parou.
        club: c ? { clubId: c.id, name: c.name, shortName: c.shortName, colours: c.colours } : null,
        listed: seen.listed, contractUntil: at?.until ?? null, guideFeeCents: seen.guideCents, levelLow: seen.band?.low ?? null, levelHigh: seen.band?.high ?? null,
        changes: changes.filter((x) => x.playerId === w.playerId).slice(0, 10).map(({ day: on, kind, fromCents, toCents }) => ({ day: on, kind, ...(fromCents !== null && { fromCents }), ...(toCents !== null && { toCents }) })),
      };
    }),
  };
}

export const watchlist = (db: Db, userId: string, clubId: string) => inTx(db, async (tx) => {
  const me = await viewer(tx, userId, clubId, false);
  return view(tx, me.universeId, me.day, clubId);
});

export const watchPlayer = (db: Db, userId: string, clubId: string, playerId: string) => inTx(db, async (tx) => {
  const me = await viewer(tx, userId, clubId, true);
  if (!(await tx.query('SELECT 1 FROM players.player WHERE id = $1 AND universe_id = $2', [playerId, me.universeId])).rowCount) throw new AppError('player_not_found');
  const now = await looker(tx, me.universeId, me.day, [playerId]);
  if (now.players.get(playerId)?.clubId === clubId) throw new AppError('player_not_transferable', ['own_player']);
  const list = await watchedBy(tx, clubId);
  if (!list.some((w) => w.playerId === playerId)) {
    if (list.length >= WATCH_MOST) throw new AppError('invalid_request', ['watchlist_full']);
    await addWatch(tx, { universeId: me.universeId, clubId, playerId, addedOn: me.day, ...now.seen(clubId, playerId) });
    await audit(tx, userId, 'transfers.watch', `player:${playerId}`, { clubId });
  }
  return view(tx, me.universeId, me.day, clubId);
});

export const unwatchPlayer = (db: Db, userId: string, clubId: string, playerId: string) => inTx(db, async (tx) => {
  const me = await viewer(tx, userId, clubId, true);
  await removeWatch(tx, clubId, playerId);
  return view(tx, me.universeId, me.day, clubId);
});

/** No fim do dia: o que mudou com quem cada clube acompanha. */
export async function watchDay(tx: Tx, universeId: string, day: string): Promise<number> {
  const list = await watchedIn(tx, universeId);
  if (!list.length) return 0;
  const now = await looker(tx, universeId, day, [...new Set(list.map((w) => w.playerId))]);
  let found = 0;
  for (const w of list) {
    const seen = now.seen(w.clubId, w.playerId), change = async (kind: 'listed' | 'last_year' | 'offer' | 'price' | 'long_injury', fromCents: string | null = null, toCents: string | null = null) => {
      found++;
      await recordChange(tx, universeId, w.clubId, { playerId: w.playerId, day, kind, fromCents, toCents });
    };
    if (seen.listed && !w.listed) await change('listed');
    if (seen.lastYear && !w.lastYear) await change('last_year');
    if (seen.offered && !w.offered) await change('offer');
    if (seen.guideCents !== null && w.guideCents !== null && seen.guideCents !== w.guideCents && Math.abs(Number(seen.guideCents) - Number(w.guideCents)) / Number(w.guideCents) >= PRICE_STEP) await change('price', w.guideCents, seen.guideCents);
    if (seen.longInjury && !w.longInjury) await change('long_injury');
    await saveSeen(tx, w.clubId, w.playerId, seen);
  }
  return found;
}
