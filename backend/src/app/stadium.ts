import { inShortTx, type Db, type Tx } from '../platform/db.ts';
import { moodCrowd, moodsOf } from './world/mood.ts';
import { audit } from '../platform/audit.ts';
import { AppError } from '../platform/errors.ts';
import { clubControl, clubHeads } from '../modules/clubs/contract.ts';
import { balance, earned, lockAccounts, openAccounts, recoveries } from '../modules/finance/contract.ts';
import { answerShow, GAMES, sectorPricesOf, setSectorPrices, setTicketPrices, ticketPricesOf, USUAL_SECTOR_PRICES, type SectorPercents, USUAL_PRICES, type GameKind, type TicketPrices, requestVenue, showById, showsBetween, venueRequests, worksOf, WORN_DAYS, orderTenancyEnd, tenancyEnds, agreeRent, offerRent, closeRentOffer, rentOffers, rentNews, type Sectors, type Show, type Stadium, type Work } from '../modules/infrastructure/contract.ts';
import { recentSectors } from '../modules/matches/contract.ts';
import { isNeutral, type Regulation } from '../modules/competitions/contract.ts';
import { lockClubRoles, permissionsOf } from '../modules/permissions/contract.ts';
import { lockUniverse } from '../modules/world/contract.ts';
import { mustSee, snapshot } from './reads.ts';
import { appealOf, attendance, crowdBySector, sectorPriceOf, sectorTakings, gateMoney, gatePrice, type Occasion, ticketPrice, USUAL_SECTORS, type ClubEconomy, type Gate } from './world/economy.ts';
import { economy } from './world/finance.ts';
import { attendanceAway, perSeatCost, betterDrainage, biggestWork, distance, evolutionReturn, worksLoss, expansion, moreServices, newPitch, refit, seatsBySector, sectorsAllowed, STADIUM, type Evolution } from './world/stadium-rules.ts';
import { homeGamesOf, payAndStart } from './world/works.ts';
import { floodRisk } from './world/weather.ts';
import { blocked, closedGrounds, confirmed, groundOf, rentFor, shift, substitutes, takes, type Grounds } from './world/stadiums.ts';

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
      ...brief(stadium), region: /^(?!bra-)[a-z]{3}-/.test(stadium.key) ? null : stadium.region, openedYear: stadium.openedYear, plan: stadium.plan, surface: stadium.surface, sectors: seatsBySector(stadium.capacity, stadium.sectors ?? USUAL_SECTORS), sectorsKnown: stadium.sectors !== null, services: stadium.services, drainage: stadium.drainage, floodPercent: Math.round(floodRisk(stadium.drainage, stadium.country, stadium.region) * 1000) / 10, source: stadium.source,
      owner: stadium.ownerKind ? { kind: stadium.ownerKind, name: stadium.ownerName! } : null, tenure: home.tenure, rentPercent: Math.round(ground.rent * 100),
      others: [...g.homes.values()].filter((h) => h.stadiumId === stadium.id && h.clubId !== clubId).map((h) => ({ clubId: h.clubId, name: h.club, tenure: h.tenure })),
    },
    shows: accepted.map(offer),
    work: open ? { kind: open.kind, surface: open.surface, level: open.level, closed: open.closed, seats: open.seats, closedSeats: open.closedSeats, startedOn: open.startedOn, readyOn: open.readyOn } : null,
  };
  if (!may.includes('finance.view')) return { ...view, inside: null };
  const mood = (await moodsOf(tx, [clubId], c.currentDay)).get(clubId)!, crowdPercent = Math.round((moodCrowd(mood) - 1) * 100);

  const games = await homeGames(tx, clubId, c.currentDay, to), asked = await venueRequests(tx, games.map((x) => x.fixtureId));
  // Público de um jogo comum em casa, para comparar os estádios entre si; não é previsão de um jogo.
  const gate: Gate = { home: me, awayReputation: me.reputation, homeForm: null, awayForm: null, friendly: false, luck: .5 }, price = ticketPrice(me);
  const net = (reais: number, stadiumId: string): string => String(BigInt(reais) * 100n * BigInt(1000 - rentFor(g, clubId, stadiumId)) / 1000n);
  const usual = attendance(gate), wanted = new Set(asked.values());
  const others = substitutes(g, clubId, me.reputation, () => false), options = [...others.slice(0, OPTIONS), ...others.slice(OPTIONS).filter((o) => wanted.has(o.stadium.id))];
  // Jogos de outros clubes que moram aqui de aluguel: o que cada um deve deixar, num dia comum dele.
  const tenants = home.tenure === 'tenant' ? [] : [...g.homes.values()].filter((h) => h.stadiumId === stadium.id && h.tenure === 'tenant'), keepers = g.keepers.get(stadium.id)?.length || 1;
  const guests: { day: string; club: string; opponent: string; rentCents: string }[] = [];
  for (const h of tenants) {
    const rent = rentFrom(g, h.clubId, clubs.get(h.clubId)!, stadium.id, keepers);
    for (const x of await homeGames(tx, h.clubId, c.currentDay, to)) if (!isNeutral(x.regulation, x.stage) && !accepted.some((s) => takes(s, x.day))) guests.push({ day: x.day, club: h.club, opponent: x.opponent, rentCents: String(rent) });
  }
  const year = c.currentDay.slice(0, 4), sums = await earned(tx, clubId, `${year}-01-01`, ['events', 'stadium_rental', 'rent']);
  const yearGames = (await homeGamesOf(tx, [me]))(clubId), money = await purse(tx, clubId), digging = await closedGrounds(tx, c.universeId), shut = (id: string, day: string): boolean => (digging.get(id) ?? '') >= day;
  const mine = home.tenure === 'owner' && !open, show = <T extends Evolution | null>(p: T) => (p && mine ? { ...offerOf(p, me, yearGames, c.currentDay, money), surface: p.surface, level: p.level } : null);
  const works = !mine ? [] : sizesOf(stadium.capacity, me.reputation).map((n) => {
    const { closed: _, ...o } = offerOf(expansion(stadium.capacity, n, me.market, perSeatCost(me, yearGames)), me, yearGames, c.currentDay, money);
    return { seats: n, ...o };
  });
  return {
    ...view,
    inside: {
      mood: { ...mood, crowdPercent }, works, cashCents: String(await balance(tx, clubId, 'cash')),
      evolve: {
        sectors: mine, services: show(moreServices(stadium.capacity, stadium.services, me.market)), drainage: show(betterDrainage(stadium.capacity, stadium.drainage, me.market)),
        pitch: show(newPitch(stadium.capacity, stadium.surface === 'grass' ? 'synthetic' : 'grass', me.market)),
        drainageFloodPercent: stadium.drainage < STADIUM.drainageLevels ? Math.round(floodRisk(stadium.drainage + 1, stadium.country, stadium.region) * 1000) / 10 : null,
      },
      nightsPerYear: Math.round(ground.nights), year: { showsCents: String(-(sums.get('events') ?? 0n)), rentalCents: String(-(sums.get('stadium_rental') ?? 0n)), rentCents: String(sums.get('rent') ?? 0n) },
      tenants: await tenantsOf(tx, g, clubs, clubId, c.currentDay), noticeDays: NOTICE_DAYS,
      rent: await ownRent(tx, g, me, clubId, c.currentDay),
      guests: guests.sort((a, b) => a.day.localeCompare(b.day) || a.club.localeCompare(b.club)), wornDays: WORN_DAYS,
      offers: here.filter((s) => s.answer === null && s.clubId === clubId && s.answerBy >= c.currentDay).map((s) => ({ ...offer(s), feeCents: s.feeCents, answerBy: s.answerBy, games: games.filter((x) => takes(s, x.day)).map((x) => ({ fixtureId: x.fixtureId, day: x.day, opponent: x.opponent })),
        // O que se deixa de ganhar levando esses jogos: o aluguel de outra casa sobre a renda de um dia comum.
        lostCents: String(BigInt(net(gateMoney(gate), stadium.id)) * BigInt(STADIUM.rentPermille * games.filter((x) => takes(s, x.day)).length) / 1000n / 10_000n * 10_000n) })),
      games: games.map((x) => ({
        fixtureId: x.fixtureId, day: x.day, opponent: x.opponent, competition: x.competition, neutral: isNeutral(x.regulation, x.stage), blockedByShow: accepted.some((s) => takes(s, x.day)), blockedByWorks: shut(stadium.id, x.day),
        chosen: asked.has(x.fixtureId) ? brief(g.stadiums.get(asked.get(x.fixtureId)!)!) : null,
        busy: options.filter((o) => shut(o.stadium.id, x.day) || all.some((s) => s.stadiumId === o.stadium.id && s.answer === 'accepted' && takes(s, x.day))).map((o) => o.stadium.id),
      })),
      tickets: pricesOf(gate, (await ticketPricesOf(tx, [clubId])).get(clubId) ?? USUAL_PRICES, (reais) => net(reais, stadium.id)),
      sectorPrices: (await sectorPricesOf(tx, c.universeId)).get(clubId) ?? USUAL_SECTOR_PRICES,
      recent: await recentSectors(tx, clubId, 3),
      sectorQuotes: sectorQuotes(gate, (await ticketPricesOf(tx, [clubId])).get(clubId)?.league ?? 100, (await sectorPricesOf(tx, c.universeId)).get(clubId) ?? USUAL_SECTOR_PRICES, (reais) => net(reais, stadium.id)),
      usual: { crowd: usual, netCents: net(gateMoney(gate), stadium.id) },
      options: options.map((o) => { const crowd = attendanceAway(gate, o.stadium.capacity, o.distance); return { ...brief(o.stadium), distance: o.distance, rentPercent: rentFor(g, clubId, o.stadium.id) / 10, crowd, netCents: net(crowd * price, o.stadium.id) }; }),
    },
  };
});

