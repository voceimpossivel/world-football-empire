// Regras de estádio: shows, aluguel e público fora de casa. Funções puras; só contas exatas em qualquer máquina (raiz quadrada é uma delas).
import { attendance, type Gate } from './economy.ts';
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
} as const;

/** Lugares que o tamanho do clube pede, a mesma conta com que o gerador dá estádio a quem não tem. */
export const fanBase = (reputation: number): number => 2500 + reputation * reputation * 7.5;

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
