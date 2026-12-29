/** Cores com que cada time entra em campo. Saem da identidade do clube; nada de uniforme oficial. */
import { PATTERNS, identityOf, type ClubLook, type Identity } from '../app/identity.ts';

export interface Kit { shirt: string; trim: string; ink: string; /** Contorno do nome. */ edge: string; pattern: number; shorts: string; socks: string }
const rgb = (hex: string): number[] => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
/** Diferença que o olho percebe, de 0 a uns 765; pesa mais o verde, como o olho. */
export function apart(a: string, b: string): number {
  const [x, y] = [rgb(a), rgb(b)], r = (x[0]! + y[0]!) / 2, [dr, dg, db] = [x[0]! - y[0]!, x[1]! - y[1]!, x[2]! - y[2]!];
  return Math.sqrt((2 + r / 256) * dr * dr + 4 * dg * dg + (2 + (255 - r) / 256) * db * db);
}
const FAR = 220;
const GRASS = '#3f7f37';
const REFEREES = ['#10131a', '#e8f02c', '#ff5fa2', '#2fd0c8', '#ff7a1a'];
const KEEPERS = ['#f2d21b', '#ff7a1a', '#19c2d1', '#d63fa6', '#2b2f36'];
/** Cor média da camisa vista de longe. */
const seen = (k: Kit): string => { if (k.pattern === 0) return k.shirt; const [a, b] = [rgb(k.shirt), rgb(k.trim)]; return `#${a.map((v, i) => Math.round(v * 0.62 + b[i]! * 0.38).toString(16).padStart(2, '0')).join('')}`; };

const LIGHT = '#ffffff', DARK = '#10131a';
/** Letra que se lê na camisa: a segunda cor em camisa lisa; branco ou preto, com contorno do outro, quando há desenho por baixo. */
function lettering(shirt: string, trim: string, busy: boolean): { ink: string; edge: string } {
  if (!busy && apart(shirt, trim) > 180) return { ink: trim, edge: shirt };
  const under = busy ? [shirt, trim] : [shirt], light = Math.min(...under.map((c) => apart(c, LIGHT))) >= Math.min(...under.map((c) => apart(c, DARK)));
  return light ? { ink: LIGHT, edge: DARK } : { ink: DARK, edge: LIGHT };
}
const plain = (shirt: string, trim: string): Kit => ({ shirt, trim, ...lettering(shirt, trim, false), pattern: 0, shorts: shirt, socks: shirt });
const first = (i: Identity): Kit => ({ shirt: i.main, trim: i.second, ...lettering(i.main, i.second, i.pattern !== 'plain'), pattern: PATTERNS.indexOf(i.pattern), shorts: apart(i.main, '#ffffff') < 90 ? i.second : i.pattern === 'plain' ? i.second : i.main, socks: i.main });

/** O mandante joga com a primeira camisa. O visitante troca se de longe os dois se confundem. Goleiros não repetem cor nenhuma. */
export function kitsFor(home: ClubLook, away: ClubLook): { home: Kit; away: Kit; homeKeeper: Kit; awayKeeper: Kit; referee: Kit } {
  const h = first(identityOf(home)), v = identityOf(away), far = (k: Kit) => Math.min(apart(seen(k), seen(h)), apart(k.shirt, h.shirt));
  const options = [first(v), plain(v.second, v.main), plain('#f4f4f0', v.main), plain('#1b2a49', '#ffffff')];
  const a = options.find((k) => far(k) >= FAR) ?? options.reduce((x, y) => (far(y) > far(x) ? y : x));
  const free = [...KEEPERS].sort((x, y) => distance(y) - distance(x));
  function distance(c: string): number { return Math.min(apart(c, seen(h)), apart(c, seen(a)), apart(c, GRASS)); }
  // Árbitro de preto, a não ser que alguém já jogue de escuro.
  const worn = [seen(h), seen(a), h.shirt, a.shirt, free[0]!, free[1]!], clear = (c: string) => Math.min(...worn.map((w) => apart(c, w))), judge = REFEREES.find((c) => clear(c) > 170) ?? REFEREES.reduce((x, y) => (clear(y) > clear(x) ? y : x));
  return { home: h, away: a, homeKeeper: plain(free[0]!, '#10131a'), awayKeeper: plain(free[1]!, '#10131a'), referee: { ...plain(judge, judge === DARK ? '#3b414b' : DARK), shorts: DARK, socks: DARK } };
}