/** Aviso que o inquilino recebe antes de ter de sair. */
const NOTICE_DAYS = 30;
/** Aluguel que um inquilino deixa num dia comum dele, na parte que cabe a cada quem administra, em centavos. */
const rentFrom = (g: Grounds, clubId: string, them: ClubEconomy, stadiumId: string, keepers: number): bigint =>
  BigInt(gateMoney({ home: them, awayReputation: them.reputation, homeForm: null, awayForm: null, friendly: false, luck: .5 })) * 100n * BigInt(rentFor(g, clubId, stadiumId)) / 1000n / BigInt(keepers) / 10_000n * 10_000n;

/** Quem joga de aluguel no estádio que o clube administra: quanto rende e para onde iria se o contrato acabasse. */
async function tenantsOf(tx: Tx, g: Grounds, clubs: ReadonlyMap<string, ClubEconomy>, clubId: string, day: string) {
  const home = g.homes.get(clubId)!, stadium = g.stadiums.get(home.stadiumId)!, keepers = g.keepers.get(stadium.id) ?? [];
  const list = home.tenure === 'tenant' ? [] : [...g.homes.values()].filter((h) => h.stadiumId === stadium.id && h.tenure === 'tenant');
  if (!list.length) return [];
  const ends = await tenancyEnds(tx, stadium.id), offers = await rentOffers(tx, stadium.id, day);
  return list.map((h) => {
    const them = clubs.get(h.clubId)!, end = ends.get(h.clubId), to = end ? g.stadiums.get(end.toStadiumId)! : substitutes(g, h.clubId, them.reputation, () => false)[0]?.stadium;
    const reason = h.control === 'human' ? 'human' as const : keepers.length > 1 ? 'shared' as const : !to ? 'nowhere' as const : null;
    return { clubId: h.clubId, name: h.club, rentCents: String(rentFrom(g, h.clubId, them, stadium.id, keepers.length || 1)), endsOn: end?.endsOn ?? null, movesTo: to?.name ?? null, blocked: reason,
      talk: keepers.length > 1 || end ? null : talkOf(g, h.clubId, them, stadium.id, offers.get(h.clubId), clubId) };
  }).sort((a, b) => a.name.localeCompare(b.name));
}

