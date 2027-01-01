import type { Db } from '../platform/db.ts';
import { audit } from '../platform/audit.ts';
import { AppError } from '../platform/errors.ts';
import {
  addFamilyOffer, raiseFamilyOffer, rivalsOf, FAMILY, FAMILY_ITEMS, familyCare, familyCost, familyOffersOf, formationDue, formationYears, premiumOf, type FamilyItem, type FamilyOffer,
} from '../modules/academy/contract.ts';
import { clubHeads } from '../modules/clubs/contract.ts';
import { balance, lockAccounts, openAccounts, postTransaction } from '../modules/finance/contract.ts';
import { permissionsOf } from '../modules/permissions/contract.ts';
import { manage, shift, yearOf } from './academy.ts';
import { mustSee, snapshot } from './reads.ts';
import { barred, forming } from './world/families.ts';
import { marketClubs, marketPlayers } from './world/market.ts';
import { sighted, type MarketPlayer } from './world/market-rules.ts';
import { compareText } from './world/season-plan.ts';

/** Quantos garotos de fora a lista mostra. */
const SHOWN = 40;

/** Os garotos em formação que o clube pode procurar em outras bases do país, os seus que ele pode segurar e as propostas do ano. */
export const familyTargets = (db: Db, userId: string, clubId: string) => snapshot(db, async (tx) => {
  const head = (await clubHeads(tx, [clubId]))[0];
  if (!head) throw new AppError('club_not_found');
  await mustSee(tx, userId, head.universeId, 'club_not_found');
  if (!(await permissionsOf(tx, userId, clubId)).includes('academy.scout')) throw new AppError('forbidden');
  const u = (await tx.query<{ seed: string; day: string }>('SELECT seed::text seed, current_day::text "day" FROM world.universe WHERE id = $1', [head.universeId])).rows[0]!;
  const year = yearOf(u.day), clubs = await marketClubs(tx, head.universeId, false), club = clubs.get(clubId)!;
  const near = [...clubs.values()].filter((c) => c.country === club.country).map((c) => c.id);
  const all = await marketPlayers(tx, head.universeId, u.day, null, near), squad = all.filter((p) => p.clubId === clubId), mine = new Map(squad.map((p) => [p.id, p]));
  const offers = await familyOffersOf(tx, clubId, year - 1), asked = new Set(offers.filter((o) => o.clubId === clubId && o.season === year).map((o) => o.playerId));
  const squads = new Map<string, MarketPlayer[]>(near.map((id) => [id, []]));
  for (const p of all) squads.get(p.clubId)!.push(p);
  const seen = (p: MarketPlayer) => ({ p, ...sighted(u.seed, club, p, year) });
  const found = all.filter((p) => p.clubId !== clubId && forming(p) && !asked.has(p.id) && !barred(p, clubs.get(p.clubId)!, club, squads.get(p.clubId)!, squad))
    .map(seen).sort((a, b) => b.low + b.high - a.low - a.high || compareText(a.p.key, b.p.key)).slice(0, SHOWN);
  const own = squad.filter(forming).map(seen).sort((a, b) => b.low + b.high - a.low - a.high || compareText(a.p.key, b.p.key));
  const care = await familyCare(tx, own.map((x) => x.p.id));
  const years = new Map<string, number>();
  for (const id of new Set(found.map((x) => x.p.clubId))) for (const [p, n] of await formationYears(tx, id, found.filter((x) => x.p.clubId === id).map((x) => x.p.id), u.day)) years.set(p, n);
  const athlete = (p: MarketPlayer) => ({ id: p.id, name: p.name, position: p.position, age: p.age });
  const known = await tx.query<{ id: string; name: string; position: MarketPlayer['position']; age: number }>(
    'SELECT id, full_name name, position, extract(year FROM age($2::date, birth_date))::int age FROM players.player WHERE id = ANY($1)', [offers.map((o) => o.playerId), u.day]);
  const person = new Map(known.rows.map((r) => [r.id, r])), named = (id: string) => ({ id, name: clubs.get(id)!.name });
  // Quantos outros clubes já fizeram proposta por cada garoto da lista neste ano: a pessoa vê que há disputa.
  const rivals = new Map((await tx.query<{ p: string; n: number }>(
    'SELECT player_id p, count(DISTINCT club_id)::int n FROM academy.family_offer WHERE universe_id = $1 AND season = $2 AND club_id <> $3 AND player_id = ANY($4) GROUP BY player_id',
    [head.universeId, year, clubId, found.map((x) => x.p.id)])).rows.map((r) => [r.p, r.n]));
  return {
    currentDay: u.day, packages: FAMILY_ITEMS.map((item) => ({ item, yearCostCents: String(FAMILY.yearCents[item]) })),
    targets: found.map(({ p, low, high }) => ({ player: athlete(p), club: named(p.clubId), levelLow: low, levelHigh: high, rivals: rivals.get(p.id) ?? 0, yearsToPay: FAMILY.adult - p.age, compensationCents: String(formationDue(BigInt(p.wage), years.get(p.id) ?? 1, premiumOf(low, high))) })),
    own: own.map(({ p, low, high }) => ({ player: athlete(p), levelLow: low, levelHigh: high, yearsToPay: FAMILY.adult - p.age, kept: care.get(p.id)?.clubId === clubId ? care.get(p.id)!.items : [] })),
    offers: offers.filter((o) => o.outcome !== 'kept').map((o) => ({
      player: athlete(mine.get(o.playerId) ?? (person.get(o.playerId) as MarketPlayer)), from: named(o.fromClubId), to: named(o.clubId), received: o.fromClubId === clubId,
      madeOn: o.madeOn, decideOn: o.decideOn, outcome: o.outcome, reason: o.reason,
    })),
  };
});

