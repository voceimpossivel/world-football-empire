import data from './real-2027.json' with { type: 'json' };
import lowerSquads from './real-lower-2027.json' with { type: 'json' };
import coaches from './real-coaches.json' with { type: 'json' };
import stories from './real-history.json' with { type: 'json' };
import {
  CATEGORIES, clubLevel, draftPlayer, FIRST_AGES, openingEntries, profileOf, RULES, sign, squad, squadPositions,
  type Category, type ClubMind, type ClubPlan, type Draft, type IdolPlan, type LeaguePlan, type PlayerPlan, type Position, type Profile, type UniverseConfig, type UniversePlan,
} from './generate.ts';
import { plain, type NamePool } from './names.ts';
import { Rng } from './rng.ts';
import { clubById, entrants, isListed } from './clubs/index.ts';
import { regulations } from '../../modules/competitions/contract.ts';

/**
 * O mundo com clubes e atletas reais: Séries A e B do Brasil de 2027. Os nomes vêm de real-2027.json; as fontes estão em docs/DADOS_REAIS.md.
 * Real é só o que está no arquivo. Atributos, salários, contratos, pé, caixa e, onde o arquivo não traz, posição exata, idade e altura são
 * sorteados pela semente: não são informação sobre a pessoa. As equipes de base são inventadas de propósito: o jogo não usa nomes de menores.
 */
interface RealPlayer {
  name: string; /** Posição do jogo, ou só o setor: DF, MF, FW; '?' quando nem isso se sabe. */ pos: string;
  /** Sem país: Brasil. */ country?: string;
  /** Sem nascimento nem ano: a data em que já aparecia num elenco profissional, dois anos ou mais antes da coleta. Prova só que é maior de idade. */ seenPro?: string;
  birth?: string; height?: number; /** Ano aproximado, sem fonte conferida. */ yearGuess?: number;
  /** Item da Wikidata a que o atleta foi ligado. */ wikidata?: string; /** A ligação só tem o nome como prova forte: pode ser um homônimo. */ byName?: boolean;
  /** 1 ou 2: acima do nível do clube. Opinião de quem montou o arquivo. */ star?: number;
}
interface RealClub {
  name: string; short: string; tier: number; city: string; /** UF. */ region: string; founded: number; stadium: string; capacity: number; reputation: number; profile: string;
  colours: string[]; squadAsOf: string | null; players: RealPlayer[];
}
export const REAL = data as { countries: { code: string; name: string; confederation: string }[]; clubs: RealClub[] };
/** Fundação, história curta (texto próprio) e ídolos de cada clube, na mesma ordem. */
export const STORIES = stories as { club: string; foundedOn: string | null; source: string; history: string; idols: IdolPlan[] }[];
/** Elencos reais das Séries C e D, pelo identificador do catálogo. Só entra quem tem prova de ser maior de idade; o resto do elenco, e os clubes que não estão aqui, são inventados. */
export const LOWER = lowerSquads as { readOn: string; clubs: { id: string; squadAsOf: string; source: string; players: RealPlayer[] }[] };
/** Quem treinava cada clube no fim de dezembro de 2026. Clube que estava sem treinador não aparece e ganha um inventado. */
export const COACHES = coaches as { club: string; name: string; source: string }[];
const START = '2027-01-10', SEASON = 2027, HOME = 'BRA';
/** O menor elenco profissional que o jogo aceita. Página incompleta é completada com atletas inventados, marcados como tais. */
const MINIMUM = { players: 20, keepers: 2 };

