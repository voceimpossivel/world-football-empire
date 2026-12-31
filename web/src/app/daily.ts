import type { Routes } from '../api/v1.gen.ts';

export type Life = Routes['getSquadLife']['response'];
export type Man = Life['players'][number];
export const LOADS = ['auto', 'rest', 'light', 'normal', 'extra'] as const;
export const ROLES = ['key', 'regular', 'rotation', 'backup', 'prospect'] as const;
export const TOPICS = ['praise', 'demand', 'encourage', 'explain'] as const;
export type Alert = 'risk' | 'sad' | 'bench' | 'contract' | 'settling';

/** Folga, em parte dos minutos, antes de dizer que ele joga menos do que esperava. */
const SLACK = .2;
/** Antes disso é cedo para reclamar: o servidor também só mexe na moral a partir daí. */
const GAMES = 5;
export const benched = (p: Man): boolean => p.role.games >= GAMES && p.role.expectedShare !== null && p.role.playedShare !== null && p.role.expectedShare - p.role.playedShare > SLACK;
export const risky = (p: Man): boolean => p.risk?.level === 'high' || p.risk?.level === 'very_high';

/** O que pede atenção num atleta, do mais ao menos urgente. */
export function alerts(p: Man): Alert[] {
  return [...(risky(p) ? ['risk' as const] : []), ...(p.morale !== null && p.morale < -.15 ? ['sad' as const] : []), ...(benched(p) ? ['bench' as const] : []), ...(p.contractEnding ? ['contract' as const] : []), ...(p.settling ? ['settling' as const] : [])];
}
/** Só o que muda a decisão de pôr em campo hoje. */
export const matchAlerts = (p: Man): Alert[] => alerts(p).filter((a) => a === 'risk' || a === 'settling');
const WEIGHT: Record<Alert, number> = { risk: 3, sad: 3, bench: 2, contract: 1, settling: 1 };
/** Quanto ele pede atenção: serve só para pôr a lista em ordem. */
export const urgency = (p: Man): number => alerts(p).reduce((n, a) => n + WEIGHT[a], 0) + (p.risk?.level === 'very_high' ? 2 : 0) + (p.morale !== null && p.morale <= -.45 ? 2 : 0);
export const planned = (p: Man): boolean => p.training.tomorrow.load !== 'auto' || p.training.tomorrow.focus !== null;
