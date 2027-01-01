import data from './real-2027.json' with { type: 'json' };
import lowerSquads from './real-lower-2027.json' with { type: 'json' };
import europeSquads from './real-europe-squads.json' with { type: 'json' };
import southSquads from './real-conmebol-squads.json' with { type: 'json' };
import filledSquads from './real-filled-squads.json' with { type: 'json' };
import feet from './real-feet.json' with { type: 'json' };
import positionsFile from './real-positions.json' with { type: 'json' };
import coaches from './real-coaches.json' with { type: 'json' };
import youth from './real-u20-2027.json' with { type: 'json' };
import stories from './real-history.json' with { type: 'json' };
import regionalStories from './real-history-regional.json' with { type: 'json' };
import worldStories from './real-history-world.json' with { type: 'json' };
import {
  academyBonus, CATEGORIES, clubLevel, DEBT, draftPlayer, FIRST_AGES, openingEntries, profileOf, RULES, sign, squad, squadPositions,
  type Category, type ClubMind, type ClubPlan, type Draft, type IdolPlan, type LeaguePlan, type PlayerPlan, type Position, type Profile, type UniverseConfig, type UniversePlan,
  LUCK,
} from './generate.ts';
import { plain, type NamePool } from './names.ts';
import { Rng } from './rng.ts';
import { catalog, catalogCountries, type Entrants, clubById, entrants, isListed, type ListedClub } from './clubs/index.ts';
import { EUROPE, resultsOf, SINGLE, UEFA, type cupsOf } from './real-europe.ts';
import { FAR_NATIONS } from './nation-names.ts';
import { GUESTS, NATION_ONLY, nationNames } from './real-guests.ts';
import { QUALITY, factsOf, merit, shaped } from './real-quality.ts';
import { strengthOf } from './real-strength.ts';
import { experience } from './real-career.ts';
import { NEIGHBOURS, SPANISH } from './real-neighbours.ts';
import { FAR, MLS_STATE, WORLD } from './real-world.ts';
import { NATIONAL_PAIRS, LOWER_ONLY } from '../../modules/competitions/national-pairs.ts';
import { NATIONAL_CUPS, NATIONAL_CUP_ENTRANTS } from '../../modules/competitions/national-cups.ts';
import { AFC, CAF, chosen, CONCACAF, FIRST_DIVISIONS, listedOne, SECOND_DIVISIONS, wants, type ExtraLeagues } from './leagues.ts';
import { regulations } from '../../modules/competitions/contract.ts';

/**
 * O mundo com clubes reais do Brasil, a primeira divisão dos outros nove países da Conmebol, as duas primeiras de sete da Europa, a primeira de mais dez e, de outros países de lá, quem disputa os torneios da Uefa. Atletas reais nas quatro séries do Brasil e na primeira divisão de Inglaterra, Espanha, Itália, Alemanha, França, Holanda e Portugal. Os nomes vêm dos arquivos real-*.json; as fontes estão em docs/DADOS_REAIS.md.
 * Real é só o que está no arquivo. Atributos, salários, contratos, pé, caixa e, onde o arquivo não traz, posição exata, idade e altura são
 * sorteados pela semente: não são informação sobre a pessoa. A base é inventada de propósito, porque o jogo não usa nomes de menores.
 * A exceção é o sub-20 de cinco clubes, em real-u20-2027.json: só atletas com 18 anos feitos na data da coleta.
 */
/** Pé preferido com fonte (Wikidata ou frase do artigo na Wikipédia). Para os outros, sorteio que segue o lado da posição. */
export const FEET = feet as { readOn: string; players: { name: string; birth: string; foot: string; source: string }[] };
/** Segundas posições que o quadro do artigo na Wikipédia em inglês traz. Para os outros, sorteio entre as vizinhas. */
export const SECONDARY = positionsFile as { readOn: string; players: { name: string; birth: string; secondary: Position[]; source: string }[] };
const secondaryOf = new Map(SECONDARY.players.map((p) => [`${p.name}|${p.birth}`, p.secondary]));
const footOf = new Map(FEET.players.map((p) => [`${p.name}|${p.birth}`, p.foot]));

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
interface RealCountry { code: string; name: string; confederation: string }
export const REAL = { ...data, countries: [...data.countries, ...europeSquads.countries, ...filledSquads.countries] } as { countries: RealCountry[]; clubs: RealClub[] };
/** Clubes brasileiros das Séries A e B de hoje, para pesar a experiência da carreira. */
const division = (tier: number): Set<string> => new Set(data.clubs.filter((c) => c.tier === tier).map((c) => c.name));
const TOP = division(1), SECOND = division(2);
/** Sub-20: só quem o site do próprio clube mostra que já tinha 18 anos. */
export const REAL_U20 = youth as { club: string; source: string; players: (RealPlayer & { birth: string })[] }[];
/** Fundação, história curta (texto próprio) e ídolos de cada clube, na mesma ordem. */
export const STORIES = stories as { club: string; foundedOn: string | null; source: string; history: string; idols: IdolPlan[] }[];
/** Elencos reais das Séries C e D, pelo identificador do catálogo. Só entra quem tem prova de ser maior de idade; o resto do elenco, e os clubes que não estão aqui, são inventados. */
interface Squads { readOn: string; clubs: { id: string; squadAsOf: string; source: string; players: RealPlayer[] }[] }
export const LOWER = lowerSquads as Squads;
/** Elencos reais da Europa, pelo identificador do catálogo. Só entra quem tem data de nascimento conferida numa base aberta. */
export const ABROAD = europeSquads as Squads;
/** Elencos reais de clubes de fora do Brasil na Libertadores e na Sul-Americana. Nome, posição e país da Wikipédia; só entra quem tem data completa na Wikidata e 18 anos ou mais. */
export const SOUTH = southSquads as Squads;
/** Clubes das divisões de baixo de fora: atletas reais sem nenhum fato de força, então o nome não muda a força do clube. */
export const FILLED = filledSquads as Squads;
/** Quem treinava cada clube no fim de dezembro de 2026. Clube que estava sem treinador não aparece e ganha um inventado. */
export const COACHES = coaches as { club: string; name: string; source: string }[];
const START = '2027-01-10', SEASON = 2027, HOME = 'BRA';

/**
 * Nenhuma fonte livre diz quando acabam os contratos, e o sorteio deixava um quarto dos destaques sair de graça na primeira virada.
 * Os 14 atletas reais mais bem pagos de cada clube ficam, no mínimo, três temporadas até os 28 anos e duas até os 31. Não mexe no sorteio.
 */
const STARS = 14;
function keepStars(signed: PlayerPlan[]): PlayerPlan[] {
  const best = signed.filter((p) => p.origin === 'public').sort((a, b) => Number(b.contract.wageCents - a.contract.wageCents) || a.fullName.localeCompare(b.fullName, 'en')).slice(0, STARS);
  for (const p of best) {
    const age = SEASON - Number(p.birthDate.slice(0, 4)), until = `${SEASON + (age <= 28 ? 2 + p.fullName.length % 2 : age <= 31 ? 2 : 1)}-01-01`;
    if (p.contract.until < until) p.contract.until = until;
  }
  return signed;
}
/** O menor elenco profissional que o jogo aceita. Página incompleta é completada com atletas inventados, marcados como tais. */
const MINIMUM = { players: 20, keepers: 2 };

