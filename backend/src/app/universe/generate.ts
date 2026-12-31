import type { Opening, regulations } from '../../modules/competitions/contract.ts';
import { Rng } from './rng.ts';
import { CULTURES, freshWord, namePool, personName, plain, shortCode, type Culture, type NamePool } from './names.ts';

export const POSITIONS = ['GK', 'RB', 'CB', 'LB', 'DM', 'CM', 'AM', 'RW', 'LW', 'ST'] as const;
export type Position = (typeof POSITIONS)[number];
export const PROFILES = ['developer', 'buyer', 'seller', 'indebted', 'investor', 'traditional', 'rebuilding', 'conservative'] as const;
export type Profile = (typeof PROFILES)[number];
export const CATEGORIES = ['men_first', 'men_u20', 'men_u17', 'men_u15'] as const;
export type Category = (typeof CATEGORIES)[number];
/** O sub-15 é opcional: universos criados antes dele, e os de teste, não o têm. */
export type PerCategory<T> = Record<Exclude<Category, 'men_u15'>, T> & { men_u15?: T };
export const ATTRIBUTES = ['pace', 'acceleration', 'stamina', 'strength', 'passing', 'dribbling', 'finishing', 'tackling', 'positioning', 'goalkeeping', 'composure'] as const;
export type Attributes = Record<(typeof ATTRIBUTES)[number], number>;

export interface UniverseConfig {
  countries: number; confederations: number; divisions: number; clubsPerDivision: number;
  /** Sem men_u15, nenhum clube tem sub-15, e o sub-17 recebe garotos de 15 anos. */
  squads: PerCategory<number>;
  /** Primeiro dia do universo; o ano é a temporada. */
  startDay: string;
}
export const defaultUniverse: UniverseConfig = {
  countries: 6, confederations: 2, divisions: 2, clubsPerDivision: 14, squads: { men_first: 24, men_u20: 20, men_u17: 20, men_u15: 18 }, startDay: '2027-01-10',
};
/** Dois países, 16 clubes e 800 atletas: para testes com banco. */
export const smallUniverse: UniverseConfig = {
  countries: 2, confederations: 2, divisions: 2, clubsPerDivision: 4, squads: { men_first: 18, men_u20: 16, men_u17: 16 }, startDay: '2027-01-10',
};