const w = (s: string): string[] => s.trim().split(/\s+/);
/** Estaduais jogados, pelo estado. Onde a lista do catálogo não é a de 2027, os clubes vêm escritos aqui. */
const STATES: readonly { region: string; regulation: regulations.Published; ids?: readonly string[] }[] = regulations.STATES.map((regulation) => ({ regulation, ...({
  'Campeonato Paulista': { region: 'SP' }, 'Campeonato Carioca': { region: 'RJ' }, 'Campeonato Mineiro, Módulo I': { region: 'MG' }, 'Campeonato Gaúcho, Série A': { region: 'RS' }, 'Campeonato Paranaense': { region: 'PR' },
  'Campeonato Catarinense, Série A': { region: 'SC' }, 'Campeonato Baiano': { region: 'BA' }, 'Campeonato Goiano': { region: 'GO' },
  // O Itapipoca, que subiu, ainda não está no catálogo: o Quixadá, que disputou o de 2026, fica no lugar dele.
  'Campeonato Cearense': { region: 'CE', ids: w('bra-fortaleza bra-ceara bra-ferroviario bra-iguatu bra-floresta bra-horizonte bra-maranguape bra-maracana-ce bra-icasa bra-quixada') },
  // Sete confirmados na fase principal; dos quatro que disputavam as três vagas restantes, os três primeiros da lista.
  'Campeonato Pernambucano': { region: 'PE', ids: w('bra-sport bra-nautico bra-santa-cruz bra-retro bra-maguary bra-decisao-goiana bra-vitoria-das-tabocas bra-america-pe bra-central bra-ibis') },
} as Record<string, { region: string; ids?: readonly string[] }>)[regulation.name]! }));
const stateClubs = (s: (typeof STATES)[number]) => (s.ids ? s.ids.map(clubById) : entrants(HOME, s.regulation.name, SEASON));
/** Nomes comuns no Brasil, para a base, os treinadores e quem falta. O mundo real não usa as culturas inventadas. */
export const BRAZILIAN: NamePool = {
  given: w(`João Gabriel Lucas Pedro Matheus Guilherme Gustavo Rafael Felipe Bruno Vinícius Caio Thiago Leonardo Eduardo Daniel Henrique Igor Diego Rodrigo André Victor Arthur Murilo
    Samuel Davi Enzo Kauã Ryan Marcelo Fernando Ricardo Fábio Renan Luan Alan Wesley Jonathan Luiz Paulo Carlos Antônio José Francisco Marcos Leandro Anderson Adriano Alexandre Maurício Everton
    Nathan Breno Yuri Otávio Heitor Miguel Bernardo Nicolas Cauã Ruan Kaique Juan Erick Willian Douglas Danilo Júlio César Augusto Hugo Raul Vitor Emerson Robson Jefferson Alisson Denilson
    Wallace Patrick Tiago Fabrício Rogério Sérgio Roberto Ramon Saulo Tales Ítalo Iago Ian Joaquim Lorenzo Benício Isaac Natan Elias Moisés Calebe Josué Jean Michel Cristiano Edson Wellington
    Weslley Geovane Marlon Jadson Jackson Kevin Allan Alex Márcio Flávio Cláudio Gilberto Valdir Nélson Ademir Reginaldo Everaldo Edmilson`),
  family: w(`Silva Santos Oliveira Souza Lima Pereira Ferreira Costa Rodrigues Almeida Nascimento Alves Carvalho Araújo Ribeiro Gomes Martins Rocha Barbosa Dias Moreira Nunes Mendes Cardoso
    Teixeira Correia Cavalcanti Vieira Monteiro Moura Freitas Batista Barros Campos Pinto Ramos Machado Lopes Fernandes Andrade Castro Borges Miranda Reis Azevedo Melo Cunha Farias Fonseca
    Siqueira Tavares Macedo Rezende Guimarães Duarte Pires Xavier Nogueira Bezerra Coelho Brito Sales Queiroz Peixoto Sampaio Aguiar Amaral Antunes Assis Bastos Bispo Bittencourt Braga Bueno
    Caldas Camargo Chagas Conceição Cordeiro Coutinho Cruz Damasceno Delgado Domingues Dorneles Esteves Evangelista Fagundes Falcão Figueiredo Fontes Fraga Franco Furtado Galvão Garcia Godoi
    Gonçalves Goulart Guedes Jardim Leal Leite Lacerda Magalhães Maia Marques Matos Medeiros Meireles Menezes Morais Mota Muniz Neves Novaes Pacheco Paiva Passos Peçanha Pessoa Pimentel
    Pinheiro Porto Prado Prates Quintana Rangel Rosa Sá Salgado Santana Seixas Serra Soares Teles Toledo Torres Trindade Valente Vargas Vasconcelos Veloso Viana Vidal Zanetti`),
};

