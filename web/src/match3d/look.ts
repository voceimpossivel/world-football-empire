/** A aparência de cada jogador: medidas do corpo e do rosto, pele, cabelo, barba e olhos. */

/** Corte de cabelo, em metros de comprimento a partir do couro cabeludo. */
export type Lid = readonly [number, number, number, number];
export interface Cut { /** Penteado de lado, com risca: quanto a ponta cai para um lado. */ sweep?: number; top: number; side: number; back: number; /** 0 liso, 1 crespo. */ curl: number; /** Quanto a linha da testa recua, em metros. */ recede: number; /** Meio e têmporas: quanto a linha da foto fica acima (ou abaixo) da comum, em metros. */ line?: readonly number[]; /** 0 a 1: lados raspados até a pele, em degradê. */ fade: number; /** 0 a 1: quanto do couro cabeludo tem cabelo no alto. */ cover: number; /** Metros que o cabelo desce pela nuca. */ drop?: number; /** Metros do coque. */ bun?: number; /** 0 a 1: topete em pé na testa. */ lift?: number; /** 0 a 1: franja penteada para a frente. */ fringe?: number; /** Trançado rente, em fileiras da testa para trás. */ rows?: boolean }
export interface Beard { /** 0 a 1. */ density: number; /** Metros. */ length: number; /** Só em volta da boca. */ goatee: boolean; moustache: number }
export interface Look {
  skin: string; hair: string; eyes: string; boots: string;
  /** Escala do boneco, que mede 1,80 m. */ height: number;
  /** Força de cada medida de faces.bin: as do corpo vão de -1 a 1; `id0`, `id1`… são desvios de uma pessoa para outra. */ shape: Readonly<Record<string, number>>;
  /** 0 a 1: manchas, pintas e a diferença entre os dois lados do rosto. */ seed: number; /** 0 a 1: linhas da pele. */ age: number;
  /** Olho: dobra da pálpebra (0 a 1), altura dela (-1 a 1), sombra na pálpebra (0 a 1) e tamanho da íris (1 é o médio). */ lid: Lid;
  /** Desenho da sobrancelha: altura (-1 a 1), arco (-1 a 1), grossura e comprimento (1 é o médio). */ arch: Lid;
  cut: Cut; beard: Beard; /** Espessura da sobrancelha, de 0 a 1. */ brow: number; /** Cor da sobrancelha, quando não é a do cabelo. */ brows?: string; /** Cor da barba, quando não é a do cabelo. */ whiskers?: string; /** Cor das pontas no alto, quando descoloridas. */ tips?: string;
}
export const MODEL_HEIGHT = 1.8;
export const SKINS = ['#e3b594', '#d29d78', '#bd8560', '#a06a45', '#84532f', '#653d22', '#4b2c1a'];
const HAIRS = ['#15110f', '#15110f', '#1f1712', '#2d2018', '#4a3320', '#7a5a34'], BOOTS = ['#f4f4f0', '#1a1c20', '#ff5a1f', '#e8ff3a', '#1fb6ff', '#ff2f6d'], EYES = ['#3a2415', '#2e1b10', '#4b3018', '#5b4326', '#5f6b52', '#6d8494'];
const cut = (top: number, side: number, back: number, curl: number, fade: number, recede = 0, cover = 1): Cut => ({ top, side, back, curl, fade, recede, cover });
/** Cortes comuns em campo. */
export const CUTS = {
  bald: cut(0, 0, 0, 0, 0, 0, 0), shaved: cut(0.0012, 0.001, 0.001, 0, 0.1), buzz: cut(0.004, 0.0014, 0.0014, 0.2, 0.9), short: cut(0.013, 0.006, 0.007, 0.1, 0.15), crop: cut(0.012, 0.0025, 0.0025, 0.15, 0.7), quiff: { ...cut(0.019, 0.0022, 0.0026, 0.05, 0.85), lift: 1 },
  /** Lados raspados. */ fade: { ...cut(0.013, 0.0012, 0.0012, 0.1, 1), lift: 0.6 }, fringe: { ...cut(0.021, 0.0035, 0.0045, 0.1, 0.7), fringe: 1 }, parted: { ...cut(0.0185, 0.0035, 0.004, 0.05, 0.75), lift: 0.45, sweep: 1 }, curls: cut(0.0135, 0.0075, 0.007, 0.8, 0.35),
  full: cut(0.022, 0.014, 0.018, 0.15, 0), curlyTop: cut(0.0185, 0.0026, 0.0035, 0.9, 0.75), afroShort: cut(0.0105, 0.0058, 0.006, 0.8, 0.3), afro: cut(0.045, 0.036, 0.036, 0.85, 0), receding: cut(0.004, 0.005, 0.006, 0.1, 0.1, 0.02, 0.85),
  long: { ...cut(0.014, 0.012, 0.016, 0.1, 0), drop: 0.1 }, bun: { ...cut(0.004, 0.003, 0.004, 0.05, 0), bun: 0.04 }, topKnot: { ...cut(0.006, 0.002, 0.002, 0.1, 0.8), bun: 0.036 },
  cornrows: { ...cut(0.006, 0.005, 0.005, 0.7, 0), rows: true }, dreads: { ...cut(0.013, 0.012, 0.015, 0.8, 0), rows: true, drop: 0.085 },
} as const satisfies Record<string, Cut>;
export type CutName = keyof typeof CUTS;
export const BEARDS = {
  none: { density: 0, length: 0, goatee: false, moustache: 0 }, stubble: { density: 0.45, length: 0, goatee: false, moustache: 0.45 }, short: { density: 0.72, length: 0.0010, goatee: false, moustache: 0.62 }, full: { density: 0.92, length: 0.0021, goatee: false, moustache: 1 },
  /** Aparada rente. */ trim: { density: 1, length: 0, goatee: false, moustache: 0.62 },
  goatee: { density: 0.95, length: 0, goatee: true, moustache: 0.6 }, moustache: { density: 0, length: 0, goatee: false, moustache: 0.72 },
} as const satisfies Record<string, Beard>;
export type BeardName = keyof typeof BEARDS;

