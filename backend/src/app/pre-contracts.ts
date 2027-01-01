import type { Db } from '../platform/db.ts';
import { audit } from '../platform/audit.ts';
import { AppError } from '../platform/errors.ts';
import { clubHeads } from '../modules/clubs/contract.ts';
import { permissionsOf } from '../modules/permissions/contract.ts';
import { playersOn } from '../modules/players/contract.ts';
import { doorsOf, approachesOf, preContractsFor, recordApproach, type Approach } from '../modules/transfers/contract.ts';
import { act, manages, type DealTerms, type FreeAgentFilter } from './contracts.ts';
import { mustSee, snapshot } from './reads.ts';
import { PRE_CONTRACT } from './world/ambition.ts';
import { contractEnd, marketClubs, marketPlayers, payrollCeiling, profilesOf, wageCeiling } from './world/market.ts';
import { answerPlayer, DEALS, sound, unfit, type MarketPlayer, sighted } from './world/market-rules.ts';
import { decisionDay, ending, nextTurn, noRoom, seekingOn } from './world/pre-contracts.ts';
import { compareText, contractYears } from './world/season-plan.ts';

/**
 * Pré-contrato feito por uma pessoa: procurar quem está nos últimos seis meses de contrato com outro clube. A recusa sai na hora; quem gosta pensa por
 * duas semanas, e nesse prazo o clube dele pode renovar. Em fim de contrato é público, como na vida real; salário e nível de verdade continuam segredo.
 */
const yearOf = (day: string): number => Number(day.slice(0, 4));
const shift = (day: string, n: number): string => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const period = (day: string) => ({ opensOn: `${day.slice(0, 5)}${PRE_CONTRACT.opens}`, closesOn: `${day.slice(0, 5)}${PRE_CONTRACT.closes}`, open: seekingOn(day) });
const listening = (a: Approach, day: string): boolean => a.outcome === 'listening' && a.decidesOn! >= day;

const view = (a: Approach, replayed: boolean) => ({
  playerId: a.playerId, outcome: a.outcome, reason: a.reason, decidesOn: a.decidesOn, wageCentsMonth: a.wageCentsMonth, contractEndsOn: shift(a.contractUntil, -1),
  asks: a.askedWageCentsMonth && a.askedUntil ? { wageCentsMonth: a.askedWageCentsMonth, seasons: yearOf(a.askedUntil) - yearOf(a.madeOn) - 1, contractEndsOn: shift(a.askedUntil, -1) } : null,
  offersLeft: DEALS.offersPerMonth - a.attempt, replayed,
});

/** seasons conta só as temporadas no clube novo. */
export const offerPreContract = (db: Db, userId: string, clubId: string, s: DealTerms & { playerId: string }) => act(db, userId, clubId, s.playerId, manages, async (d) => {
  if (!seekingOn(d.day)) throw new AppError('window_closed', ['pre_contract']);
  const until = contractEnd(d.year, s.seasons + 1), mine = await approachesOf(d.tx, d.universeId, d.year, clubId), sent = mine.filter((a) => a.toClubId === clubId);
  const past = sent.filter((a) => a.playerId === s.playerId), same = past.find((a) => a.wageCentsMonth === s.wageCentsMonth && a.contractUntil === until && (a.madeOn === d.day || listening(a, d.day)));
  if (same) return view(same, true);
  if ((await preContractsFor(d.tx, d.universeId, nextTurn(d.day))).some((x) => x.playerId === s.playerId)) throw new AppError('player_not_transferable', ['pre_contract']);
  if (past.some((a) => listening(a, d.day))) throw new AppError('already_negotiating');
  // Ouviu e preferiu ficar: neste ano ele não volta a conversar.
  if (past.some((a) => a.outcome === 'listening')) throw new AppError('player_not_transferable', ['chose_to_stay']);
  const all = await marketPlayers(d.tx, d.universeId, d.day), p = all.find((x) => x.id === s.playerId);
  if (!p) throw new AppError('player_not_transferable', ['no_contract']);
  if (p.clubId === clubId) throw new AppError('player_not_transferable', ['own_player']);
  if (!ending(p, d.day)) throw new AppError('player_not_transferable', ['not_ending']);
  // Porta fechada vale também para acertar de graça com o atleta.
  const reopens = (await doorsOf(d.tx, clubId, d.day)).get(`${clubId}/${p.clubId}`);
  if (reopens) throw new AppError('offers_blocked', [`until:${reopens}`]);
  if (d.club.recovering) throw new AppError('insufficient_funds', ['debt_agreement']);
  const attempt = past.filter((a) => a.madeOn.slice(0, 7) === d.day.slice(0, 7)).length + 1, wage = BigInt(s.wageCentsMonth);
  if (attempt > DEALS.offersPerMonth) throw new AppError('offer_limit', [`retry_on:${shift(`${d.day.slice(0, 7)}-28`, 4).slice(0, 7)}-01`]);
  const no = await noRoom(d.tx, clubId, d.day, d.squad, sent.filter((a) => listening(a, d.day)), wage);
  if (no) throw no === 'squad' ? new AppError('squad_limit', ['to.maximum']) : new AppError('payroll_limit', ['wageCentsMonth']);
  const most = await wageCeiling(d.tx, d.universeId, d.day);
  if (wage > most) throw new AppError('wage_limit', ['wageCentsMonth', `maximum:${most}`]);

  const from = d.clubs.get(p.clubId)!, longest = contractYears('men_first', p.seasonAge + 1)[1], a = answerPlayer(d.seed, d.year, p, from, all.filter((x) => x.clubId === from.id), d.club, Number(wage));
  const long = s.seasons > longest && (a.ok || a.reason !== 'ambition'), reason = long ? 'length' as const : a.ok ? null : a.reason as Approach['reason'];
  const saved = await recordApproach(d.tx, {
    universeId: d.universeId, playerId: p.id, fromClubId: from.id, toClubId: clubId, control: 'human', madeOn: d.day, attempt, wageCentsMonth: s.wageCentsMonth, contractUntil: until,
    outcome: reason ? 'refused' : 'listening', decidesOn: reason ? null : decisionDay(d.day), reason,
    askedWageCentsMonth: reason && reason !== 'ambition' ? (a.ok ? s.wageCentsMonth : String(a.minimum)) : null, askedUntil: reason && reason !== 'ambition' ? contractEnd(d.year, Math.min(s.seasons, longest) + 1) : null,
  });
  await audit(d.tx, userId, 'contracts.pre_contract', `player:${p.id}`, { clubId, wageCentsMonth: s.wageCentsMonth, contractUntil: until, outcome: saved.outcome, ...(reason ? { reason } : {}) });
  return view(saved, false);
});