/** O aluguel de hoje e a proposta que espera, do ponto de vista de quem olha. */
const talkOf = (g: Grounds, tenantId: string, them: ClubEconomy, stadiumId: string, offer: { permille: number; by: string; answerBy: string } | undefined, viewer: string) => ({
  // A bilheteria de um jogo comum do inquilino: a tela diz o que cada ponto a mais ou a menos muda.
  gateCents: String(BigInt(gateMoney({ home: them, awayReputation: them.reputation, homeForm: null, awayForm: null, friendly: false, luck: .5 })) * 100n),
  percent: rentFor(g, tenantId, stadiumId) / 10, offer: offer ? { percent: offer.permille / 10, mine: offer.by === viewer, answerBy: offer.answerBy } : null,
});
/** Do lado do inquilino. Estádio com mais de um clube no comando não negocia: nenhum deles responde pelos outros. */
async function ownRent(tx: Tx, g: Grounds, me: ClubEconomy, clubId: string, day: string) {
  const home = g.homes.get(clubId)!;
  if (home.tenure !== 'tenant' || (g.keepers.get(home.stadiumId)?.length ?? 0) > 1) return null;
  return talkOf(g, clubId, me, home.stadiumId, (await rentOffers(tx, home.stadiumId, day)).get(clubId), clubId);
}

