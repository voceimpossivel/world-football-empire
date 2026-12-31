import { AppError } from '../platform/errors.ts';
import { compareText } from './world/season-plan.ts';

/** Ordem pedida numa busca de atletas, sobre a lista inteira e não só a página. Empate: pelo id. */
export interface SearchOrder<K extends string> { sort?: K | undefined; direction?: 'asc' | 'desc' | undefined }

/** Sem direção, o que se costuma querer ver primeiro: o melhor, o mais caro, o salário mais baixo, o mais novo. */
const FIRST = { level: 'desc', value: 'desc', wage: 'asc', age: 'asc' } as const;

/** O cursor de uma busca ordenada é s_<chave>_<id>; o da ordem de sempre não serve aqui, nem o contrário. */
export function sortedPage<T, K extends keyof typeof FIRST>(found: T[], o: SearchOrder<K> & { cursor?: string | undefined; limit: number }, key: Record<K, (x: T) => number>, idOf: (x: T) => string): { page: T[]; nextCursor: string | null } {
  const of = key[o.sort!], sign = (o.direction ?? FIRST[o.sort!]) === 'asc' ? 1 : -1;
  const [mark, value, last] = o.cursor?.split('_') ?? [];
  if (o.cursor && (mark !== 's' || !last)) throw new AppError('invalid_request', ['cursor']);
  const byId = (a: string, b: string) => a.length - b.length || compareText(a, b);
  const rest = found.filter((x) => !o.cursor || sign * (of(x) - Number(value)) > 0 || (of(x) === Number(value) && byId(idOf(x), last!) > 0))
    .sort((a, b) => sign * (of(a) - of(b)) || byId(idOf(a), idOf(b)));
  const page = rest.slice(0, o.limit), end = page.at(-1);
  return { page, nextCursor: end !== undefined && rest.length > page.length ? `s_${of(end)}_${idOf(end)}` : null };
}

/** A ordem de sempre, já pronta: só corta a página. */
export function usualPage<T>(found: T[], limit: number, cursorOf: (x: T) => string): { page: T[]; nextCursor: string | null } {
  const page = found.slice(0, limit), end = page.at(-1);
  return { page, nextCursor: end !== undefined && found.length > page.length ? cursorOf(end) : null };
}