const w = (s: string): string[] => s.trim().split(/\s+/);
/** Estaduais jogados, pelo estado. list: o nome no catálogo, quando a divisão real tem mais fases do que a jogada aqui. */
const STATES: readonly { region: string; regulation: regulations.Published; list?: string; /** Quem joga, onde o catálogo não tem a competição. */ clubs?: readonly string[] }[] = regulations.STATES.map((regulation) => ({ regulation, ...({
  'Campeonato Paulista': { region: 'SP' }, 'Campeonato Carioca': { region: 'RJ' }, 'Campeonato Mineiro, Módulo I': { region: 'MG' }, 'Campeonato Gaúcho, Série A': { region: 'RS' }, 'Campeonato Paranaense': { region: 'PR' },
  'Campeonato Catarinense, Série A': { region: 'SC' }, 'Campeonato Baiano': { region: 'BA' }, 'Campeonato Goiano': { region: 'GO' }, 'Campeonato Cearense': { region: 'CE' },
  'Campeonato Paraense': { region: 'PA' }, 'Campeonato Maranhense': { region: 'MA' }, 'Campeonato Sul-Mato-Grossense': { region: 'MS' }, 'Campeonato Potiguar': { region: 'RN' }, 'Campeonato Paraibano': { region: 'PB' },
  'Campeonato Capixaba': { region: 'ES' }, 'Campeonato Alagoano': { region: 'AL' },
  'Campeonato Amapaense': { region: 'AP' }, 'Campeonato Amazonense': { region: 'AM' }, 'Campeonato Acreano': { region: 'AC' }, 'Campeonato Sergipano': { region: 'SE' },
  'Campeonato Pernambucano': { region: 'PE', list: 'Campeonato Pernambucano, fase principal' },
  // Participantes de 2026 que o mundo já tem; em Santa Catarina entra o Brusque, que caiu para a Série C.
  'Copa Santa Catarina': { region: 'SC', clubs: ['bra-barra-sc', 'bra-brusque', 'bra-figueirense', 'bra-joinville', 'bra-marcilio-dias', 'bra-santa-catarina', 'bra-hercilio-luz'] },
  'Copa Paulista': { region: 'SP', clubs: ['bra-noroeste', 'bra-uniao-sao-joao', 'bra-xv-de-piracicaba', 'bra-juventus-sp', 'bra-primavera', 'bra-sao-jose-sp'] },
  'Copa Paraná': { region: 'PR', clubs: ['bra-azuriz', 'bra-fc-cascavel', 'bra-cianorte', 'bra-foz-do-iguacu', 'bra-parana', 'bra-paranavai', 'bra-sao-joseense'] },
  'Copa Rio': { region: 'RJ', clubs: ['bra-volta-redonda', 'bra-nova-iguacu', 'bra-portuguesa-rj', 'bra-madureira', 'bra-boavista', 'bra-bangu', 'bra-americano', 'bra-sampaio-correa-rj'] },
  'Copa Paraíba': { region: 'PB', clubs: ['bra-atletico-pb', 'bra-campinense', 'bra-esporte-pb', 'bra-nacional-pb', 'bra-serra-branca', 'bra-treze'] },
} as Record<string, { region: string; list?: string; clubs?: readonly string[] }>)[regulation.name]! }));
const stateClubs = (s: (typeof STATES)[number]) => (s.clubs ? s.clubs.map(clubById).filter(isListed) : entrants(HOME, s.list ?? s.regulation.name, SEASON));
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
  /** Lateral ou ponta, sem o lado. */ FB: ['RB', 'LB'], W: ['RW', 'LW'],
  DF: ['RB', 'CB', 'CB', 'LB'], MF: ['DM', 'CM', 'AM'], FW: ['RW', 'LW', 'ST'], '?': ['GK', 'RB', 'CB', 'CB', 'LB', 'DM', 'CM', 'AM', 'RW', 'LW', 'ST'],
};
export const ESTIMABLE = ['position', 'foot', 'height', 'birth', 'secondary'] as const;
export type Estimable = (typeof ESTIMABLE)[number];
/**
 * O que o jogo sorteou num atleta real, porque nenhuma fonte dá, e que a tela precisa dizer que é estimativa. Quem não
 * tem nascimento no arquivo ganha um no sorteio, então é achado pelo nome.
 */
const known = new Map<string, Set<Estimable>>();
{
  const sourced = (list: readonly { name: string; birth: string }[]): Set<string> => new Set(list.map((p) => `${p.name}|${p.birth}`));
  const feet = sourced(FEET.players), second = sourced(SECONDARY.players);
  for (const c of [...REAL.clubs, ...LOWER.clubs, ...ABROAD.clubs, ...SOUTH.clubs, ...FILLED.clubs, ...REAL_U20]) for (const p of c.players) {
    const key = p.birth ? `${p.name}|${p.birth}` : p.name, have = known.get(key) ?? new Set<Estimable>();
    known.set(key, have);
    if (!SECTOR[p.pos]) have.add('position');
    if (p.height) have.add('height');
    if (p.birth) have.add('birth');
    if (feet.has(key)) have.add('foot');
    if (second.has(key)) have.add('secondary');
  }
}
export const estimatedFields = (name: string, birth: string): Estimable[] => {
  const have = known.get(`${name}|${birth}`) ?? known.get(name);
  return have ? ESTIMABLE.filter((x) => !have.has(x)) : [];
};

/** Jogos por temporada de um profissional adulto, pela divisão do clube de hoje; fora do Brasil, como na primeira. */
const YEARLY = [28, 26, 18, 12];
/** Quanto de uma temporada cheia se joga aos 18, 19, 20, 21, 22 anos; depois, a temporada toda. */
const RAMP = [.15, .3, .5, .7, .85];
const divisionOf = new Map<string, number>();
const place = (players: readonly RealPlayer[], tier: number): void => { for (const p of players) divisionOf.set(`${p.name}|${p.birth ?? ''}`, tier); };
for (const c of REAL.clubs) place(c.players, c.tier);
for (const c of LOWER.clubs) { const at = clubById(c.id); place(c.players, (at && isListed(at) && at.tier) || 4); }
/**
 * Jogos na carreira antes do jogo de um atleta real sem número nenhum de fonte: **estimativa**, só para a ficha, tirada da idade na abertura do mundo e
 * da divisão do clube. Não nomeia clube nem gol, não sai dos arquivos e não muda a força. Goleiro joga menos; aos 18 não há o que estimar.
 */
export function estimatedMatches(name: string, birth: string, position: string): number | null {
  const age = SEASON - Number(birth.slice(0, 4)), tier = divisionOf.get(`${name}|${birth}`) ?? divisionOf.get(`${name}|`) ?? 1;
  let seasons = 0;
  for (let a = 18; a < age; a++) seasons += RAMP[a - 18] ?? 1;
  if (!seasons) return null;
  // Espalha quem tem a mesma idade e divisão, sem sorteio: o mesmo atleta dá sempre o mesmo número.
  const own = [...`${name}|${birth}`].reduce((n, ch) => (n * 31 + ch.codePointAt(0)!) % 997, 7) / 997;
  return Math.max(5, Math.round(seasons * YEARLY[Math.min(tier, 4) - 1]! * (.8 + .4 * own) * (position === 'GK' ? .6 : 1) / 5) * 5);
}

/** Altura de quem não tem a dele no arquivo. */
const USUAL_HEIGHT = 181;
/** No setor, a posição que costuma ficar com os mais altos. */
const TALL: Record<string, Position> = { DF: 'CB', FW: 'ST' };
/**
 * Dá a cada atleta de setor conhecido a posição em que o elenco está mais desfalcado; entre os do mesmo setor, os mais altos ficam na zaga e no centro
 * do ataque. É estimativa, e não sorteia: vale para qualquer semente.
 */
export function placeSquad(players: readonly RealPlayer[]): Position[] {
  const have = new Map<Position, number>(), add = (p: Position) => { have.set(p, (have.get(p) ?? 0) + 1); return p; };
  for (const p of players) if (!SECTOR[p.pos]) add(p.pos as Position);
  const out = new Map<RealPlayer, Position>(players.filter((p) => !SECTOR[p.pos]).map((p) => [p, p.pos as Position]));
  // Quem só pode jogar numa posição do campo escolhe antes de quem pode jogar em mais.
  for (const code of ['FB', 'W', 'DF', 'MF', 'FW', '?']) {
    const group = players.filter((p) => p.pos === code), sector = SECTOR[code]!, tall = TALL[code];
    const load = (x: Position): number => (have.get(x) ?? 0) / sector.filter((s) => s === x).length;
    const spots = group.map(() => add([...new Set(sector)].reduce((a, b) => (load(b) < load(a) ? b : a))));
    if (tall) {
      const high = new Set([...group].sort((a, b) => (b.height ?? USUAL_HEIGHT) - (a.height ?? USUAL_HEIGHT) || group.indexOf(a) - group.indexOf(b)).slice(0, spots.filter((x) => x === tall).length));
      const rest = spots.filter((x) => x !== tall);
      for (const p of group) out.set(p, high.has(p) ? tall : rest.shift()!);
    } else group.forEach((p, i) => out.set(p, spots[i]!));
  }
  return players.map((p) => out.get(p)!);
}

/** Quanto do mérito vira nível: o melhor do mundo fica uns dez pontos acima do elenco de um clube gigante. */
const MERIT = .5;
/** Nível por ponto de experiência acima ou abaixo da média dos colegas com carreira, e o máximo. */
const SEASONED = { points: 2, cap: 4 };

/** Inventado num clube real fica perto do nível dele: com o sorteio do mundo fictício, clubes da segunda divisão europeia tinham atletas do nível de Haaland. */
const INVENTED = { spread: 3.2, known: { noise: .7, wear: 1 } };