/** Os dois lados de um contrato de aluguel, vistos por quem age. landlord nulo: dono público ou privado, sem clube no comando. */
async function lease(tx: Tx, universeId: string, day: string, clubId: string, tenantId: string) {
  const { grounds: g } = await economy(tx, universeId, day, false), home = g.homes.get(tenantId), keepers = home ? g.keepers.get(home.stadiumId) ?? [] : [];
  const mine = clubId === tenantId, landlord = keepers[0] ?? null;
  if (!home || home.tenure !== 'tenant' || (!mine && landlord?.clubId !== clubId)) throw new AppError('tenancy_unavailable', ['not_tenant']);
  if (keepers.length > 1) throw new AppError('tenancy_unavailable', ['shared']);
  if ((await tenancyEnds(tx, home.stadiumId)).has(tenantId)) throw new AppError('tenancy_unavailable', ['leaving']);
  return { g, home, mine, other: mine ? landlord : home, offer: (await rentOffers(tx, home.stadiumId, day)).get(tenantId) };
}

/** Propõe outro aluguel. Quem é do computador responde na hora; pessoa tem alguns dias. */
export const proposeRent = (db: Db, userId: string, clubId: string, tenantId: string, percent: number) => manage(db, userId, clubId, async (tx, universeId, day) => {
  const { g, home, mine, other, offer } = await lease(tx, universeId, day, clubId, tenantId), permille = Math.round(percent * 10);
  if (permille < STADIUM.rentMin || permille > STADIUM.rentMax) throw new AppError('invalid_request', ['percent']);
  if (permille === rentFor(g, tenantId, home.stadiumId)) return { status: 'agreed' as const, percent, minimum: null, ownerName: null };
  // Quem propõe o que o outro lado já tinha oferecido está aceitando.
  const taken = offer && offer.by !== clubId && offer.permille === permille;
  const deal = { universeId, clubId: tenantId, stadiumId: home.stadiumId, permille };
  const status = taken || (other?.control !== 'human' && (mine ? permille >= STADIUM.rentFloor : permille <= STADIUM.rentCeiling)) ? 'agreed' as const : other?.control === 'human' ? 'pending' as const : 'refused' as const;
  if (status === 'agreed') await agreeRent(tx, deal);
  if (status === 'pending') await offerRent(tx, { ...deal, by: clubId, answerBy: shift(day, STADIUM.rentAnswerDays) });
  await audit(tx, userId, 'stadium.propose_rent', `club:${clubId}`, { tenantId, percent, status });
  // Recusa do computador: diz o mínimo (quem aluga) ou o máximo (quem cede) que ele aceita, para a pessoa saber onde tentar.
  // Quem decide do lado do computador: o clube que administra, ou o dono público do estádio.
  const who = other?.club ?? g.stadiums.get(home.stadiumId)?.ownerName ?? null;
  return { status, percent, minimum: status === 'refused' ? (mine ? STADIUM.rentFloor : STADIUM.rentCeiling) / 10 : null, ownerName: status === 'refused' ? who : null };
});

export const answerRent = (db: Db, userId: string, clubId: string, tenantId: string, accept: boolean) => manage(db, userId, clubId, async (tx, universeId, day) => {
  const { home, offer } = await lease(tx, universeId, day, clubId, tenantId);
  if (!offer || offer.by === clubId) throw new AppError('offer_closed');
  await closeRentOffer(tx, tenantId, home.stadiumId, accept, day);
  await audit(tx, userId, 'stadium.answer_rent', `club:${clubId}`, { tenantId, percent: offer.permille / 10, accept });
  return { status: accept ? 'agreed' as const : 'refused' as const, percent: offer.permille / 10, minimum: null, ownerName: null };
});