/** Medidas do corpo que o sorteio usa e até onde vai cada uma. */
const RANGE: Record<string, number> = { muscle: 0.5, weight: 0.35, shoulders: 0.3, vshape: 0.4, thighs: 0.5, calves: 0.5, arms: 0.5, neckWide: 0.5, earSize: 0.5, earWing: 0.5 };
/** Rosto médio de homem adulto nas 40 diferenças do ICT FaceKit; o zero delas é a média de homens e mulheres. */
const MAN = [0.14, -0.53, -0.44, -0.41, 0.15, -0.62, -0.51, 0.35, -0.12, 0.41, -0.38, 0.02, -0.27, 0.15, -0.13, 0.4, -0.7, 0.04, 0.11, 0.06, 0.38, -0.34, 0.1, -0.25, 0.13, -0.0, -0.12, -0.01, 0.11, -0.22, 0.32, 0.14, 0.3, -0.45, 0.03, -0.23, -0.19, 0.35, -0.04, 0.05];
/** Quanto um rosto inventado se afasta do médio. */
const SPREAD = 0.8;
const headOf = (values: readonly number[]): Record<string, number> => Object.fromEntries(values.map((v, i) => [`id${i}`, v]));
/** Sorteio que sai sempre igual para o mesmo código. */
function drawer(key: string): () => number {
  let h = 0x811c9dc5;
  for (const c of key) h = Math.imul(h ^ c.codePointAt(0)!, 0x01000193);
  h >>>= 0;
  return () => { h = (h + 0x9e3779b9) >>> 0; let t = Math.imul(h ^ (h >>> 16), 0x21f0aaad); t = Math.imul(t ^ (t >>> 15), 0x735a2d97); return ((t ^ (t >>> 15)) >>> 0) / 2 ** 32; };
}
/** Cabeça inventada: um desvio sorteado, em curva de sino, para cada diferença. */
function headFrom(roll: () => number): Record<string, number> {
  const bell = (): number => Math.max(-2, Math.min(2, Math.sqrt(-2 * Math.log(1 - roll())) * Math.cos(2 * Math.PI * roll())));
  return headOf(MAN.map((v) => Math.round((v + bell() * SPREAD) * 100) / 100));
}
/** Aparência inventada, de quem não tem referência: não descreve ninguém. Sai do código do atleta, sempre a mesma. */
export function lookOf(playerId: string): Look {
  const roll = drawer(playerId), of = <T>(list: readonly T[]): T => list[Math.floor(roll() * list.length)]!;
  const skin = Math.floor(roll() * SKINS.length), shape: Record<string, number> = {};
  for (const [name, most] of Object.entries(RANGE)) shape[name] = Math.max(-1, Math.min(1, (roll() + roll() - 1) * most * 1.45));
  Object.assign(shape, headFrom(drawer(`${playerId}/cabeça`)));
  const dark = skin > 2, cuts: CutName[] = dark ? ['buzz', 'buzz', 'crop', 'curlyTop', 'afroShort', 'short', 'shaved', 'bald', 'curlyTop', 'afro', 'cornrows', 'dreads', 'topKnot'] : ['short', 'fade', 'crop', 'quiff', 'fringe', 'buzz', 'crop', 'fade', 'curls', 'shaved', 'long', 'bun'];
  const chosen = CUTS[of(cuts)], curl = dark ? Math.max(chosen.curl, 0.55) : chosen.curl;
  return {
    skin: SKINS[skin]!, hair: HAIRS[Math.floor(roll() * (dark ? 3 : HAIRS.length))]!, eyes: EYES[Math.floor(roll() * (dark ? 3 : EYES.length))]!, boots: of(BOOTS), height: 0.965 + roll() * 0.08, shape,
    cut: { ...chosen, curl }, beard: BEARDS[of<BeardName>(['none', 'none', 'none', 'stubble', 'stubble', 'stubble', 'stubble', 'trim', 'trim', 'short', 'full'])], brow: 0.45 + roll() * 0.45, seed: roll(), age: 0.15 + roll() * 0.6, lid: [0.15 + roll() * 0.8, roll() * 2 - 1, roll(), 0.94 + roll() * 0.12], arch: [roll() * 1.6 - 0.8, roll() * 2 - 1, 0.8 + roll() * 0.4, 0.9 + roll() * 0.2],
  };
}