/** Idade mínima sorteada na temporada para quem tem nome real e não tem data: com 19 no ano, já fez 18 no primeiro dia. O jogo não mostra nome real com menos que isso. */
const NAMED_AGE = 19;
function professionals(r: Rng, players: readonly RealPlayer[], mind: ClubMind, country: (code: string) => number, used: Set<string>, size?: number, /** País e nomes de quem completa o elenco; sem isto, os do Brasil. */ fill?: { country: number; pool: NamePool }, /** Se sabe quem mais jogou por ele em 2026. */ covered = false): (Draft & { origin?: 'public' })[] {
  const base = clubLevel(mind.reputation, mind.profile), positions = placeSquad(players), seen = new Map<Position, number>(), scratch = new Set<string>();
  const levelAt = (p: Position, age: number, noise = 4, /** Perda máxima pela idade. */ worn = 99, /** Teto do sorteio, em desvios. */ cap = 0): number => {
    const depth = seen.get(p) ?? 0;
    seen.set(p, depth + 1);
    return base + (age < 21 ? (age - 21) * 1.5 : age > 33 ? -Math.min(worn, (age - 33) * .8) : 0) + (depth === 0 ? 2 : p === 'GK' ? (depth === 1 ? -4 : -7) : depth === 1 ? -1 : -3) + (cap ? Math.min(cap, Math.max(-cap, r.gauss())) : r.gauss()) * noise;
  };
  // O mérito separa os atletas do elenco sem mudar a média dele, que vem da força do clube: por isso desconta a média dos colegas.
  const facts = players.map(factsOf);
  // Onde se sabe quem mais jogou em 2026, quem não tem mérito nenhum entra como reserva; o goleiro reserva, mais ainda.
  const unproven = (i: number): number => (!covered || facts[i]?.regular || merit(facts[i], positions[i]!) >= 1 || players[i]!.star ? 0 : positions[i] === 'GK' ? 6 : 3);
  const mean = (list: readonly number[]): number => list.reduce((a, b) => a + b, 0) / Math.max(1, list.length);
  const worth = players.map((p, i) => merit(facts[i], positions[i]!) * MERIT + (p.star ?? 0) - unproven(i));
  // Sem nenhum fato de qualidade, a carreira gravada separa o veterano de muitos jogos do novato: o que um ganha sai dos outros com carreira do
  // elenco. Quem não tem carreira não muda.
  const served = players.map((p, i) => (facts[i] || !p.birth ? null : experience(p.name, p.birth, positions[i]!, TOP, SECOND)));
  const usual = mean(served.filter((x) => x !== null));
  const seasoned = served.map((x) => (x === null ? 0 : Math.max(-SEASONED.cap, Math.min(SEASONED.cap, (x - usual) * SEASONED.points))));
  // Entre goleiros sem ficha, o mais novo não passa na frente do experiente.
  const green = (i: number): number => { const year = players[i]!.birth ? Number(players[i]!.birth!.slice(0, 4)) : players[i]!.yearGuess; return positions[i] === 'GK' && year ? Math.max(0, 24 - (SEASON - year)) : 0; };
  const shift = mean(players.map((p) => (p.star ?? 0) * 5)) - mean(worth);
  const real = players.map((p, i) => ({ p, i })).sort((a, b) => worth[b.i]! - worth[a.i]! || green(a.i) - green(b.i) || a.i - b.i).map(({ p, i }) => {
    const position = positions[i]!, year = p.birth ? Number(p.birth.slice(0, 4)) : p.yearGuess, age = year ? SEASON - year : Math.max(NAMED_AGE, r.weighted(FIRST_AGES));
    // Veterano com ficha segue jogando nesse nível: a idade ainda pesa no físico, em draftPlayer, e aqui tira no máximo 3 pontos (1,5 se a página dele foi lida ou se foi dos que mais jogaram; nada se é goleiro titular).
    const level = Math.min(94, levelAt(position, age, facts[i]?.source ? 1 : facts[i] ? 2.5 : covered ? 2 : 4, facts[i]?.regular && position === 'GK' ? 0 : facts[i]?.source || facts[i]?.regular ? 1.5 : facts[i] ? 3 : undefined) + worth[i]! + shift + seasoned[i]!), foot = (footOf.get(`${p.name}|${p.birth}`) ?? facts[i]?.foot) as Draft['foot'] | undefined;
    // O nome sorteado é descartado: vale o verdadeiro.
    const d = draftPlayer(r, { country: country(p.country ?? HOME), club: mind.index, category: 'men_first', position, age, level, academy: 0, ...(p.height ? { height: p.height } : {}), ...(facts[i] ? { known: facts[i]!.source ? { noise: .3, wear: .6 } : { noise: .7, wear: .8 } } : covered ? { known: { noise: .5, wear: 1 } } : {}) }, SEASON, BRAZILIAN, scratch);
    return { i, draft: { ...d, fullName: p.name, birthDate: p.birth ?? d.birthDate, foot: foot ?? d.foot, secondary: secondaryOf.get(`${p.name}|${p.birth}`)?.filter((x) => x !== position) ?? d.secondary, attributes: shaped(d.attributes, facts[i], position), origin: 'public' as const } };
  }).sort((a, b) => a.i - b.i).map((x) => x.draft);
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
    return draftPlayer(r, { country: fill?.country ?? country(HOME), club: mind.index, category: 'men_first', position, age, level: levelAt(position, age, INVENTED.spread, undefined, LUCK) - (size ? 0 : 2), academy: 0, known: INVENTED.known }, SEASON, fill?.pool ?? BRAZILIAN, used);
  })];
}

/** Nome real não muda a força do clube: titulares (os onze melhores) e reservas voltam, cada grupo, ao nível do elenco inventado que substituíram. */
function keepStrength<D extends Draft>(drafts: D[], invented: readonly Draft[]): D[] {
  const rated = (d: Draft): (keyof Draft['attributes'])[] => (Object.keys(d.attributes) as (keyof Draft['attributes'])[]).filter((a) => a !== 'goalkeeping' || d.position === 'GK');
  const score = (d: Draft): number => rated(d).reduce((n, a) => n + d.attributes[a], 0) / rated(d).length;
  const mean = (list: readonly Draft[]): number => list.reduce((n, d) => n + score(d), 0) / Math.max(1, list.length);
  const best = (list: readonly D[] | readonly Draft[]): Draft[] => [...list].sort((a, b) => score(b) - score(a));
  const starters = new Set<Draft>(best(drafts).slice(0, 11)), ref = best(invented);
  const gaps = [mean(ref.slice(0, 11)) - mean([...starters]), mean(ref.slice(11)) - mean(drafts.filter((d) => !starters.has(d)))].map(Math.round);
  return drafts.map((d) => {
    const gap = gaps[starters.has(d) ? 0 : 1]!;
    return { ...d, level: d.level + gap, attributes: { ...d.attributes, ...Object.fromEntries(rated(d).map((a) => [a, Math.min(99, Math.max(1, d.attributes[a] + gap))])) } };
  });
}

const LINES: readonly (readonly Position[])[] = [['GK'], ['RB', 'CB', 'LB'], ['DM', 'CM', 'AM'], ['RW', 'LW', 'ST']];
/** Cada atleta de verdade toma o lugar de um inventado da mesma posição, ou do mesmo setor. Ficam os inventados que ninguém substituiu. */
function under20(r: Rng, invented: readonly Draft[], real: (typeof REAL_U20)[number]['players'], mind: ClubMind, country: (code: string) => number): (Draft & { origin?: 'public' })[] {
  const left = [...invented], positions = placeSquad(real), academy = academyBonus(mind.profile), base = clubLevel(mind.reputation, mind.profile) * .84 + academy;
  const seen = new Map<Position, number>(), scratch = new Set<string>();
  const drafts = real.map((p, i) => {
    const position = positions[i]!, line = LINES.find((l) => l.includes(position))!, age = SEASON - Number(p.birth.slice(0, 4)), depth = seen.get(position) ?? 0;
    seen.set(position, depth + 1);
    const same = left.findIndex((d) => d.position === position), out = same >= 0 ? same : left.findIndex((d) => line.includes(d.position));
    if (out >= 0) left.splice(out, 1);
    const level = base - (20 - age) * 2.5 + (depth === 0 ? 2 : depth === 1 ? -1 : -3) + r.gauss() * 5.5;
    const d = draftPlayer(r, { country: country(p.country ?? HOME), club: mind.index, category: 'men_u20', position, age, level, academy }, SEASON, BRAZILIAN, scratch);
    return { ...d, fullName: p.name, birthDate: p.birth, origin: 'public' as const };
  });
  // Setor com mais gente de verdade que vagas: sai um inventado do setor mais cheio, nunca um goleiro.
  const crowd = (d: Draft): number => { const line = LINES.find((l) => l.includes(d.position))!; return [...drafts, ...left].filter((x) => line.includes(x.position)).length; };
  for (;;) {
    const spare = left.filter((d) => d.position !== 'GK');
    if (drafts.length + left.length <= invented.length || !spare.length) return [...drafts, ...left];
    left.splice(left.indexOf(spare.reduce((a, b) => (crowd(b) > crowd(a) ? b : a))), 1);
  }
}
// Clubes das divisões estaduais, fora das Séries A a D: só história e fundação.
export const REGIONAL_STORIES = regionalStories as typeof STORIES;
// Clubes de fora do Brasil: ligados pelo id do catálogo, porque nomes se repetem entre países.
export const WORLD_STORIES = worldStories as { id: string; foundedOn: string | null; source: string; history: string }[];
const worldStoryOf = (id: string): Pick<ClubPlan, 'foundedOn' | 'history'> => {
  const s = WORLD_STORIES.find((x) => x.id === id);
  return s ? { ...(s.foundedOn ? { foundedOn: s.foundedOn } : {}), history: { text: s.history, source: s.source } } : {};
};
const storyOf = (club: string): Pick<ClubPlan, 'foundedOn' | 'history' | 'idols'> => {
  const s = STORIES.find((x) => x.club === club) ?? REGIONAL_STORIES.find((x) => x.club === club);
  return s ? { ...(s.foundedOn ? { foundedOn: s.foundedOn } : {}), history: { text: s.history, source: s.source }, idols: s.idols } : {};
};

