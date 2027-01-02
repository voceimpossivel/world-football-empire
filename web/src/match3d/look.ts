/** A aparência de cada jogador: medidas do corpo e do rosto, pele, cabelo, barba e olhos. */

/** Corte de cabelo, em metros de comprimento a partir do couro cabeludo. */
export interface Cut { top: number; side: number; back: number; /** 0 liso, 1 crespo. */ curl: number; /** Quanto a linha da testa recua, em metros. */ recede: number; /** 0 a 1: lados raspados até a pele, em degradê. */ fade: number; /** 0 a 1: quanto do couro cabeludo tem cabelo no alto. */ cover: number; /** Metros que o cabelo desce pela nuca. */ drop?: number; /** Metros do coque. */ bun?: number; /** 0 a 1: topete em pé na testa. */ lift?: number; /** 0 a 1: franja penteada para a frente. */ fringe?: number; /** Trançado rente, em fileiras da testa para trás. */ rows?: boolean; /** Só para dirigente mulher: alto liso, sem espetar. */ sleek?: boolean }
export interface Beard { /** 0 a 1. */ density: number; /** Metros. */ length: number; /** Só em volta da boca. */ goatee: boolean; moustache: number }
/** Ajuste fino do rosto pela foto: alças na metade direita do rosto (x, y, z) e quanto cada uma anda para o lado e para cima, em décimos de milímetro. A outra metade é o espelho. */
export interface Mould { at: readonly number[]; by: readonly number[] }
export interface Look {
  skin: string; hair: string; eyes: string; boots: string;
  /** Escala do boneco, que mede 1,80 m. */ height: number;
  /** Força de cada medida de faces.bin; 0 é o rosto médio. */ shape: Readonly<Record<string, number>>;
  /** 0 a 1: manchas, pintas e a diferença entre os dois lados do rosto. */ seed: number; /** 0 a 1: linhas da pele. */ age: number;
  mould?: Mould;
  cut: Cut; beard: Beard; /** Espessura da sobrancelha, de 0 a 1. */ brow: number; /** Cor da sobrancelha, quando não é a do cabelo. */ brows?: string; /** Cor das pontas no alto, quando descoloridas. */ tips?: string;
}
export const MODEL_HEIGHT = 1.8;
export const SKINS = ['#e3b594', '#d29d78', '#bd8560', '#a06a45', '#84532f', '#653d22', '#4b2c1a'];
const HAIRS = ['#15110f', '#15110f', '#1f1712', '#2d2018', '#4a3320', '#7a5a34'], BOOTS = ['#f4f4f0', '#1a1c20', '#ff5a1f', '#e8ff3a', '#1fb6ff', '#ff2f6d'], EYES = ['#3a2415', '#2e1b10', '#4b3018', '#5b4326', '#5f6b52', '#6d8494'];
const cut = (top: number, side: number, back: number, curl: number, fade: number, recede = 0, cover = 1): Cut => ({ top, side, back, curl, fade, recede, cover });
/** Cortes comuns em campo. */
export const CUTS = {
  bald: cut(0, 0, 0, 0, 0, 0, 0), shaved: cut(0.0032, 0.002, 0.002, 0, 0.1), buzz: cut(0.004, 0.002, 0.002, 0.2, 0.5), short: cut(0.013, 0.006, 0.007, 0.1, 0.15), crop: cut(0.012, 0.0025, 0.0025, 0.15, 0.7), quiff: { ...cut(0.019, 0.004, 0.005, 0.05, 0.5), lift: 1 },
  /** Lados raspados. */ fade: { ...cut(0.013, 0.0012, 0.0012, 0.1, 1), lift: 0.6 }, fringe: { ...cut(0.021, 0.008, 0.008, 0.1, 0.35), fringe: 1 }, curls: cut(0.0185, 0.007, 0.007, 0.75, 0.45),
  full: cut(0.022, 0.014, 0.018, 0.15, 0), curlyTop: cut(0.027, 0.003, 0.004, 0.9, 0.75), afroShort: cut(0.016, 0.011, 0.011, 0.8, 0.05), afro: cut(0.045, 0.036, 0.036, 0.85, 0), receding: cut(0.004, 0.005, 0.006, 0.1, 0.1, 0.02, 0.85),
  long: { ...cut(0.014, 0.012, 0.016, 0.1, 0), drop: 0.1 }, bun: { ...cut(0.004, 0.003, 0.004, 0.05, 0), bun: 0.04 }, topKnot: { ...cut(0.006, 0.002, 0.002, 0.1, 0.8), bun: 0.036 },
  cornrows: { ...cut(0.006, 0.005, 0.005, 0.7, 0), rows: true }, dreads: { ...cut(0.013, 0.012, 0.015, 0.8, 0), rows: true, drop: 0.085 },
} as const satisfies Record<string, Cut>;
export type CutName = keyof typeof CUTS;
/** Cabelo de mulher: comprimento e volume atrás (cai sobre os ombros), sem usar os cortes de atleta. */
/** Mulher: o volume de cima é do próprio Figure (casca de fios, sem entradas); a parte de trás e o coque são peças próprias (studio.ts). */
export const CUTS_F = {
  longLoose: { ...cut(0.02, 0.012, 0.016, 0, 0.6, 0, 1), sleek: true, fringe: 0.5, mesh: 'curtain' }, longTied: { ...cut(0.02, 0.012, 0.016, 0, 0.6, 0, 1), sleek: true, fringe: 0.3, mesh: 'bun' }, mediumWave: { ...cut(0.02, 0.012, 0.016, 0, 0.5, 0, 1), sleek: true, fringe: 0.6, mesh: 'none' },
} as const;
export const BEARDS = {
  none: { density: 0, length: 0, goatee: false, moustache: 0 }, stubble: { density: 0.45, length: 0, goatee: false, moustache: 0.45 }, short: { density: 0.85, length: 0.003, goatee: false, moustache: 0.8 }, full: { density: 1, length: 0.008, goatee: false, moustache: 1 },
  /** Aparada rente. */ trim: { density: 1, length: 0, goatee: false, moustache: 0.62 },
  goatee: { density: 0.85, length: 0.003, goatee: true, moustache: 0.8 }, moustache: { density: 0, length: 0, goatee: false, moustache: 0.9 },
} as const satisfies Record<string, Beard>;
export type BeardName = keyof typeof BEARDS;

