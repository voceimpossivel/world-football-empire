// Regras de estádio: shows, aluguel e público fora de casa. Funções puras; só contas exatas em qualquer máquina (raiz quadrada é uma delas).
import { attendance, fanBase, gateMoney, gatePrice, permille, rawDemandOf, SECTOR_NAMES, SECTORS, SEATS_NEEDED, stadiumUpkeep, SYNTHETIC_PITCH, USUAL_SECTORS, type ClubEconomy, type Gate, type Sector } from './economy.ts';
import type { Sectors, ShowKind, WorkKind } from '../../modules/infrastructure/contract.ts';

/** Tudo que se calibra está aqui. São estimativas do jogo; o valor dos shows foi conferido com notícias (docs/ESTADIOS_REAIS.md). */
export const STADIUM = {
  /** Parte da bilheteria, em milésimos, que fica com quem cede o estádio: aluguel e operação do dia. */
  rentPermille: 350,
  /** Faixa em que o aluguel pode ser combinado; clube do computador (e dono público) aceita receber de rentFloor para cima e pagar até rentCeiling. Estimativas. */
  rentMin: 150, rentMax: 500, rentFloor: 320, rentCeiling: 380, rentAnswerDays: 14,
  /** Noites de show por ano numa cidade de um milhão de pessoas; cresce com a potência 3/4 da população. */
  cityNights: 7,
  /** Abaixo disto não há show de estádio. */
  minCapacity: 8000,
  /** Lugares que cada show pede; abaixo disso o show do estádio é nacional. */
  showSeats: { international: 25_000, festival: 15_000 },
  /** Aluguel por lugar e por noite, em reais, antes do tamanho do mercado do país. */
  seatFee: { national: 22, international: 38, festival: 28 } satisfies Record<ShowKind, number>,
  /** Dias de montagem antes da primeira noite e de limpeza depois da última. */
  setupDays: 2, cleanupDays: 1,
  /** Quantos dias o clube tem para responder. */
  answerDays: 14,
  /** Torcida que acompanha o time a outro estádio, conforme a distância. */
  follow: { city: .95, region: .8, country: .6 },
  /** Um clube da IA procura estádio maior quando a casa cabe menos que esta parte da torcida e o visitante tem esta reputação. */
  smallHome: .3, bigVisitor: 72, demandChance: .2, demandGain: 1.3,
  /** Parte das noites que vira receita: algumas propostas são recusadas por causa de jogo. */
  acceptedNights: .85,
  /** Obra: custo por lugar novo, em reais, antes do tamanho do mercado. Escolhido para que, onde a torcida passa bem da casa, a obra se pague em poucas temporadas de jogo (mediana de 5 anos); é bem menos que o custo real. */
  seatCost: 6000,
  /** Arquibancada simples de estádio pequeno é bem mais barata: o preço por lugar vai do menor ao maior conforme o tamanho da casa. */
  smallSeatCost: 1200, smallHouse: 8000, bigHouse: 40_000,
  /** Lugares de uma obra: o mínimo, a maior parte da casa e o teto do estádio. */
  minWork: 500, maxWork: .5, maxCapacity: 120_000,
  /** Dias de obra: um tanto fixo e mais um dia a cada tantos lugares. */
  workDays: 150, seatsPerDay: 50,
  /** Lugares fechados durante a obra, sobre os novos, e o máximo da casa. */
  closedPerSeat: .5, maxClosed: .15,
  /** Clube da IA: chance por mês de pensar em obra, parte da casa que amplia, anos em que o gasto precisa voltar, parte da receita anual que fica em caixa e empréstimos, sobre a receita, com que ainda se constrói. */
  workChance: 1 / 12, aiWork: .25, payback: 11, workReserve: .2, workLoans: .5,
  /** A drenagem não rende: a IA só a faz com tantas vezes o preço dela em dinheiro livre. */
  drainageSpare: 10,
  /** Nova divisão dos lugares: custo por lugar que entra em cada setor, em reais; até onde cada setor vai, em milésimos; a maior parte da casa que muda por vez; dias fixos e lugares por dia. */
  sectorCost: { popular: 400, standard: 1200, premium: 4000, box: 19_000 } satisfies Record<Sector, number>,
  sectorMost: { popular: 600, premium: 250, box: 100 }, sectorChange: .4, sectorDays: 60, sectorSeatsPerDay: 100,
  /** Serviços: custo de um nível por lugar da casa, dias e parte da casa fechada. */
  serviceCost: 600, smallServiceCost: 60, serviceDays: 90, serviceClosed: .05, serviceLevels: 3,
  /** Gramado e drenagem: uma parte fixa e outra por lugar da casa (campo de estádio grande é mais caro de fazer), em reais, e os dias sem jogo. Conferido com a imprensa: sintético de R$ 4 a 12 milhões, em cerca de dois meses. */
  pitch: { synthetic: SYNTHETIC_PITCH, grass: { fixed: 1_000_000, seat: 40, days: 45 } }, drainage: { fixed: 1_500_000, seat: 60, days: 45 }, drainageLevels: 3,
  /** Noites de show a mais em gramado sintético, que não morre debaixo do palco. */
  syntheticShows: 1.1,
} as const;