export interface PlayerPlan {
  /** Índices em plan.countries e plan.clubs. */
  country: number; club: number; category: Category;
  fullName: string; birthDate: string; foot: 'left' | 'right' | 'both'; heightCm: number;
  position: Position; secondary: Position[]; attributes: Attributes;
  contract: { from: string; until: string; wageCents: bigint };
  /** Opinião do próprio clube sobre atletas da base. É uma faixa com erro de observação; não existe valor verdadeiro. */
  estimate?: { low: number; high: number; confidence: number };
  /** Nome de uma pessoa real, de fonte pública. Sem isto, é inventado. */
  origin?: 'public';
}
export interface ClubPlan {
  country: number; name: string; shortName: string; reputation: number; profile: Profile; primaryColor: string; secondaryColor: string;
  /** Nulo só em clube real, quando nenhuma fonte diz. */
  city: string | null; foundedYear: number | null; stadium: string | null; capacity: number | null;
  /** Equipes que o clube tem; sem isto, todas. */
  categories?: readonly Category[];
  opening: { account: string; cents: bigint }[];
  origin?: 'public';
  /** Só em clube real. */
  region?: string; foundedOn?: string; history?: { text: string; source: string }; idols?: IdolPlan[]; coach?: string;
}
/** Ex-atleta de verdade. fromYear e toYear só quando uma fonte os confirma. */
export interface IdolPlan { name: string; line: 'GK' | 'DF' | 'MF' | 'FW'; fromYear?: number; toYear?: number; deceased?: boolean; /** Item da Wikidata que confirma quem é. */ wikidata?: string }
export interface LeaguePlan { country: number; name: string; category: Category; tier: number; clubs: number[]; /** Quantos sobem e caem; sem isto, um a cada sete. */ slots?: number; /** Divisão disputada em fases, com regulamento próprio. */ regulation?: regulations.Published; /** Campeonato já em andamento: placares e pontos perdidos, por clube. Sem placares, só o segundo turno é jogado, do zero. Quem não entra por "clubes" vem no fim da lista. */ underway?: { played: [number, number, number, number][]; deductions: [number, number][] } }
export interface RuleSetPlan { category: Category; name: string; version: number; halfSeconds: number; maxSubstitutions: number; length: number; width: number }
interface Regions { oeste: number[]; leste: number[] }
export interface UniversePlan {
  generator: 1; seed: string; config: UniverseConfig; season: string;
  /** Mundo menor: só o Brasil e os vizinhos, sem torneios de seleções. */
  small?: boolean;
  confederations: { name: string }[];
  countries: { confederation: number; code: string; name: string }[];
  clubs: ClubPlan[]; players: PlayerPlan[]; leagues: LeaguePlan[]; ruleSets: RuleSetPlan[];
  /** Copas nacionais em fases, com regulamento próprio e os clubes de cada caminho de entrada, no lugar da copa do jogo. */
  cups?: { country: number; name: string; /** Estado, num estadual. */ region?: string; regulation: regulations.Published; pools: Record<string, number[]> }[];
  /** De onde saem os nomes dos treinadores; sem isto, da cultura de cada país. */
  names?: NamePool;
  /** Países em que os treinadores saem de outra lista de nomes. */
  abroad?: { names: NamePool; countries: number[] }[];
  /** Janelas de transferência de um país, no lugar das do jogo, com os mesmos códigos. */
  windows?: { country: number; code: string; opens: string; closes: string }[];
  /** Torneios entre países: os caminhos ausentes são preenchidos por outro torneio. */
  continental?: { name: string; regulation: regulations.Published; pools: Record<string, number[]> }[];
  /** Torneios da Uefa já em andamento, do mais importante ao menos importante. Os placares e jogos citam cada clube pela posição na lista, a partir de 1. */
  /** Na ordem do sorteio. */
  concacaf?: { fase1: number[]; oitavas: number[] };
  /** Na ordem da tabela de cada região. */
  afc?: { elite: Regions; dois: Regions };
  /** Grupo a grupo, na ordem da tabela. */
  caf?: { campeoes: number[]; confederacao: number[] };
  uefa?: { regulation: regulations.Published; clubs: number[]; opening: Opening }[];
  /** Clubes da Recopa: o campeão da Libertadores e o da Sul-Americana do ano anterior. */
  recopa?: [number, number];
}

export const RULES: RuleSetPlan[] = [
  { category: 'men_first', name: 'Liga profissional', version: 1, halfSeconds: 2700, maxSubstitutions: 5, length: 105, width: 68 },
  { category: 'men_u20', name: 'Liga sub-20', version: 1, halfSeconds: 2700, maxSubstitutions: 7, length: 102, width: 66 },
  { category: 'men_u17', name: 'Liga sub-17', version: 1, halfSeconds: 2400, maxSubstitutions: 9, length: 100, width: 64 },
  { category: 'men_u15', name: 'Liga sub-15', version: 1, halfSeconds: 2100, maxSubstitutions: 9, length: 100, width: 64 },
];
/** Categorias que os clubes deste universo têm. */
export const categoriesIn = (config: UniverseConfig): Category[] => CATEGORIES.filter((c) => config.squads[c]);
export const rulesOf = (config: UniverseConfig): RuleSetPlan[] => RULES.filter((r) => config.squads[r.category]);
const ORDINALS = ['Primeira', 'Segunda', 'Terceira', 'Quarta'];

const clamp = (n: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, Math.round(n)));
const iso = (year: number, dayOfYear: number): string => new Date(Date.UTC(year, 0, dayOfYear)).toISOString().slice(0, 10);

