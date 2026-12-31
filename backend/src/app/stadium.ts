import { inShortTx, type Db, type Tx } from '../platform/db.ts';
import { audit } from '../platform/audit.ts';
import { AppError } from '../platform/errors.ts';
import { clubControl, clubHeads } from '../modules/clubs/contract.ts';
import { balance, earned, lockAccounts, openAccounts, recoveries } from '../modules/finance/contract.ts';
import { answerShow, requestVenue, showById, showsBetween, venueRequests, worksOf, type Show, type Stadium } from '../modules/infrastructure/contract.ts';
import { isNeutral, type Regulation } from '../modules/competitions/contract.ts';
import { lockClubRoles, permissionsOf } from '../modules/permissions/contract.ts';
import { lockUniverse } from '../modules/world/contract.ts';
import { mustSee, snapshot } from './reads.ts';
import { attendance, ticketPrice, type Gate } from './world/economy.ts';
import { economy } from './world/finance.ts';
import { attendanceAway, biggestWork, distance, STADIUM, workPlan, workReturn } from './world/stadium-rules.ts';
import { homeGamesOf, payAndStart } from './world/works.ts';
import { blocked, groundOf, rentFor, shift, substitutes, takes } from './world/stadiums.ts';

/** Até onde a tela mostra jogos e shows, em dias. */
const AHEAD = 75, OPTIONS = 8;
interface Game { fixtureId: string; day: string; opponent: string; opponentReputation: number; friendly: boolean; competition: string | null; stage: string | null; regulation: Regulation | null }
/** Jogos do time principal em casa depois de hoje. */
const homeGames = async (tx: Tx, clubId: string, from: string, to: string, fixtureId: string | null = null): Promise<Game[]> => (await tx.query<Game>(
  `SELECT f.id "fixtureId", f.world_day::text "day", o.name opponent, o.reputation "opponentReputation", f.edition_id IS NULL friendly, c.name competition, f.stage, r.body regulation
   FROM calendar.fixture f JOIN clubs.team h ON h.id = f.home_team_id AND h.category = 'men_first' JOIN clubs.team a ON a.id = f.away_team_id JOIN clubs.club o ON o.id = a.club_id
   LEFT JOIN competitions.edition e ON e.id = f.edition_id LEFT JOIN competitions.competition c ON c.id = e.competition_id LEFT JOIN competitions.regulation r ON r.id = e.regulation_id
   WHERE h.club_id = $1 AND f.world_day > $2 AND f.world_day <= $3 AND ($4::bigint IS NULL OR f.id = $4) ORDER BY f.world_day, f.id`, [clubId, from, to, fixtureId])).rows;
const brief = (s: Stadium) => ({ id: s.id, name: s.name, city: s.city, capacity: s.capacity });
const offer = (s: Show) => { const b = blocked(s); return { id: s.id, kind: s.kind, startsOn: s.startsOn, nights: s.nights, closedFrom: b.from, closedTo: b.to }; };