/** Noites de show por ano na cidade inteira. */
export function cityNights(people: number | null): number {
  if (!people) return 0;
  const root = Math.sqrt(people / 1e6);
  return STADIUM.cityNights * root * Math.sqrt(root);
}
interface Place { city: string | null; region: string | null; countryId: string; cityPeople: number | null; capacity: number; surface?: 'grass' | 'synthetic' }
export const cityOf = (s: Omit<Place, 'capacity' | 'cityPeople' | 'surface'>): string => `${s.countryId}/${s.region ?? ''}/${s.city ?? ''}`;
/** Noites por ano de cada estádio: as da cidade, divididas pela lotação. Estádio pequeno demais fica sem. */
export function nightsPerYear<S extends Place & { id: string }>(stadiums: readonly S[]): Map<string, number> {
  const seats = new Map<string, number>(), big = stadiums.filter((s) => s.capacity >= STADIUM.minCapacity);
  for (const s of big) seats.set(cityOf(s), (seats.get(cityOf(s)) ?? 0) + s.capacity);
  // Uma casa sozinha numa metrópole não faz show todo dia: no máximo 24 noites.
  return new Map(big.map((s) => [s.id, Math.min(24, cityNights(s.cityPeople) * s.capacity / seats.get(cityOf(s))! * (s.surface === 'synthetic' ? STADIUM.syntheticShows : 1))]));
}
const KINDS: readonly (readonly [ShowKind, number])[] = [['national', .6], ['international', .85], ['festival', 1]];
const fits = (kind: ShowKind, capacity: number): ShowKind => (kind !== 'national' && capacity < STADIUM.showSeats[kind] ? 'national' : kind);
export const showKind = (draw: number, capacity: number): ShowKind => fits(KINDS.find(([, p]) => draw < p)![0], capacity);
/** Em reais, por noite. luck em [0, 1). */
export const nightFee = (kind: ShowKind, capacity: number, market: number, luck: number): number => capacity * STADIUM.seatFee[kind] * market * (.75 + luck * .5);
/** Receita anual de shows que um administrador pode esperar. */
export const expectedShows = (nights: number, capacity: number, market: number): number =>
  nights * STADIUM.acceptedNights * capacity * market * KINDS.reduce((sum, [kind, until], i) => sum + STADIUM.seatFee[fits(kind, capacity)] * (until - (KINDS[i - 1]?.[1] ?? 0)), 0);

export type Distance = keyof typeof STADIUM.follow;
export const distance = (from: Omit<Place, 'capacity' | 'cityPeople' | 'surface'>, to: Omit<Place, 'capacity' | 'cityPeople' | 'surface'>): Distance =>
  cityOf(from) === cityOf(to) && from.city !== null ? 'city' : from.region !== null && from.region === to.region && from.countryId === to.countryId ? 'region' : 'country';
