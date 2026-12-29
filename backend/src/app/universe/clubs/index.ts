import BRA from './BRA.json' with { type: 'json' };

/** Clube real do catálogo. Fontes, estimativas e limites: docs/CLUBES_REAIS.md. */
export interface CatalogClub {
  /** Estável: não muda se o nome mudar. */ id: string;
  name: string;
  /** Estado, província ou equivalente; no Brasil, a UF. */ region: string | null;
  wikidata: string | null;
}
/** Clube cujos dados e elenco estão em real-2027.json: aqui só aparece para os campeonatos o citarem. */
export interface DetailedClub extends CatalogClub { detailed: true }
export interface ListedClub extends CatalogClub {
  /** Gerada, sem repetição no país; não é a sigla oficial. */ short: string;
  city: string; founded: number | null; stadium: string | null; capacity: number | null;
  /** Duas cores tiradas do uniforme principal; aproximação. */ colours: string[];
  /** Divisão nacional; nulo para quem só disputa campeonato estadual ou regional. */ tier: number | null;
  /** Posição no ranking oficial do país; nulo para quem não aparece nele. */ ranking: number | null;
  /** Estimada a partir do ranking e da divisão. */ reputation: number;
}
/** Participantes por caminho de entrada, com as chaves de regulations.ts, do mais forte ao mais fraco pelo ranking. */
export interface Entrants { competition: string; season: number; entries: Record<string, string[]> }
export interface Catalog { country: string; readOn: string; sources: string[]; competitions: Entrants[]; clubs: (DetailedClub | ListedClub)[] }

/** Um arquivo por país, com o código de três letras. */
export const CATALOGS: readonly Catalog[] = [BRA as unknown as Catalog];
export const isListed = (c: DetailedClub | ListedClub): c is ListedClub => 'short' in c;

/** Os clubes de um caminho de entrada, na ordem da lista. */
export function entrants(country: string, competition: string, season: number, pool = 'clubes'): (DetailedClub | ListedClub)[] {
  const catalog = CATALOGS.find((c) => c.country === country), ids = catalog?.competitions.find((c) => c.competition === competition && c.season === season)?.entries[pool];
  if (!catalog || !ids) throw new Error(`sem participantes: ${country}, ${competition} ${season}, ${pool}`);
  return ids.map((id) => catalog.clubs.find((c) => c.id === id)!);
}
