/**
 * Escudo e uniforme de cada clube. O servidor ainda não guarda cores nem escudos: a identidade é um desenho feito a partir do nome,
 * sempre o mesmo para o mesmo clube, em qualquer aparelho. Quando a API mandar cores, só esta função muda.
 */
export const PATTERNS = ['plain', 'stripes', 'hoops', 'halves', 'sash', 'band', 'cross', 'chevron'] as const;
export const SHAPES = ['shield', 'round', 'pointed', 'square', 'swiss'] as const;
export interface Identity { main: string; second: string; pattern: (typeof PATTERNS)[number]; shape: (typeof SHAPES)[number]; initials: string }

/** Pares que se distinguem entre si também em tons de cinza. */
const COLOURS = [
  ['#c8102e', '#ffffff'], ['#0b3d91', '#ffffff'], ['#0a7a3d', '#ffffff'], ['#16181d', '#ffffff'], ['#f2b705', '#14213d'], ['#6a1b9a', '#ffffff'],
  ['#e85d04', '#10131a'], ['#5bb5e8', '#0b2545'], ['#7a0f22', '#f2c14e'], ['#003f3a', '#f2c14e'], ['#c8102e', '#10131a'], ['#0b3d91', '#f2b705'],
  ['#0a7a3d', '#f2e205'], ['#f4f4f0', '#c8102e'], ['#f4f4f0', '#0b3d91'], ['#10131a', '#f2b705'],
] as const;

/** FNV-1a: espalha nomes parecidos. */
function hash(text: string): number {
  let h = 0x811c9dc5;
  for (const c of text) h = Math.imul(h ^ c.codePointAt(0)!, 0x01000193);
  h ^= h >>> 15;
  return Math.imul(h, 0x2c1b3c6d) >>> 0;
}

const SMALL = new Set(['de', 'da', 'do', 'das', 'dos', 'del', 'la', 'el', 'e', 'y', 'of', 'the']);
export function initialsOf(name: string): string {
  const words = name.split(/\s+/).filter((w) => w && !SMALL.has(w.toLowerCase()));
  return (words.length > 1 ? words.slice(0, 3).map((w) => [...w][0]) : [...(words[0] ?? '')].slice(0, 2)).join('').toUpperCase();
}

export function identityOf(name: string): Identity {
  // Sem clube: camisa neutra.
  if (!name) return { main: '#8796aa', second: '#dfe6ee', pattern: 'plain', shape: 'shield', initials: '' };
  const h = hash(name), [main, second] = COLOURS[h % COLOURS.length]!;
  return { main, second, pattern: PATTERNS[(h >>> 8) % PATTERNS.length]!, shape: SHAPES[(h >>> 16) % SHAPES.length]!, initials: initialsOf(name) };
}

export type Line = 'gk' | 'def' | 'mid' | 'att';
export const lineOf = (position: string): Line => (position === 'GK' ? 'gk' : ['RB', 'CB', 'LB'].includes(position) ? 'def' : ['DM', 'CM', 'AM'].includes(position) ? 'mid' : 'att');
/** "Cleclino Vatreira Nunes" vira "C. Nunes": cabe na camisa. O nome inteiro fica no seletor e na ficha. */
export function shirtName(name: string): string {
  const words = name.split(/\s+/).filter(Boolean);
  return words.length < 2 ? name : `${[...words[0]!][0]}. ${words.at(-1)}`;
}