/** Medidas que o sorteio usa e até onde vai cada uma. O que não está aqui só muda com referência. */
const RANGE: Record<string, number> = {
  muscle: 0.5, weight: 0.35, shoulders: 0.3, vshape: 0.4, thighs: 0.5, calves: 0.5, arms: 0.5, neckWide: 0.5, shapeA: 0.7, shapeB: 0.5, older: 0.5, headWide: 0.25, headLong: 0.25, headDeep: 0.3, headFat: 0.45, oval: 0.4, square: 0.45, triangular: 0.3, diamond: 0.25,
  foreheadTall: 0.25, temples: 0.5, browAngle: 0.6, browHigh: 0.5, browOut: 0.4, eyeSize: 0.6, eyeApart: 0.6, eyeHigh: 0.4, eyeOpen: 0.7, eyeSlant: 0.7, eyeBag: 0.5, noseWide: 0.7, noseLong: 0.5, noseOut: 0.5, noseHump: 0.8, noseTip: 0.5, noseTipWide: 0.8, nostrils: 0.7, noseFlare: 0.6, noseBridge: 0.8,
  mouthWide: 0.6, mouthHigh: 0.35, mouthCorners: 0.4, lipTop: 0.7, lipBottom: 0.6, chinWide: 0.6, chinLong: 0.4, chinOut: 0.5, jawBones: 0.7, chinCleft: 0.8, cheekBones: 0.7, cheekFull: 0.6, cheekInner: 0.5, earSize: 0.5, earWing: 0.5,
};
/** Sorteio que sai sempre igual para o mesmo código. */
function drawer(key: string): () => number {
  let h = 0x811c9dc5;
  for (const c of key) h = Math.imul(h ^ c.codePointAt(0)!, 0x01000193);
  h >>>= 0;
  return () => { h = (h + 0x9e3779b9) >>> 0; let t = Math.imul(h ^ (h >>> 16), 0x21f0aaad); t = Math.imul(t ^ (t >>> 15), 0x735a2d97); return ((t ^ (t >>> 15)) >>> 0) / 2 ** 32; };
}
/** Aparência inventada, de quem não tem referência: não descreve ninguém. Sai do código do atleta, sempre a mesma. */
export function lookOf(playerId: string): Look {
  const roll = drawer(playerId), of = <T>(list: readonly T[]): T => list[Math.floor(roll() * list.length)]!;
  const skin = Math.floor(roll() * SKINS.length), shape: Record<string, number> = {};
  for (const [name, most] of Object.entries(RANGE)) shape[name] = Math.max(-1, Math.min(1, (roll() + roll() - 1) * most * 1.45));
  const dark = skin > 2, cuts: CutName[] = dark ? ['buzz', 'buzz', 'crop', 'curlyTop', 'afroShort', 'short', 'shaved', 'bald', 'curlyTop', 'afro', 'cornrows', 'dreads', 'topKnot'] : ['short', 'fade', 'crop', 'quiff', 'fringe', 'buzz', 'crop', 'fade', 'curls', 'shaved', 'long', 'bun'];
  const chosen = CUTS[of(cuts)], curl = dark ? Math.max(chosen.curl, 0.55) : chosen.curl;
  return {
    skin: SKINS[skin]!, hair: HAIRS[Math.floor(roll() * (dark ? 3 : HAIRS.length))]!, eyes: EYES[Math.floor(roll() * (dark ? 3 : EYES.length))]!, boots: of(BOOTS), height: 0.965 + roll() * 0.08, shape,
    cut: { ...chosen, curl }, beard: BEARDS[of<BeardName>(['none', 'none', 'none', 'stubble', 'stubble', 'stubble', 'stubble', 'trim', 'trim', 'short', 'full'])], brow: 0.45 + roll() * 0.45, seed: roll(), age: 0.15 + roll() * 0.6,
  };
}

