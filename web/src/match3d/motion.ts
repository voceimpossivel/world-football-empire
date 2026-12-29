/** Escolhe e mistura os movimentos de um jogador a partir do que a simulação manda: posição, velocidade e lances. Sem Three.js. */
import type { Clip, PlayerAsset } from './asset.ts';

/** O que um jogador está fazendo além de andar. Depende só do tick: voltar a repetição mostra o mesmo. */
export type Action =
  | { kind: 'kick'; /** Segundos de jogo desde o toque; negativo antes dele. */ at: number; power: number; left: boolean }
  | { kind: 'head' | 'fall' | 'catch' | 'dive'; at: number; /** Mergulho: -1 para a direita do goleiro, 1 para a esquerda. */ side?: number }
  | { kind: 'throw' | 'hold' | 'wings' | 'cheer'; at: number };

export interface Step {
  dt: number; /** Segundos de jogo desde o último quadro. */
  game: number;
  vx: number; vy: number;
  /** Direção até a bola. */ bx: number; by: number;
  keeper: boolean; action: Action | null;
  /** Para onde o corpo se vira durante o chute, se importa. */ aim: { x: number; y: number } | null;
}

/** Ângulo em torno do eixo vertical para olhar na direção (x, y) do campo. */
export const headingOf = (x: number, y: number): number => Math.atan2(x, -y);
export const turnBetween = (from: number, to: number): number => { const d = (to - from) % (2 * Math.PI); return d > Math.PI ? d - 2 * Math.PI : d < -Math.PI ? d + 2 * Math.PI : d; };
const clamp = (v: number, a: number, b: number): number => Math.min(b, Math.max(a, v));
const smooth = (a: number, b: number, v: number): number => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

/** Mais passos por segundo que isto viram um borrão, como na partida a oito vezes o relógio. */
const FASTEST = 2.6;
const LADDER = ['walk', 'jog', 'run', 'sprint'] as const;
/** Quanto do corpo cada movimento comanda. */
const UPPER = new Set(['waist', 'spine', 'chest', 'neck', 'head', 'clavicleL', 'armL', 'forearmL', 'handL', 'clavicleR', 'armR', 'forearmR', 'handR']);