/** O que se sabe da aparência de um atleta real, tirado de foto com licença livre. O resto do rosto e do corpo é inventado. */
export interface Portrait {
  /** Clube na data da coleta: separa homônimos. */ club: string; /** Há homônimo em outro clube. */ only?: boolean; skin: string; hair: string; eyes?: string; brows?: string; whiskers?: string; tips?: string; /** Linha do cabelo medida na foto. */ line?: readonly number[]; /** Altura do topo, comprimento dos lados e caimento para o lado vistos na foto, em relação ao corte. */ trim?: readonly number[]; /** Entradas na testa, em metros. */ recede?: number; cut: CutName; beard: BeardName; brow?: number; lid?: Lid; arch?: Lid; curl?: number; shape: Readonly<Record<string, number>>; /** 0 a 1: linhas da pele, pela idade real. */ age?: number; /** Desvios da cabeça medidos na foto, na ordem de `MAN`. */ head?: readonly number[];
}
/** looks.json: `enabled` falso desliga todas as aparências reais de uma vez, e cada atleta volta a um rosto inventado. */
export interface Build { club: string; /** Há homônimo em outro clube. */ only?: boolean; kg: number; cm: number }
export interface Portraits { enabled: boolean; /** Peso e altura publicados. */ builds?: Readonly<Record<string, readonly Build[]>>; players: Readonly<Record<string, readonly Portrait[]>> }
export const NO_PORTRAITS: Portraits = { enabled: false, players: {} };
export interface Person { playerId: string; name: string; heightCm?: number }
/** Um só com esse nome: vale mesmo depois de trocar de clube. Homônimo (`only`) e nome de uma palavra, só no clube da coleta: melhor um rosto inventado do que o de outra pessoa. */
const only = <T extends { club: string; only?: boolean }>(all: readonly T[] | undefined, club: string, name: string): T | null => all?.find((x) => x.club === club) ?? (all?.length === 1 && !all[0]!.only && name.trim().includes(' ') ? all[0]! : null);
export const portraitOf = (p: Person, club: string, known: Portraits): Portrait | null => (known.enabled ? only(known.players[p.name], club, p.name) : null);
/** Porte pelo índice de massa: 23 é o jogador comum; acima, mais largo e mais forte. */
function bodyOf(b: Build): Record<string, number> {
  const over = (b.kg / (b.cm / 100) ** 2 - 23) / 3.5, near = (v: number, most: number) => Math.max(-most, Math.min(most, v));
  return { weight: near(over, 1), muscle: near(over * 0.8, 0.8), thighs: near(over * 0.8, 0.8), arms: near(over * 0.8, 0.8) };
}
/** O degradê segue o comprimento dos lados: rentes, raspa até a pele; cheios, quase some. */
function trimmed(cut: Cut, trim?: readonly number[]): Cut {
  if (!trim) return cut;
  const [tall = 1, sides = 1, sweep = 0] = trim, side = cut.side * sides;
  return { ...cut, top: cut.top * tall, side, back: cut.back * sides, fade: side < 0.0028 ? Math.max(cut.fade, 0.85) : side < 0.0046 ? 0.45 : 0.15, ...(sweep ? { sweep } : {}) };
}
export function lookFor(p: Person, club: string, known: Portraits): Look {
  const born = lookOf(p.playerId), build = known.enabled ? only(known.builds?.[p.name], club, p.name) : null, base = build ? { ...born, shape: { ...born.shape, ...bodyOf(build) } } : born, height = p.heightCm ? p.heightCm / 100 / MODEL_HEIGHT : base.height, real = portraitOf(p, club, known);
  if (!real) return { ...base, height };
  const cut = CUTS[real.cut];
  return {
    ...base, height, skin: real.skin, hair: real.hair, eyes: real.eyes ?? '#2e1b10', brow: real.brow ?? 0.6, lid: real.lid ?? base.lid, arch: real.arch ?? base.arch, brows: real.brows ?? real.hair, age: real.age ?? base.age, ...(real.tips ? { tips: real.tips } : {}), ...(real.whiskers ? { whiskers: real.whiskers } : {}), cut: trimmed({ ...cut, curl: real.curl ?? cut.curl, recede: real.recede ?? cut.recede, ...(real.line && cut.top > 0.002 ? { line: real.line } : {}) }, real.trim), beard: BEARDS[real.beard],
    shape: { ...base.shape, ...(real.head ? headOf(real.head) : {}), ...real.shape },
  };
}