/** O estádio onde o clube joga: de quem é, quem mais joga lá e os próximos shows. Dinheiro, propostas e escolhas, só para quem vê as finanças do clube. */
export const clubStadium = (db: Db, userId: string, clubId: string) => snapshot(db, async (tx) => {
  const c = (await clubHeads(tx, [clubId]))[0];
  if (!c) throw new AppError('club_not_found');
  await mustSee(tx, userId, c.universeId, 'club_not_found');
  const { clubs, grounds: g } = await economy(tx, c.universeId, c.currentDay, false), home = g.homes.get(clubId);
  if (!home) return { currentDay: c.currentDay, canManage: false, home: null, shows: [], work: null, inside: null };
  const stadium = g.stadiums.get(home.stadiumId)!, me = clubs.get(clubId)!, may = await permissionsOf(tx, userId, clubId), to = shift(c.currentDay, AHEAD);
  const ground = groundOf(g, clubId), all = (await showsBetween(tx, c.universeId, c.currentDay, to)), here = all.filter((s) => s.stadiumId === stadium.id), accepted = here.filter((s) => s.answer === 'accepted');
  const open = (await worksOf(tx, c.universeId, stadium.id)).find((w) => !w.finishedOn);
  const view = {
    currentDay: c.currentDay, canManage: may.includes('stadium.manage'),
    home: {
      // A sigla do estado diz algo no Brasil; nos outros países o cadastro traz códigos que ninguém usa.
      ...brief(stadium), region: /^(?!bra-)[a-z]{3}-/.test(stadium.key) ? null : stadium.region, openedYear: stadium.openedYear, plan: stadium.plan, surface: stadium.surface, source: stadium.source,
      owner: stadium.ownerKind ? { kind: stadium.ownerKind, name: stadium.ownerName! } : null, tenure: home.tenure, rentPercent: Math.round(ground.rent * 100),
      others: [...g.homes.values()].filter((h) => h.stadiumId === stadium.id && h.clubId !== clubId).map((h) => ({ clubId: h.clubId, name: h.club, tenure: h.tenure })),
    },
    shows: accepted.map(offer),
    work: open ? { seats: open.seats, closedSeats: open.closedSeats, startedOn: open.startedOn, readyOn: open.readyOn } : null,
  };
  if (!may.includes('finance.view')) return { ...view, inside: null };

  const games = await homeGames(tx, clubId, c.currentDay, to), asked = await venueRequests(tx, games.map((x) => x.fixtureId));
  // Público de um jogo comum em casa, para comparar os estádios entre si; não é previsão de um jogo.
  const gate: Gate = { home: me, awayReputation: me.reputation, homeForm: null, awayForm: null, friendly: false, luck: .5 }, price = ticketPrice(me);
  const net = (crowd: number, stadiumId: string): string => String(BigInt(crowd) * BigInt(price) * 100n * BigInt(1000 - rentFor(g, clubId, stadiumId)) / 1000n);
  const usual = attendance(gate), wanted = new Set(asked.values());
  const others = substitutes(g, clubId, me.reputation, () => false), options = [...others.slice(0, OPTIONS), ...others.slice(OPTIONS).filter((o) => wanted.has(o.stadium.id))];
  const year = c.currentDay.slice(0, 4), sums = await earned(tx, clubId, `${year}-01-01`, ['events', 'stadium_rental', 'rent']);
  const yearGames = (await homeGamesOf(tx, [me]))(clubId), cash = await balance(tx, clubId, 'cash'), recovering = (await recoveries(tx, [clubId], { open: true })).length > 0;
  const works = open || home.tenure !== 'owner' ? [] : sizesOf(stadium.capacity, me.reputation).map((n) => {
    const p = workPlan(stadium.capacity, n, me.market);
    return { seats: n, closedSeats: p.closedSeats, readyOn: shift(c.currentDay, p.days), costCents: String(p.costCents), yearCents: String(Math.round(workReturn(me, n, yearGames) / 1000) * 100_000), affordable: !recovering && cash >= p.costCents };
  });
  return {
    ...view,
    inside: {
      works,
      nightsPerYear: Math.round(ground.nights), year: { showsCents: String(-(sums.get('events') ?? 0n)), rentalCents: String(-(sums.get('stadium_rental') ?? 0n)), rentCents: String(sums.get('rent') ?? 0n) },
      offers: here.filter((s) => s.answer === null && s.clubId === clubId && s.answerBy >= c.currentDay).map((s) => ({ ...offer(s), feeCents: s.feeCents, answerBy: s.answerBy, games: games.filter((x) => takes(s, x.day)).map((x) => ({ fixtureId: x.fixtureId, day: x.day, opponent: x.opponent })) })),
      games: games.map((x) => ({
        fixtureId: x.fixtureId, day: x.day, opponent: x.opponent, competition: x.competition, neutral: isNeutral(x.regulation, x.stage), blockedByShow: accepted.some((s) => takes(s, x.day)),
        chosen: asked.has(x.fixtureId) ? brief(g.stadiums.get(asked.get(x.fixtureId)!)!) : null,
        busy: options.filter((o) => all.some((s) => s.stadiumId === o.stadium.id && s.answer === 'accepted' && takes(s, x.day))).map((o) => o.stadium.id),
      })),
      usual: { crowd: usual, netCents: net(usual, stadium.id) },
      options: options.map((o) => { const crowd = attendanceAway(gate, o.stadium.capacity, o.distance); return { ...brief(o.stadium), distance: o.distance, rentPercent: rentFor(g, clubId, o.stadium.id) / 10, crowd, netCents: net(crowd, o.stadium.id) }; }),
    },
  };
});

/** Tamanhos de obra oferecidos: a menor, um décimo, um quarto e metade da casa. */
const sizesOf = (capacity: number, reputation: number): number[] => {
  const most = biggestWork(capacity, reputation), near = (n: number): number => Math.min(most, Math.max(STADIUM.minWork, Math.round(n / 100) * 100));
  return most ? [...new Set([STADIUM.minWork, near(capacity * .1), near(capacity * .25), most])].sort((a, b) => a - b) : [];
};

async function manage<T>(db: Db, userId: string, clubId: string, work: (tx: Tx, universeId: string, day: string) => Promise<T>): Promise<T> {
  return inShortTx(db, async (tx) => {
    // Os cargos do clube e depois o universo, como nos contratos: a decisão vale antes ou depois do dia, nunca no meio.
    await lockClubRoles(tx, clubId, 'use');
    const c = await clubControl(tx, clubId);
    if (!c) throw new AppError('club_not_found');
    await mustSee(tx, userId, c.universeId, 'club_not_found');
    if (!(await permissionsOf(tx, userId, clubId)).includes('stadium.manage')) throw new AppError('forbidden');
    return work(tx, c.universeId, (await lockUniverse(tx, c.universeId)).day);
  });
}

