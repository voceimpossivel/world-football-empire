import type { Routes } from '../api/v1.gen.ts';

export type PlayerStats = Routes['getPlayerStats']['response'];
export type Totals = PlayerStats['seasons'][number]['total'];
export type TeamMan = Routes['getTeamStats']['response']['players'][number];

/** Faixas da nota de 0 a 10. A nota comum fica perto de 6,7. */
export const band = (rating: number | null): 'none' | 'poor' | 'fair' | 'good' | 'great' => (rating === null ? 'none' : rating < 6 ? 'poor' : rating < 7 ? 'fair' : rating < 8 ? 'good' : 'great');
/** Parte certa; sem tentativa ou sem medição não há aproveitamento, que é diferente de zero. */
export const share = (done: number | null, tried: number | null): number | null => (done === null || !tried ? null : done / tried);
/** Média por jogo medido. */
export const each = (n: number | null, games: number): number | null => (n === null || !games ? null : n / games);

/** Quem lidera em algo, com desempate por menos minutos. Sem ninguém acima de zero, não há destaque. */
export function leader(list: readonly TeamMan[], of: (p: TeamMan) => number | null): TeamMan | null {
  const known = list.filter((p) => (of(p) ?? 0) > 0);
  return known.sort((a, b) => of(b)! - of(a)! || a.minutes - b.minutes)[0] ?? null;
}
/** Para a melhor nota do elenco não ser de quem entrou uma vez: um terço dos minutos de quem mais jogou. */
export const settled = (list: readonly TeamMan[]): TeamMan[] => { const most = Math.max(0, ...list.map((p) => p.minutes)); return list.filter((p) => p.minutes >= most / 3); };
