import { type Attribute, type SquadPlayer } from './game.ts';

/** Do primeiro degrau ao profissional. */
export const LADDER = ['men_u17', 'men_u20', 'men_first'] as const;
export type Step = (typeof LADDER)[number];
export const YOUTH: readonly string[] = ['men_u17', 'men_u20'];
export const nextStep = (category: string): Step | null => LADDER[LADDER.indexOf(category as Step) + 1 || LADDER.length] ?? null;

type Skills = Record<Attribute, number>;
/** Nível geral na escala das estimativas da comissão: a mesma conta de `rating` em backend/src/modules/academy/growth.ts. Um teste compara as duas. */
export function overall(a: Skills, keeper: boolean): number {
  if (keeper) return .5 * a.goalkeeping + .2 * a.positioning + .15 * a.composure + .05 * (a.strength + a.acceleration + a.passing);
  return (a.pace + a.acceleration + a.stamina + a.strength + a.passing + a.dribbling + a.finishing + a.tackling + a.positioning + a.composure) / 10;
}
export const levelOf = (p: Pick<SquadPlayer, 'attributes' | 'position'>): number | null => (p.attributes ? overall(p.attributes, p.position === 'GK') : null);

export const mean = (list: readonly number[]): number | null => (list.length ? list.reduce((n, x) => n + x, 0) / list.length : null);

/** Uma ficha da base, com a comparação que importa: quem ele teria de passar no profissional. */
export interface Prospect { p: SquadPlayer; teamId: string; category: string; level: number | null; /** Nível médio do profissional na mesma posição. */ bar: number | null; /** Quantos do profissional na posição, e quantos ele já supera. */ rivals: number; passed: number }
export interface Team { id: string; category: string; players: readonly SquadPlayer[] }

export function prospects(teams: readonly Team[]): Prospect[] {
  const first = teams.find((x) => x.category === 'men_first')?.players ?? [];
  return teams.filter((x) => YOUTH.includes(x.category)).flatMap((x) => x.players.map((p) => {
    const level = levelOf(p), rivals = first.filter((q) => q.position === p.position).map(levelOf).filter((n) => n !== null);
    return { p, teamId: x.id, category: x.category, level, bar: mean(rivals), rivals: rivals.length, passed: level === null ? 0 : rivals.filter((n) => n < level).length };
  }));
}
/** Quanto falta para a média do profissional; negativo já passou. Sem medida fica por último. */
export const gap = (x: Pick<Prospect, 'level' | 'bar'>): number => (x.level === null || x.bar === null ? Infinity : x.bar - x.level);

export interface Growth { attribute: Attribute; by: number }
/** O que mais mudou entre duas medições, do maior ganho à maior perda. */
export function gains(from: Skills, to: Skills, attributes: readonly Attribute[]): Growth[] {
  return attributes.map((attribute) => ({ attribute, by: to[attribute] - from[attribute] })).filter((g) => g.by !== 0).sort((a, b) => b.by - a.by);
}
