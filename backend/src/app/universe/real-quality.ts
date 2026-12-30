import data from './real-quality.json' with { type: 'json' };
import { type Attributes, type Position } from './generate.ts';

/**
 * Do que o atleta fez ao que ele joga. O arquivo traz só fatos públicos (jogos, gols, seleção, prêmios e o que a página dele diz do estilo), com a fonte;
 * a conta fica aqui, à vista. Nenhuma nota de jogo, site ou empresa entra. Fórmula e limites em docs/dados-reais/atletas.md.
 */
export interface Facts {
  name: string; birth?: string;
  /** Convocado para a Copa de 2026: seleção e a força dela (Elo calculado dos resultados desde 1990). */ cup?: [string, number];
  /** Gols pela seleção desde julho de 2022. */ nationGoals?: number;
  /** Liga, gols e, destes, os de pênalti, em 2025–26; no Brasil, em 2026 (BRA e BR2 são as Séries A e B). */ season?: [string, number, number][];
  /** Assistências na Série A de 2026. */ assists?: number;
  /** Entre os que mais jogaram pelo clube em 2026. */ regular?: 1;
  /** Jogos sem sofrer gol na Série A de 2026 (goleiro). */ cleanSheets?: number;
  /** Entre os que mais acertaram na Série A de 2026: 1 no clube, 2 entre os três primeiros do clube, 3 entre os dez do campeonato. */ dribbles?: number; tackles?: number; passes?: number;
  /** Jogos pela seleção principal, pelo menos. */ caps?: number; capGoals?: number; /** Jogos por clubes de Inglaterra, Espanha, Itália, Alemanha e França, pelo menos. */ topLeagues?: number; apps?: number; goals?: number;
  /** Prêmios individuais desde 2022: 3 no mundo ou o melhor de uma grande liga, 2 seleção mundial ou artilheiro, 1 os demais. Os mais antigos, só em três veteranos, valem no máximo 2. */ awards?: { weight: number; what: string }[];
  strong?: string[]; weak?: string[]; foot?: string; source?: string;
  /** O que a página não diz e o assistente acrescentou de conhecimento geral, sem fonte. */ judged?: { strong: string[]; weak: string[] };
}
export const QUALITY = data as unknown as { readOn: string; /** Clubes de que se sabe quem mais jogou em 2026 inteiro. */ covered: string[]; players: Facts[] };

const key = (name: string, birth?: string): string => `${name}|${birth ?? ''}`;
const known = new Map(QUALITY.players.map((p) => [key(p.name, p.birth), p]));
export const factsOf = (p: { name: string; birth?: string }): Facts | undefined => known.get(key(p.name, p.birth));

const between = (n: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, n));
/** Gols que um titular comum da posição faz numa temporada de liga. */
const USUAL: Record<Position, number> = { GK: 0, RB: 1, CB: 1.5, LB: 1, DM: 1.5, CM: 3, AM: 5, RW: 6, LW: 6, ST: 9 };
/** Pênalti vale um terço de gol; com duas ligas na temporada, somam. */
const scored = (f: Facts): number | undefined => f.season?.reduce((n, [, goals, penalties]) => n + goals - penalties * 2 / 3, 0);

/** Pontos de mérito: servem para ordenar e separar os atletas de um elenco, não são o nível. */
export function merit(f: Facts | undefined, position: Position): number {
  if (!f) return 0;
  const goals = scored(f);
  // Quem foi à Copa com menos de dez jogos pela seleção costuma ser reserva: vale metade.
  return (f.cup ? between((f.cup[1] - 1600) / 100, .5, 6) * ((f.caps ?? 10) < 10 ? .5 : 1) : 0)
    + Math.min(3, (f.caps ?? 0) / 35)
    + Math.min(2.5, (f.topLeagues ?? 0) / 100)
    + (f.regular ? 2 : 0)
    + between(((f.cleanSheets ?? 0) - 5) * .35, 0, 3)
    + between(((f.assists ?? 0) - 4) * .35, 0, 2.5)
    + Math.min(3, Math.sqrt(f.nationGoals ?? 0) * .6)
    + (goals === undefined ? 0 : between((goals - USUAL[position]) * .35, 0, 4))
    + Math.min(6, (f.awards ?? []).reduce((n, a) => n + a.weight, 0));
}

const PEAK = 82;
/** Acima de 82 cada ponto vale pouco mais que meio: sem isto os craques empatam no 99 e deixam de ser diferentes. */
const eased = (n: number): number => (n > PEAK ? PEAK + (n - PEAK) * .6 : n);

/** Estilo: o que a página do atleta destaca sobe 7 pontos, o que critica desce 7, e os números da temporada puxam finalização, passe, drible, desarme e defesa. */
export function shaped(attributes: Attributes, f: Facts | undefined, position: Position): Attributes {
  const out = { ...attributes }, goals = f && scored(f);
  const add = (a: string, n: number): void => { if (a in out) out[a as keyof Attributes] += n; };
  for (const [lists, n] of [[[f?.strong, f?.judged?.strong], 7], [[f?.weak, f?.judged?.weak], -7]] as const) for (const a of lists.flatMap((x) => x ?? [])) {
    add(a, n);
    if (a === 'pace') add('acceleration', n);
  }
  if (goals !== undefined && position !== 'GK') add('finishing', between((goals - USUAL[position]) * .4, 0, 5));
  add('passing', Math.min(4, (f?.assists ?? 0) * .4 + (f?.passes ? 2 : 0)));
  add('dribbling', (f?.dribbles ?? 0) * 2);
  add('tackling', (f?.tackles ?? 0) * 2);
  if (position === 'GK') add('goalkeeping', between(((f?.cleanSheets ?? 0) - 5) * .15, 0, 1.5));
  for (const a of Object.keys(out) as (keyof Attributes)[]) out[a] = Math.round(between(eased(out[a]), 1, 99));
  return out;
}