/** O que o Início mostra: proposta que espera resposta e o resultado das que este clube fez. Só para quem decide sobre o estádio. */
export const clubRentNews = (db: Db, userId: string, clubId: string) => snapshot(db, async (tx) => {
  const c = (await clubHeads(tx, [clubId]))[0];
  if (!c) throw new AppError('club_not_found');
  await mustSee(tx, userId, c.universeId, 'club_not_found');
  if (!(await permissionsOf(tx, userId, clubId)).includes('stadium.manage')) throw new AppError('forbidden');
  return { news: (await rentNews(tx, clubId, c.currentDay)).map(({ permille, ...n }) => ({ ...n, percent: permille / 10 })) };
});

/** Encerra o contrato de um inquilino, com aviso. Só quem administra o estádio sozinho, e só com clube do computador. */
export const endTenancy = (db: Db, userId: string, clubId: string, tenantId: string) => manage(db, userId, clubId, async (tx, universeId, day) => {
  const { clubs, grounds: g } = await economy(tx, universeId, day, false), home = g.homes.get(clubId);
  if (!home) throw new AppError('stadium_not_found');
  const tenant = (await tenantsOf(tx, g, clubs, clubId, day)).find((t) => t.clubId === tenantId);
  if (!tenant) throw new AppError('tenancy_unavailable', ['not_tenant']);
  if (tenant.endsOn) return { endsOn: tenant.endsOn, movesTo: tenant.movesTo!, replayed: true };
  if (tenant.blocked) throw new AppError('tenancy_unavailable', [tenant.blocked]);
  const to = substitutes(g, tenantId, clubs.get(tenantId)!.reputation, () => false)[0]!.stadium, endsOn = shift(day, NOTICE_DAYS);
  await orderTenancyEnd(tx, { universeId, clubId: tenantId, stadiumId: home.stadiumId, toStadiumId: to.id, day, endsOn });
  await audit(tx, userId, 'stadium.end_tenancy', `club:${clubId}`, { tenantId, endsOn, stadium: to.name });
  return { endsOn, movesTo: to.name, replayed: false };
});

/** Um jogo típico de cada tipo, para mostrar o efeito do preço. */
const TYPICAL: Record<GameKind, Occasion> = {
  regional: { kind: 'regional', stage: null, progress: .5 }, league: { kind: 'league', stage: null, progress: .5 }, cup: { kind: 'cup', stage: null, progress: .5 },
  continental: { kind: 'continental', stage: null, progress: .5 }, decisive: { kind: 'cup', stage: 'semifinal', progress: .5 },
};
const PERCENTS = Array.from({ length: 16 }, (_, i) => 50 + i * 10);
const pricesOf = (gate: Gate, now: TicketPrices, net: (reais: number) => string) => GAMES.map((kind) => ({
  kind, percent: now[kind], options: PERCENTS.map((percent) => { const g = { ...gate, appeal: appealOf(TYPICAL[kind]), price: percent / 100 }; return { percent, priceCents: String(gatePrice(g) * 100), crowd: attendance(g), netCents: net(gateMoney(g)) }; }),
}));
/** O efeito do preço de um setor num jogo de liga ao preço salvo, mexendo só nele. */
const sectorQuotes = (gate: Gate, league: number, saved: SectorPercents, net: (reais: number) => string) => (['popular', 'standard', 'premium', 'box'] as const).map((sector) => ({
  sector, options: PERCENTS.map((percent) => {
    const g: Gate = { ...gate, appeal: appealOf(TYPICAL.league), price: league / 100, home: { ...gate.home, sectorPrices: { ...saved, [sector]: percent } } };
    const s = crowdBySector(g, attendance(g))[sector];
    return { percent, priceCents: String(sectorPriceOf(g, sector) * 100), crowd: s.sold, seats: s.seats, netCents: net(sectorTakings(g, sector)) };
  }),
}));
/** Vale do próximo jogo em diante. */
export const chooseTicketPrices = (db: Db, userId: string, clubId: string, prices: TicketPrices, sectors?: SectorPercents) => manage(db, userId, clubId, async (tx, universeId) => {
  await setTicketPrices(tx, universeId, clubId, prices);
  if (sectors) await setSectorPrices(tx, universeId, clubId, sectors);
  await audit(tx, userId, 'stadium.ticket_prices', `club:${clubId}`, { ...prices, ...(sectors ? { sectors } : {}) });
  return sectors ? { prices, sectors } : { prices };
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
  if (accept && ((await closedGrounds(tx, universeId)).get(s.stadiumId) ?? '') >= blocked(s).from) throw new AppError('work_unavailable', ['under_way']);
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
    if (((await closedGrounds(tx, universeId)).get(wish.id) ?? '') >= game.day) throw new AppError('venue_unavailable', ['under_way']);
    if ((await showsBetween(tx, universeId, shift(game.day, -1), shift(game.day, 2))).some((s) => s.stadiumId === wish.id && s.answer === 'accepted' && takes(s, game.day))) throw new AppError('venue_unavailable', ['show']);
    // Quem tem a casa ali, ou pediu antes, tem preferência.
    if ((await tx.query(`SELECT 1 FROM calendar.fixture f JOIN clubs.team t ON t.id = f.home_team_id AND t.category = 'men_first' LEFT JOIN infrastructure.home h ON h.club_id = t.club_id LEFT JOIN infrastructure.venue_request v ON v.fixture_id = f.id
      WHERE f.universe_id = $1 AND f.world_day = $2 AND f.id <> $3 AND coalesce(v.stadium_id, h.stadium_id) = $4 LIMIT 1`, [universeId, game.day, fixtureId, wish.id])).rowCount) throw new AppError('venue_unavailable', ['other_game']);
  }
  await requestVenue(tx, fixtureId, wish?.id ?? null, day);
  await audit(tx, userId, 'stadium.choose_venue', `club:${clubId}`, { fixtureId, stadiumId: wish?.id ?? null });
  return { fixtureId, chosen: wish ? { ...brief(wish), distance: distance(at, wish) } : null };
});