/** Quem está em fim de contrato, do melhor ao pior aos olhos do clube; antes, quem viria e cabe na folha do ano que vem. */
export const preContractTargets = (db: Db, userId: string, clubId: string, f: Omit<FreeAgentFilter, 'cursor'> & { cursor?: { rank: number; sum: number; id: string } | undefined }) => snapshot(db, async (tx) => {
  const c = (await clubHeads(tx, [clubId]))[0];
  if (!c) throw new AppError('club_not_found');
  await mustSee(tx, userId, c.universeId, 'club_not_found');
  const can = await permissionsOf(tx, userId, clubId);
  if (!can.includes('transfers.view')) throw new AppError('forbidden');
  const day = c.currentDay, year = yearOf(day), seed = (await tx.query<{ seed: string }>('SELECT seed::text seed FROM world.universe WHERE id = $1', [c.universeId])).rows[0]!.seed;
  const clubs = await marketClubs(tx, c.universeId, false), club = clubs.get(clubId)!, all = await marketPlayers(tx, c.universeId, day, f.position), squads = new Map<string, MarketPlayer[]>();
  for (const p of all) squads.set(p.clubId, [...(squads.get(p.clubId) ?? []), p]);
  const mine = (await approachesOf(tx, c.universeId, year, clubId)).filter((a) => a.toClubId === clubId && a.outcome === 'listening'), most = Number(await wageCeiling(tx, c.universeId, day));
  const kept = (await tx.query<{ n: string }>('SELECT coalesce(sum(wage_cents_month), 0)::text n FROM contracts.contract WHERE club_id = $1 AND period @> $2::date', [clubId, nextTurn(day)])).rows[0]!.n;
  const room = Number(await payrollCeiling(tx, clubId)) - Number(kept) - mine.filter((a) => listening(a, day)).reduce((n, a) => n + Number(a.wageCentsMonth), 0), known = new Set(mine.map((a) => a.playerId));
  const found = !seekingOn(day) ? [] : all.flatMap((p) => {
    if (p.clubId === clubId || known.has(p.id) || !ending(p, day) || p.age < (f.minAge ?? 0) || p.age > (f.maxAge ?? 99) || unfit({ ...p, moved: false }, clubs.get(p.clubId)!.country, club.country)) return [];
    const { low, high } = sighted(seed, club, p, year), sum = low + high;
    if (sum < 2 * (f.minLevel ?? 0)) return [];
    const { ask, interest, why } = sound(seed, year, p, clubs.get(p.clubId)!, squads.get(p.clubId)!, club, most), fits = ask <= room, rank = interest === 'likely' && fits ? 0 : 1;
    if (ask > (f.maxWageCentsMonth ?? Infinity)) return [];
    if (f.cursor && (rank < f.cursor.rank || (rank === f.cursor.rank && (sum > f.cursor.sum || (sum === f.cursor.sum && BigInt(p.id) <= BigInt(f.cursor.id)))))) return [];
    return [{ p, low, high, sum, ask, interest, why, fits, rank }];
  }).sort((a, b) => a.rank - b.rank || b.sum - a.sum || a.p.id.length - b.p.id.length || compareText(a.p.id, b.p.id));
  const page = found.slice(0, f.limit), last = page.at(-1), profiles = await profilesOf(tx, page.map((x) => x.p.id), day), heads = new Map((await clubHeads(tx, [...new Set(page.map((x) => x.p.clubId))])).map((x) => [x.id, x]));
  return {
    currentDay: day, period: period(day), canSign: can.includes('contracts.manage') && !club.recovering,
    players: page.map(({ p, low, high, ask, interest, why, fits }) => {
      const k = heads.get(p.clubId)!;
      return { id: p.id, name: p.name, age: p.age, position: p.position, countryId: p.country, club: { id: k.id, name: k.name, shortName: k.shortName, colours: k.colours }, level: { low, high }, guideWageCentsMonth: String(ask), interest, why, fitsPayroll: fits, ...profiles.get(p.id)! };
    }),
    nextCursor: found.length > page.length ? `${last!.rank}_${last!.sum}_${last!.p.id}` : null,
  };
});

