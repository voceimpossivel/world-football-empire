/**
 * Sorteio só com inteiros de 32 bits (xoshiro128**). Cada fluxo nasce da semente e de um caminho de texto:
 * mexer no sorteio de um clube não embaralha os outros. Nada de Math.pow, log ou cos, cujo último bit varia entre motores.
 */
export class Rng {
  readonly #path: string;
  #a: number; #b: number; #c: number; #d: number;

  constructor(path: string) {
    this.#path = path;
    const word = (salt: number): number => {
      let h = (0x811c9dc5 ^ salt) >>> 0;
      for (let i = 0; i < path.length; i++) h = Math.imul(h ^ path.charCodeAt(i), 0x01000193);
      h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
      h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
      return (h ^ (h >>> 16)) >>> 0;
    };
    [this.#a, this.#b, this.#c, this.#d] = [word(0x9e3779b9), word(0x243f6a88), word(0xb7e15162), word(0x6a09e667) | 1];
    for (let i = 0; i < 12; i++) this.u32();
  }

  fork(label: string): Rng { return new Rng(`${this.#path}/${label}`); }

  u32(): number {
    const x = Math.imul(this.#b, 5), out = Math.imul((x << 7) | (x >>> 25), 9) >>> 0, t = this.#b << 9;
    this.#c ^= this.#a; this.#d ^= this.#b; this.#b ^= this.#c; this.#a ^= this.#d; this.#c ^= t;
    this.#d = (this.#d << 11) | (this.#d >>> 21);
    return out;
  }
  /** [0, 1) */
  unit(): number { return this.u32() / 0x1_0000_0000; }
  /** Inteiro em [min, max]. */
  int(min: number, max: number): number { return min + Math.floor(this.unit() * (max - min + 1)); }
  range(min: number, max: number): number { return min + this.unit() * (max - min); }
  chance(p: number): boolean { return this.unit() < p; }
  /** Aproximadamente normal, média 0 e desvio 1, sempre entre -6 e 6. */
  gauss(): number { let s = -6; for (let i = 0; i < 12; i++) s += this.unit(); return s; }
  pick<T>(list: readonly T[]): T { return list[this.int(0, list.length - 1)]!; }
  weighted<T>(list: readonly (readonly [T, number])[]): T {
    let left = this.unit() * list.reduce((n, [, w]) => n + w, 0);
    for (const [v, w] of list) if ((left -= w) < 0) return v;
    return list.findLast(([, w]) => w > 0)![0];
  }
  shuffle<T>(list: readonly T[]): T[] {
    const out = [...list];
    for (let i = out.length - 1; i > 0; i--) { const j = this.int(0, i); [out[i], out[j]] = [out[j]!, out[i]!]; }
    return out;
  }
}