/** Cabelo e barba de quem passou dos 40: grisalho, às vezes escuro ainda. */
/** Grisalho de escuro a branco: quanto mais velho, mais claro, com alguns ainda escuros. */
const greyOf = (t: number): string => { const v = Math.round(44 + t * 150).toString(16).padStart(2, '0'); return `#${v}${v}${v}`; };
/** Dirigente (presidente, diretor): rosto inventado de 40 a 70 anos, sempre igual para o mesmo código. Nunca usa a foto de ninguém. */
export type Sex = 'm' | 'f';
export function executiveOf(id: string, sex: Sex = 'm'): Look {
  const roll = drawer(`dirigente|${sex}|${id}`), base = lookOf(`dirigente|${id}`);
  const hair = greyOf(0.05 + roll() * 0.55);
  // Rosto em repouso: olhar firme e boca fechada, sem as medidas que abrem os olhos ou sorriem.
  const shape = Object.fromEntries(Object.entries(base.shape).map(([k, v]) => [k, k === 'eyeOpen' || k === 'mouthCorners' || k === 'eyeSlant' ? 0 : v * 0.5]));
  if (sex === 'f') {
    // Mulher: cabelo médio ou longo, preso ou solto, sem barba; mandíbula, sobrancelha, pescoço e ombros mais suaves.
    const cutF = roll() < 0.4 ? CUTS_F.longLoose : roll() < 0.7 ? CUTS_F.longTied : CUTS_F.mediumWave;
    const soft = Object.fromEntries(Object.entries(shape).map(([k, v]) => [k, /jaw|chin|cheekB/i.test(k) ? v * 0.7 : k === 'shoulders' || k === 'neckWide' ? v * 0.75 : v]));
    return { ...base, shape: soft, hair, brows: greyOf(roll() * 0.35), cut: cutF, beard: BEARDS.none, brow: 0.25 + roll() * 0.2, age: 0.8 + roll() * 0.2 };
  }
  // Corte social: curto e penteado para o lado, sem fios espetados.
  const cut = roll() < 0.3 ? CUTS[roll() < 0.5 ? 'bald' : 'shaved'] : { ...(roll() < 0.6 ? CUTS.receding : CUTS.crop), curl: 0, lift: 0 };
  return { ...base, shape, hair, brows: greyOf(roll() * 0.45), cut, beard: roll() < 0.35 ? BEARDS.trim : BEARDS.none, brow: 0.35 + roll() * 0.3, age: 0.8 + roll() * 0.2 };
}

