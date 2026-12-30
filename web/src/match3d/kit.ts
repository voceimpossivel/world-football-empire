/** Cores com que cada time entra em campo. Saem da identidade do clube; nada de uniforme oficial. */
import { PATTERNS, identityOf, type ClubLook, type Identity as Club } from '../app/identity.ts';

type Identity = Club['wear'];
export interface Kit { shirt: string; trim: string; ink: string; /** Contorno do nome. */ edge: string; pattern: number; shorts: string; socks: string }
const rgb = (hex: string): number[] => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
/** Diferença que o olho percebe, de 0 a uns 765; pesa mais o verde, como o olho. */
export function apart(a: string, b: string): number {
  const [x, y] = [rgb(a), rgb(b)], r = (x[0]! + y[0]!) / 2, [dr, dg, db] = [x[0]! - y[0]!, x[1]! - y[1]!, x[2]! - y[2]!];
  return Math.sqrt((2 + r / 256) * dr * dr + 4 * dg * dg + (2 + (255 - r) / 256) * db * db);
}
/** Cor em L*a*b*, onde a distância acompanha o olho também no matiz: verde e cinza escuro são parecidos no brilho e não se confundem. */
function lab(hex: string): number[] {
  const [r, g, b] = rgb(hex).map((v) => { const c = v / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }) as [number, number, number];
  const [x, y, z] = [(0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.9505, 0.2126 * r + 0.7152 * g + 0.0722 * b, (0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.089].map((t) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116)) as [number, number, number];
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}
const tells = (a: string, b: string): number => { const [x, y] = [lab(a), lab(b)]; return Math.hypot(x[0]! - y[0]!, x[1]! - y[1]!, x[2]! - y[2]!); };
/** A partir daqui dois times não se confundem. */
const FAR = 34;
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

/** Camisa de um clube sozinho, fora de jogo: sem adversário, nada a faz trocar de desenho. */
export function kitOf(club: ClubLook): { home: Kit; keeper: Kit } {
  const home = first(identityOf(club).wear), clear = (c: string) => Math.min(apart(c, seen(home)), apart(c, GRASS));
  return { home, keeper: plain(KEEPERS.reduce((x, y) => (clear(y) > clear(x) ? y : x)), DARK) };
}

/** O mandante joga com a cor principal. O visitante só troca se de longe os dois se confundem, e a primeira opção é a segunda cor do próprio clube. Goleiros não repetem cor nenhuma. */
export function kitsFor(home: ClubLook, away: ClubLook): { home: Kit; away: Kit; homeKeeper: Kit; awayKeeper: Kit; referee: Kit } {
  const own = identityOf(home).wear, v = identityOf(away).wear,
    smooth = (i: Identity): Kit => ({ ...plain(i.main, i.second), shorts: i.second }),
    
    // Contra camisa de desenho, a segunda cor dela também conta, com folga menor: branco liso some diante de listras brancas.
    second = (k: Kit, o: Kit) => (o.pattern > 0 && k.pattern === 0 ? tells(k.shirt, o.trim) * 1.4 : Infinity),
    far = (k: Kit, h: Kit) => Math.min(tells(seen(k), seen(h)), tells(k.shirt, h.shirt), second(k, h), second(h, k));
  // Primeiro as cores dos dois clubes, com o mandante de camisa lisa se o desenho dela for o que confunde; só depois branco ou azul-marinho.
  const its = [first(v), smooth(v), plain(v.second, v.main)], any = [plain('#f4f4f0', v.main), plain('#1b2a49', '#ffffff')], homes = [first(own), smooth(own)];
  const pairs = [...homes.flatMap((h) => its.map((k) => [h, k] as const)), ...any.map((k) => [homes[0]!, k] as const)];
  const [h, a] = pairs.find(([h, k]) => far(k, h) >= FAR) ?? pairs.reduce((x, y) => (far(y[1], y[0]) > far(x[1], x[0]) ? y : x));
  const free = [...KEEPERS].sort((x, y) => distance(y) - distance(x));
  function distance(c: string): number { return Math.min(apart(c, seen(h)), apart(c, seen(a)), apart(c, GRASS)); }
  // Árbitro de preto, a não ser que alguém já jogue de escuro.
  const worn = [seen(h), seen(a), h.shirt, a.shirt, free[0]!, free[1]!], clear = (c: string) => Math.min(...worn.map((w) => apart(c, w))), judge = REFEREES.find((c) => clear(c) > 170) ?? REFEREES.reduce((x, y) => (clear(y) > clear(x) ? y : x));
  return { home: h, away: a, homeKeeper: plain(free[0]!, '#10131a'), awayKeeper: plain(free[1]!, '#10131a'), referee: { ...plain(judge, judge === DARK ? '#3b414b' : DARK), shorts: DARK, socks: DARK } };
}