/** O que o clube tem em andamento: quem ele procurou, quem procuram nele e os pré-contratos assinados dos dois lados. Quanto o outro clube oferece não aparece. */
export const preContracts = (db: Db, userId: string, clubId: string) => snapshot(db, async (tx) => {
  const c = (await clubHeads(tx, [clubId]))[0];
  if (!c) throw new AppError('club_not_found');
  await mustSee(tx, userId, c.universeId, 'club_not_found');
  const can = await permissionsOf(tx, userId, clubId);
  if (!can.includes('contracts.view')) throw new AppError('forbidden');
  const day = c.currentDay, open = (await approachesOf(tx, c.universeId, yearOf(day), clubId)).filter((a) => listening(a, day)), done = await preContractsFor(tx, c.universeId, nextTurn(day), clubId);
  // Passou o dia de decidir sem assinatura aqui: ficou onde está ou foi para outro. Sem dizer, a proposta sumia calada.
  const declined = (await approachesOf(tx, c.universeId, yearOf(day), clubId)).filter((a) => a.toClubId === clubId && a.outcome === 'listening' && a.decidesOn! < day && a.decidesOn! >= shift(day, -14) && !done.some((x) => x.playerId === a.playerId && x.toClubId === clubId));
  const settled = new Set(done.map((x) => x.playerId)), rows = [
    ...open.filter((a) => !settled.has(a.playerId)).map((a) => ({ a, state: 'deciding' as const, on: a.decidesOn!, until: a.contractUntil })),
    ...done.map((a) => ({ a, state: 'signed' as const, on: a.signedOn, until: a.contractUntil })),
    ...declined.map((a) => ({ a, state: 'declined' as const, on: a.decidesOn!, until: a.contractUntil })),
  ];
  // O motivo da recusa: o que mudou desde a proposta, do fato mais certo à leitura mais provável.
  const why = new Map<string, 'other_club' | 'renewed' | 'no_room' | 'smaller' | 'stays'>();
  if (declined.length) {
    const next = nextTurn(day), ids = declined.map((a) => a.playerId), all = await preContractsFor(tx, c.universeId, next), clubs = await marketClubs(tx, c.universeId, false);
    const kept = new Set((await tx.query<{ p: string }>('SELECT k.player_id p FROM contracts.contract k WHERE k.player_id = ANY($1) AND k.period @> $2::date', [ids, next])).rows.map((r) => r.p));
    const squad = await marketPlayers(tx, c.universeId, day, null, clubId);
    for (const a of declined) why.set(a.playerId, all.some((x) => x.playerId === a.playerId) ? 'other_club' : kept.has(a.playerId) ? 'renewed'
      : await noRoom(tx, clubId, day, squad, [], BigInt(a.wageCentsMonth)) ? 'no_room' : clubs.get(a.fromClubId)!.reputation - clubs.get(clubId)!.reputation > 4 ? 'smaller' : 'stays');
  }
  const other = (a: { fromClubId: string; toClubId: string }): string => (a.toClubId === clubId ? a.fromClubId : a.toClubId);
  const heads = new Map((await clubHeads(tx, [...new Set(rows.map((r) => other(r.a)))])).map((x) => [x.id, x])), people = new Map((await playersOn(tx, [...new Set(rows.map((r) => r.a.playerId))], day)).map((p) => [p.id, p]));
  return {
    currentDay: day, period: period(day), startsOn: nextTurn(day),
    deals: rows.map(({ a, state, on, until }) => {
      const arriving = a.toClubId === clubId, k = heads.get(other(a))!, p = people.get(a.playerId)!;
      return {
        player: { id: p.id, name: p.name, position: p.position, age: p.age }, club: { id: k.id, name: k.name, shortName: k.shortName, colours: k.colours }, direction: arriving ? 'in' as const : 'out' as const, state,
        why: state === 'declined' ? why.get(a.playerId)! : null,
        /** Dia da decisão ou da assinatura. */
        day: on, wageCentsMonth: arriving && state !== 'declined' ? a.wageCentsMonth : null, contractEndsOn: arriving && state !== 'declined' ? shift(until, -1) : null,
      };
    }),
  };
});
