import { readdirSync, readFileSync } from 'node:fs';

/** Clube real do catálogo. Fontes, estimativas e limites: docs/CLUBES_REAIS.md. */
export interface CatalogClub {
  /** Estável: não muda se o nome mudar. Começa pelo código do país. */ id: string;
  name: string;
  /** Estado, província ou equivalente (ISO 3166-2 sem o país); no Brasil, a UF. */ region: string | null;
  wikidata: string | null;
}
/** Clube cujos dados e elenco estão em real-2027.json: aqui só aparece para os campeonatos o citarem. */
export interface DetailedClub extends CatalogClub { detailed: true }
export interface ListedClub extends CatalogClub {
  /** Gerada, sem repetição no país; não é a sigla oficial. */ short: string;
  city: string | null; founded: number | null; stadium: string | null; capacity: number | null;
  /** Duas cores tiradas do uniforme principal; aproximação. */ colours: string[] | null;
  /** Divisão nacional na lista mais recente; nulo para quem não está em nenhuma das listadas. */ tier: number | null;
  /** Posição no ranking oficial, quando há um. */ ranking: number | null;
  /** Estimada. */ reputation: number;
  /** Equipe reserva de outro clube. */ reserve?: true;
}
export type Club = DetailedClub | ListedClub;
/** Participantes por caminho de entrada, com as chaves de regulations.ts, do mais forte ao mais fraco. Num país, a divisão usa a chave "clubes"; a MLS de 2027, "leste" e "oeste". */
export interface Entrants {
  competition: string; season: number; /** Divisão nacional. */ tier?: number;
  /** Campeonato estadual: o estado e a divisão dentro dele. */ region?: string; level?: number;
  /** Lista em parte deduzida, e o que foi deduzido. Sem o campo, a lista é a da fonte. */ inferred?: string;
  /** Só os clubes confirmados naquela divisão: a lista soma-se à última lista completa, não a substitui. */ partial?: boolean;
  entries: Record<string, string[]>;
}
export interface Catalog { country: string; readOn: string; sources: string[]; competitions: Entrants[]; clubs: Club[] }
/** Torneios entre países: só participantes, com os clubes nos arquivos de cada um. */
export interface Continental { confederation: string; readOn: string; sources: string[]; competitions: Entrants[] }

const folder = new URL('./', import.meta.url), cache = new Map<string, unknown>();
/** Lê sob demanda: o mundo inteiro não precisa ficar na memória de quem usa um país. */
function load(path: string): unknown {
  if (!cache.has(path)) cache.set(path, JSON.parse(readFileSync(new URL(path, folder), 'utf8')));
  return cache.get(path);
}
const codes = (path: string): string[] => readdirSync(new URL(path, folder)).filter((f) => f.endsWith('.json')).map((f) => f.slice(0, -5)).sort();

/** Países com catálogo, pelo código de três letras. */
export const catalogCountries = (): string[] => codes('./countries/');
export const catalogConfederations = (): string[] => codes('./continental/');
export const catalog = (country: string): Catalog => load(`./countries/${country}.json`) as Catalog;
export const continental = (confederation: string): Continental => load(`./continental/${confederation}.json`) as Continental;
export const isListed = (c: Club): c is ListedClub => 'short' in c;

/** O clube de um identificador, de qualquer país. */
export function clubById(id: string): Club {
  const club = catalog(id.slice(0, 3).toUpperCase()).clubs.find((c) => c.id === id);
  if (!club) throw new Error(`clube desconhecido: ${id}`);
  return club;
}

/** Os clubes de um caminho de entrada, na ordem da lista. Liga que o catálogo separa em conferências entra inteira em `clubes`. `where` é um país (BRA) ou uma confederação (CONMEBOL). */
export function entrants(where: string, competition: string, season: number, pool = 'clubes'): Club[] {
  const source = catalogCountries().includes(where) ? catalog(where) : catalogConfederations().includes(where) ? continental(where) : null;
  const entries = source?.competitions.find((c) => c.competition === competition && c.season === season)?.entries;
  const ids = entries?.[pool] ?? (pool === 'clubes' && entries?.['leste'] && entries['oeste'] ? [...entries['leste'], ...entries['oeste']] : undefined);
  if (!ids) throw new Error(`sem participantes: ${where}, ${competition} ${season}, ${pool}`);
  return ids.map(clubById);
}
