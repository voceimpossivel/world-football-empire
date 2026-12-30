/** Dá a cada jogador o próprio corpo e o próprio rosto: move os pontos do boneco comum uma vez, na hora de vestir. Depois disso não custa nada por quadro. */
import type { Measure, PlayerAsset } from './asset.ts';
import type { Look, Mould } from './look.ts';

const smooth = (a: number, b: number, x: number): number => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const hash = (x: number, y: number, z: number): number => { const h = Math.imul(Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 1440662683), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 2 ** 32; };
/** Ruído suave de -1 a 1. */
function noise(x: number, y: number, z: number): number {
  const [i, j, k] = [Math.floor(x), Math.floor(y), Math.floor(z)], ease = (t: number) => t * t * (3 - 2 * t), [u, v, w] = [ease(x - i), ease(y - j), ease(z - k)];
  let sum = 0;
  for (let c = 0; c < 8; c++) sum += hash(i + (c & 1), j + ((c >> 1) & 1), k + (c >> 2)) * (c & 1 ? u : 1 - u) * (c & 2 ? v : 1 - v) * (c & 4 ? w : 1 - w);
  return sum * 2 - 1;
}

/** Onde o coque nasce, na cabeça em repouso. */
const KNOT = [0, 1.775, -0.015] as const;

/** Até onde uma alça do rosto puxa, em metros. */
const REACH = 0.009;