const SECTOR: Record<string, readonly Position[]> = {
  DF: ['RB', 'CB', 'CB', 'LB'], MF: ['DM', 'CM', 'AM'], FW: ['RW', 'LW', 'ST'], '?': ['GK', 'RB', 'CB', 'CB', 'LB', 'DM', 'CM', 'AM', 'RW', 'LW', 'ST'],
};
/** Dá a cada atleta de setor conhecido a posição em que o elenco está mais desfalcado. Não sorteia: vale para qualquer semente. */
export function placeSquad(players: readonly RealPlayer[]): Position[] {
  const have = new Map<Position, number>(), add = (p: Position) => { have.set(p, (have.get(p) ?? 0) + 1); return p; };
  for (const p of players) if (!SECTOR[p.pos]) add(p.pos as Position);
  const out = new Map<RealPlayer, Position>();
  // Quem só pode jogar num setor escolhe antes de quem pode jogar em qualquer um.
  for (const p of [...players.filter((x) => x.pos !== '?'), ...players.filter((x) => x.pos === '?')]) {
    const sector = SECTOR[p.pos];
    if (!sector) { out.set(p, p.pos as Position); continue; }
    const load = (x: Position): number => (have.get(x) ?? 0) / sector.filter((s) => s === x).length;
    out.set(p, add([...new Set(sector)].reduce((a, b) => (load(b) < load(a) ? b : a))));
  }
  return players.map((p) => out.get(p)!);
}

function professionals(r: Rng, players: readonly RealPlayer[], mind: ClubMind, country: (code: string) => number, used: Set<string>, size?: number): (Draft & { origin?: 'public' })[] {
  const base = clubLevel(mind.reputation, mind.profile), positions = placeSquad(players), seen = new Map<Position, number>(), scratch = new Set<string>();
  const levelAt = (p: Position, age: number): number => {
    const depth = seen.get(p) ?? 0;
    seen.set(p, depth + 1);
    return base + (age < 21 ? (age - 21) * 1.5 : age > 33 ? (33 - age) * .8 : 0) + (depth === 0 ? 2 : depth === 1 ? -1 : -3) + r.gauss() * 4;
  };
  const real = players.map((p, i) => {
    const position = positions[i]!, year = p.birth ? Number(p.birth.slice(0, 4)) : p.yearGuess, age = year ? SEASON - year : r.weighted(FIRST_AGES);
    const level = Math.min(94, levelAt(position, age) + (p.star ?? 0) * 5);
    // O nome sorteado é descartado: vale o verdadeiro.
    const d = draftPlayer(r, { country: country(p.country ?? HOME), club: mind.index, category: 'men_first', position, age, level, academy: 0 }, SEASON, BRAZILIAN, scratch);
    return { ...d, fullName: p.name, birthDate: p.birth ?? d.birthDate, heightCm: p.height ?? d.heightCm, origin: 'public' as const };
  });
  const missing: Position[] = Array.from({ length: Math.max(0, MINIMUM.keepers - positions.filter((p) => p === 'GK').length) }, () => 'GK');
  const count = (list: readonly Position[], x: Position): number => list.filter((p) => p === x).length, shape = squadPositions(size ?? 0, 'men_first');
  while (real.length + missing.length < (size ?? MINIMUM.players))
    missing.push(SECTOR['?']!.filter((p) => size || p !== 'GK').reduce((a, b) => {
      // Com tamanho pedido, a posição mais longe da formação de um elenco normal; sem ele, a mais vazia.
      const need = (x: Position): number => count(shape, x) - count(positions, x) - count(missing, x);
      return need(b) > need(a) ? b : a;
    }));
  return [...real, ...missing.map((position) => {
    // Quem só completa um elenco quase inteiro é jovem e mais fraco; quando falta meio elenco, é gente como a dos outros.
    const age = size ? r.weighted(FIRST_AGES) : r.int(18, 23);
    return draftPlayer(r, { country: country(HOME), club: mind.index, category: 'men_first', position, age, level: levelAt(position, age) - (size ? 0 : 2), academy: 0 }, SEASON, BRAZILIAN, used);
  })];
}