export class Motion {
  readonly quat: Float32Array;
  readonly hips = new Float32Array(3);
  heading = 0;
  /** Inclinação lateral do corpo inteiro, no mergulho. */ roll = 0;
  readonly #a: PlayerAsset;
  readonly #n: number;
  readonly #upper: boolean[];
  #phase = Math.random();
  #idle = Math.random() * 3;
  #speed = 0;
  #side = 0;
  #front = 1;
  #fresh = true;
  constructor(asset: PlayerAsset) { this.#a = asset; this.#n = asset.bones.length; this.quat = new Float32Array(this.#n * 4); this.#upper = asset.bones.map((b) => UPPER.has(b.name)); }

  /** Depois de um salto no tempo: nada de girar ou frear devagar até a situação nova. */
  reset(): void { this.#fresh = true; }

  step(s: Step): void {
    const speed = Math.hypot(s.vx, s.vy), ease = this.#fresh ? 1 : 1 - Math.exp(-s.dt * 10);
    // Correndo, olha para onde vai; devagar, para a bola.
    const travel = headingOf(s.vx, s.vy), ball = headingOf(s.bx, s.by), runs = smooth(s.keeper ? 3 : 1.4, s.keeper ? 4.5 : 2.6, speed);
    let want = runs > 0 ? ball + turnBetween(ball, travel) * runs : ball;
    if (s.aim) { const aim = headingOf(s.aim.x, s.aim.y); want = speed > 2 ? travel + clamp(turnBetween(travel, aim), -0.9, 0.9) : aim; }
    const turn = turnBetween(this.heading, want);
    this.heading += this.#fresh ? turn : clamp(turn, -1, 1) * Math.min(1, s.dt * 9) + (Math.abs(turn) > 1 ? turn - clamp(turn, -1, 1) : 0) * Math.min(1, s.dt * 5);
    this.#speed += (speed - this.#speed) * ease;
    const off = speed > 0.2 ? turnBetween(this.heading, travel) : 0;
    this.#front += (Math.cos(off) - this.#front) * ease;
    this.#side += (Math.sin(off) - this.#side) * ease;
    this.#fresh = false;
    this.#move(s);
    this.#act(s);
    // Quatérnios somados precisam voltar ao tamanho 1.
    for (let i = 0; i < this.quat.length; i += 4) { const q = this.quat, l = Math.hypot(q[i]!, q[i + 1]!, q[i + 2]!, q[i + 3]!) || 1; q[i]! /= l; q[i + 1]! /= l; q[i + 2]! /= l; q[i + 3]! /= l; }
  }

  #move(s: Step): void {
    const c = this.#a.clips, v = this.#speed, set: [Clip, number][] = [];
    const moving = smooth(0.15, 0.9, v), still = c[s.keeper ? 'ready' : 'idle']!;
    const back = Math.max(0, -this.#front), side = Math.abs(this.#side) * (1 - smooth(2, 4, v)), ahead = Math.max(0, this.#front) + (side < Math.abs(this.#side) ? Math.abs(this.#side) - side : 0), all = back + side + ahead || 1;
    if (moving > 0) {
      const at = LADDER.findIndex((n) => c[n]!.speed >= v), up = at < 0 ? LADDER.length - 1 : at, low = Math.max(0, at < 0 ? up : up - 1), a = c[LADDER[low]!]!, b = c[LADDER[up]!]!, k = a === b ? 0 : (v - a.speed) / (b.speed - a.speed);
      set.push([a, (moving * ahead * (1 - k)) / all], [b, (moving * ahead * k) / all], [c['back']!, (moving * back) / all], [c[this.#side > 0 ? 'left' : 'right']!, (moving * side) / all]);
    }
    // Passada: quantos metros cabem em um ciclo da mistura.
    let stride = 0, cycle = 0, sum = 0;
    for (const [clip, w] of set) { stride += clip.speed * clip.seconds * w; cycle += clip.seconds * w; sum += w; }
    if (sum > 0) { stride /= sum; cycle /= sum; const real = s.dt > 0 ? s.game / s.dt : 1; const steps = Math.min(FASTEST, Math.min(1.45 / cycle, v / Math.max(0.3, stride)) * real); this.#phase = (this.#phase + steps * s.dt) % 1; }
    this.#idle += s.dt;
    set.push([still, 1 - moving]);
    this.quat.fill(0); this.hips.fill(0);
    for (const [clip, w] of set) if (w > 0.001) this.#blend(clip, clip === still ? this.#pingPong(clip, this.#idle) : this.#phase, w);
  }
  /** Trecho parado sem emenda: vai e volta. */
  #pingPong(clip: Clip, seconds: number): number { const t = (seconds / clip.seconds) % 2; return (t > 1 ? 2 - t : t) * (1 - 1 / clip.frames); }

  /** Soma um quadro do movimento com peso `w`. at vai de 0 a 1; nos ciclos, o fim emenda no começo. */
  #blend(clip: Clip, at: number, w: number): void {
    const n = this.#n, f = at * (clip.loop && clip.speed ? clip.frames : clip.frames - 1), i = Math.floor(f), k = f - i, wrap = (x: number) => clip.from + (clip.loop && clip.speed ? x % clip.frames : Math.min(x, clip.frames - 1));
    const a = wrap(i), b = wrap(i + 1), { quat, hips } = this.#a;
    for (let j = 0; j < n; j++) {
      const o = j * 4, p = (a * n + j) * 4, q = (b * n + j) * 4;
      let x = quat[p]! * (1 - k) + quat[q]! * k, y = quat[p + 1]! * (1 - k) + quat[q + 1]! * k, z = quat[p + 2]! * (1 - k) + quat[q + 2]! * k, r = quat[p + 3]! * (1 - k) + quat[q + 3]! * k;
      if (x * this.quat[o]! + y * this.quat[o + 1]! + z * this.quat[o + 2]! + r * this.quat[o + 3]! < 0) { x = -x; y = -y; z = -z; r = -r; }
      this.quat[o]! += x * w; this.quat[o + 1]! += y * w; this.quat[o + 2]! += z * w; this.quat[o + 3]! += r * w;
    }
    for (let j = 0; j < 3; j++) this.hips[j]! += (hips[a * 3 + j]! * (1 - k) + hips[b * 3 + j]! * k) * w;
  }
  /** Passa o corpo, ou só da cintura para cima, para outro movimento com força `w`. */
  #over(name: string, at: number, w: number, upper = false): void {
    if (w <= 0) return;
    const clip = this.#a.clips[name]!, before = this.quat.slice(), hips = this.hips.slice();
    for (let j = 0; j < this.#n; j++) { const keep = upper && !this.#upper[j] ? 1 : 1 - w; for (let i = 0; i < 4; i++) this.quat[j * 4 + i]! *= keep; }
    for (let i = 0; i < 3; i++) this.hips[i]! *= upper ? 1 : 1 - w;
    this.#blend(clip, clamp(at, 0, 1), w);
    if (upper) { for (let j = 0; j < this.#n; j++) if (!this.#upper[j]) for (let i = 0; i < 4; i++) this.quat[j * 4 + i] = before[j * 4 + i]!; this.hips.set(hips); }
  }

  #act(s: Step): void {
    const a = s.action;
    this.roll = 0;
    if (!a) return;
    const c = this.#a.clips;
    switch (a.kind) {
      case 'kick': {
        const clip = c[a.left ? 'kickL' : 'kickR']!, w = smooth(-0.3, -0.12, a.at) * (1 - smooth(0.12, 0.38, a.at)) * (0.55 + 0.45 * smooth(9, 22, a.power));
        this.#over(clip.name, (clip.hit! + a.at * 2.2) / clip.seconds, w);
        return;
      }
      case 'head': { const clip = c['jump']!; this.#over('jump', (0.72 + a.at * 1.4) / clip.seconds, smooth(-0.4, -0.2, a.at) * (1 - smooth(0.3, 0.6, a.at))); return; }
      case 'catch': { const clip = c['catch']!; this.#over('catch', (1.35 + a.at * 1.5) / clip.seconds, smooth(-0.5, -0.25, a.at) * (1 - smooth(0.4, 0.9, a.at))); return; }
      case 'dive': {
        const w = smooth(-0.45, -0.05, a.at) * (1 - smooth(0.9, 1.7, a.at));
        this.#over('reach', 0.5, w); this.roll = (a.side ?? 1) * -1.35 * w;
        return;
      }
      case 'fall': this.#over('getup', 0.12 + 0.88 * smooth(0.5, 2.6, a.at), smooth(0, 0.3, a.at) * (1 - smooth(2.3, 2.9, a.at))); return;
      case 'throw': case 'hold': this.#over('reach', a.kind === 'throw' ? 0.5 : 0.12, smooth(0, 0.2, a.at), true); return;
      case 'wings': this.#over('wings', this.#pingPong(c['wings']!, a.at), smooth(0.4, 0.9, a.at) * (1 - smooth(7, 8, a.at)), true); return;
      case 'cheer': this.#over('reach', 0.5 + 0.1 * Math.sin(a.at * 6), smooth(0.4, 0.9, a.at) * (1 - smooth(5, 6, a.at)), true); return;
    }
  }
}