/**
 * Propõe à família. Para um garoto da casa, o pacote o segura; para um de fora, ela responde na hora, ou em duas semanas se o clube dele é de uma pessoa,
 * que nesse tempo pode cuidar da família. costCents é o total que a pessoa viu: indenização mais o pacote.
 */
export const offerFamily = (db: Db, userId: string, clubId: string, playerId: string, o: { items: FamilyItem[]; costCents: string }) => manage(db, userId, clubId, 'academy.scout', async ({ tx, universeId, seed, day }) => {
  const year = yearOf(day), items = FAMILY_ITEMS.filter((i) => o.items.includes(i));
  const view = (x: Pick<FamilyOffer, 'outcome' | 'reason' | 'decideOn' | 'compensationCents' | 'benefitsCents'>, replayed: boolean, rivals: number) =>
    ({ outcome: x.outcome, reason: x.reason, decideOn: x.decideOn, paidCents: String(BigInt(x.compensationCents) + BigInt(x.benefitsCents)), replayed, rivals });
  const before = (await familyOffersOf(tx, clubId, year)).find((x) => x.clubId === clubId && x.playerId === playerId && x.season === year);
  // Proposta ainda aberta pode ganhar itens antes da data: a família vê o pacote maior na hora da decisão.
  const raises = !!before && before.outcome === 'pending' && before.items.length < items.length && before.items.every((i) => items.includes(i));
  if (before && !raises) {
    if (before.items.join() !== items.join()) throw new AppError('player_not_transferable', ['already_offered']);
    return view(before, true, await rivalsOf(tx, playerId, year, clubId));
  }
  const clubs = await marketClubs(tx, universeId, false), club = clubs.get(clubId)!;
  const own = await marketPlayers(tx, universeId, day, null, clubId);
  let p = own.find((x) => x.id === playerId);
  const owner = p ? clubId : (await tx.query<{ c: string }>('SELECT club_id c FROM contracts.contract WHERE universe_id = $1 AND player_id = $2 AND period @> $3::date + 1', [universeId, playerId, day])).rows[0]?.c;
  if (!owner) throw new AppError('player_not_found');
  const from = clubs.get(owner)!, theirs = p ? own : await marketPlayers(tx, universeId, day, null, owner);
  p ??= theirs.find((x) => x.id === playerId);
  if (!p) throw new AppError('player_not_found');
  if (raises) {
    // Pacote aberto não é cobrado até a família aceitar: o que entra agora conta na decisão e no que a pessoa paga depois.
    if (BigInt(o.costCents) !== familyCost(items, p.age)) throw new AppError('version_conflict', [`cost:${familyCost(items, p.age)}`]);
    await raiseFamilyOffer(tx, before!.id, items, before!.benefitsCents);
    return view(before!, false, await rivalsOf(tx, playerId, year, clubId));
  }
  if (club.recovering) throw new AppError('insufficient_funds', ['debt_agreement']);
  const home = owner === clubId;
  const no = home ? (forming(p) ? null : 'age' as const) : barred(p, from, club, theirs, own);
  if (no) throw new AppError('player_not_transferable', [no === 'age' ? 'not_forming' : no === 'seller_minimum' ? 'from.minimum' : no === 'squad_full' ? 'to.maximum' : no]);
  const seen = sighted(seed, club, p, year);
  const benefits = familyCost(items, p.age), compensation = home ? 0n : formationDue(BigInt(p.wage), (await formationYears(tx, owner, [p.id], day)).get(p.id) ?? 1, premiumOf(seen.low, seen.high));
  if (BigInt(o.costCents) !== benefits + compensation) throw new AppError('version_conflict', [`cost:${benefits + compensation}`]);
  await openAccounts(tx, [clubId]);
  await lockAccounts(tx, [clubId]);
  if ((await balance(tx, clubId, 'cash')) < benefits + compensation) throw new AppError('insufficient_funds');
  const offer = { playerId, clubId, fromClubId: owner, madeOn: day, decideOn: day, season: year, items };
  const record = { outcome: 'refused' as FamilyOffer['outcome'], reason: null as FamilyOffer['reason'], compensationCents: '0', benefitsCents: '0', decideOn: day };
  if (home) {
    const paid = await postTransaction(tx, { clubId, worldDay: day, description: `Apoio à família de ${p.name}`, idempotencyKey: `family:${day}:${p.key}`, entries: [{ account: 'academy', cents: benefits }, { account: 'cash', cents: -benefits }] });
    if (paid.replayed) throw new Error(`family support of ${p.name} was already paid`);
    Object.assign(record, { outcome: 'kept', benefitsCents: String(benefits) });
  } else {
    // A proposta fica aberta por duas semanas: clubes da IA podem cobrir, e a família compara os pacotes na data.
    Object.assign(record, { outcome: 'pending', decideOn: shift(day, FAMILY.answerDays) });
  }
  await addFamilyOffer(tx, universeId, { ...offer, ...record });
  await audit(tx, userId, 'academy.family_offer', `player:${playerId}`, { clubId, fromClubId: owner, items, outcome: record.outcome });
  return view(record, false, await rivalsOf(tx, playerId, year, clubId));
});