const storyOf = (club: string): Pick<ClubPlan, 'foundedOn' | 'history' | 'idols'> => {
  const s = STORIES.find((x) => x.club === club);
  return s ? { ...(s.foundedOn ? { foundedOn: s.foundedOn } : {}), history: { text: s.history, source: s.source }, idols: s.idols } : {};
};

const coachOf = (club: string): Pick<ClubPlan, 'coach'> => {
  const coach = COACHES.find((x) => x.club === club)?.name;
  return coach ? { coach } : {};
};

/** Puro: mesma semente, mesmo plano. A semente muda o que é estimado e a base, nunca os clubes nem os nomes dos profissionais. */
/** As Séries C e D não têm equipes de base; os elencos são os de LOWER e, onde falta, inventados. */
export function realUniverse(seed: number | bigint | string): UniversePlan {
  if (typeof seed === 'number' && !Number.isSafeInteger(seed) || !/^\d{1,19}$/.test(String(seed))) throw new RangeError('a semente deve ser um inteiro não negativo');
  const canonical = BigInt(seed).toString(), root = new Rng(`wfe-real-2027/${canonical}`);
  const confederations = [...new Set(REAL.countries.map((c) => c.confederation))];
  const countries = REAL.countries.map((c) => ({ confederation: confederations.indexOf(c.confederation), code: c.code, name: c.name }));
  const country = (code: string): number => {
    const i = countries.findIndex((c) => c.code === code);
    if (i < 0) throw new Error(`país desconhecido: ${code}`);
    return i;
  };
  const home = country(HOME), perDivision = REAL.clubs.filter((c) => c.tier === 1).length;
  const config: UniverseConfig = {
    countries: countries.length, confederations: confederations.length, divisions: 4, clubsPerDivision: perDivision, squads: { men_first: 24, men_u20: 20, men_u17: 20 }, startDay: START,
  };
  // A base é formada só em casa: uma origem basta.
  const origins = [{ pool: BRAZILIAN, confederation: countries[home]!.confederation }];
  const used = new Set([...REAL.clubs, ...LOWER.clubs].flatMap((c) => c.players.map((p) => plain(p.name))));
  const clubs: ClubPlan[] = [], players: PlayerPlan[] = [];
  for (const [index, c] of REAL.clubs.entries()) {
    const q = root.fork(`club/${c.name}`), profile = c.profile as Profile;
    const mind: ClubMind = {
      index, country: home, profile, reputation: c.reputation, tier: c.tier, foundedYear: c.founded,
      revenue: (2_000_000 + c.reputation ** 3 * 330) * (c.tier === 1 ? 1 : .75) * q.range(.95, 1.05),
    };
    let payroll = 0n;
    for (const category of CATEGORIES) {
      const s = q.fork(category);
      const drafts = category === 'men_first' ? professionals(s, c.players, mind, country, used) : squad(s, { ...mind, country: 0 }, category, config, SEASON, origins, used).map((d) => ({ ...d, country: home }));
      for (const p of sign(s, drafts, mind, category, SEASON)) { players.push(p); payroll += p.contract.wageCents; }
    }
    clubs.push({
      country: home, name: c.name, shortName: c.short, city: c.city, foundedYear: c.founded, reputation: c.reputation, profile, primaryColor: c.colours[0]!, secondaryColor: c.colours[1]!,
      stadium: c.stadium, capacity: c.capacity, opening: openingEntries(q, mind, c.capacity, payroll), origin: 'public', region: c.region,
      ...storyOf(c.name), ...coachOf(c.name),
    });
  }
  // Divisões nacionais abaixo da segunda e, sem divisão, quem só disputa a Copa do Brasil ou o estadual.
  const tiers: (number | null)[] = REAL.clubs.map((c) => c.tier), lower = [...[3, 4].flatMap((tier) => entrants(HOME, tier === 3 ? 'Série C' : 'Série D', SEASON).map((c) => ({ c, tier }))),
    ...['fase3', 'fase2', 'fase1'].flatMap((pool) => entrants(HOME, 'Copa do Brasil', SEASON, pool)).map((c) => ({ c, tier: null })), ...STATES.flatMap(stateClubs).map((c) => ({ c, tier: null }))], seen = new Set<string>();
  for (const { c, tier: division } of lower) {
    if (seen.has(c.id) || !isListed(c)) {
      if (division !== null) throw new Error(`${c.name} está em duas divisões`);
      continue;
    }
    seen.add(c.id);
    tiers.push(division);
    const tier = division ?? 4;
    const index = clubs.length, q = root.fork(`club/${c.id}`), founded = c.founded ?? 1980, profile = profileOf(q, c.reputation, tier, founded, SEASON);
    const mind: ClubMind = { index, country: home, profile, reputation: c.reputation, tier, foundedYear: founded, revenue: (2_000_000 + c.reputation ** 3 * 330) * .75 * q.range(.95, 1.05) };
    // Público possível onde a fonte não diz: a mesma conta do mundo inventado, sem sorteio.
    const capacity = c.capacity ?? Math.round((2500 + c.reputation ** 2 * 7.5) / 100) * 100, s = q.fork('men_first');
    const known = LOWER.clubs.find((x) => x.id === c.id);
    const drafts = known ? professionals(s, known.players, mind, country, used, config.squads.men_first) : squad(s, { ...mind, country: 0 }, 'men_first', config, SEASON, origins, used).map((d) => ({ ...d, country: home }));
    const signed = sign(s, drafts, mind, 'men_first', SEASON);
    players.push(...signed);
    const [main, second] = c.colours ?? ['#6B7280', '#FFFFFF'];
    clubs.push({
      country: home, name: c.name, shortName: c.short, city: c.city, foundedYear: c.founded, reputation: c.reputation, profile, primaryColor: main!, secondaryColor: second!, categories: ['men_first'],
      stadium: c.stadium, capacity: c.stadium === null ? null : capacity, opening: openingEntries(q, mind, capacity, signed.reduce((n, p) => n + p.contract.wageCents, 0n)), origin: 'public',
      ...(c.region ? { region: c.region } : {}), ...storyOf(c.name), ...coachOf(c.name),
    });
  }
  const indexOf = new Map([...REAL.clubs.map((c, i) => [plain(c.name), i] as const), ...clubs.map((c, i) => [plain(c.name), i] as const)]);
  const place = (c: { name: string }, name: string): number => {
    const i = indexOf.get(plain(c.name));
    if (i === undefined) throw new Error(`${name}: ${c.name} não está no mundo`);
    return i;
  };
  const cup = (name: string, regulation: regulations.Published) => ({
    country: home, name, regulation, pools: Object.fromEntries(Object.keys(regulation.pools).map((pool) => [pool, entrants(HOME, name, SEASON, pool).map((c) => place(c, name))])),
  });
  const at = (tier: number): number[] => tiers.flatMap((t, i) => (t === tier ? [i] : [])).sort((a, b) => clubs[b]!.reputation - clubs[a]!.reputation || a - b);
  const league = (name: string, category: Category, tier: number, of: number, regulation?: regulations.Published): LeaguePlan => ({
    country: home, name, category, tier, clubs: at(of), slots: 4, ...(regulation ? { regulation } : {}),
  });
  return {
    generator: 1, seed: canonical, config, season: String(SEASON), confederations: confederations.map((name) => ({ name })), countries, clubs, players, ruleSets: RULES,
    leagues: [league('Série A do Brasil', 'men_first', 1, 1, regulations.SERIE_A), league('Série B do Brasil', 'men_first', 2, 2, regulations.SERIE_B),
      league('Série C do Brasil', 'men_first', 3, 3, regulations.SERIE_C), league('Série D do Brasil', 'men_first', 4, 4, regulations.SERIE_D), league('Liga Sub-20 do Brasil', 'men_u20', 1, 1), league('Liga Sub-17 do Brasil', 'men_u17', 1, 1)],
    cups: [cup('Copa do Brasil', regulations.COPA_DO_BRASIL), cup('Supercopa Rei', regulations.SUPERCOPA),
      ...STATES.map((s) => ({ country: home, name: s.regulation.name, region: s.region, regulation: s.regulation, pools: { clubes: stateClubs(s).map((c) => place(c, s.regulation.name)).sort((a, b) => clubs[b]!.reputation - clubs[a]!.reputation || a - b) } }))], names: BRAZILIAN,
  };
}