export class Sculptor {
  readonly #asset: PlayerAsset;
  readonly #measures: Readonly<Record<string, Measure>>;
  /** Pontos no mesmo lugar, separados só pela textura, dividem a mesma direção: sem isso a costura aparece. */
  readonly #seam: Uint16Array;
  readonly #sum: Float32Array;
  /** Pontos perto da emenda do pescoço, quanto cada um cede e os vizinhos dos dois lados que dão a direção comum. */
  readonly #neck: { i: number; give: number; near: number[]; share: number[] }[];
  /** Quanto cada alça do rosto puxa cada ponto; depende só do boneco, então se calcula uma vez. */
  #pull: { at: readonly number[]; points: number[]; shares: Float32Array } | null = null;
  /** Pele do rosto: cada lugar, os vizinhos dele e os pontos que moram ali. Serve para medir o que é fundo e o que é saliente. */
  readonly #skin: { spots: number[]; first: number[]; next: number[]; points: [number, number][] };
  constructor(asset: PlayerAsset, measures: Readonly<Record<string, Measure>>) {
    this.#asset = asset; this.#measures = measures; this.#sum = new Float32Array(asset.vertices * 3);
    const first = new Map<string, number>(), part = new Uint8Array(asset.vertices);
    Object.values(asset.parts).forEach(([from, n], g) => { for (let i = from; i < from + n; i++) part[asset.index[i]!] = g; });
    this.#seam = Uint16Array.from({ length: asset.vertices }, (_, i) => {
      const key = `${part[i]},${Math.round(asset.region[i]! / 40)},${[0, 1, 2].map((k) => Math.round(asset.position[i * 3 + k]! * 20000)).join()}`, old = first.get(key);
      if (old === undefined) first.set(key, i);
      return old ?? i;
    });
    this.#neck = neckOf(asset);
    this.#skin = this.#nearby();
  }
  get names(): string[] { return Object.keys(this.#measures); }
  /** Escreve posições e direções da superfície. */
  carve(look: Look, position: Float32Array, normal: Int8Array, /** Recebe a pele antes do cabelo: é onde cada fio nasce. */ root?: Float32Array): void {
    const { tufts, parts } = this.#asset;
    position.set(this.#asset.position);
    // O modelo nasce de olho arregalado: em repouso, a pálpebra cobre a borda de cima da íris. A sobrancelha média também nasce caída, com ar de tristeza; em quem foi medido por foto a correção é maior.
    for (const [name, force] of Object.entries({ ...look.shape, eyeOpen: (look.shape['eyeOpen'] ?? 0) - (look.mould ? 0.7 : 0.5), browAngle: (look.shape['browAngle'] ?? 0) * (look.mould ? 1 : 0.6) - (look.mould ? 0.68 : 0.42), browHigh: (look.shape['browHigh'] ?? 0) - 0.25, browOut: (look.shape['browOut'] ?? 0) + 0.35, eyeSize: (look.shape['eyeSize'] ?? 0) + 0.3, lipTop: (look.shape['lipTop'] ?? 0) + 0.35, lipBottom: (look.shape['lipBottom'] ?? 0) + 0.4 })) {
      const m = this.#measures[name];
      if (!m || !force) continue;
      const whole = (force * m.most) / 127, tilt = (hash(Math.floor(look.seed * 1e6), name.length, name.charCodeAt(0) + name.charCodeAt(name.length - 1)) - 0.5) * 0.5;
      // Ninguém tem os dois lados do rosto iguais: cada medida pesa um pouco mais de um lado.
      for (let i = 0; i < m.points.length; i++) { const p = m.points[i]! * 3, k = whole * (1 + tilt * Math.max(-1, Math.min(1, this.#asset.position[p]! / 0.03))); position[p]! += m.steps[i * 3]! * k; position[p + 1]! += m.steps[i * 3 + 1]! * k; position[p + 2]! += m.steps[i * 3 + 2]! * k; }
    }
    if (look.mould) this.#mould(look.mould, position);
    this.#shade(position, normal, Object.keys(parts));
    this.#join(normal);
    root?.set(position);
    this.#grow(tufts.hair, position, normal, (x, y, z, up, grown) => hairAt(look, x, y, z, up, grown), look);
    this.#fall(tufts.hair, position, look);
    this.#grow(tufts.beard, position, normal, (x, y, z, _up, grown) => beardAt(look, x, y, z, grown));
    this.#shade(position, normal, ['hair', 'beard']);
  }
  #nearby(): { spots: number[]; first: number[]; next: number[]; points: [number, number][] } {
    const { index, parts, region } = this.#asset, [from, n] = parts['face']!, by = new Map<number, Set<number>>(), points = new Map<number, number>();
    for (let t = from; t < from + n; t += 3) for (let k = 0; k < 3; k++) {
      const v = index[t + k]!; if (Math.round(region[v]! / 40) !== 6) continue;
      const s = this.#seam[v]!, set = by.get(s) ?? new Set<number>(); by.set(s, set); points.set(v, s); set.add(this.#seam[index[t + ((k + 1) % 3)]!]!); set.add(this.#seam[index[t + ((k + 2) % 3)]!]!);
    }
    const spots = [...by.keys()], place = new Map(spots.map((s, i) => [s, i])), first = [0], next: number[] = [];
    for (const s of spots) { for (const o of by.get(s)!) if (place.has(o)) next.push(place.get(o)!); first.push(next.length); }
    return { spots, first, next, points: [...points].map(([v, s]) => [v, place.get(s)!]) };
  }
  /** O relevo de cada um: quanto a pele afunda (positivo) ou salta, em volta de cada ponto, de perto e de longe. Vira sombra e brilho no rosto. */
  hollows(position: Float32Array, normal: Int8Array, out: Int8Array): void {
    const { spots, first, next, points } = this.#skin, m = spots.length, start = new Float32Array(m * 3);
    spots.forEach((s, i) => { for (let k = 0; k < 3; k++) start[i * 3 + k] = position[s * 3 + k]!; });
    let now = start, other = new Float32Array(m * 3);
    const deep = [new Float32Array(m), new Float32Array(m)];
    for (let turn = 1; turn <= 14; turn++) {
      const to = other;
      for (let i = 0; i < m; i++) { const a = first[i]!, b = first[i + 1]!, w = 1 / Math.max(1, b - a); for (let k = 0; k < 3; k++) { let sum = 0; for (let j = a; j < b; j++) sum += now[next[j]! * 3 + k]!; to[i * 3 + k] = b > a ? sum * w : now[i * 3 + k]!; } }
      other = now === start ? new Float32Array(m * 3) : now; now = to;
      const at = turn === 3 ? 0 : turn === 14 ? 1 : -1;
      if (at >= 0) spots.forEach((s, i) => { let d = 0; for (let k = 0; k < 3; k++) d += (now[i * 3 + k]! - start[i * 3 + k]!) * (normal[s * 3 + k]! / 127); deep[at]![i] = d; });
    }
    // Um milímetro de fundo no miúdo e três no largo enchem a escala.
    for (const [v, i] of points) { out[v * 2] = Math.max(-127, Math.min(127, deep[0]![i]! * 127e3)); out[v * 2 + 1] = Math.max(-127, Math.min(127, (deep[1]![i]! * 127e3) / 3)); }
  }
  #mould({ at, by }: Mould, position: Float32Array): void {
    const n = at.length / 3, rest = this.#asset.position;
    if (this.#pull?.at !== at) {
      const points: number[] = [], shares: number[] = [];
      for (let i = 0; i < this.#asset.vertices; i++) {
        const x = rest[i * 3]!, y = rest[i * 3 + 1]!, z = rest[i * 3 + 2]!;
        if (y < 1.54 || z < 0.02 || Math.abs(x) > 0.11) continue;
        // Primeiro as alças do lado do ponto, depois as mesmas no espelho.
        const near = Array.from({ length: n * 2 }, (_, k) => { const h = (k % n) * 3, dx = x - (k < n ? at[h]! : -at[h]!) / 1e4, dy = y - at[h + 1]! / 1e4, dz = z - at[h + 2]! / 1e4; return Math.exp(-(dx * dx + dy * dy + dz * dz) / (2 * REACH * REACH)); });
        const all = near.reduce((a, b) => a + b, 0);
        if (all < 0.02) continue;
        points.push(i); for (const w of near) shares.push(w / Math.max(all, 0.5));
      }
      this.#pull = { at, points, shares: Float32Array.from(shares) };
    }
    const { points, shares } = this.#pull;
    points.forEach((i, a) => {
      let x = 0, y = 0;
      for (let k = 0; k < n; k++) { const l = shares[a * n * 2 + k]!, r = shares[a * n * 2 + n + k]!; x += (l - r) * by[k * 2]!; y += (l + r) * by[k * 2 + 1]!; }
      position[i * 3]! += x / 1e4; position[i * 3 + 1]! += y / 1e4;
    });
  }
  #grow([from, to]: [number, number], position: Float32Array, normal: Int8Array, length: (x: number, y: number, z: number, up: number, grown: number) => number, look?: Look): void {
    const rest = this.#asset.position, first = this.#asset.tufts.hair[0], count = this.#asset.tufts.hair[1] - first, comb = look ? smooth(0.6, 0.25, look.cut.curl) : 0;
    for (let i = from; i < to; i++) {
      const p = i * 3, x = rest[p]!, y = rest[p + 1]!, z = rest[p + 2]!, grown = this.#asset.grow[from === first ? i - first : count + i - from]! / 255 - 0.5, l = length(x, y, z, normal[p + 1]! / 127, grown);
      for (let k = 0; k < 3; k++) position[p + k]! += (normal[p + k]! / 127) * l;
      if (look && comb) {
        // Penteado: a ponta deita para trás no alto e para baixo dos lados, em vez de ficar em pé.
        const top = smooth(0.2, 0.75, normal[p + 1]! / 127), k = l * comb;
        // Topete sobe na frente; franja cai para a testa.
        const brow = smooth(0.06, 0.13, z), up = (look.cut.lift ?? 0) * brow, fall = (look.cut.fringe ?? 0) * smooth(0.0, 0.1, z);
        // Risca: de um lado dela o cabelo cai para cá, do outro, para lá.
        const sweep = (look.cut.sweep ?? 0) * smooth(-0.06, 0.0, z) * top * smooth(0.060, 0.022, Math.abs(x)); position[p]! += k * sweep * (smooth(-0.040, -0.026, x) * 1.1 - 0.2); position[p + 1]! -= k * sweep * 0.25 * Math.exp(-(((x + 0.034) / 0.007) ** 2));
        position[p + 2]! += k * (-(0.55 * top + 0.35 * (1 - top)) * (1 - fall * 2.6) + up * 0.35); position[p + 1]! += k * (-(0.30 * top + 0.55 * (1 - top)) + up * 0.95 - fall * 0.25); continue;
      }
      if (from === first) { position[p + 1]! += l * 0.18; position[p + 2]! += l * 0.12 * smooth(0.1, 0.16, z); }
    }
  }
  /** Corpo e cabeça são duas malhas: na emenda, as duas olham para o mesmo lado, e a luz não marca a linha. */
  #join(normal: Int8Array): void {
    const out = this.#neck.map(({ i, give, near, share }) => {
      const n = [0, 0, 0];
      near.forEach((j, a) => { for (let k = 0; k < 3; k++) n[k]! += normal[j * 3 + k]! * share[a]!; });
      const l = Math.hypot(...n) || 1, mixed = n.map((v, k) => (v / l) * give + (normal[i * 3 + k]! / 127) * (1 - give)), m = Math.hypot(...mixed) || 1;
      return mixed.map((v) => (v / m) * 127);
    });
    this.#neck.forEach(({ i }, a) => { for (let k = 0; k < 3; k++) normal[i * 3 + k] = Math.round(out[a]![k]!); });
  }
  /** Cabelo comprido desce pela nuca, em volta do pescoço; o coque é um volume no alto, atrás. */
  #fall([from, to]: [number, number], position: Float32Array, { cut }: Look): void {
    const rest = this.#asset.position, drop = cut.drop ?? 0, bun = cut.bun ?? 0;
    if (drop || bun) for (let i = from; i < to; i++) {
      const p = i * 3, x = rest[p]!, y = rest[p + 1]!, z = rest[p + 2]!;
      if (drop) { const low = smooth(1.72, 1.61, y) * smooth(0.075, 0.035, z); position[p]! -= x * low * 0.12; position[p + 1]! -= drop * low * (1 + 0.12 * noise(x * 140, 3, z * 140)); position[p + 2]! -= 0.012 * low; }
      if (bun) { const dx = x - KNOT[0], dy = y - KNOT[1], dz = z - KNOT[2], d = Math.hypot(dx, dy, dz), k = Math.sqrt(Math.max(0, 1 - (d / 0.036) ** 2)), wide = 0.45 * Math.sin(Math.PI * Math.min(1, d / 0.036)); position[p]! += dx * wide; position[p + 1]! += dy * wide + k * bun * 0.6; position[p + 2]! += dz * wide - k * bun * 0.8; }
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
  const inside = grown / 8, back = smooth(0.05, -0.02, z), high = smooth(0.25, 0.8, up);
  const low = cut.side + (cut.back - cut.side) * back, length = low + (cut.top - low) * high, line = cut.recede * smooth(0.09, 0.14, z + 0.03 * smooth(0.03, 0.05, Math.abs(x))) * (0.35 + 0.65 * smooth(0.012, 0.04, Math.abs(x)));
  // Cacho não cresce com o comprimento: no cabelo cheio são só ondas na superfície.
  const size = Math.min(1, 0.02 / (length + 0.001)), lumps = size * (cut.curl * (1 + 0.5 * smooth(0.016, 0.018, cut.top) * smooth(0.034, 0.028, cut.top)) * (0.42 * noise(x * 105, y * 105, z * 105) + 0.2 * noise(x * 190 + 9, y * 190, z * 190)) + (1 - cut.curl) * 0.16 * noise(x * 150, y * 26, z * 34));
  // Abaixo da linha a camada entra na pele e some.
  return (length * (1 + lumps) + 0.0012) * smooth(-0.004, 0.012 + 0.8 * length, inside - line) - 0.0025 * smooth(0.006, -0.004, inside - line);
}
function beardAt({ beard }: Look, x: number, y: number, z: number, grown: number): number {
  const inside = grown / 20, jaw = smooth(0.045, 0.075, z), chin = smooth(0.034, 0.024, Math.abs(x)) * smooth(0.1, 0.12, z), lip = smooth(1.618, 1.622, y) * smooth(0.034, 0.03, Math.abs(x));
  const full = beard.goatee ? chin : 0.65 + 0.35 * chin, length = beard.length * (full * (1 - lip) + lip * beard.moustache * 0.5) * (1 + 0.3 * noise(x * 160, y * 160, z * 160));
  return length * jaw * smooth(0, 0.007, inside) - 0.0015 * smooth(0.003, -0.001, inside);
}

function neckOf(asset: PlayerAsset): { i: number; give: number; near: number[]; share: number[] }[] {
  const { position: p, index, parts, region } = asset, apart = (i: number, j: number) => Math.hypot(p[i * 3]! - p[j * 3]!, p[i * 3 + 1]! - p[j * 3 + 1]!, p[i * 3 + 2]! - p[j * 3 + 2]!);
  const around = (name: string) => { const [from, n] = parts[name]!; return [...new Set(index.subarray(from, from + n))].filter((i) => p[i * 3 + 1]! > 1.5 && p[i * 3 + 1]! < 1.66 && Math.abs(p[i * 3]!) < 0.1 && (region[i]! === 0 || region[i]! === 240)); };
  const body = around('body'), face = around('face'), seam = face.filter((i) => p[i * 3 + 1]! < 1.63 && p[i * 3 + 2]! < 0.115 && body.some((j) => apart(i, j) < 0.006)), both = [...body, ...face];
  return both.flatMap((i) => {
    const far = seam.reduce((d, j) => Math.min(d, apart(i, j)), Infinity), give = smooth(0.026, 0.008, far);
    if (!give) return [];
    const near = both.filter((j) => apart(i, j) < 0.028);
    return [{ i, give, near, share: near.map((j) => (1 - apart(i, j) / 0.028) ** 2) }];
  });
}