// ===== atleta =====
// Distância de cada atributo ao nível geral do atleta: pace, acceleration, stamina, strength, passing, dribbling, finishing, tackling, positioning, goalkeeping, composure.
export const SHAPE: Record<Position, readonly number[]> = {
  GK: [-18, -14, -20, 0, -12, -28, -38, -34, 2, 9, 3],
  RB: [6, 5, 7, -3, 0, 0, -16, 5, 2, 0, -2], LB: [6, 5, 7, -3, 0, 0, -16, 5, 2, 0, -2],
  CB: [-5, -7, -1, 10, -5, -13, -20, 10, 8, 0, 1], DM: [-4, -4, 6, 4, 4, -3, -13, 8, 6, 0, 3],
  CM: [-2, -1, 6, -1, 8, 2, -6, 1, 3, 0, 4], AM: [0, 3, 0, -7, 8, 9, 3, -14, -1, 0, 4],
  RW: [9, 10, 2, -8, 1, 9, 1, -14, -3, 0, -1], LW: [9, 10, 2, -8, 1, 9, 1, -14, -3, 0, -1],
  ST: [4, 3, -1, 4, -5, 1, 13, -22, 5, 0, 3],
};
const HEIGHT: Record<Position, readonly [number, number]> = {
  GK: [190, 4.2], RB: [177, 4.8], CB: [187, 4.2], LB: [177, 4.8], DM: [182, 4.8], CM: [179, 4.8], AM: [176, 5], RW: [175, 5], LW: [175, 5], ST: [183, 6],
};
const NEAR: Record<Position, readonly Position[]> = {
  GK: [], RB: ['CB', 'LB', 'RW'], CB: ['DM', 'RB', 'LB'], LB: ['CB', 'RB', 'LW'], DM: ['CM', 'CB'], CM: ['DM', 'AM'],
  AM: ['CM', 'RW', 'LW', 'ST'], RW: ['LW', 'AM', 'ST'], LW: ['RW', 'AM', 'ST'], ST: ['RW', 'LW', 'AM'],
};
// Um time titular completo primeiro; depois os reservas de cada setor.
const OUTFIELD: readonly Position[] = ['RB', 'CB', 'CB', 'LB', 'DM', 'CM', 'AM', 'RW', 'LW', 'ST', 'CB', 'ST', 'CM', 'RB', 'LB', 'DM', 'RW', 'CB', 'LW', 'AM', 'CM'];
export const FIRST_AGES = [3, 4, 6, 7, 8, 9, 9, 9, 9, 8, 8, 7, 6, 5, 4, 3, 2, 1, 1].map((n, i) => [18 + i, n] as const);

export function squadPositions(size: number, category: Category): Position[] {
  const keepers = category === 'men_first' ? 3 : 2;
  return Array.from({ length: size }, (_, i) => (i < keepers ? 'GK' : OUTFIELD[(i - keepers) % OUTFIELD.length]!));
}

/** De um atleta real de que se sabe algo: quanto do sorteio fica (1 é tudo) e quanto da perda física da idade vale. */
export interface Known { noise: number; wear: number }

function attributes(r: Rng, p: Position, level: number, age: number, height: number, { noise, wear }: Known = { noise: 1, wear: 1 }): Attributes {
  // Dois eixos de estilo dão perfis diferentes a atletas do mesmo nível e posição.
  const physical = r.gauss() * 3.5 * noise, technical = r.gauss() * 3.5 * noise, tall = height - HEIGHT[p][0];
  const slow = Math.max(0, age - 29) * wear, young = Math.max(0, 20 - age), wise = Math.min(5, (age - 25) * .7);
  const adjust = [
    physical - slow * 1.3, physical - slow * 1.4 - tall * .25, physical - slow * .8 - young, -physical * .5 + tall * .5 - young * 1.5,
    technical, technical - slow * .4, technical * .5, -technical * .5, wise, 0, wise,
  ];
  const out = {} as Attributes;
  for (const [i, a] of ATTRIBUTES.entries())
    out[a] = a === 'goalkeeping' && p !== 'GK' ? r.int(3, 18) : clamp(level + SHAPE[p][i]! + adjust[i]! + r.gauss() * 3.2 * noise, 1, 99);
  return out;
}

export interface ClubMind { index: number; country: number; profile: Profile; reputation: number; tier: number; foundedYear: number; revenue: number }
interface Origin { pool: NamePool; confederation: number }
export type Draft = Omit<PlayerPlan, 'contract'> & { level: number; age: number };

/** Entre milhares de inventados num mundo com clubes reais, sempre sai algum sorteio extremo; com este teto, nenhum chega ao nível dos melhores do mundo. */
export const LUCK = 1.4;

