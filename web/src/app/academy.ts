import type { Routes } from '../api/v1.gen.ts';
import { type Attribute, type SquadPlayer } from './game.ts';

/** O que só a leitura da base traz: evolução, estimativa, minutos, prazo da idade e o conselho da comissão. */
export type Notes = Routes['getAcademy']['response']['players'][number];
export type Advice = NonNullable<Notes['advice']>['action'];
/** O que pede decisão antes vem primeiro. */
export const ADVICE: readonly Advice[] = ['promote', 'move_up', 'renew', 'release', 'loan', 'play', 'keep'];

/** Do primeiro degrau ao profissional. Nem todo clube tem todos: o sub-15 só existe em universos mais novos. */
export const LADDER = ['men_u15', 'men_u17', 'men_u20', 'men_first'] as const;
export type Step = (typeof LADDER)[number];
/** Idade-limite de cada equipe de base, contada pelo ano de nascimento, como em matches.check_lineup. */
const MAX_AGE: Record<string, number> = { men_u15: 15, men_u17: 17, men_u20: 20 };
export const tooOld = (category: string, age: number): boolean => age > (MAX_AGE[category] ?? Infinity);
export const YOUTH: readonly string[] = ['men_u15', 'men_u17', 'men_u20'];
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
export interface Prospect { p: SquadPlayer; teamId: string; category: string; level: number | null; /** Nível médio do profissional na mesma posição. */ bar: number | null; /** Quantos do profissional na posição, e quantos ele já supera. */ rivals: number; passed: number; notes: Notes | null }
export interface Team { id: string; category: string; players: readonly SquadPlayer[] }

export function prospects(teams: readonly Team[], notes: readonly Notes[] = []): Prospect[] {
  const first = teams.find((x) => x.category === 'men_first')?.players ?? [];
  return teams.filter((x) => YOUTH.includes(x.category)).flatMap((x) => x.players.map((p) => {
    const level = levelOf(p), rivals = first.filter((q) => q.position === p.position).map(levelOf).filter((n) => n !== null);
    return { p, teamId: x.id, category: x.category, level, bar: mean(rivals), rivals: rivals.length, passed: level === null ? 0 : rivals.filter((n) => n < level).length, notes: notes.find((n) => n.player.id === p.id) ?? null };
  }));
}
/** Quanto falta para a média do profissional; negativo já passou. Sem medida fica por último. */
export const gap = (x: Pick<Prospect, 'level' | 'bar'>): number => (x.level === null || x.bar === null ? Infinity : x.bar - x.level);

export interface Growth { attribute: Attribute; by: number }
/** O que mais mudou entre duas medições, do maior ganho à maior perda. */
export function gains(from: Skills, to: Skills, attributes: readonly Attribute[]): Growth[] {
  return attributes.map((attribute) => ({ attribute, by: to[attribute] - from[attribute] })).filter((g) => g.by !== 0).sort((a, b) => b.by - a.by);
}

/** A faixa de até onde ele chega nunca começa abaixo do que ele já é: a estimativa pode ser mais velha que a última medição. */
export function ahead(range: { low: number; high: number }, now: number): { low: number; high: number } | null {
  const low = Math.max(range.low, Math.round(now));
  return range.high > low ? { low, high: range.high } : null;
}

/** Quanto a comissão acha que ele ainda cresce, do meio da faixa ao nível de hoje. Sai da estimativa, que pode errar. */
export type Room = 'great' | 'good' | 'some' | 'little';
export function room(range: { low: number; high: number }, now: number): Room {
  const may = ahead(range, now), more = may ? (may.low + may.high) / 2 - now : 0;
  return more >= 15 ? 'great' : more >= 8 ? 'good' : more >= 3 ? 'some' : 'little';
}
/** A faixa dele perto do nível típico do profissional de hoje. */
export const chance = (may: { low: number; high: number }, first: number): 'above' | 'around' | 'below' => (may.low >= first ? 'above' : may.high < first ? 'below' : 'around');

/** A segurança que a comissão declara, em palavras: a porcentagem não é chance de acerto. */
export const known = (confidence: number): 'little' | 'some' | 'well' => (confidence < .45 ? 'little' : confidence < .65 ? 'some' : 'well');

/** Antes disto o vínculo é de formação, com bolsa: não é contrato profissional (Lei 14.597/2023, art. 99). É a mesma idade mínima do servidor para o principal. */
export const SENIOR_AGE = 16;