const coachOf = (club: string): Pick<ClubPlan, 'coach'> => {
  const coach = COACHES.find((x) => x.club === club)?.name;
  return coach ? { coach } : {};
};

/** Puro: mesma semente, mesmo plano. A semente muda o que é estimado e a base, nunca os clubes nem os nomes dos profissionais. */
/** Países que só têm no jogo o torneio de clubes do continente: a renda, como fração da de um clube brasileiro igual, e de onde vêm os estrangeiros. Estimativa nossa. */
const LATIN = ['ARG', 'COL', 'BRA', 'MEX'], VISITORS: Record<string, { wealth: number; foreign: string[] }> = {
  ANG: { wealth: .35, foreign: ['BRA', 'POR', 'COD'] }, MTN: { wealth: .15, foreign: ['SEN', 'MLI', 'CIV'] }, TAN: { wealth: .3, foreign: ['COD', 'GHA', 'BFA'] },
  LBY: { wealth: .35, foreign: ['NGA', 'GHA', 'CIV'] }, ZAM: { wealth: .25, foreign: ['COD', 'NGA', 'GHA'] }, COD: { wealth: .25, foreign: ['CMR', 'CGO', 'ANG'] },
  MOZ: { wealth: .2, foreign: ['BRA', 'POR', 'ANG'] }, MLI: { wealth: .15, foreign: ['CIV', 'BFA', 'GUI'] }, TOG: { wealth: .12, foreign: ['GHA', 'BEN', 'BFA'] },
  CMR: { wealth: .15, foreign: ['NGA', 'BEN', 'GAB'] }, SDN: { wealth: .3, foreign: ['COD', 'NGA', 'MLI'] }, GUI: { wealth: .2, foreign: ['SEN', 'MLI', 'CIV'] },
  CAN: { wealth: .6, foreign: LATIN }, CRC: { wealth: .5, foreign: LATIN }, HON: { wealth: .4, foreign: LATIN }, JAM: { wealth: .3, foreign: LATIN }, HAI: { wealth: .2, foreign: LATIN },
  IRN: { wealth: .5, foreign: ['BRA', 'POR', 'CRO'] }, UZB: { wealth: .4, foreign: ['SRB', 'UKR', 'BRA'] }, IRQ: { wealth: .4, foreign: ['BRA', 'TUN', 'MAR'] }, THA: { wealth: .35, foreign: ['BRA', 'JPN', 'KOR'] },
  KUW: { wealth: .4, foreign: ['BRA', 'TUN', 'MAR'] }, BHR: { wealth: .35, foreign: ['BRA', 'NGA', 'TUN'] }, OMA: { wealth: .3, foreign: ['BRA', 'GHA', 'CIV'] }, JOR: { wealth: .3, foreign: ['SEN', 'TUN', 'NGA'] },
  TKM: { wealth: .2, foreign: ['UZB'] }, IND: { wealth: .4, foreign: ['ESP', 'BRA', 'AUS'] }, IDN: { wealth: .4, foreign: LATIN }, SGP: { wealth: .4, foreign: ['JPN', 'BRA', 'AUS'] },
  HKG: { wealth: .3, foreign: ['BRA', 'ESP', 'JPN'] }, CAM: { wealth: .25, foreign: ['BRA', 'JPN', 'COL'] },
  CHN: { wealth: .7, foreign: ['BRA', 'POR', 'ARG'] }, MAS: { wealth: .5, foreign: ['ESP', 'BRA', 'ARG'] }, VIE: { wealth: .35, foreign: ['BRA', 'FRA', 'AUS'] },
};
/** Parte da receita usual que sobra a quem não tem liga: o patrocínio, a mesma fração de RULES.sponsorship em world/economy.ts. */
const SPONSORSHIP_ONLY = .45;
/** Dívida máxima com que um clube do catálogo abre o mundo, em anos de receita. O jogo não empresta mais que RULES.creditLimit. */
const OPENING_DEBT = .5;
/** Clubes com mais de 300 milhões de libras de dívida publicada; ver docs/DADOS_REAIS.md. Abrem perto do teto, qualquer que seja o perfil. */
const KNOWN_DEBTORS: Record<string, readonly string[]> = {
  ENG: ['Everton', 'Tottenham Hotspur', 'Manchester United', 'Arsenal', 'Liverpool', 'Chelsea', 'Brighton & Hove Albion'], ESP: ['Real Madrid', 'Barcelona'],
};

/**
 * Dívida de abertura das Séries A e B, em anos de receita do jogo. São seis faixas nossas, não valores publicados: põem na ordem certa quem a imprensa
 * mostra mais e menos endividado no fim de 2025 (ver docs/dados-reais/atletas.md). A real passa de três anos de receita e se arrasta por décadas em acordos
 * que o jogo não tem; por isso a faixa mais alta para no teto. Ferroviária, Inter de Limeira, Maringá e Santa Cruz não têm faixa: a deles sai do perfil.
 */
const DEBT_BANDS: readonly (readonly [number, readonly string[]])[] = [
  [OPENING_DEBT, ['Atlético Mineiro', 'Botafogo', 'Corinthians', 'São Paulo']],
  [.4, ['Internacional', 'Santos', 'Vasco da Gama']],
  [.3, ['Cruzeiro', 'Fluminense', 'Grêmio', 'Náutico', 'Palmeiras', 'Red Bull Bragantino', 'Sport']],
  [.2, ['Flamengo', 'Vitória']],
  [.1, ['Athletic', 'Athletico Paranaense', 'Bahia', 'Botafogo-SP', 'Ceará', 'Chapecoense', 'Coritiba', 'Fortaleza', 'Goiás', 'Novorizontino', 'São Bernardo', 'Vila Nova']],
  [.02, ['Atlético Goianiense', 'CRB', 'Criciúma', 'Cuiabá', 'Juventude', 'Mirassol', 'Operário Ferroviário', 'Remo']],
];
/** Igual em todos os mundos. */
export const openingDebt = (name: string, profile: Profile): number =>
  DEBT_BANDS.find(([, clubs]) => clubs.includes(name))?.[0] ?? Math.min(OPENING_DEBT, DEBT[profile] * new Rng(`finanças/${name}`).range(.7, 1.3));

/**
 * Quanto o elenco de um clube de fora do Brasil se afasta dos outros da própria divisão, em vezes a diferença de reputação. Com 1, o nível dos onze
 * variava só 3 pontos por liga, metade do que os placares reais de 48 ligas pedem, e quase qualquer um era campeão. Medido por bench/league-lab.ts.
 */
const SPREAD = 2;
/** Nas cinco maiores ligas a média fica onde está: os grandes sobem e os pequenos descem. Nas outras, quase só os pequenos descem; senão o campeão belga passaria do inglês. */
const BIG_FIVE = ['ENG', 'ESP', 'ITA', 'GER', 'FRA'], NEAR_TOP = .7;
const anchors = new Map<string, number>();
/** A força do elenco, na escala da reputação; pode passar de 99. */
export function abroadStrength(c: ListedClub): number {
  if (c.tier === null) return c.reputation;
  const code = c.id.slice(0, 3).toUpperCase(), key = `${code}/${c.tier}`;
  let anchor = anchors.get(key);
  if (anchor === undefined) {
    const peers = catalog(code).clubs.filter(isListed).filter((x) => x.tier === c.tier && !x.reserve).map((x) => x.reputation), mean = peers.reduce((a, b) => a + b, 0) / peers.length;
    anchors.set(key, anchor = BIG_FIVE.includes(code) ? mean : mean + (Math.max(...peers) - mean) * NEAR_TOP);
  }
  return Math.max(1, anchor + (c.reputation - anchor) * SPREAD);
}

/** Países que só o catálogo cita. */
const OTHER_COUNTRIES: Readonly<Record<string, string>> = { COK: 'Ilhas Cook', FIJ: 'Fiji', KOS: 'Kosovo', NCL: 'Nova Caledônia', PNG: 'Papua-Nova Guiné', SAM: 'Samoa', SOL: 'Ilhas Salomão', TAH: 'Taiti', VAN: 'Vanuatu' };