/** Nível médio que um clube costuma reunir no profissional, e o ganho de quem forma melhor na base. */
export const clubLevel = (reputation: number, profile: Profile): number => 40 + reputation * .36 + (profile === 'rebuilding' ? -2 : 0);
export const academyBonus = (profile: Profile): number => (profile === 'developer' ? 4 : profile === 'seller' ? 2 : 0);
/** Peso de um atleta na folha do clube e o piso mensal em reais de cada categoria. */
export function wageWeight(level: number, age: number): number {
  const q = Math.max(level, 10) / 50;
  return q * q * q * q * q * (age < 21 ? .6 : age > 33 ? .85 : 1);
}
export const WAGE_FLOOR: Record<Category, number> = { men_first: 1500, men_u20: 700, men_u17: 300, men_u15: 150 };
/** Teto da bolsa de quem ainda não fez 16 anos, em vezes o que é comum na equipe: abaixo disso é formação, não salário de profissional. */
export const STIPEND = 1.5;
/** No primeiro dia do ano, quem faz esta idade no ano ainda não tem 16 completos. Quem faz 14 no ano ainda tem 13, e por isso não entra em clube nenhum. */
export const TRAINEE = 16;

/** Um atleta com posição, idade e nível já decididos. age é a idade que completa em `year`; country é onde nasceu. */
export function draftPlayer(r: Rng, a: { country: number; club: number; category: Category; position: Position; age: number; level: number; academy: number; /** Altura verdadeira, em vez da sorteada. */ height?: number; known?: Known }, year: number, names: NamePool, used: Set<string>): Draft {
  const { position, age, level } = a, [mean, deviation] = HEIGHT[position];
  const drawn = clamp(mean + r.gauss() * deviation - (age < 18 ? [9, 6, 3, 1][age - 14]! : 0), position === 'GK' ? 178 : 160, 206), heightCm = a.height ?? drawn;
  const near = NEAR[position];
  const secondary = r.shuffle(near).slice(0, near.length ? r.weighted([[0, 45], [1, 38], [2, 17]] as const) : 0);
  // Lateral joga do lado do pé bom; ponta, hoje, muitas vezes joga com o pé trocado.
  const lefty = ({ LB: .9, LW: .35, RB: .04, RW: .45 } as Partial<Record<Position, number>>)[position] ?? .22;
  // O clube vê o nível de hoje e a idade; o resto é palpite, e quem forma melhor arrisca faixas mais estreitas.
  const spread = 6 + Math.max(0, 20 - age) * 1.5 - a.academy * .5 + r.unit() * 3;
  const centre = level + (21 - age) * 3 + r.gauss() * 5;
  const low = clamp(centre - spread, 1, 90);
  return {
    country: a.country, club: a.club, category: a.category, fullName: personName(r, names, used),
    birthDate: iso(year - age, r.int(1, 365)), foot: r.chance(.06) ? 'both' : r.chance(lefty) ? 'left' : 'right', heightCm, position, secondary,
    attributes: attributes(r, position, level, age, heightCm, a.known), level, age,
    ...(a.category === 'men_first' ? {} : { estimate: { low, high: clamp(centre + spread, low + 1, 99), confidence: clamp((.85 - spread * .035) * 100, 10, 90) / 100 } }),
  };
}

export function squad(r: Rng, club: ClubMind, category: Category, config: UniverseConfig, year: number, origins: Origin[], usedNames: Set<string>, /** Quanto os atletas do elenco se afastam do nível do clube, e o sorteio de cada um. */ spread = 5.5, known?: Known): Draft[] {
  const base = clubLevel(club.reputation, club.profile), academy = academyBonus(club.profile);
  const abroad = origins.map((o, i) => [i, i === club.country ? 0 : o.confederation === origins[club.country]!.confederation ? 3 : 1] as const);
  const foreignRate = category === 'men_u17' || category === 'men_u15' || origins.length < 2 ? 0 : category === 'men_u20' ? .03
    : .05 + club.reputation * .001 + (club.profile === 'buyer' || club.profile === 'investor' ? .05 : 0);
  const seen = new Map<Position, number>();
  return squadPositions(config.squads[category]!, category).map((position) => {
    const depth = seen.get(position) ?? 0;
    seen.set(position, depth + 1);
    let age: number, level: number;
    if (category === 'men_first') {
      const draw = (): number => r.weighted(FIRST_AGES);
      age = draw();
      if (['developer', 'seller', 'rebuilding'].includes(club.profile) && r.chance(.4)) age = Math.min(age, draw());
      if (['traditional', 'conservative'].includes(club.profile) && r.chance(.2)) age = Math.max(age, draw());
      if (position === 'GK') age = Math.min(39, age + r.int(0, 3));
      level = base + (age < 21 ? (age - 21) * 1.5 : age > 33 ? (33 - age) * .8 : 0);
    } else {
      age = category === 'men_u20' ? r.weighted([[17, 1], [18, 4], [19, 5], [20, 5]] as const) : category === 'men_u15' ? 15 : r.weighted(config.squads.men_u15 ? [[16, 5], [17, 6]] as const : [[15, 3], [16, 6], [17, 8]] as const);
      level = category === 'men_u20' ? base * .84 + academy - (20 - age) * 2.5 : base * .7 + academy - (17 - age) * 3;
    }
    const luck = r.gauss();
    level += (depth === 0 ? 2 : depth === 1 ? -1 : -3) + (known ? clamp(luck, -LUCK, LUCK) : luck) * spread;
    const country = age >= 18 && r.chance(foreignRate) ? r.weighted(abroad) : club.country;
    return draftPlayer(r, { country, club: club.index, category, position, age, level, academy, ...(known ? { known } : {}) }, year, origins[country]!.pool, usedNames);
  });
}

