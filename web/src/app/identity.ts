import crests from './crests.json' with { type: 'json' };

/**
 * Escudo e uniforme de cada clube: um desenho genérico feito a partir do nome, sempre o mesmo para o mesmo clube, em qualquer aparelho.
 * As cores são as que a API manda junto do clube; sem elas, também saem do nome.
 */
export const PATTERNS = ['plain', 'stripes', 'hoops', 'halves', 'sash', 'band', 'cross', 'chevron'] as const;
export const SHAPES = ['shield', 'round', 'pointed', 'square', 'swiss'] as const;
export interface Identity { main: string; second: string; /** Cor das letras sobre `main`. */ ink: string; pattern: (typeof PATTERNS)[number]; shape: (typeof SHAPES)[number]; initials: string; /** Camisa de jogo. O escudo genérico pode ter outro desenho. */ wear: { main: string; second: string; pattern: (typeof PATTERNS)[number] } }

/** Qualquer clube que a API devolve serve. */
export interface ClubLook { /** Nulo: é uma seleção. */ clubId?: string | null; shortName?: string; name: string; colours?: { main: string; second: string } | undefined }

/** Só arquivos que o Wikimedia Commons lista em domínio público. Continuam sendo marca registrada de cada clube: a fonte e o aviso ficam em Preferências. */
export const CRESTS: readonly { club: string; file: string; source: string }[] = crests;
const crestFile = new Map(CRESTS.map((c) => [c.club, c.file]));
/** Pelo nome: quem não está na lista fica com o desenho genérico. */
export const crestOf = (name: string): string | null => { const file = crestFile.get(name); return file ? `/crests/${file}` : null; };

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
  const words = name.replace(/\s*\(.*?\)/g, '').split(/\s+/).filter((w) => w && !SMALL.has(w.toLowerCase()));
  return (words.length > 1 ? words.slice(0, 3).map((w) => [...w][0]) : [...(words[0] ?? '')].slice(0, 2)).join('').toUpperCase();
}

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => { const c = parseInt(hex.slice(i, i + 2), 16) / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}
export function contrast(a: string, b: string): number {
  const [x, y] = [luminance(a), luminance(b)];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

/**
 * Desenho da camisa titular, só de clubes em que uma fonte o descreve (docs/dados-reais/camisas.md). É o tipo de desenho com as cores do clube, não a
 * cópia de um uniforme: nada de marca, patrocínio ou detalhe de temporada. `true`: a camisa é da segunda cor. Um par de cores: as do clube não trazem a da camisa.
 */
const TRADITION = new Map<string, readonly [(typeof PATTERNS)[number], (true | readonly [string, string])?]>([
  ...['Atlético Mineiro', 'Avaí', 'Botafogo', 'Ceará', 'Figueirense', 'Fluminense', 'Grêmio', 'Juventude', 'Náutico', 'Operário Ferroviário', 'Paysandu',
    'Juventus', 'Udinese', 'Newcastle United', 'Sunderland', 'Sheffield United', 'Stoke City', 'Sporting Gijón', 'Real Betis', 'Real Sociedad', 'Espanyol', 'Porto', 'Peñarol', 'AC Milan', 'Inter Milan', 'Barcelona'].map((n) => [n, ['stripes']] as const),
  ...['Atlético Goianiense', 'Flamengo', 'Fortaleza', 'Santa Cruz', 'Sport', 'Vitória', 'Celtic', 'Queens Park Rangers'].map((n) => [n, ['hoops']] as const),
  ['Coritiba', ['hoops', true]], ['Reading', ['hoops', true]], ['São Paulo', ['band']], ['Criciúma', ['band']], ['CRB', ['band', true]],
  ['Boca Juniors', ['band']], ['Vasco da Gama', ['sash']], ['Ponte Preta', ['sash', true]], ['Athletico Paranaense', ['sash', true]], ['Rayo Vallecano', ['sash']], ['Blackburn Rovers', ['halves']],
  ['Corinthians', ['plain', true]], ['Bahia', ['plain', ['#FFFFFF', '#0B4EA2']]],
]);
/** Há clube com o mesmo nome em outro país (Barcelona de Guayaquil, por exemplo): o desenho vale só para o das cores daqui. */
const ONLY_IN = new Map([['Barcelona', '#05003B'], ['Boca Juniors', '#000080'], ['Real Sociedad', '#0042FF']]);

export function identityOf({ name, colours }: ClubLook): Identity {
  // Sem clube: camisa neutra.
  if (!name) return { main: '#8796aa', second: '#dfe6ee', ink: '#10131a', pattern: 'plain', shape: 'shield', initials: '', wear: { main: '#8796aa', second: '#dfe6ee', pattern: 'plain' } };
  const h = hash(name), [main, second] = colours ? [colours.main, colours.second] : COLOURS[h % COLOURS.length]!;
  // Vermelho com preto, por exemplo, não se lê: as letras vão para branco ou preto.
  const ink = contrast(main, second) >= 3 ? second : contrast(main, '#ffffff') >= contrast(main, '#10131a') ? '#ffffff' : '#10131a';
  // Clube com cores conhecidas não ganha desenho sorteado: sem fonte que descreva o desenho, camisa lisa. O sorteio é só para clube sem cor nenhuma.
  const pattern = PATTERNS[(h >>> 8) % PATTERNS.length]!, [worn, swap] = (colours && (ONLY_IN.get(name) ?? main) === main && TRADITION.get(name)) || [colours ? 'plain' : pattern], from = swap === true ? [second, main] as const : swap ?? [main, second] as const;
  return { main, second, ink, pattern, shape: SHAPES[(h >>> 16) % SHAPES.length]!, initials: initialsOf(name), wear: { main: from[0], second: from[1], pattern: worn } };
}

export type Line = 'gk' | 'def' | 'mid' | 'att';
export const lineOf = (position: string): Line => (position === 'GK' ? 'gk' : ['RB', 'CB', 'LB'].includes(position) ? 'def' : ['DM', 'CM', 'AM'].includes(position) ? 'mid' : 'att');
const FAMILY = new Set(['júnior', 'junior', 'jr', 'jr.', 'neto', 'filho', 'sobrinho']);
// Partículas que fazem parte do sobrenome: "van Dijk", "Mac Allister", "De Bruyne". O "de" minúsculo, como em "de Arrascaeta", fica de fora, a não ser em "van de Ven" e "de la Cruz".
const PARTICLES = new Set(['van', 'von', 'der', 'den', 'ter', 'ten', 'le', 'la', 'el', 'al', 'ben', 'di', 'del', 'mac', 'st.', 'saint']);
const joins = (words: readonly string[], i: number): boolean => {
  const w = words[i]!;
  return PARTICLES.has(w.toLowerCase()) || w === 'De' || w === 'Da' || (w === 'de' && (words[i - 1]!.toLowerCase() === 'van' || words[i + 1] === 'la'));
};
/** Nome que cabe na camisa fica inteiro ("Alan Patrick"); "Cleclino Vatreira Nunes" vira "C. Nunes". O nome inteiro fica no seletor e na ficha. */
export function shirtName(name: string, max = 13): string {
  const words = name.split(/\s+/).filter(Boolean);
  const whole = words.join(' ');
  if (words.length < 2 || whole.length <= max) return whole;
  let from = words.length > 2 && FAMILY.has(words.at(-1)!.toLowerCase()) ? words.length - 2 : words.length - 1;
  while (from > 1 && joins(words, from - 1)) from--;
  const last = words.slice(from).join(' ');
  // Na vaga estreita do celular fica só o sobrenome.
  return max < 10 ? last : `${[...words[0]!][0]}. ${last}`;
}
