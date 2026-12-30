import data from './real-standings.json' with { type: 'json' };

/**
 * Força do elenco dos clubes das Séries A e B, medida pelos pontos que fizeram de 2024 a 2026, no lugar de palpite. A reputação continua
 * dizendo o tamanho do clube (receita, público); aqui se diz só quão forte é o time. Fontes no arquivo; a conta, em docs/dados-reais/atletas.md.
 */
interface Season { year: number; /** Peso do ano. */ weight: number; first: Record<string, number>; second: Record<string, number> }
export const STANDINGS = data as unknown as { readOn: string; sources: string[]; seasons: Season[] };

/** Quanto um clube faz a mais na Série B do que na Série A, na média dos 16 casos de quem trocou de divisão entre 2024 e 2026. */
export const DIVISION_GAP = 24;
/** Pontos na Série B de quem acabava de subir da C: média dos oito casos de 2025 e 2026. */
const NEWCOMER = 41;
/** Escala: 84 para quem faz 79 pontos por ano na Série A, e 0,63 por ponto. Com 90 e 0,72, Flamengo e Palmeiras passavam de Barcelona e Manchester City. */
const TOP = 84, TOP_POINTS = 79.4, PER_POINT = .63;

/** Pontos por ano, na medida da Série A. Quem não jogou nenhuma das duas em 2026 subiu da C. */
export function pointsOf(club: string): number {
  let sum = 0, weights = 0;
  for (const [i, s] of STANDINGS.seasons.entries()) {
    const points = s.first[club] ?? (club in s.second ? s.second[club]! - DIVISION_GAP : i === 0 ? NEWCOMER - DIVISION_GAP : undefined);
    if (points === undefined) continue;
    sum += points * s.weight;
    weights += s.weight;
  }
  return sum / weights;
}

/** Na mesma escala da reputação, de 1 a 99. */
export const strengthOf = (club: string): number => Math.min(99, Math.max(1, TOP - (TOP_POINTS - pointsOf(club)) * PER_POINT));