/** Divide a folha pelo nível de cada um e fixa os prazos. A soma acompanha a receita do clube, não o contrário. */
export function sign(r: Rng, players: (Draft & Pick<PlayerPlan, 'origin'>)[], club: ClubMind, category: Category, year: number): PlayerPlan[] {
  const share = category === 'men_first' ? .55 + (club.profile === 'indebted' ? .1 : club.profile === 'conservative' ? -.08 : 0) : category === 'men_u20' ? .03 : category === 'men_u17' ? .01 : .004;
  const floor = WAGE_FLOOR[category];
  const weights = players.map(({ level, age }) => wageWeight(level, age) * r.range(.85, 1.2));
  const total = weights.reduce((a, b) => a + b, 0), wages = weights.map((w) => Math.max(floor, club.revenue * share / 12 * w / total));
  const limit = STIPEND * [...wages].sort((a, b) => a - b)[Math.floor((wages.length - 1) / 2)]!;
  return players.map(({ level: _, age, ...p }, i) => {
    const wage = age <= TRAINEE ? Math.min(limit, wages[i]!) : wages[i]!;
    const youth = category !== 'men_first';
    // Ninguém entrou no clube antes dos 14 anos nem antes de o clube existir.
    const joined = Math.max(year - Math.min(r.int(0, youth ? 2 : 6), r.int(0, 6)), year - age + (youth ? 15 : 16), club.foundedYear);
    return {
      ...p,
      contract: {
        from: joined < year && r.chance(.4) ? iso(joined, 182) : `${joined}-01-01`,
        until: `${year + r.weighted(youth ? [[1, 3], [2, 4], [3, 3]] as const : [[1, 28], [2, 32], [3, 25], [4, 12], [5, 3]] as const)}-01-01`,
        wageCents: BigInt(Math.round(wage / 10)) * 1000n,
      },
    };
  });
}

// ===== clube =====
const COLORS = ['#C8102E', '#0B3D91', '#FFFFFF', '#111111', '#0A7D3B', '#F2C400', '#6A1B9A', '#E8641B', '#7B1E2B', '#5BB3E4', '#00786B', '#5A3A22', '#D94F8A', '#8A9096'];

export function profileOf(r: Rng, reputation: number, tier: number, founded: number, year: number): Profile {
  const old = year - founded;
  return r.weighted([
    ['developer', 14], ['seller', reputation < 60 ? 14 : 6], ['buyer', reputation > 58 ? 16 : 3], ['investor', old < 70 ? 14 : 4],
    ['traditional', old > 90 && reputation > 50 ? 26 : 0], ['indebted', 11], ['rebuilding', tier > 1 && reputation > 48 ? 22 : 6], ['conservative', 14],
  ] as const);
}

/** Dívida usual de cada perfil, em anos de receita. */
export const DEBT: Record<Profile, number> = { developer: .15, buyer: .45, seller: .25, indebted: 1.3, investor: .1, traditional: .5, rebuilding: .6, conservative: .02 };
/** owed: dívida de abertura já decidida, como fração da receita; sem ela, sai do perfil e de um sorteio. */
export function openingEntries(r: Rng, club: ClubMind, capacity: number, payroll: bigint, owed?: number): ClubPlan['opening'] {
  const months = { developer: 4, buyer: 4, seller: 5, indebted: 2, investor: 8, traditional: 3, rebuilding: 3, conservative: 7 }[club.profile];
  const reais = (n: number): bigint => BigInt(Math.round(n / 1000)) * 100_000n;
  const cash = payroll * BigInt(months) + reais(club.revenue * r.range(.02, .06));
  const stadium = reais(capacity * r.range(900, 1800)), loans = reais(club.revenue * (owed ?? DEBT[club.profile] * r.range(.7, 1.3)));
  // Dívida maior que os bens deixa o patrimônio negativo, isto é, a débito.
  return [{ account: 'cash', cents: cash }, { account: 'stadium', cents: stadium }, { account: 'loans', cents: -loans }, { account: 'equity', cents: loans - cash - stadium }]
    .filter((e) => e.cents !== 0n);
}