/** As Séries C e D não têm equipes de base; os elencos são os de LOWER e, onde falta, inventados. */
export function realUniverse(seed: number | bigint | string, leagues: ExtraLeagues = []): UniversePlan {
  const singles = chosen(SINGLE, leagues), calendar = chosen(WORLD, leagues), farther = chosen(FAR, leagues);
  if (typeof seed === 'number' && !Number.isSafeInteger(seed) || !/^\d{1,19}$/.test(String(seed))) throw new RangeError('a semente deve ser um inteiro não negativo');
  const canonical = BigInt(seed).toString(), root = new Rng(`wfe-real-2027/${canonical}`);
  const confederations = [...new Set([...REAL.countries, ...calendar, ...farther].map((c) => c.confederation))];
  const extra = [...Object.entries(GUESTS).map(([code, g]) => ({ code, name: g.name, confederation: 'Europa' })), ...[...calendar, ...farther].filter((n) => !GUESTS[n.code]).map((n) => ({ code: n.code, name: n.name, confederation: n.confederation })), ...Object.entries(NATION_ONLY).map(([code, name]) => ({ code, name, confederation: 'Europa' })), ...Object.entries(FAR_NATIONS).map(([code, n]) => ({ code, ...n }))];
  const listed = [...REAL.countries, ...extra.filter((x, i) => !REAL.countries.some((c) => c.code === x.code) && extra.findIndex((y) => y.code === x.code) === i)]; // um país pode ter liga escolhida e seleção de fora
  // O catálogo inteiro e algumas primeiras divisões a mais trazem países que nenhum campeonato do jogo cita.
  for (const code of catalogCountries()) if ((leagues === 'catalog' || (code in FIRST_DIVISIONS && listedOne(leagues, code))) && !listed.some((c) => c.code === code)) {
    const confederation = code === 'KOS' ? 'Europa' : 'Oceania';
    if (!confederations.includes(confederation)) confederations.push(confederation);
    listed.push({ code, name: OTHER_COUNTRIES[code] ?? code, confederation });
  }
  const countries = listed.map((c) => ({ confederation: confederations.indexOf(c.confederation), code: c.code, name: c.name }));
  const country = (code: string): number => {
    const i = countries.findIndex((c) => c.code === code);
    if (i < 0) throw new Error(`país desconhecido: ${code}`);
    return i;
  };
  const home = country(HOME), perDivision = REAL.clubs.filter((c) => c.tier === 1).length;
  const config: UniverseConfig = {
    countries: countries.length, confederations: confederations.length, divisions: 4, clubsPerDivision: perDivision, squads: { men_first: 24, men_u20: 20, men_u17: 20, men_u15: 18 }, startDay: START,
  };
  // A base é formada só em casa: uma origem basta.
  const origins = [{ pool: BRAZILIAN, confederation: countries[home]!.confederation }];
  const used = new Set([...REAL.clubs, ...REAL_U20, ...LOWER.clubs, ...ABROAD.clubs, ...SOUTH.clubs, ...FILLED.clubs].flatMap((c) => c.players.map((p) => plain(p.name))));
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
      const invented = category === 'men_first' ? [] : squad(s, { ...mind, country: 0 }, category, config, SEASON, origins, used).map((d) => ({ ...d, country: home }));
      const real = category === 'men_u20' ? REAL_U20.find((x) => x.club === c.name)?.players : undefined;
      const drafts = category === 'men_first' ? professionals(s, c.players, { ...mind, reputation: strengthOf(c.name), profile: 'traditional' }, country, used, undefined, undefined, QUALITY.covered.includes(c.name)) : real ? under20(s, invented, real, mind, country) : invented;
      const signed = sign(s, drafts, mind, category, SEASON);
      for (const p of category === 'men_first' ? keepStars(signed) : signed) { players.push(p); payroll += p.contract.wageCents; }
    }
    clubs.push({
      country: home, name: c.name, shortName: c.short, city: c.city, foundedYear: c.founded, reputation: c.reputation, profile, primaryColor: c.colours[0]!, secondaryColor: c.colours[1]!,
      stadium: c.stadium, capacity: c.capacity, opening: openingEntries(q, mind, c.capacity, payroll, openingDebt(c.name, profile)), origin: 'public', region: c.region,
      ...storyOf(c.name), ...coachOf(c.name),
    });
  }
  /** Clube do catálogo, só com o time principal: os atletas reais que os arquivos trazem e, onde falta, inventados. */
  const enlist = (c: ListedClub, at: { country: number; tier: number; wealth: number; origins: typeof origins; /** País de cada origem; sem isto, o do clube. */ from?: readonly number[]; name: string }): void => {
    const index = clubs.length, q = root.fork(`club/${c.id}`), founded = c.founded ?? 1980, own = new Rng(`finanças/${c.id}`), profile = profileOf(own, c.reputation, at.tier, founded, SEASON);
    // O perfil e a dívida são do clube, não do mundo: o mesmo grande não pode abrir um universo quebrado e outro sem dever nada.
    const owed = KNOWN_DEBTORS[countries[at.country]!.code]?.includes(c.name) ? own.range(.85, 1) * OPENING_DEBT : Math.min(OPENING_DEBT, DEBT[profile] * own.range(.7, 1.3));
    const mind: ClubMind = { index, country: at.country, profile, reputation: c.reputation, tier: at.tier, foundedYear: founded, revenue: (2_000_000 + c.reputation ** 3 * 330) * at.wealth * q.range(.95, 1.05) };
    // Público possível onde a fonte não diz: a mesma conta do mundo inventado, sem sorteio.
    const capacity = c.capacity ?? Math.round((2500 + c.reputation ** 2 * 7.5) / 100) * 100, s = q.fork('men_first');
    const known = [LOWER, ABROAD, SOUTH, FILLED].flatMap((x) => x.clubs).find((x) => x.id === c.id);
    const strong = at.country === home ? mind : { ...mind, reputation: abroadStrength(c) };
    const drafted = known ? professionals(s, known.players, strong, country, used, config.squads.men_first, at.country === home ? undefined : { country: at.country, pool: at.origins[0]!.pool }) : squad(s, { ...strong, country: 0 }, 'men_first', config, SEASON, at.origins, used, INVENTED.spread, INVENTED.known).map((d) => ({ ...d, country: at.from?.[d.country] ?? at.country }));
    const drafts = [...SOUTH.clubs, ...FILLED.clubs].some((x) => x.id === c.id) ? keepStrength(drafted, squad(q.fork('men_first'), { ...strong, country: 0 }, 'men_first', config, SEASON, at.origins, new Set(used), INVENTED.spread, INVENTED.known)) : drafted;
    const signed = keepStars(sign(s, drafts, mind, 'men_first', SEASON));
    players.push(...signed);
    const [main, second] = c.colours ?? ['#6B7280', '#FFFFFF'];
    clubs.push({
      country: at.country, name: at.name, shortName: c.short, city: c.city, foundedYear: c.founded, reputation: c.reputation, profile, primaryColor: main!, secondaryColor: second!, categories: ['men_first'],
      stadium: c.stadium, capacity: c.stadium === null ? null : capacity, opening: openingEntries(q, mind, capacity, signed.reduce((n, p) => n + p.contract.wageCents, 0n), owed), origin: 'public',
      // História e treinador são ligados pelo nome, e só os brasileiros têm: há clubes de mesmo nome em outros países.
      ...(c.region ? { region: c.region } : {}), ...(at.country === home ? { ...storyOf(c.name), ...coachOf(c.name) } : worldStoryOf(c.id)),
    });
  };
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
    // Quem não tem divisão vive de patrocínio e do estadual, e monta o elenco para isso.
    enlist(c, { country: home, tier: division ?? 4, wealth: division === null ? .75 * SPONSORSHIP_ONLY : .75, origins, name: c.name });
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
  // A primeira divisão dos vizinhos. Clube de nome repetido no mundo leva a sigla do país: "Nacional (URU)".
  const abroad = NEIGHBOURS.map((n) => ({ ...n, index: country(n.code), entrants: entrants(n.code, n.league.name, SEASON).filter(isListed), lower: n.second ? entrants(n.code, n.second.list, SEASON).filter(isListed) : [] }));
  const europe = EUROPE.map((n) => ({
    ...n, index: country(n.code), results: resultsOf(n.code),
    divisions: (n.lower ? [n.first, n.lower.second, ...n.lower.leagues] : [n.first, n.second]).map((regulation) => {
      const all = entrants(n.code, regulation.name, SEASON).filter(isListed), spare = regulation.pools['reservas'] ?? 0;
      // Só na segunda divisão a equipe B tem caminho próprio, porque não sobe.
      const reserves = spare ? all.filter((c) => c.reserve) : [];
      if (all.length !== Object.values(regulation.pools).reduce((a, b) => a + b, 0) || reserves.length !== spare) throw new Error(`${regulation.name}: ${all.length} clubes, ${reserves.length} equipes B`);
      return { regulation, entrants: all, reserves };
    }),
  })).map((n) => {
    // Clubes de divisões mais baixas que ainda estavam numa copa: existem no mundo sem divisão, como os que só jogam a Copa do Brasil.
    const has = new Set(n.divisions.flatMap((d) => d.entrants.map((c) => c.id)));
    return { ...n, lower: [...new Set(n.cups.flatMap((c) => Object.values(c.pools).flat()))].filter((id) => !has.has(id)).map(clubById).filter(isListed) };
  });
  // A primeira divisão de outros países da Europa.
  const autumn = (n: regulations.EuropeanLeague): { top: ListedClub[]; low: ListedClub[]; clubs: ListedClub[]; lows: Set<string> } => {
    const top = entrants(n.code, n.list, SEASON).filter(isListed), low = n.second ? entrants(n.code, n.second.list, SEASON).filter(isListed) : [], pools = n.second?.league.pools ?? {};
    if (top.length !== n.first.pools['clubes']) throw new Error(`${n.first.name}: ${top.length} clubes`);
    if (low.length !== Object.values(pools).reduce((a, b) => a + b, 0) || low.filter((c) => c.reserve).length !== (pools['reservas'] ?? 0)) throw new Error(`${n.code}, segunda divisão: ${low.length} clubes`);
    return { top, low, clubs: [...top, ...low], lows: new Set(low.map((c) => c.id)) };
  };
  // Com os de divisões mais baixas que ainda estavam na copa do país.
  const withCup = (n: regulations.EuropeanLeague & { cups: ReturnType<typeof cupsOf> }) => {
    const a = autumn(n), has = new Set(a.clubs.map((c) => c.id)), lower = [...new Set(n.cups.flatMap((c) => Object.values(c.pools).flat()))].filter((id) => !has.has(id)).map(clubById).filter(isListed);
    return { ...a, clubs: [...a.clubs, ...lower], outside: new Set(lower.map((c) => c.id)) };
  };
  const single = singles.map((n) => ({ ...n, ...GUESTS[n.code]!, index: country(n.code), ...withCup(n) }));
  // Ligas de ano civil de outros continentes, da Noruega e da Suécia.
  const world = calendar.map((n) => {
    const all = entrants(n.code, n.list ?? n.league.name, n.listSeason ?? SEASON).filter(isListed).map((c) => (n.code === 'USA' ? { ...c, region: MLS_STATE[c.id.slice(4)]! } : c));
    if (all.length !== n.league.pools['clubes']) throw new Error(`${n.league.name}: ${all.length} clubes`);
    const lower = n.second ? entrants(n.code, n.second.list, SEASON).filter(isListed) : [];
    const pools = n.second?.league.pools ?? {};
    if (lower.length !== Object.values(pools).reduce((a, b) => a + b, 0) || lower.filter((c) => c.reserve).length !== (pools['reservas'] ?? 0)) throw new Error(`${n.code}, segunda divisão: ${lower.length} clubes`);
    return { ...n, index: country(n.code), top: all, clubs: [...all, ...lower], lower, outside: new Set<string>() };
  });
  // As de outros continentes que atravessam o ano, já em andamento.
  const far = farther.map((n) => {
    const a = withCup(n);
    return { ...n, index: country(n.code), ...a, lower: a.low };
  });
  // Copa dos Campeões da Concacaf: quem vem de país sem liga no mundo entra só por ela.
  const champions = wants(leagues, CONCACAF) ? { fase1: entrants('CONCACAF', regulations.CONCACAF_CHAMPIONS.name, SEASON, 'fase1'), oitavas: entrants('CONCACAF', regulations.CONCACAF_CHAMPIONS.name, SEASON, 'oitavas') } : null;
  const regions = (name: string) => ({ oeste: entrants('AFC', name, SEASON, 'oeste'), leste: entrants('AFC', name, SEASON, 'leste') });
  const asia = wants(leagues, AFC) ? { elite: regions(regulations.AFC_2027.name), dois: regions(regulations.AFC_TWO.name) } : null;
  const africa = wants(leagues, CAF) ? { campeoes: entrants('CAF', regulations.CAF_2027.name, SEASON, 'grupos'), confederacao: entrants('CAF', regulations.CAF_CUP.name, SEASON, 'grupos') } : null;
  const travellers = [...champions?.fase1 ?? [], ...champions?.oitavas ?? [], ...(asia ? [asia.elite, asia.dois].flatMap((x) => [...x.oeste, ...x.leste]) : []), ...africa?.campeoes ?? [], ...africa?.confederacao ?? []].filter(isListed), codeOf = (c: ListedClub): string => c.id.slice(0, 3).toUpperCase();
  const visitors = [...new Set(travellers.map(codeOf))].filter((code) => ![...world, ...far].some((n) => n.code === code)).sort().map((code) => ({
    code, index: country(code), ...VISITORS[code]!, names: nationNames(code)!, lower: [] as ListedClub[], outside: new Set<string>(), clubs: travellers.filter((c) => codeOf(c) === code),
  }));
  const abroadToo = [...world, ...far, ...visitors];
  // Quem está nos torneios da Uefa e vem de um país cuja liga o jogo ainda não disputa.
  const uefa = UEFA.map((t) => ({ ...t, clubs: entrants('UEFA', t.competition, SEASON, 'fase_liga') }));
  const guests = Object.entries(GUESTS).filter(([code]) => countries.some((c) => c.code === code) && ![...single, ...world].some((n) => n.code === code)).map(([code, g]) => ({ ...g, code, index: country(code), lows: new Set<string>(), outside: new Set<string>(), clubs: uefa.flatMap((t) => t.clubs).filter(isListed).filter((c) => c.id.startsWith(`${code.toLowerCase()}-`)) }));
  const names = new Map<string, number>(), ids = new Map<string, number>();
  const idsOf = (x: { oeste: readonly { id: string }[]; leste: readonly { id: string }[] }) => ({ oeste: x.oeste.map((c) => ids.get(c.id)!), leste: x.leste.map((c) => ids.get(c.id)!) });
  for (const { name } of [...clubs, ...abroad.flatMap((n) => [...n.entrants, ...n.lower]), ...europe.flatMap((n) => [...n.divisions.flatMap((d) => d.entrants), ...n.lower]), ...[...single, ...guests, ...abroadToo].flatMap((g) => g.clubs)]) names.set(plain(name), (names.get(plain(name)) ?? 0) + 1);
  for (const n of abroad) {
    if (n.entrants.length !== n.league.pools['clubes']) throw new Error(`${n.league.name}: ${n.entrants.length} clubes`);
    const pools = n.second?.league.pools ?? {};
    if (n.lower.length !== Object.values(pools).reduce((a, b) => a + b, 0) || n.lower.filter((c) => c.reserve).length !== (pools['reservas'] ?? 0)) throw new Error(`${n.code}, segunda divisão: ${n.lower.length} clubes`);
    for (const [i, list] of [n.entrants, n.lower].entries()) for (const c of list) {
      ids.set(c.id, clubs.length);
      enlist(c, { country: n.index, tier: i + 1, wealth: n.wealth * (i ? .75 : 1), origins: [{ pool: SPANISH, confederation: countries[n.index]!.confederation }], name: names.get(plain(c.name))! > 1 ? `${c.name} (${n.code})` : c.name });
    }
  }
  // Na Europa o clube fica com o nome puro, a não ser que um brasileiro ou outro europeu o tenha: Barcelona é o da Espanha, e o outro, "Barcelona (ECU)".
  const taken = new Map<string, number>();
  for (const { name } of [...clubs.slice(0, clubs.length - ids.size), ...europe.flatMap((n) => [...n.divisions.flatMap((d) => d.entrants), ...n.lower]), ...[...single, ...guests, ...abroadToo].flatMap((g) => g.clubs)]) taken.set(plain(name), (taken.get(plain(name)) ?? 0) + 1);
  for (const n of europe) {
    // Estrangeiros: dos outros seis países, do Brasil e da Argentina.
    const mix = [n, ...europe.filter((x) => x !== n)], from = [...mix.map((x) => x.index), home, country('ARG')];
    const pools = [...mix.map((x) => ({ pool: x.names, confederation: countries[x.index]!.confederation })), origins[0]!, { pool: SPANISH, confederation: countries[home]!.confederation }];
    for (const [i, list] of [...n.divisions.map((d) => d.entrants), n.lower].entries()) for (const c of list) {
      ids.set(c.id, clubs.length);
      enlist(c, { country: n.index, tier: Math.min(i + 1, 4), wealth: n.wealth * [1, .75, .5, .35][Math.min(i, 3)]!, origins: pools, from, name: taken.get(plain(c.name))! > 1 ? `${c.name} (${n.code})` : c.name });
    }
  }
  for (const g of [...single, ...guests]) {
    // Estrangeiros: do Brasil, da Argentina e dos sete países com duas divisões no jogo.
    const from = [g.index, ...europe.map((x) => x.index), home, country('ARG')];
    const pools = [g, ...europe].map((x) => ({ pool: x.names, confederation: countries[x.index]!.confederation })).concat(origins[0]!, { pool: SPANISH, confederation: countries[home]!.confederation });
    for (const c of g.clubs) {
      ids.set(c.id, clubs.length);
      const tier = g.outside.has(c.id) ? 3 : g.lows.has(c.id) ? 2 : 1;
      enlist(c, { country: g.index, tier, wealth: g.wealth * [1, .75, .5][tier - 1]!, origins: pools, from, name: taken.get(plain(c.name))! > 1 ? `${c.name} (${g.code})` : c.name });
    }
  }
  for (const n of abroadToo) {
    const from = [n.index, ...n.foreign.map(country)];
    // Uma cultura de nomes para cada origem, a do país primeiro.
    const namesOf = (code: string): NamePool => (code === HOME ? BRAZILIAN : europe.find((x) => x.code === code)?.names ?? GUESTS[code]?.names ?? abroadToo.find((x) => x.code === code)?.names ?? SPANISH);
    const pools = [n.names, ...n.foreign.map(namesOf)].map((pool, i) => ({ pool, confederation: countries[from[i]!]!.confederation }));
    const second = new Set(n.lower.map((c) => c.id));
    for (const c of n.clubs) {
      const tier = n.outside.has(c.id) ? 3 : second.has(c.id) ? 2 : 1;
      ids.set(c.id, clubs.length);
      enlist(c, { country: n.index, tier, wealth: n.wealth * [1, .75, .5][tier - 1]!, origins: pools, from, name: taken.get(plain(c.name))! > 1 ? `${c.name} (${n.code})` : c.name });
    }
  }
  const byStrength = (a: number, b: number): number => clubs[b]!.reputation - clubs[a]!.reputation || a - b;
  const continental = [regulations.LIBERTADORES, regulations.SUDAMERICANA].map((regulation) => ({ name: regulation.name, regulation, pools: Object.fromEntries(Object.keys(regulation.pools).filter((p) => !p.startsWith('libertadores_'))
    .map((pool) => [pool, entrants('CONMEBOL', regulation.name, SEASON, pool).map((c) => ids.get(c.id) ?? place(c, regulation.name)).sort(byStrength)])) }));
  // Campeões de 2026: Palmeiras, da Libertadores, e Boca Juniors, da Sul-Americana.
  const recopa: [number, number] = [place({ name: 'Palmeiras' }, regulations.RECOPA.name), ids.get('arg-boca-juniors')!];
  const at = (tier: number): number[] => tiers.flatMap((t, i) => (t === tier ? [i] : [])).sort(byStrength);
  const league = (name: string, category: Category, tier: number, of: number, regulation?: regulations.Published): LeaguePlan => ({
    country: home, name, category, tier, clubs: at(of), slots: category === 'men_first' ? 4 : 0, ...(regulation ? { regulation } : {}),
  });
  const plan = {
    generator: 1 as const, seed: canonical, config, season: String(SEASON), confederations: confederations.map((name) => ({ name })), countries, clubs, players, ruleSets: RULES,
    leagues: [league('Série A do Brasil', 'men_first', 1, 1, regulations.SERIE_A), league('Série B do Brasil', 'men_first', 2, 2, regulations.SERIE_B),
      league('Série C do Brasil', 'men_first', 3, 3, regulations.SERIE_C), league('Série D do Brasil', 'men_first', 4, 4, regulations.SERIE_D), league('Liga Sub-20 do Brasil', 'men_u20', 1, 1), league('Liga Sub-20 do Brasil, Segunda Divisão', 'men_u20', 2, 2), league('Liga Sub-17 do Brasil', 'men_u17', 1, 1), league('Liga Sub-17 do Brasil, Segunda Divisão', 'men_u17', 2, 2), league('Liga Sub-15 do Brasil', 'men_u15', 1, 1), league('Liga Sub-15 do Brasil, Segunda Divisão', 'men_u15', 2, 2),
      ...abroad.flatMap((n): LeaguePlan[] => [{ country: n.index, name: n.title, category: 'men_first', tier: 1, clubs: n.entrants.map((c) => ids.get(c.id)!).sort(byStrength), regulation: n.league },
        // As filiais vêm no fim: elas têm caminho próprio, porque não sobem.
        ...(n.second ? [{ country: n.index, name: n.secondTitle!, category: 'men_first' as const, tier: 2, clubs: [false, true].flatMap((b) => n.lower.filter((c) => (c.reserve === true) === b).map((c) => ids.get(c.id)!).sort(byStrength)), regulation: n.second.league }] : [])]),
      ...europe.flatMap((n) => n.divisions.map(({ regulation, entrants: all, reserves }, i): LeaguePlan => {
        const at = (list: readonly ListedClub[]): number[] => list.map((c) => ids.get(c.id)!).sort(byStrength), r = n.results.competitions.find((x) => x.competition === regulation.name && x.season === SEASON);
        return { country: n.index, name: n.titles[i]!, category: 'men_first', tier: i + 1, clubs: [...at(all.filter((c) => !reserves.includes(c))), ...at(reserves)], regulation,
          underway: { played: (r?.results ?? []).map(([h, a, x, y]) => [ids.get(h)!, ids.get(a)!, x, y]), deductions: (r?.deductions ?? []).map(([c, points]) => [ids.get(c)!, points]) } };
      })),
      ...[...single, ...far].flatMap((n) => [{ list: n.list, regulation: n.first, clubs: n.top }, ...(n.second ? [{ list: n.second.list, regulation: n.second.league, clubs: n.low }] : [])].map(({ list, regulation, clubs: all }, i): LeaguePlan => {
        const r = n.results.competitions.find((x) => x.competition === list && x.season === SEASON);
        // As equipes B vêm no fim: têm caminho próprio.
        return { country: n.index, name: regulation.name, category: 'men_first', tier: i + 1, clubs: [false, true].flatMap((b) => all.filter((c) => (c.reserve === true) === b).map((c) => ids.get(c.id)!).sort(byStrength)), regulation,
          underway: { played: (r?.results ?? []).map(([h, a, x, y]) => [ids.get(h)!, ids.get(a)!, x, y]), deductions: (r?.deductions ?? []).map(([c, points]) => [ids.get(c)!, points]) } };
      })),
      ...world.flatMap((n): LeaguePlan[] => [{ country: n.index, name: n.title, category: 'men_first', tier: 1, clubs: n.top.map((c) => ids.get(c.id)!).sort(byStrength), regulation: n.league },
        ...(n.second ? [{ country: n.index, name: n.secondTitle!, category: 'men_first' as const, tier: 2, clubs: [false, true].flatMap((b) => n.lower.filter((c) => (c.reserve === true) === b).map((c) => ids.get(c.id)!).sort(byStrength)), regulation: n.second.league }] : [])])],
    cups: [cup('Copa do Brasil', regulations.COPA_DO_BRASIL), cup('Supercopa Rei', regulations.SUPERCOPA),
      ...STATES.map((s) => ({ country: home, name: s.regulation.name, region: s.region, regulation: s.regulation, pools: { clubes: stateClubs(s).map((c) => place(c, s.regulation.name)).sort(byStrength) } })),
      ...abroad.flatMap((n) => n.cups.map((regulation) => ({ country: n.index, name: regulation.name, regulation, pools: { clubes: n.entrants.map((c) => ids.get(c.id)!).sort(byStrength) } }))),
      // Na ordem do arquivo: ela diz quem enfrenta quem.
      ...[...europe, ...single, ...far].flatMap((n) => n.cups.map(({ regulation, pools }) => ({ country: n.index, name: regulation.name, regulation, pools: Object.fromEntries(Object.entries(pools).map(([k, l]) => [k, l.map((id) => ids.get(id)!)])) })))],
    // Janelas da CBF para 2027, que o jogo repete todo ano: https://abcdoabc.com.br/janela-de-transferencias-de-2027-saiba-as-data/
    windows: [{ country: home, code: 'preseason', opens: '01-04', closes: '03-02' }, { country: home, code: 'midseason', opens: '07-19', closes: '09-10' },
      // Europa: inverno até 1º de fevereiro e verão até 1º de setembro, os prazos mais comuns; cada país varia alguns dias.
      ...[...europe, ...single, ...guests, ...far].flatMap((n) => [{ country: n.index, code: 'preseason', opens: '01-02', closes: '02-01' }, { country: n.index, code: 'midseason', opens: '07-01', closes: '09-01' }]),
      // Estimadas: no México, as pausas entre os dois torneios; nos outros, até as primeiras rodadas e o meio da temporada.
      ...[...world, ...visitors].flatMap((n) => (n.code === 'MEX' ? [['01-02', '02-05'], ['07-01', '09-05']] : [['01-05', '03-25'], ['07-08', '08-31']]).map(([opens, closes], i) => ({ country: n.index, code: i ? 'midseason' : 'preseason', opens: opens!, closes: closes! })))],
    continental, recopa, names: BRAZILIAN,
    ...(champions ? { concacaf: { fase1: champions.fase1.map((c) => ids.get(c.id)!), oitavas: champions.oitavas.map((c) => ids.get(c.id)!) } } : {}),
    ...(africa ? { caf: { campeoes: africa.campeoes.map((c) => ids.get(c.id)!), confederacao: africa.confederacao.map((c) => ids.get(c.id)!) } } : {}),
    ...(asia ? { afc: { elite: idsOf(asia.elite), dois: idsOf(asia.dois) } } : {}),
    uefa: uefa.map((t) => {
      const at = new Map(t.clubs.map((c, i) => [c.id, i + 1]));
      return { regulation: t.regulation, clubs: t.clubs.map((c) => ids.get(c.id)!), opening: { played: t.results.map(([h, a, x, y]) => [at.get(h)!, at.get(a)!, x, y] as const), rounds: t.fixtures.map((r) => r.map(([h, a]) => [at.get(h)!, at.get(a)!] as const)) } };
    }), abroad: [{ names: SPANISH, countries: abroad.map((n) => n.index) }, ...[...europe, ...single, ...guests, ...abroadToo].map((n) => ({ names: n.names, countries: [n.index] }))],
  };
  const CUP_NAME = /^(Copa|Coupe|Taça|Supercopa|Cup)\b|\b(Cup|Pokal)$/;
  // Quem está numa copa está numa liga. O clube que só apareceria num mata-mata traz a divisão em que joga de verdade, pelo catálogo,
  // em pontos corridos de dois turnos, sem acesso nem queda: o regulamento e os prazos reais dela ainda não foram escritos.
  const idAt = new Map<number, string>([...ids].map(([id, i]) => [i, id]));
  for (const { c } of lower) { const i = indexOf.get(plain(c.name)); if (i !== undefined && clubs[i]!.country === home && !idAt.has(i)) idAt.set(i, c.id); }
  const led = new Set([...plan.leagues.filter((l) => l.category === 'men_first').flatMap((l) => l.clubs), ...plan.cups.filter((c) => 'region' in c).flatMap((c) => Object.values(c.pools).flat())]);
  const clubNames = new Set(clubs.map((c) => c.name));
  const about = new Map([...europe, ...single, ...guests, ...abroadToo].map((n) => [n.index, n]));
  const named = new Set([...plan.leagues, ...plan.cups, ...plan.continental, ...plan.uefa.map((t) => t.regulation)].map((x) => x.name));
  /** Uma divisão do catálogo vira liga com quem dela ainda não tem uma. Grupo de menos de quatro fica de fora, e é dito no relatório. */
  const open = (code: string, at: number, competition: string, list: readonly string[], whole = false): void => {
    const n = about.get(at), pool = { pool: n?.names ?? nationNames(code) ?? SPANISH, confederation: countries[at]!.confederation };
    let tier = Math.max(0, ...plan.leagues.filter((l) => l.country === at && l.category === 'men_first').map((l) => l.tier));
    const waiting = list.map(clubById).filter(isListed).flatMap((c) => {
      const i = ids.get(c.id) ?? (at === home ? indexOf.get(plain(c.name)) : undefined);
      return i !== undefined && (led.has(i) || clubs[i]!.country !== at) ? [] : [{ c, i }];
    });
    if (waiting.length < 4 || tier >= 20) return;
    const members = waiting.map(({ c, i }) => {
      if (i === undefined) {
        i = clubs.length;
        ids.set(c.id, i);
        if (at === home) indexOf.set(plain(c.name), i);
        let name = c.name;
        for (let k = 1; clubNames.has(name); k++) name = k === 1 ? `${c.name} (${code})` : `${c.name} (${code}, ${k})`;
        clubNames.add(name);
        enlist(c, { country: at, tier: Math.min(tier + 1, 4), wealth: at === home ? .75 * SPONSORSHIP_ONLY : (n?.wealth ?? .3) * .35, origins: at === home ? origins : [pool], name });
      }
      led.add(i);
      return i;
    });
    const groups = whole ? 1 : Math.ceil(members.length / 24);
    for (let g = 0; g < groups && tier < 20; g++) {
      let name = competition;
      for (let k = 2; named.has(name); k++) name = k === 2 ? `${competition} (${code})` : `${competition} (${code}, ${k - 1})`;
      named.add(name);
      plan.leagues.push({ country: at, name, category: 'men_first', tier: ++tier, clubs: members.filter((_, k) => k % groups === g).sort(byStrength), slots: 0 });
    }
  };
  const divisionsOf = (code: string) => catalog(code).competitions.filter((e) => !CUP_NAME.test(e.competition));
  for (const alone of clubs.map((_, i) => i).filter((i) => !led.has(i))) {
    if (led.has(alone)) continue; // entrou com a divisão de um anterior
    const at = clubs[alone]!.country, code = countries[at]!.code, id = idAt.get(alone) ?? '';
    const division = divisionsOf(code).filter((e) => Object.values(e.entries).flat().includes(id)).sort((a, b) => b.season - a.season)[0];
    // Sem divisão no catálogo (dois regionais franceses): nada a inventar. Divisão em grupos: só o dele.
    if (division) open(code, at, division.competition, Object.values(division.entries).find((list) => list.includes(id))!);
  }
  // As primeiras divisões a mais, quando pedidas: quem já entrou por uma copa não é contado de novo.
  if (leagues !== 'catalog') for (const [code, competition] of Object.entries(FIRST_DIVISIONS)) {
    if (!listedOne(leagues, code)) continue;
    const newest = (name: string) => Object.values(divisionsOf(code).filter((e) => e.competition === name).sort((a, b) => b.season - a.season)[0]?.entries ?? {});
    const at = country(code), second = SECOND_DIVISIONS[code];
    const pair = NATIONAL_PAIRS[code];
    for (const list of newest(competition)) open(code, at, competition, list);
    if (!second) continue;
    for (const list of newest(second[0])) open(code, at, second[0], list, !!pair);
    // Segunda em grupos: as duas seguem regulamento, que também diz quem sobe e quem cai.
    if (pair) { plan.leagues.filter((x) => x.country === at && x.category === 'men_first').forEach((l) => { const reg = pair[l.tier - 1]!; l.name = reg.name; l.regulation = reg; l.slots = 0; }); continue; }
    const under = LOWER_ONLY[code];
    if (under) { plan.leagues.filter((x) => x.country === at && x.category === 'men_first' && x.tier === 2).forEach((l) => { l.name = under.name; l.regulation = under; l.slots = 0; }); continue; }
    // Entre as duas, sobem e caem tantos quantos a fonte diz.
    for (const l of plan.leagues.filter((x) => x.country === at && x.category === 'men_first')) l.slots = second[1];
  }
  // As copas nacionais, com as ligas já montadas.
  for (const [code, knockout] of Object.entries(NATIONAL_CUPS)) {
    if (leagues === 'catalog' || !listedOne(leagues, code)) continue;
    const at = country(code), listed = NATIONAL_CUP_ENTRANTS[code], direct = knockout.pools['principais']!;
    const teams = listed ? listed.map((id) => ids.get(id)).filter((i): i is number => i !== undefined && clubs[i]!.country === at)
      : plan.leagues.filter((x) => x.country === at && x.category === 'men_first' && x.tier === 1).flatMap((x) => x.clubs);
    // Só se todos os participantes existem no jogo: ninguém é inventado para fechar a chave.
    if (teams.length !== direct + knockout.pools['preliminar']!) continue;
    const strongest = [...teams].sort(byStrength);
    plan.cups.push({ country: at, name: knockout.name, regulation: knockout, pools: { principais: strongest.slice(0, direct), preliminar: strongest.slice(direct) } });
  }
  if (leagues === 'catalog') for (const code of catalogCountries()) {
    // A lista mais nova de cada divisão, de cima para baixo.
    const latest = new Map<string, Entrants>();
    for (const e of divisionsOf(code)) if ((latest.get(e.competition)?.season ?? 0) < e.season) latest.set(e.competition, e);
    const ordered = [...latest.values()].sort((a, b) => b.season - a.season || (a.tier ?? a.level ?? 9) - (b.tier ?? b.level ?? 9));
    for (const e of ordered) for (const list of Object.values(e.entries)) open(code, country(code), e.competition, list);
  }
  return plan;
}