/** O que se sabe da aparência de um atleta real, tirado de foto com licença livre. O resto do rosto e do corpo é inventado. */
export interface Portrait {
  /** Clube na data da coleta: separa homônimos. */ club: string; /** Há homônimo em outro clube. */ only?: boolean; skin: string; hair: string; eyes?: string; brows?: string; tips?: string; /** Entradas na testa, em metros. */ recede?: number; cut: CutName; beard: BeardName; brow?: number; curl?: number; shape: Readonly<Record<string, number>>; /** `by` de `Mould`. */ mould?: readonly number[];
}
/** looks.json: `enabled` falso desliga todas as aparências reais de uma vez, e cada atleta volta a um rosto inventado. */
export interface Build { club: string; /** Há homônimo em outro clube. */ only?: boolean; kg: number; cm: number }
export interface Portraits { enabled: boolean; /** `at` de `Mould`, igual para todos. */ handles?: readonly number[]; /** Peso e altura publicados. */ builds?: Readonly<Record<string, readonly Build[]>>; players: Readonly<Record<string, readonly Portrait[]>> }
export const NO_PORTRAITS: Portraits = { enabled: false, players: {} };
export interface Person { playerId: string; name: string; heightCm?: number }
/** Medidas do rosto, que a foto manda; as do corpo continuam sorteadas. */
const BODY = new Set(['muscle', 'weight', 'shoulders', 'vshape', 'thighs', 'calves', 'arms', 'neckWide']);
/** Um só com esse nome: vale mesmo depois de trocar de clube. Homônimo (`only`) e nome de uma palavra, só no clube da coleta: melhor um rosto inventado do que o de outra pessoa. */
const only = <T extends { club: string; only?: boolean }>(all: readonly T[] | undefined, club: string, name: string): T | null => all?.find((x) => x.club === club) ?? (all?.length === 1 && !all[0]!.only && name.trim().includes(' ') ? all[0]! : null);
export const portraitOf = (p: Person, club: string, known: Portraits): Portrait | null => (known.enabled ? only(known.players[p.name], club, p.name) : null);
/** Porte pelo índice de massa: 23 é o jogador comum; acima, mais largo e mais forte. */
function bodyOf(b: Build): Record<string, number> {
  const over = (b.kg / (b.cm / 100) ** 2 - 23) / 3.5, near = (v: number, most: number) => Math.max(-most, Math.min(most, v));
  return { weight: near(over, 1), muscle: near(over * 0.8, 0.8), thighs: near(over * 0.8, 0.8), arms: near(over * 0.8, 0.8) };
}
export function lookFor(p: Person, club: string, known: Portraits): Look {
  const born = lookOf(p.playerId), build = known.enabled ? only(known.builds?.[p.name], club, p.name) : null, base = build ? { ...born, shape: { ...born.shape, ...bodyOf(build) } } : born, height = p.heightCm ? p.heightCm / 100 / MODEL_HEIGHT : base.height, real = portraitOf(p, club, known);
  if (!real) return { ...base, height };
  const cut = CUTS[real.cut];
  return {
    ...base, height, skin: real.skin, hair: real.hair, eyes: real.eyes ?? '#2e1b10', brow: real.brow ?? 0.6, brows: real.brows ?? real.hair, ...(real.tips ? { tips: real.tips } : {}), cut: { ...cut, curl: real.curl ?? cut.curl, recede: real.recede ?? cut.recede }, beard: BEARDS[real.beard],
    ...(real.mould && known.handles ? { mould: { at: known.handles, by: real.mould } } : {}),
    shape: { ...Object.fromEntries(Object.entries(base.shape).filter(([k]) => BODY.has(k))), ...real.shape },
  };
}