function check(c: UniverseConfig): void {
  const ok = (name: string, v: number, lo: number, hi: number): void => {
    if (!Number.isInteger(v) || v < lo || v > hi) throw new RangeError(`${name} deve ser um inteiro entre ${lo} e ${hi}`);
  };
  ok('countries', c.countries, 1, 24); ok('confederations', c.confederations, 1, c.countries);
  ok('divisions', c.divisions, 1, ORDINALS.length); ok('clubsPerDivision', c.clubsPerDivision, 2, 24);
  for (const k of CATEGORIES) if (k !== 'men_u15' || c.squads[k] !== undefined) ok(`squads.${k}`, c.squads[k]!, 16, 40);
  if (!/^\d{4}-\d\d-\d\d$/.test(c.startDay) || new Date(`${c.startDay}T00:00:00Z`).toJSON()?.slice(0, 10) !== c.startDay) throw new RangeError('startDay deve ser uma data AAAA-MM-DD');
  ok('ano de startDay', Number(c.startDay.slice(0, 4)), 1950, 2150);
}

/** Puro: mesma configuração e semente, mesmo plano, byte a byte. */
/** As culturas do universo, na ordem em que os países as recebem. */
export function geography(seed: string) {
  const root = new Rng(`wfe-universe-1/${seed}`), geo = root.fork('geography');
  return { root, geo, cultures: geo.shuffle(CULTURES) };
}