/** Aceita ou recusa uma proposta. Repetir a mesma resposta não muda nada; trocar de ideia não é possível: o contrato está assinado. */
export const answerShowOffer = (db: Db, userId: string, clubId: string, showId: string, accept: boolean) => manage(db, userId, clubId, async (tx, universeId, day) => {
  const s = await showById(tx, universeId, showId);
  if (!s || s.clubId !== clubId) throw new AppError('show_not_found');
  const answer = accept ? 'accepted' as const : 'declined' as const;
  if (s.answer === answer) return { answer, replayed: true };
  if (!(await answerShow(tx, clubId, showId, accept, day))) throw new AppError('offer_closed');
  await audit(tx, userId, 'stadium.answer_show', `club:${clubId}`, { showId, answer, startsOn: s.startsOn, feeCents: s.feeCents });
  return { answer, replayed: false };
});

/** Marca um jogo em casa para outro estádio; nulo volta para a casa. Vale se o estádio estiver livre no dia: quem perde a vaga joga na casa ou num substituto. */
export const chooseVenue = (db: Db, userId: string, clubId: string, fixtureId: string, stadiumId: string | null) => manage(db, userId, clubId, async (tx, universeId, day) => {
  const game = (await homeGames(tx, clubId, '-infinity', 'infinity', fixtureId))[0];
  if (!game) throw new AppError('fixture_not_found');
  if (game.day <= day) throw new AppError('venue_unavailable', ['too_late']);
  if (isNeutral(game.regulation, game.stage)) throw new AppError('venue_unavailable', ['neutral']);
  const { grounds: g } = await economy(tx, universeId, day, false), home = g.homes.get(clubId), at = home && g.stadiums.get(home.stadiumId)!;
  const wish = stadiumId === null || stadiumId === at?.id ? null : g.stadiums.get(stadiumId);
  if (!at || wish === undefined || (wish && wish.countryId !== at.countryId)) throw new AppError('stadium_not_found');
  if (wish) {
    if ((await showsBetween(tx, universeId, shift(game.day, -1), shift(game.day, 2))).some((s) => s.stadiumId === wish.id && s.answer === 'accepted' && takes(s, game.day))) throw new AppError('venue_unavailable', ['show']);
    // Quem tem a casa ali, ou pediu antes, tem preferência.
    if ((await tx.query(`SELECT 1 FROM calendar.fixture f JOIN clubs.team t ON t.id = f.home_team_id AND t.category = 'men_first' LEFT JOIN infrastructure.home h ON h.club_id = t.club_id LEFT JOIN infrastructure.venue_request v ON v.fixture_id = f.id
      WHERE f.universe_id = $1 AND f.world_day = $2 AND f.id <> $3 AND coalesce(v.stadium_id, h.stadium_id) = $4 LIMIT 1`, [universeId, game.day, fixtureId, wish.id])).rowCount) throw new AppError('venue_unavailable', ['other_game']);
  }
  await requestVenue(tx, fixtureId, wish?.id ?? null, day);
  await audit(tx, userId, 'stadium.choose_venue', `club:${clubId}`, { fixtureId, stadiumId: wish?.id ?? null });
  return { fixtureId, chosen: wish ? { ...brief(wish), distance: distance(at, wish) } : null };
});

/** Contrata a obra, paga hoje. Uma por vez em cada estádio, só na casa própria. Repetir no mesmo dia não cobra de novo. */
export const orderWork = (db: Db, userId: string, clubId: string, r: { seats: number; costCents: string }) => manage(db, userId, clubId, async (tx, universeId, day) => {
  const { clubs, grounds: g } = await economy(tx, universeId, day, false), home = g.homes.get(clubId);
  if (!home) throw new AppError('stadium_not_found');
  if (home.tenure !== 'owner') throw new AppError('work_unavailable', ['not_owner']);
  const stadium = g.stadiums.get(home.stadiumId)!, open = (await worksOf(tx, universeId, stadium.id)).find((w) => !w.finishedOn);
  if (open?.clubId === clubId && open.startedOn === day && open.seats === r.seats) return { seats: open.seats, readyOn: open.readyOn, costCents: open.costCents, replayed: true };
  if (open) throw new AppError('work_unavailable', ['under_way']);
  if (r.seats % 100 || r.seats < STADIUM.minWork) throw new AppError('invalid_request', ['seats']);
  if (r.seats > biggestWork(stadium.capacity, clubs.get(clubId)!.reputation)) throw new AppError('work_unavailable', ['too_big']);
  const plan = workPlan(stadium.capacity, r.seats, clubs.get(clubId)!.market);
  if (plan.costCents !== BigInt(r.costCents)) throw new AppError('version_conflict', [`cost:${plan.costCents}`]);
  await openAccounts(tx, [clubId]);
  await lockAccounts(tx, [clubId]);
  if ((await recoveries(tx, [clubId], { open: true })).length) throw new AppError('insufficient_funds', ['debt_agreement']);
  if ((await balance(tx, clubId, 'cash')) < plan.costCents) throw new AppError('insufficient_funds');
  await payAndStart(tx, universeId, day, [{ clubId, stadiumId: stadium.id, stadium: stadium.name, plan }]);
  await audit(tx, userId, 'stadium.start_work', `club:${clubId}`, { stadiumId: stadium.id, seats: r.seats, costCents: String(plan.costCents) });
  return { seats: r.seats, readyOn: shift(day, plan.days), costCents: String(plan.costCents), replayed: false };
});
