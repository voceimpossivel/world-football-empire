/** Contas simples sobre o que o servidor manda. Nada aqui decide regra do jogo. */
import type { Routes } from '../api/v1.gen.ts';

export type SquadPlayer = Routes['getSquad']['response']['players'][number];
export type LineupData = Routes['getLineup']['response'];
export type Orders = Routes['putLineup']['body']['orders'] & object;

export const TICKS_PER_SECOND = 50;
export const ATTRIBUTES = ['pace', 'acceleration', 'stamina', 'strength', 'passing', 'dribbling', 'finishing', 'tackling', 'positioning', 'composure', 'goalkeeping'] as const;
export type Attribute = (typeof ATTRIBUTES)[number];
export const POSITIONS = ['GK', 'RB', 'CB', 'LB', 'DM', 'CM', 'AM', 'RW', 'LW', 'ST'];
/** Vagas na ordem do contrato (NewLineup em docs/api). */
export const SLOTS = ['GK', 'RB', 'CB', 'CB', 'LB', 'RW', 'CM', 'CM', 'LW', 'ST', 'ST'] as const;
export const BENCH = 7;

/** Centavos em texto viram decimal em texto: Intl formata texto sem perder precisão. */
export function decimal(cents: string): string {
  const neg = cents.startsWith('-'), d = cents.replace('-', '').padStart(3, '0');
  return `${neg ? '-' : ''}${d.slice(0, -2)}.${d.slice(-2)}`;
}
export const negate = (cents: string): string => (cents === '0' ? '0' : cents.startsWith('-') ? cents.slice(1) : `-${cents}`);
export const sum = (list: readonly string[]): string => list.reduce((n, c) => n + BigInt(c), 0n).toString();
/** Débito é positivo no razão; receita, dívida e patrimônio aumentam a crédito e são lidos com o sinal trocado. */
export const natural = (kind: string, cents: string): string => (kind === 'asset' || kind === 'expense' ? cents : negate(cents));

/** Minuto de jogo como na súmula: o primeiro é 1, e o fim do primeiro tempo ainda é dele. O motor não tem acréscimos. */
export const matchMinute = (tick: number): number => Math.max(1, Math.ceil(tick / TICKS_PER_SECOND / 60));
/** detail de gol: "player=9 x=... y=... assist=7 own=1", com índices da escalação. Outro formato não é interpretado. */
export function parseGoal(detail: string): { player: number; assist: number | null; own: boolean } | null {
  const f = new Map(detail.split(' ').map((p) => p.split('=') as [string, string]));
  const int = (k: string) => (/^\d+$/.test(f.get(k) ?? '') ? Number(f.get(k)) : null);
  const player = int('player');
  return player === null ? null : { player, assist: int('assist'), own: f.get('own') === '1' };
}

export const addDays = (day: string, n: number): string => new Date(Date.parse(day) + n * 86_400_000).toISOString().slice(0, 10);
/** Primeiro dia do mês, `n` meses adiante. */
export const monthStart = (day: string, n = 0): string => new Date(Date.UTC(Number(day.slice(0, 4)), Number(day.slice(5, 7)) - 1 + n, 1)).toISOString().slice(0, 10);

/** starters.3.over_age -> { place: 'starters.3', why: 'over_age' } */
export function lineupProblems(fields: readonly string[]): Map<string, string> {
  return new Map(fields.flatMap((f) => { const m = /^((?:starters|bench)\.\d+)\.(\w+)$/.exec(f); return m ? [[m[1]!, m[2]!] as const] : []; }));
}

export interface Draft { version: number; starters: (string | null)[]; bench: (string | null)[]; orders: { [K in 'formation' | 'line' | 'width' | 'intensity']: Exclude<Orders[K], undefined> } }
export const draftOf = (l: LineupData): Draft => ({
  version: l.version, orders: l.orders,
  starters: SLOTS.map((_, i) => l.starters[i]?.playerId ?? null),
  bench: Array.from({ length: BENCH }, (_, i) => l.bench[i]?.playerId ?? null),
});
/** Põe o atleta na vaga. Se ele já estava em outra, quem ocupava esta vai para lá: ninguém fica repetido nem some. */
export function place(d: Draft, group: 'starters' | 'bench', at: number, playerId: string | null): Draft {
  const next = { ...d, starters: [...d.starters], bench: [...d.bench] };
  const before = next[group][at] ?? null;
  if (playerId !== null) for (const g of ['starters', 'bench'] as const) next[g] = next[g].map((p) => (p === playerId ? before : p));
  next[group][at] = playerId;
  return next;
}
/** Completa vagas vazias com quem é da posição, do mais descansado ao mais cansado. Vaga sem ninguém da posição continua vazia. */
export function fillByPosition(d: Draft, squad: { id: string; position: string; condition: number | null }[]): Draft {
  const used = new Set([...d.starters, ...d.bench]);
  const free = squad.filter((p) => !used.has(p.id)).sort((a, b) => (b.condition ?? -1) - (a.condition ?? -1));
  const starters = d.starters.map((now, i) => {
    if (now !== null) return now;
    const at = free.findIndex((p) => p.position === SLOTS[i]);
    return at < 0 ? null : free.splice(at, 1)[0]!.id;
  });
  return { ...d, starters };
}
