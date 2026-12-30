import { readFileSync } from 'node:fs';
import type { OwnerKind, Plan, Tenure } from '../../modules/infrastructure/contract.ts';

/** Estádio real. Fontes, estimativas e limites: docs/ESTADIOS_REAIS.md. */
export interface RealStadium {
  /** Estável: não muda se o nome mudar. */ id: string;
  country: string; name: string; city: string | null; region: string | null; capacity: number; opened: number | null;
  /** Nulo: nenhuma fonte lida diz de quem é. */ owner: { kind: OwnerKind; name: string } | null;
  /** Habitantes da cidade. */ people: number | null;
  plan: Plan | null; source: string | null;
  /** Só quando a fonte diz que o campo é todo sintético. Sem isto, grama. */ surface?: 'synthetic';
}
/** A casa de um clube, pelo id do catálogo. name: como o clube se chama lá. */
export interface RealHome { club: string; name: string; country: string; stadium: string; tenure: Tenure }
export const REAL_STADIUMS = JSON.parse(readFileSync(new URL('./stadiums.json', import.meta.url), 'utf8')) as { readOn: string; stadiums: RealStadium[]; homes: RealHome[] };

const byId = new Map(REAL_STADIUMS.stadiums.map((s) => [s.id, s]));
export const stadiumById = (id: string): RealStadium => {
  const s = byId.get(id);
  if (!s) throw new Error(`estádio desconhecido: ${id}`);
  return s;
};
const homes = new Map(REAL_STADIUMS.homes.map((h) => [`${h.country}/${h.name}`, h]));
/** Pelo nome do clube no mundo, que leva a sigla do país quando é repetido: "Nacional (URU)". */
export const homeOf = (country: string, club: string): RealHome | null => homes.get(`${country}/${club.replace(/ \([A-Z]{3}\)$/, '')}`) ?? null;