/** O que se pede: o tipo da obra e o que ela traz. costCents: o preço que a pessoa viu. */
export type WorkOrder = { costCents: string } & ({ kind: 'expand'; seats: number } | ({ kind: 'sectors' } & Percents) | { kind: 'services' } | { kind: 'pitch'; surface: 'grass' | 'synthetic' } | { kind: 'drainage' });
/** Por cento dos lugares; o resto são cadeiras comuns. */
export interface Percents { popular: number; premium: number; box: number }
const toSectors = (p: Percents): Sectors => ({ popular: p.popular * 10, premium: p.premium * 10, box: p.box * 10 });

function planOf(stadium: Stadium, market: number, reputation: number, r: WorkOrder, perSeat = 0): Evolution {
  const n = stadium.capacity, refuse = (why: string): never => { throw new AppError('work_unavailable', [why]); };
  switch (r.kind) {
    case 'expand':
      if (r.seats % 100 || r.seats < STADIUM.minWork) throw new AppError('invalid_request', ['seats']);
      return r.seats > biggestWork(n, reputation) ? refuse('too_big') : expansion(n, r.seats, market, perSeat);
    case 'sectors': {
      const to = toSectors(r);
      if (!sectorsAllowed(to)) throw new AppError('invalid_request', ['sectors']);
      return refit(n, stadium.sectors, to, market) ?? refuse('too_big');
    }
    case 'services': return moreServices(n, stadium.services, market) ?? refuse('best_already');
    case 'pitch': return r.surface === stadium.surface ? refuse('best_already') : newPitch(n, r.surface, market);
    case 'drainage': return betterDrainage(n, stadium.drainage, market) ?? refuse('best_already');
  }
}
const same = (a: Pick<Work, 'kind' | 'seats' | 'sectors' | 'surface' | 'level'>, b: Evolution): boolean =>
  a.kind === b.kind && a.seats === b.seats && a.surface === b.surface && a.level === b.level && (['popular', 'premium', 'box'] as const).every((k) => a.sectors?.[k] === b.sectors?.[k]);

