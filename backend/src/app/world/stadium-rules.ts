// Regras de estádio: shows, aluguel e público fora de casa. Funções puras; só contas exatas em qualquer máquina (raiz quadrada é uma delas).
import { attendance, fanBase, SEATS_NEEDED, stadiumUpkeep, ticketPrice, type ClubEconomy, type Gate } from './economy.ts';
import type { ShowKind } from '../../modules/infrastructure/contract.ts';

/** Tudo que se calibra está aqui. São estimativas do jogo; o valor dos shows foi conferido com notícias (docs/ESTADIOS_REAIS.md). */
export const STADIUM = {
  /** Parte da bilheteria, em milésimos, que fica com quem cede o estádio: aluguel e operação do dia. */
  rentPermille: 350,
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
  /** Obra: custo por lugar novo, em reais, antes do tamanho do mercado. Escolhido para um grande clube recuperar o gasto em cerca de 15 anos, o prazo que o Liverpool previa para o Anfield. */
  seatCost: 10_000,
  /** Lugares de uma obra: o mínimo, a maior parte da casa e o teto do estádio. */
  minWork: 500, maxWork: .5, maxCapacity: 120_000,
  /** Dias de obra: um tanto fixo e mais um dia a cada tantos lugares. */
  workDays: 150, seatsPerDay: 50,
  /** Lugares fechados durante a obra, sobre os novos, e o máximo da casa. */
  closedPerSeat: .5, maxClosed: .15,
  /** Clube da IA: chance por mês de pensar em obra, parte da casa que amplia, anos em que o gasto precisa voltar, parte da receita anual que fica em caixa e empréstimos, sobre a receita, com que ainda se constrói. */
  workChance: 1 / 12, aiWork: .25, payback: 18, workReserve: .2, workLoans: .5,
} as const;


/** Noites de show por ano na cidade inteira. */
export function cityNights(people: number | null): number {
  if (!people) return 0;
  const root = Math.sqrt(people / 1e6);
  return STADIUM.cityNights * root * Math.sqrt(root);
}
interface Place { city: string | null; region: string | null; countryId: string; cityPeople: number | null; capacity: number }
export const cityOf = (s: Omit<Place, 'capacity' | 'cityPeople'>): string => `${s.countryId}/${s.region ?? ''}/${s.city ?? ''}`;
/** Noites por ano de cada estádio: as da cidade, divididas pela lotação. Estádio pequeno demais fica sem. */
export function nightsPerYear<S extends Place & { id: string }>(stadiums: readonly S[]): Map<string, number> {
  const seats = new Map<string, number>(), big = stadiums.filter((s) => s.capacity >= STADIUM.minCapacity);
  for (const s of big) seats.set(cityOf(s), (seats.get(cityOf(s)) ?? 0) + s.capacity);
  // Uma casa sozinha numa metrópole não faz show todo dia: no máximo 24 noites.
  return new Map(big.map((s) => [s.id, Math.min(24, cityNights(s.cityPeople) * s.capacity / seats.get(cityOf(s))!)]));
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
export const distance = (from: Omit<Place, 'capacity' | 'cityPeople'>, to: Omit<Place, 'capacity' | 'cityPeople'>): Distance =>
  cityOf(from) === cityOf(to) && from.city !== null ? 'city' : from.region !== null && from.region === to.region && from.countryId === to.countryId ? 'region' : 'country';
/** Público do mandante em estádio que não é a casa: vai quem iria à casa ou, se ela é pequena para a torcida, mais gente; nem todos viajam. */
export function attendanceAway(g: Gate, venueCapacity: number, d: Distance): number {
  const fans = Math.max(g.home.capacity ?? 0, fanBase(g.home.reputation));
  return Math.min(venueCapacity, Math.floor(attendance({ ...g, home: { ...g.home, capacity: Math.round(fans) } }) * STADIUM.follow[d]));
}

export interface WorkPlan { seats: number; closedSeats: number; days: number; /** Em centavos. */ costCents: bigint }
/** O que custa e quanto demora ter mais lugares. */
export const workPlan = (capacity: number, seats: number, market: number): WorkPlan => ({
  seats, closedSeats: Math.floor(Math.min(seats * STADIUM.closedPerSeat, capacity * STADIUM.maxClosed)), days: STADIUM.workDays + Math.ceil(seats / STADIUM.seatsPerDay),
  costCents: BigInt(Math.max(1, Math.round(seats * STADIUM.seatCost * market / 1000))) * 100_000n,
});
/** Maior obra que o estádio aceita, em centenas de lugares, sem passar do que a torcida do clube pede; 0 quando nem a menor cabe. */
export const biggestWork = (capacity: number, reputation: number): number => {
  const most = Math.floor(Math.min(Math.max(capacity * STADIUM.maxWork, STADIUM.minWork), STADIUM.maxCapacity - capacity, SEATS_NEEDED * fanBase(reputation) - capacity) / 100) * 100;
  return most >= STADIUM.minWork ? most : 0;
};
/** Quanto a obra rende por ano em reais: bilheteria de jogos comuns em casa, menos a manutenção. */
export function workReturn(c: ClubEconomy, seats: number, homeGames: number): number {
  const year = (x: ClubEconomy): number => attendance({ home: x, awayReputation: x.reputation, homeForm: null, awayForm: null, friendly: false, luck: .5 }) * ticketPrice(x) * homeGames - stadiumUpkeep(x);
  return year({ ...c, capacity: (c.capacity ?? 0) + seats }) - year(c);
}
/** Obra que a direção da IA quer, em centenas de lugares: até onde a torcida enche, um quarto da casa por vez. 0: nenhuma compensa. */
export function wantedWork(c: ClubEconomy, homeGames: number): number {
  const room = Math.floor(Math.min(Math.max(STADIUM.minWork, (c.capacity ?? 0) * STADIUM.aiWork), biggestWork(c.capacity ?? 0, c.reputation)) / 100) * 100;
  if (room < STADIUM.minWork) return 0;
  return Number(workPlan(c.capacity!, room, c.market).costCents) / 100 <= workReturn(c, room, homeGames) * STADIUM.payback ? room : 0;
}
/** A parte da obra que o dinheiro livre paga, em centenas de lugares; 0 quando nem a menor cabe. spare em centavos. */
export function affordableWork(capacity: number, seats: number, market: number, spare: number): number {
  const most = Math.min(seats, Math.floor(seats * spare / Number(workPlan(capacity, seats, market).costCents) / 100) * 100);
  return most >= STADIUM.minWork ? most : 0;
}
