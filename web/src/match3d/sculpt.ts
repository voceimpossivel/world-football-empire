/** Dá a cada jogador o próprio corpo e o próprio rosto: move os pontos do boneco comum uma vez, na hora de vestir. Depois disso não custa nada por quadro. */
import type { Measure, PlayerAsset } from './asset.ts';
import type { Look } from './look.ts';

const smooth = (a: number, b: number, x: number): number => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const hash = (x: number, y: number, z: number): number => { const h = Math.imul(Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 1440662683), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 2 ** 32; };
/** Ruído suave de -1 a 1. */
function noise(x: number, y: number, z: number): number {
  const [i, j, k] = [Math.floor(x), Math.floor(y), Math.floor(z)], ease = (t: number) => t * t * (3 - 2 * t), [u, v, w] = [ease(x - i), ease(y - j), ease(z - k)];
  let sum = 0;
  for (let c = 0; c < 8; c++) sum += hash(i + (c & 1), j + ((c >> 1) & 1), k + (c >> 2)) * (c & 1 ? u : 1 - u) * (c & 2 ? v : 1 - v) * (c & 4 ? w : 1 - w);
  return sum * 2 - 1;
}

export class Sculptor {
  readonly #asset: PlayerAsset;
  readonly #measures: Readonly<Record<string, Measure>>;
  /** Pontos no mesmo lugar, separados só pela textura, dividem a mesma direção: sem isso a costura aparece. */
  readonly #seam: Uint16Array;
  readonly #sum: Float32Array;
  constructor(asset: PlayerAsset, measures: Readonly<Record<string, Measure>>) {
    this.#asset = asset; this.#measures = measures; this.#sum = new Float32Array(asset.vertices * 3);
    const first = new Map<string, number>(), part = new Uint8Array(asset.vertices);
    Object.values(asset.parts).forEach(([from, n], g) => { for (let i = from; i < from + n; i++) part[asset.index[i]!] = g; });
    this.#seam = Uint16Array.from({ length: asset.vertices }, (_, i) => {
      const key = `${part[i]},${Math.round(asset.region[i]! / 40)},${[0, 1, 2].map((k) => Math.round(asset.position[i * 3 + k]! * 20000)).join()}`, old = first.get(key);
      if (old === undefined) first.set(key, i);
      return old ?? i;
    });
  }
  get names(): string[] { return Object.keys(this.#measures); }
  /** Escreve posições e direções da superfície. */
  carve(look: Look, position: Float32Array, normal: Int8Array): void {
    const { tufts, parts } = this.#asset;
    position.set(this.#asset.position);
    for (const [name, force] of Object.entries(look.shape)) {
      const m = this.#measures[name];
      if (!m || !force) continue;
      const k = (force * m.most) / 127;
      for (let i = 0; i < m.points.length; i++) { const p = m.points[i]! * 3; position[p]! += m.steps[i * 3]! * k; position[p + 1]! += m.steps[i * 3 + 1]! * k; position[p + 2]! += m.steps[i * 3 + 2]! * k; }
    }
    this.#shade(position, normal, Object.keys(parts));
    this.#grow(tufts.hair, position, normal, (x, y, z, up, grown) => hairAt(look, x, y, z, up, grown));
    this.#grow(tufts.beard, position, normal, (x, y, z, _up, grown) => beardAt(look, x, y, z, grown));
    this.#shade(position, normal, ['hair', 'beard']);
  }
  #grow([from, to]: [number, number], position: Float32Array, normal: Int8Array, length: (x: number, y: number, z: number, up: number, grown: number) => number): void {
    const rest = this.#asset.position, first = this.#asset.tufts.hair[0], count = this.#asset.tufts.hair[1] - first;
    for (let i = from; i < to; i++) {
      const p = i * 3, x = rest[p]!, y = rest[p + 1]!, z = rest[p + 2]!, grown = this.#asset.grow[from === first ? i - first : count + i - from]! / 255 - 0.5, l = length(x, y, z, normal[p + 1]! / 127, grown);
      for (let k = 0; k < 3; k++) position[p + k]! += (normal[p + k]! / 127) * l;
      if (from === first) { position[p + 1]! += l * 0.18; position[p + 2]! += l * 0.12 * smooth(0.1, 0.16, z); }
    }
  }
  #shade(position: Float32Array, normal: Int8Array, names: readonly string[]): void {
    const { index, parts } = this.#asset, sum = this.#sum, seam = this.#seam, used = new Set<number>();
    for (const name of names) {
      const [from, n] = parts[name]!;
      for (let i = from; i < from + n; i++) { const s = seam[index[i]!]! * 3; sum[s] = sum[s + 1] = sum[s + 2] = 0; }
      for (let i = from; i < from + n; i += 3) {
        const a = index[i]! * 3, b = index[i + 1]! * 3, c = index[i + 2]! * 3, ux = position[b]! - position[a]!, uy = position[b + 1]! - position[a + 1]!, uz = position[b + 2]! - position[a + 2]!, vx = position[c]! - position[a]!, vy = position[c + 1]! - position[a + 1]!, vz = position[c + 2]! - position[a + 2]!;
        const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
        for (let k = 0; k < 3; k++) { const v = index[i + k]!, s = seam[v]! * 3; sum[s]! += nx; sum[s + 1]! += ny; sum[s + 2]! += nz; used.add(v); }
      }
    }
    for (const v of used) { const s = seam[v]! * 3, l = Math.hypot(sum[s]!, sum[s + 1]!, sum[s + 2]!) || 1; for (let k = 0; k < 3; k++) normal[v * 3 + k] = Math.round((sum[s + k]! / l) * 127); }
  }
}

/** Comprimento do cabelo em um ponto da cabeça em repouso. grown: distância da linha, em oitavos de metro. */
function hairAt({ cut }: Look, x: number, y: number, z: number, /** Quanto a pele ali olha para cima. */ up: number, grown: number): number {
  const inside = grown / 8, front = smooth(0.09, 0.14, z), back = smooth(0.05, -0.02, z), high = smooth(0.25, 0.8, up);
  const low = cut.side + (cut.back - cut.side) * back, length = low + (cut.top - low) * high, line = cut.recede * front;
  // Cacho não cresce com o comprimento: no cabelo cheio são só ondas na superfície.
  const size = Math.min(1, 0.02 / (length + 0.001)), lumps = size * (cut.curl * (0.3 * noise(x * 95, y * 95, z * 95) + 0.2 * noise(x * 190 + 9, y * 190, z * 190)) + (1 - cut.curl) * 0.16 * noise(x * 150, y * 26, z * 34));
  // Abaixo da linha a camada entra na pele e some.
  return (length * (1 + lumps) + 0.0012) * smooth(-0.004, 0.012 + 0.8 * length, inside - line) - 0.0025 * smooth(0.006, -0.004, inside - line);
}
function beardAt({ beard }: Look, x: number, y: number, z: number, grown: number): number {
  const inside = grown / 20, jaw = smooth(0.045, 0.075, z), chin = smooth(0.034, 0.024, Math.abs(x)) * smooth(0.1, 0.12, z), lip = smooth(1.618, 1.622, y) * smooth(0.034, 0.03, Math.abs(x));
  const full = beard.goatee ? chin : 0.65 + 0.35 * chin, length = beard.length * (full * (1 - lip) + lip * beard.moustache * 0.5) * (1 + 0.3 * noise(x * 160, y * 160, z * 160));
  return length * jaw * smooth(0, 0.007, inside) - 0.0015 * smooth(0.003, -0.001, inside);
}