/** Público do mandante em estádio que não é a casa: vai quem iria à casa ou, se ela é pequena para a torcida, mais gente; nem todos viajam. */
export function attendanceAway(g: Gate, venueCapacity: number, d: Distance): number {
  const fans = Math.max(g.home.capacity ?? 0, fanBase(g.home.reputation));
  return Math.min(venueCapacity, Math.floor(attendance({ ...g, home: { ...g.home, capacity: Math.round(fans), sectors: null, added: 0 } }) * STADIUM.follow[d]));
}

/** De 0 na casa pequena a 1 na grande. */
const bigness = (capacity: number): number => Math.min(1, Math.max(0, (capacity - STADIUM.smallHouse) / (STADIUM.bigHouse - STADIUM.smallHouse)));
export const seatCost = (capacity: number): number => Math.round(STADIUM.smallSeatCost + (STADIUM.seatCost - STADIUM.smallSeatCost) * bigness(capacity));
/** O preço dos bares sobe devagar no começo: casa média ainda vende pouco por lugar. Raiz quadrada é exata em qualquer máquina. */
const serviceCost = (capacity: number): number => Math.round(STADIUM.smallServiceCost + (STADIUM.serviceCost - STADIUM.smallServiceCost) * bigness(capacity) * Math.sqrt(bigness(capacity)));
export interface WorkPlan { seats: number; closedSeats: number; days: number; /** Em centavos. */ costCents: bigint }
/** O que custa e quanto demora ter mais lugares. */
/** Anos de renda de um lugar cheio que custa o lugar novo (coordenador: cerca de 8). */
export const PER_SEAT_YEARS = 5;
/** Renda de um lugar cheio em todos os jogos em casa, em reais por ano, ao preço do próprio clube. */
export const fullSeatYear = (c: ClubEconomy, homeGames: number): number => {
  const g: Gate = { home: c, awayReputation: c.reputation, homeForm: null, awayForm: null, friendly: false, luck: .5 } as Gate;
  return gatePrice(g) * homeGames;
};
/** Custo por lugar em reais: PER_SEAT_YEARS vezes a renda de um lugar cheio. Sem ele, o custo segue o porte do estádio. */
export const perSeatCost = (c: ClubEconomy, homeGames: number): number => PER_SEAT_YEARS * fullSeatYear(c, homeGames);
export const workPlan = (capacity: number, seats: number, market: number, perSeat = 0): WorkPlan => ({
  seats, closedSeats: Math.floor(Math.min(seats * STADIUM.closedPerSeat, capacity * STADIUM.maxClosed)), days: STADIUM.workDays + Math.ceil(seats / STADIUM.seatsPerDay),
  costCents: perSeat ? BigInt(Math.max(1, Math.round(seats * perSeat * 100))) : BigInt(Math.max(1, Math.round(seats * seatCost(capacity) * market / 1000))) * 100_000n,
});
/** Maior obra que o estádio aceita, em centenas de lugares, sem passar do que a torcida do clube pede; 0 quando nem a menor cabe. */
export const biggestWork = (capacity: number, reputation: number): number => {
  const most = Math.floor(Math.min(Math.max(capacity * STADIUM.maxWork, STADIUM.minWork), STADIUM.maxCapacity - capacity, SEATS_NEEDED * fanBase(reputation) - capacity) / 100) * 100;
  return most >= STADIUM.minWork ? most : 0;
};
/** Quanto muda o ano do clube, em reais, com a casa diferente: bilheteria de jogos comuns, menos a manutenção. */
export function yearChange(c: ClubEconomy, change: Partial<ClubEconomy>, homeGames: number): number {
  const year = (x: ClubEconomy): number => gateMoney({ home: x, awayReputation: x.reputation, homeForm: null, awayForm: null, friendly: false, luck: .5 }) * homeGames - stadiumUpkeep(x);
  return year({ ...c, ...change }) - year(c);
}
/** Quanto rendem por ano mais estes lugares. */
/** Procura que a casa atual não atende, por jogo, em lugares: só quem ficaria de fora compra lugar novo. */
/** Jogos da temporada por grau de atração (1 normal, clássico, final) e a fração deles. Estimativa. */
export const SPARE_GAMES: readonly (readonly [number, number])[] = [[1, .8], [1.3, .15], [1.6, .05]];
export const spareSeats = (c: ClubEconomy): number => {
  const g: Gate = { home: c, awayReputation: c.reputation, homeForm: null, awayForm: null, friendly: false, luck: .5 } as Gate;
  return SPARE_GAMES.reduce((sum, [appeal, share]) => sum + share * Math.max(0, rawDemandOf({ ...g, appeal }) - 1) * (c.capacity ?? 0), 0);
};
/** Quanto os lugares novos rendem por ano no próprio clube: preço do dia vezes os jogos vezes os lugares que a procura excedente enche. Em reais. */
export const workReturn = (c: ClubEconomy, seats: number, homeGames: number): number => {
  const g: Gate = { home: c, awayReputation: c.reputation, homeForm: null, awayForm: null, friendly: false, luck: .5 } as Gate;
  return gatePrice(g) * homeGames * Math.min(seats, spareSeats(c));
};
/** Obra que a direção da IA quer, em centenas de lugares: até onde a torcida enche, um quarto da casa por vez. 0: nenhuma compensa. */
export function wantedWork(c: ClubEconomy, homeGames: number): number {
  const room = Math.floor(Math.min(Math.max(STADIUM.minWork, (c.capacity ?? 0) * STADIUM.aiWork), biggestWork(c.capacity ?? 0, c.reputation)) / 100) * 100;
  if (room < STADIUM.minWork) return 0;
  return Number(workPlan(c.capacity!, room, c.market, perSeatCost(c, homeGames)).costCents) / 100 <= workReturn(c, room, homeGames) * STADIUM.payback ? room : 0;
}
/**
 * Melhoria que a direção da IA faz quando não há o que ampliar: serviços que se pagam no prazo, ou, sobrando muito, um campo que escoa melhor.
 * spare: dinheiro livre em centavos.
 */