export function generateUniverse(config: UniverseConfig, seed: number | bigint | string): UniversePlan {
  check(config);
  if (typeof seed === 'number' && !Number.isSafeInteger(seed) || !/^\d{1,19}$/.test(String(seed))) throw new RangeError('a semente deve ser um inteiro não negativo');
  const canonical = BigInt(seed).toString();
  const { root, geo, cultures: order } = geography(canonical), year = Number(config.startDay.slice(0, 4));
  const places = new Set<string>(), codes = new Set<string>(), clubCodes = new Set<string>(), stadiums = new Set<string>(), people = new Set<string>();

  // Passando do número de culturas, o país usa só parte dos sons: soa parente, não igual.
  const cultures = Array.from({ length: config.countries }, (_, i): Culture => {
    const k = order[i % order.length]!;
    return i < order.length ? k : { ...k, onsets: geo.shuffle(k.onsets).slice(0, 12), family: geo.shuffle(k.family).slice(0, 7), city: geo.shuffle(k.city).slice(0, 5) };
  });
  const confederations = Array.from({ length: config.confederations }, (_, i) => ({ name: `Confederação de ${freshWord(geo, cultures[i]!, cultures[i]!.country, places)}` }));
  const countries = cultures.map((k, i) => {
    const name = freshWord(geo, k, k.country, places);
    return { confederation: i % config.confederations, code: shortCode(geo, name, codes), name };
  });
  const headcount = config.divisions * config.clubsPerDivision * (config.squads.men_first + config.squads.men_u20 + config.squads.men_u17 + (config.squads.men_u15 ?? 0));
  const size = (n: number, lo: number, hi: number): number => Math.round(Math.min(hi, Math.max(lo, n)));
  const origins = cultures.map((k, i): Origin => ({
    confederation: countries[i]!.confederation, pool: namePool(root.fork(`people/${i}`), k, size(headcount / 9, 60, 200), size(headcount / 3, 150, 600)),
  }));

  const clubs: ClubPlan[] = [], players: PlayerPlan[] = [], leagues: LeaguePlan[] = [];
  for (const [ci, country] of countries.entries()) {
    const r = root.fork(`country/${ci}`), k = cultures[ci]!, n = config.divisions * config.clubsPerDivision;
    const strength = r.range(-6, 6), wealth = r.range(.75, 1.3);
    const cities = Array.from({ length: Math.max(2, Math.ceil(n * .72)) }, () => `${r.chance(.15) ? `${r.pick(k.cityPrefix)} ` : ''}${freshWord(r, k, k.city, places)}`);
    // Ranking de força do país. As primeiras cidades são as maiores: têm os clubes mais fortes e os clássicos locais.
    const reputations = Array.from({ length: n }, (_, i) => clamp(80 - i * (52 / Math.max(1, n - 1)) + strength + r.gauss() * 4, 12, 95)).sort((a, b) => b - a);
    // Queda histórica: em cada fronteira, às vezes um clube forte está na divisão de baixo.
    for (let d = 1; d < config.divisions; d++) if (r.chance(.7)) {
      const edge = d * config.clubsPerDivision, reach = Math.min(3, config.clubsPerDivision - 1);
      const a = edge - 1 - r.int(0, reach), b = edge + r.int(0, reach);
      [reputations[a], reputations[b]] = [reputations[b]!, reputations[a]!];
    }
    const ranked = Array.from({ length: config.divisions }, (_, d) => reputations.slice(d * config.clubsPerDivision, (d + 1) * config.clubsPerDivision).sort((a, b) => b - a)).flat();
    const patterns = new Map<string, string[]>(), first = clubs.length, metropolises = r.shuffle(cities.slice(0, Math.ceil(cities.length / 3)));
    for (const [i, reputation] of ranked.entries()) {
      const q = r.fork(`club/${i}`), tier = 1 + Math.floor(i / config.clubsPerDivision), index = first + i;
      const city = i < cities.length ? cities[i]! : metropolises[(i - cities.length) % metropolises.length]!;
      const free = patterns.get(city) ?? q.shuffle(k.clubs);
      patterns.set(city, free);
      const name = free.pop()!.replace('$', city);
      const foundedYear = clamp(year - 25 - (reputation * .85 + q.gauss() * 16 + 10), Math.max(1860, year - 160), year - 8);
      const profile = profileOf(q, reputation, tier, foundedYear, year);
      const primaryColor = q.pick(COLORS);
      const secondaryColor = q.pick(COLORS.filter((c) => c !== primaryColor));
      let stadium: string;
      do stadium = q.pick(k.grounds).replace('$', q.chance(.35) ? city : q.pick(origins[ci]!.pool.family)); while (stadiums.has(plain(stadium)));
      stadiums.add(plain(stadium));
      const capacity = clamp((2500 + reputation * reputation * 7.5) * q.range(.75, 1.3) / 100, 15, 900) * 100;
      const mind: ClubMind = {
        index, country: ci, profile, reputation, tier, foundedYear,
        revenue: (2_000_000 + reputation * reputation * reputation * 330) * wealth * (tier === 1 ? 1 : .75) * q.range(.88, 1.14),
      };
      let payroll = 0n;
      for (const category of categoriesIn(config)) {
        const s = q.fork(category);
        for (const p of sign(s, squad(s, mind, category, config, year, origins, people), mind, category, year)) { players.push(p); payroll += p.contract.wageCents; }
      }
      clubs.push({
        country: ci, name, shortName: shortCode(q, name, clubCodes), city, foundedYear, reputation, profile, primaryColor, secondaryColor, stadium, capacity,
        opening: openingEntries(q, mind, capacity, payroll),
      });
    }
    const division = (d: number): number[] => Array.from({ length: config.clubsPerDivision }, (_, i) => first + d * config.clubsPerDivision + i);
    for (let d = 0; d < config.divisions; d++) leagues.push({ country: ci, name: `${ORDINALS[d]} Divisão de ${country.name}`, category: 'men_first', tier: d + 1, clubs: division(d) });
    // A base de toda divisão joga; quem sobe e desce é o profissional, e ela o acompanha.
    for (const [category, label] of [['men_u20', 'Sub-20'], ['men_u17', 'Sub-17'], ['men_u15', 'Sub-15']] as const) if (config.squads[category]) for (let d = 0; d < config.divisions; d++)
      leagues.push({ country: ci, name: `Liga ${label} de ${country.name}${d ? `, ${ORDINALS[d]} Divisão` : ''}`, category, tier: d + 1, clubs: division(d), slots: 0 });
  }
  return { generator: 1, seed: canonical, config, season: String(year), confederations, countries, clubs, players, leagues, ruleSets: rulesOf(config) };
}