/** Preço e efeito de uma divisão dos lugares, sem contratar nada. option nulo: não dá para fazer de uma vez, ou nada muda. */
export const quoteSectors = (db: Db, userId: string, clubId: string, want: Percents) => snapshot(db, async (tx) => {
  const c = (await clubHeads(tx, [clubId]))[0];
  if (!c) throw new AppError('club_not_found');
  await mustSee(tx, userId, c.universeId, 'club_not_found');
  if (!(await permissionsOf(tx, userId, clubId)).includes('finance.view')) throw new AppError('forbidden');
  const { clubs, grounds: g } = await economy(tx, c.universeId, c.currentDay, false), home = g.homes.get(clubId), me = clubs.get(clubId)!, to = toSectors(want);
  if (!home) throw new AppError('stadium_not_found');
  if (home.tenure !== 'owner') throw new AppError('work_unavailable', ['not_owner']);
  if (!sectorsAllowed(to)) throw new AppError('invalid_request', ['sectors']);
  const stadium = g.stadiums.get(home.stadiumId)!, plan = refit(stadium.capacity, stadium.sectors, to, me.market);
  if (!plan) return { option: null };
  const money = await purse(tx, clubId), games = (await homeGamesOf(tx, [me]))(clubId);
  return { option: { ...offerOf(plan, me, games, c.currentDay, money), capacity: stadium.capacity + plan.seats, seats: seatsBySector(stadium.capacity + plan.seats, to) } };
});

/** O que o clube pode gastar em obra hoje; nada durante um acordo de dívida. */
const purse = async (tx: Tx, clubId: string): Promise<bigint> => ((await recoveries(tx, [clubId], { open: true })).length ? -1n : balance(tx, clubId, 'cash'));
const offerOf = (p: Evolution, me: ClubEconomy, games: number, day: string, money: bigint) => ({
  closedSeats: p.closedSeats, closed: p.closed, readyOn: shift(day, p.days), costCents: String(p.costCents), yearCents: String(Math.round(evolutionReturn(me, p, games) / 1000) * 100_000), gameCents: String(Math.round(evolutionReturn(me, p, games) / games / 100) * 10_000), homeGames: games, lostCents: String(Math.round(worksLoss(me, p, games) / 1000) * 100_000), affordable: money >= p.costCents,
});

/** Contrata a obra, paga hoje. Uma por vez em cada estádio, só na casa própria. Repetir no mesmo dia não cobra de novo. */
export const orderWork = (db: Db, userId: string, clubId: string, r: WorkOrder) => manage(db, userId, clubId, async (tx, universeId, day) => {
  const { clubs, grounds: g } = await economy(tx, universeId, day, false), home = g.homes.get(clubId);
  if (!home) throw new AppError('stadium_not_found');
  if (home.tenure !== 'owner') throw new AppError('work_unavailable', ['not_owner']);
  const stadium = g.stadiums.get(home.stadiumId)!, me = clubs.get(clubId)!, open = (await worksOf(tx, universeId, stadium.id)).find((w) => !w.finishedOn);
  const yearGames = (await homeGamesOf(tx, [me]))(clubId);
  if (open) {
    // A casa já está com os lugares da obra fechados: o mesmo pedido se reconhece na casa de antes dela.
    const again = open.clubId === clubId && open.startedOn === day && open.costCents === r.costCents && same(open, planOf({ ...stadium, capacity: stadium.capacity + open.closedSeats }, me.market, me.reputation, r, perSeatCost(me, yearGames)));
    if (again) return { kind: open.kind, seats: open.seats, readyOn: open.readyOn, costCents: open.costCents, replayed: true };
    throw new AppError('work_unavailable', ['under_way']);
  }
  const plan = planOf(stadium, me.market, me.reputation, r, perSeatCost(me, yearGames)), readyOn = shift(day, plan.days);
  if (plan.costCents !== BigInt(r.costCents)) throw new AppError('version_conflict', [`cost:${plan.costCents}`]);
  // Show assinado não se desfaz: o campo só fecha depois dele.
  if (plan.closed && (await confirmed(tx, universeId, day, readyOn)).some((s) => s.stadiumId === stadium.id)) throw new AppError('work_unavailable', ['show']);
  await openAccounts(tx, [clubId]);
  await lockAccounts(tx, [clubId]);
  if ((await recoveries(tx, [clubId], { open: true })).length) throw new AppError('insufficient_funds', ['debt_agreement']);
  if ((await balance(tx, clubId, 'cash')) < plan.costCents) throw new AppError('insufficient_funds');
  await payAndStart(tx, universeId, day, [{ clubId, stadiumId: stadium.id, stadium: stadium.name, plan }]);
  await audit(tx, userId, 'stadium.start_work', `club:${clubId}`, { stadiumId: stadium.id, kind: plan.kind, seats: plan.seats, costCents: String(plan.costCents) });
  return { kind: plan.kind, seats: plan.seats, readyOn, costCents: String(plan.costCents), replayed: false };
});