export function wantedUpgrade(c: ClubEconomy, homeGames: number, drainage: number, spare: number): Evolution | null {
  const services = moreServices(c.capacity!, c.services ?? 0, c.market);
  if (services && Number(services.costCents) <= spare && Number(services.costCents) / 100 <= evolutionReturn(c, services, homeGames) * STADIUM.payback) return services;
  const field = betterDrainage(c.capacity!, drainage, c.market);
  return field && Number(field.costCents) * STADIUM.drainageSpare <= spare ? field : null;
}
/** A parte da obra que o dinheiro livre paga, em centenas de lugares; 0 quando nem a menor cabe. spare em centavos. */
export function affordableWork(capacity: number, seats: number, market: number, spare: number, perSeat = 0): number {
  const most = Math.min(seats, Math.floor(seats * spare / Number(workPlan(capacity, seats, market, perSeat).costCents) / 100) * 100);
  return most >= STADIUM.minWork ? most : 0;
}

/** Obra de qualquer tipo. closed: sem jogo nem show até a entrega. */
export interface Evolution extends WorkPlan { kind: WorkKind; closed: boolean; sectors: Sectors | null; surface: 'grass' | 'synthetic' | null; level: number | null }
const PLAIN = { seats: 0, closedSeats: 0, closed: false, sectors: null, surface: null, level: null };
const price = (reais: number): bigint => BigInt(Math.max(1, Math.round(reais / 1000))) * 100_000n;
export const expansion = (capacity: number, seats: number, market: number, perSeat = 0): Evolution => ({ ...PLAIN, ...workPlan(capacity, seats, market, perSeat), kind: 'expand' });

/** Lugares de cada setor. As cadeiras comuns ficam com a sobra do arredondamento. */
export function seatsBySector(capacity: number, s: Sectors): Record<Sector, number> {
  const n = (k: keyof Sectors): number => Math.round(capacity * s[k] / 1000), popular = n('popular'), premium = n('premium'), box = n('box');
  return { popular, standard: capacity - popular - premium - box, premium, box };
}
const spaceOf = (s: Sectors): number => { const share = permille(s); return SECTOR_NAMES.reduce((sum, k) => sum + share[k] * SECTORS[k].space, 0); };
export const sectorsAllowed = (s: Sectors): boolean => (['popular', 'premium', 'box'] as const).every((k) => Number.isInteger(s[k]) && s[k] >= 0 && s[k] <= STADIUM.sectorMost[k]);
/** Nova divisão no mesmo espaço: camarote toma o lugar de várias cadeiras. Fecha o que sai até ficar pronto. Nulo: nada muda, ou é mais do que se mexe de uma vez. */
export function refit(capacity: number, from: Sectors | null, to: Sectors, market: number): Evolution | null {
  const old = from ?? USUAL_SECTORS, after = Math.floor(capacity * spaceOf(old) / spaceOf(to)), was = seatsBySector(capacity, old), will = seatsBySector(after, to);
  const gone = SECTOR_NAMES.reduce((n, k) => n + Math.max(0, was[k] - will[k]), 0), cost = SECTOR_NAMES.reduce((n, k) => n + Math.max(0, will[k] - was[k]) * STADIUM.sectorCost[k], 0);
  if (!cost || gone > capacity * STADIUM.sectorChange || after > Math.max(capacity, STADIUM.maxCapacity)) return null;
  return { ...PLAIN, kind: 'sectors', sectors: to, seats: after - capacity, closedSeats: gone, days: STADIUM.sectorDays + Math.ceil(gone / STADIUM.sectorSeatsPerDay), costCents: price(cost * seatCost(capacity) / STADIUM.seatCost * market) };
}
export const moreServices = (capacity: number, level: number, market: number): Evolution | null => (level >= STADIUM.serviceLevels ? null
  : { ...PLAIN, kind: 'services', level: level + 1, closedSeats: Math.floor(capacity * STADIUM.serviceClosed), days: STADIUM.serviceDays, costCents: price(capacity * serviceCost(capacity) * market) });
export const newPitch = (capacity: number, surface: 'grass' | 'synthetic', market: number): Evolution =>
  ({ ...PLAIN, kind: 'pitch', surface, closed: true, days: STADIUM.pitch[surface].days, costCents: price((STADIUM.pitch[surface].fixed + capacity * STADIUM.pitch[surface].seat) * market) });
export const betterDrainage = (capacity: number, level: number, market: number): Evolution | null => (level >= STADIUM.drainageLevels ? null
  : { ...PLAIN, kind: 'drainage', level: level + 1, closed: true, days: STADIUM.drainage.days, costCents: price((STADIUM.drainage.fixed + capacity * STADIUM.drainage.seat) * market) });
/**
 * Quanto o clube deixa de arrecadar até a obra ficar pronta, em reais: os jogos em casa do período, com menos lugares ou, de estádio fechado,
 * levados a outra casa da cidade, onde nem todos vão e o dono fica com o aluguel.
 */
export function worksLoss(c: ClubEconomy, e: Evolution, homeGames: number): number {
  const gate = (x: ClubEconomy): number => gateMoney({ home: x, awayReputation: x.reputation, homeForm: null, awayForm: null, friendly: false, luck: .5 });
  const lost = e.closed ? gate(c) * (1 - STADIUM.follow.city * (1 - STADIUM.rentPermille / 1000)) : Math.max(0, gate(c) - gate({ ...c, capacity: (c.capacity ?? 0) - e.closedSeats }));
  return lost * homeGames * e.days / 365;
}
/** Quanto a obra pronta rende por ano, em reais. A drenagem não rende: evita campo alagado. */
export function evolutionReturn(c: ClubEconomy, e: Evolution, homeGames: number): number {
  if (e.kind === 'drainage') return 0;
  if (e.kind === 'services') return yearChange(c, { services: e.level! }, homeGames);
  if (e.kind === 'pitch') return yearChange(c, { synthetic: e.surface === 'synthetic' }, homeGames) + (c.shows ?? 0) * ((e.surface === 'synthetic' ? STADIUM.syntheticShows : 1 / STADIUM.syntheticShows) - 1);
  return yearChange(c, { capacity: (c.capacity ?? 0) + e.seats, added: (c.added ?? 0) + (e.kind === 'expand' ? e.seats : 0), sectors: e.sectors ?? c.sectors ?? null }, homeGames);
}
