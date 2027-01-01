/**
 * Quadros da partida, como o servidor manda: o formato está em backend/src/modules/engine/frame.ts.
 * Aqui só se lê e se interpola entre dois quadros; nenhuma posição é decidida no navegador.
 */
export const PLAYERS = 22;
const BASE = 16 + PLAYERS * 9;
export const TICKS = 50;

export const PHASE = { play: 0, restart: 1, keeperHolds: 2, review: 3 } as const;
export const RESTART = { kickOff: 0, throwIn: 1, goalKick: 2, corner: 3, indirect: 4, direct: 5, penalty: 6 } as const;

export interface Body { on: boolean; roster: number; x: number; y: number; vx: number; vy: number }
export interface Moment {
  tick: number;
  ball: { x: number; y: number; z: number; vx: number; vy: number; vz: number };
  /** Nulo em motor antigo, que não manda placar no quadro. */
  score: [number, number] | null;
  phase: number; restart: number;
  /** Quem o motor diz que tem a bola, -1 se ninguém. Nulo em motor antigo, que não diz. */ owner: number | null;
  /** Onze do mandante, onze do visitante. */
  players: Body[];
}
export const emptyMoment = (): Moment => ({
  tick: 0, ball: { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0 }, score: null, phase: 0, restart: 0, owner: null,
  players: Array.from({ length: PLAYERS }, () => ({ on: true, roster: 0, x: 0, y: 0, vx: 0, vy: 0 })),
});

/** Batida na bola: a velocidade dela mudou de uma vez, com alguém perto. */
export interface Strike { tick: number; player: number; kind: 'foot' | 'head' | 'hands'; /** Velocidade da bola depois, em m/s. */ power: number; /** Para onde a bola foi. */ dx: number; dy: number }
/** Qualquer toque na bola, até o mais leve de quem conduz. */
export interface Touch { /** Primeiro quadro depois do toque. */ tick: number; /** Instante do toque, entre os dois quadros. */ at: number; player: number; kind: 'foot' | 'body' | 'head' | 'hands'; /** Da pessoa até a bola naquele instante, em metros do campo. */ rx: number; ry: number; z: number; strike: Strike | null }
/** Mudança de velocidade que o gramado e o ar não explicam, e até onde alguém alcança. */
const FEEL = { change: 0.6, reach: 1.7, foot: 1.0 };
const HIT = { change: 4, after: 5, reach: 1.7, head: 1.35 };

/** Quem está ou esteve há pouco no chão, dito pelo motor (regras 7 em diante). */
export interface Down { player: number; from: number; /** Nulo enquanto não há quadro dele em pé. */ to: number | null; /** Carrinho: não tinha a bola e foi até ela. */ slide: boolean; /** Da pessoa até a bola ao cair, em metros do campo. */ rx: number; ry: number }

export function bytesOf(base64: string): Uint8Array {
  const s = atob(base64), out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

const cm = (v: DataView, at: number): number => v.getInt16(at, true) / 100;
/** Mais que isto entre dois quadros vizinhos não é corrida: é reposição ou intervalo, e não se interpola. */
const JUMP = 2, BALL_JUMP = 4, GAP = 10;

/** Peso do próprio instante e dos vizinhos a 1, 2 e 3 quadros de cada lado, ao suavizar a corrida. */
const SOFT = [4, 3, 2, 1];

/** Trechos da partida em ordem de tempo, sem repetir. */
export class Track {
  #frames: DataView[] = [];
  #ticks: number[] = [];
  #touches: Touch[] = [];
  #strikes: Strike[] = [];
  readonly #most: number;
  /** most: quantos quadros guardar; passou disso, saem os mais antigos. */
  constructor(most = Infinity) { this.#most = most; }

  get size(): number { return this.#ticks.length; }
  get first(): number { return this.#ticks[0] ?? 0; }
  get last(): number { return this.#ticks.at(-1) ?? 0; }
  get strikes(): readonly Strike[] { return this.#strikes; }
  get touches(): readonly Touch[] { return this.#touches; }
  /** Índice do primeiro toque depois de `tick`. */
  #after(tick: number): number { let a = 0, b = this.#touches.length; while (a < b) { const m = (a + b) >> 1; if (this.#touches[m]!.at <= tick) a = m + 1; else b = m; } return a; }
  lastTouch(tick: number): Touch | null { return this.#touches[this.#after(tick) - 1] ?? null; }
  touchesNear(tick: number, span: number): Touch[] { return this.#touches.slice(this.#after(tick - span), this.#after(tick + span)); }

  /** Junta `count` quadros seguidos. replace: apaga o que houver a partir do primeiro deles, porque a partida ao vivo voltou no tempo. */
  add(bytes: Uint8Array, count: number, replace = false): void {
    if (!count || bytes.length % count) return;
    const size = bytes.length / count;
    if (size < BASE) return;
    this.#run = null;
    const frames = Array.from({ length: count }, (_, i) => new DataView(bytes.buffer, bytes.byteOffset + i * size, size)), ticks = frames.map((f) => f.getUint32(0, true));
    const from = this.#find(ticks[0]!), to = replace ? this.#ticks.length : this.#find(ticks.at(-1)! + 1);
    this.#frames.splice(from, to - from, ...frames);
    this.#ticks.splice(from, to - from, ...ticks);
    const start = ticks[0]!, end = replace ? Infinity : ticks.at(-1)!;
    const kept = this.#touches.filter((s) => s.tick < start || s.tick > end), before = kept.findLast((s) => s.tick < start) ?? null;
    this.#touches = [...kept, ...this.#look(Math.max(1, from), from + count, before)].sort((a, b) => a.tick - b.tick);
    this.#strikes = this.#touches.flatMap((t) => (t.strike ? [t.strike] : []));
    const extra = this.#ticks.length - this.#most;
    if (extra > 0) { this.#frames.splice(0, extra); this.#ticks.splice(0, extra); this.#touches = this.#touches.filter((s) => s.tick >= this.first); this.#strikes = this.#strikes.filter((s) => s.tick >= this.first); }
  }
  clear(): void { this.#run = null; this.#frames = []; this.#ticks = []; this.#touches = []; this.#strikes = []; }

  /** Índice do primeiro quadro em `tick` ou depois. */
  #find(tick: number): number {
    let a = 0, b = this.#ticks.length;
    while (a < b) { const m = (a + b) >> 1; if (this.#ticks[m]! < tick) a = m + 1; else b = m; }
    return a;
  }
  /** O último trecho sem buraco percorrido, para `reach`. */
  #run: [number, number] | null = null;
  /** Até onde dá para mostrar sem buraco, a partir de `tick`. Nulo se o próprio tick não está aqui. */
  reach(tick: number): number | null {
    // A tela pergunta a cada quadro: percorrer a partida inteira de novo pesa no celular.
    if (this.#run && tick >= this.#run[0] && tick <= this.#run[1]) return this.#run[1];
    let i = this.#find(tick);
    if (i >= this.#ticks.length || (this.#ticks[i]! > tick && (i === 0 || this.#ticks[i]! - this.#ticks[i - 1]! > GAP))) return null;
    while (i + 1 < this.#ticks.length && this.#ticks[i + 1]! - this.#ticks[i]! <= GAP) i++;
    this.#run = [tick, this.#ticks[i]!];
    return this.#ticks[i]!;
  }

  /** O motor destes quadros diz quem está no chão? */
  get told(): boolean { return (this.#frames.at(-1)?.byteLength ?? 0) >= BASE + 13; }
  /** Quedas que ainda contam em `tick`, das que começam até 0,3 s depois às que acabaram há menos de 1 s. */
  downs(tick: number): Down[] {
    const mask = (f: DataView): number => (f.byteLength >= BASE + 13 ? f.getUint8(BASE + 10) | (f.getUint8(BASE + 11) << 8) | (f.getUint8(BASE + 12) << 16) : 0);
    const out: Down[] = [], open = new Map<number, Down>(), end = Math.min(this.#ticks.length, this.#find(tick + 0.3 * TICKS + 1));
    let was = 0;
    for (let i = this.#find(tick - 5 * TICKS); i < end; i++) {
      const f = this.#frames[i]!, now = mask(f), t = this.#ticks[i]!;
      if (now === was) continue;
      for (let p = 0; p < PLAYERS; p++) {
        const bit = 1 << p;
        if (now & bit && !(was & bit)) {
          const o = 16 + p * 9, rx = cm(f, 4) - cm(f, o + 1), ry = cm(f, 6) - cm(f, o + 3), owner = f.getUint8(BASE + 7), last = owner < PLAYERS ? owner : f.getUint8(BASE + 8);
          const d: Down = { player: p, from: t, to: null, slide: p % 11 !== 0 && last < PLAYERS && (last < 11) !== (p < 11) && Math.hypot(rx, ry) < 2.2, rx, ry };
          open.set(p, d); out.push(d);
        } else if (was & bit && !(now & bit)) open.get(p)!.to = t;
      }
      was = now;
    }
    return out.filter((d) => d.to === null || d.to > tick - TICKS);
  }

  /** Bola parada em `tick`: quando ela volta a rolar. Nulo se está rolando, ou se essa hora ainda não foi baixada. */
  resumes(tick: number): number | null {
    let i = this.#find(tick);
    const stopped = (f: DataView) => f.byteLength >= BASE + 7 && f.getUint8(BASE + 2) === PHASE.restart;
    if (i >= this.#ticks.length || !stopped(this.#frames[i]!)) return null;
    while (stopped(this.#frames[i]!)) { if (++i >= this.#ticks.length || this.#ticks[i]! - this.#ticks[i - 1]! > GAP) return null; }
    return this.#ticks[i]!;
  }

  /** Desde quando a bola está parada em `tick`. Nulo se está rolando. */
  stopped(tick: number): number | null {
    let i = this.#find(tick + 1) - 1, since: number | null = null;
    for (; i >= 0; i--) { const f = this.#frames[i]!; if (f.byteLength < BASE + 7 || f.getUint8(BASE + 2) !== PHASE.restart) break; since = this.#ticks[i]!; }
    return since;
  }

  /** Bola parada em `tick`: desde quando quem vai cobrar está junto dela. Nulo se ainda não chegou. */
  settled(tick: number): number | null {
    let since: number | null = null;
    for (let i = this.#find(tick + 1) - 1; i >= 0; i--) {
      const f = this.#frames[i]!, p = f.byteLength >= BASE + 10 && f.getUint8(BASE + 2) === PHASE.restart ? f.getUint8(BASE + 7) : PLAYERS, o = 17 + p * 9;
      if (p >= PLAYERS || Math.hypot(cm(f, o) - cm(f, 4), cm(f, o + 2) - cm(f, 6)) > 0.6) break;
      since = this.#ticks[i]!;
    }
    return since;
  }

  /** Quem vai cobrar a bola parada em `tick`. Nulo se a bola rola. */
  taker(tick: number): number | null {
    const f = this.#frames[this.#find(tick + 1) - 1];
    return f && f.byteLength >= BASE + 10 && f.getUint8(BASE + 2) === PHASE.restart && f.getUint8(BASE + 7) < PLAYERS ? f.getUint8(BASE + 7) : null;
  }

  #look(from: number, to: number, last: Touch | null): Touch[] {
    const out: Touch[] = [];
    for (let i = from; i < to; i++) {
      const a = this.#frames[i - 1]!, b = this.#frames[i]!;
      if (this.#ticks[i]! - this.#ticks[i - 1]! > GAP) continue;
      const vx = cm(b, 10), vy = cm(b, 12), vz = cm(b, 14), power = Math.hypot(vx, vy, vz), flat = Math.hypot(vx - cm(a, 10), vy - cm(a, 12)), change = Math.hypot(flat, vz - cm(a, 14));
      const hit = power >= HIT.after && change >= HIT.change;
      // Do motor de regras 6 em diante o quadro diz quem tocou por último e quando; antes, só dá para ver a bola mudar de rumo.
      const told = b.byteLength >= BASE + 10 && a.byteLength >= BASE + 10 && b.getUint8(BASE + 8) < PLAYERS, news = told && (a.getUint8(BASE + 8) !== b.getUint8(BASE + 8) || a.getUint8(BASE + 9) !== b.getUint8(BASE + 9));
      if (told ? !news : !hit && flat < FEEL.change) continue;
      const x = (cm(a, 4) + cm(b, 4)) / 2, y = (cm(a, 6) + cm(b, 6)) / 2, z = Math.max(0, cm(a, 8)), active = this.#active(a);
      if (Math.hypot(cm(a, 4) - cm(b, 4), cm(a, 6) - cm(b, 6)) > BALL_JUMP) continue;
      // Quem tocou estava junto da bola. Se ela segue no passo de quem já a conduzia, o toque é dele, mesmo com um rival mais perto.
      let who = -1, best = FEEL.reach;
      const gap = (p: number) => { const o = 16 + p * 9; return (active >> p) & 1 ? Math.hypot((cm(a, o + 1) + cm(b, o + 1)) / 2 - x, (cm(a, o + 3) + cm(b, o + 3)) / 2 - y) : Infinity; };
      for (let p = 0; p < PLAYERS; p++) { const d = gap(p); if (d < best) { best = d; who = p; } }
      if (last && who >= 0 && who !== last.player && this.#ticks[i]! - last.tick < 2 * TICKS) { const o = 16 + last.player * 9; if (gap(last.player) < 1.3 && Math.hypot(vx - cm(b, o + 5), vy - cm(b, o + 7)) < 3) who = last.player; }
      if (told) who = b.getUint8(BASE + 8);
      if (who < 0) continue;
      const o = 16 + who * 9, way = Math.hypot(vx, vy) || 1, full = b.byteLength >= BASE + 7, held = full && b.getUint8(BASE + 2) === PHASE.keeperHolds,
        // Arremesso lateral, e a reposição curta do goleiro, saem das mãos.
        thrown = full && ((a.getUint8(BASE + 2) === PHASE.restart && a.getUint8(BASE + 3) === RESTART.throwIn) || (a.getUint8(BASE + 2) === PHASE.keeperHolds && power < 18));
      last = {
        tick: this.#ticks[i]!, at: (this.#ticks[i]! + this.#ticks[i - 1]!) / 2, player: who, kind: held || thrown ? 'hands' : z > HIT.head ? 'head' : z > FEEL.foot ? 'body' : 'foot',
        rx: x - (cm(a, o + 1) + cm(b, o + 1)) / 2, ry: y - (cm(a, o + 3) + cm(b, o + 3)) / 2, z,
        strike: hit ? { tick: this.#ticks[i]!, player: who, kind: thrown ? 'hands' : z > HIT.head ? 'head' : 'foot', power, dx: vx / way, dy: vy / way } : null,
      };
      out.push(last);
    }
    return out;
  }
  /** Do quadro `i` ao seguinte, a pessoa em `at` é a mesma e andou, sem buraco nem reposição. */
  #smooth(i: number, at: number): boolean {
    const a = this.#frames[i], b = this.#frames[i + 1];
    return !!a && !!b && this.#ticks[i + 1]! - this.#ticks[i]! === 2 && a.getUint8(at) === b.getUint8(at) && Math.hypot(cm(a, at + 1) - cm(b, at + 1), cm(a, at + 3) - cm(b, at + 3)) <= JUMP;
  }
  #active(f: DataView): number { return f.byteLength >= BASE + 7 ? f.getUint8(BASE + 4) | (f.getUint8(BASE + 5) << 8) | (f.getUint8(BASE + 6) << 16) : ~0; }

  /** Escreve em `out` a situação em `tick`, que pode cair entre dois quadros. false: não há nada para mostrar. */
  sample(tick: number, out: Moment): boolean {
    const n = this.#ticks.length;
    if (!n) return false;
    const i = Math.min(n - 1, Math.max(0, this.#ticks[this.#find(tick)] === tick ? this.#find(tick) : this.#find(tick) - 1)), j = Math.min(n - 1, i + 1);
    const a = this.#frames[i]!, ta = this.#ticks[i]!, tb = this.#ticks[j]!, near = tb > ta && tb - ta <= GAP, b = near ? this.#frames[j]! : a;
    const k = near ? Math.min(1, Math.max(0, (tick - ta) / (tb - ta))) : 0;
    const mix = (at: number, still = false): number => { const p = cm(a, at); return still ? p : p + (cm(b, at) - p) * k; };
    const full = a.byteLength >= BASE + 7, active = this.#active(a);
    out.tick = ta + (tb - ta) * k;
    const jump = Math.hypot(cm(a, 4) - cm(b, 4), cm(a, 6) - cm(b, 6)) > BALL_JUMP;
    Object.assign(out.ball, { x: mix(4, jump), y: mix(6, jump), z: Math.max(0, mix(8, jump)), vx: mix(10, jump), vy: mix(12, jump), vz: mix(14, jump) });
    out.score = full ? [a.getUint8(BASE), a.getUint8(BASE + 1)] : null;
    out.phase = full ? a.getUint8(BASE + 2) : 0;
    out.restart = full ? a.getUint8(BASE + 3) : 0;
    out.owner = a.byteLength >= BASE + 10 ? (a.getUint8(BASE + 7) < PLAYERS ? a.getUint8(BASE + 7) : -1) : null;
    for (let p = 0; p < PLAYERS; p++) {
      const at = 16 + p * 9, body = out.players[p]!;
      body.on = ((active >> p) & 1) === 1;
      body.roster = a.getUint8(at);
      const far = Math.hypot(cm(a, at + 1) - cm(b, at + 1), cm(a, at + 3) - cm(b, at + 3)) > JUMP;
      body.x = mix(at + 1, far); body.y = mix(at + 3, far); body.vx = mix(at + 5, far); body.vy = mix(at + 7, far);
      if (far || !near) continue;
      // Entre dois quadros a reta tem quina: a média com os vizinhos, sempre aos pares para não atrasar nem adiantar, vira curva.
      let sum = SOFT[0]!, x = body.x * sum, y = body.y * sum, vx = body.vx * sum, vy = body.vy * sum;
      for (let r = 1; r < SOFT.length; r++) {
        if (!this.#smooth(i - r, at) || !this.#smooth(j + r - 1, at)) break;
        const w = SOFT[r]!; sum += 2 * w;
        for (const e of [-r, r]) {
          const c = this.#frames[i + e]!, d = this.#frames[j + e]!, m = (o: number): number => w * (cm(c, o) + (cm(d, o) - cm(c, o)) * k);
          x += m(at + 1); y += m(at + 3); vx += m(at + 5); vy += m(at + 7);
        }
      }
      body.x = x / sum; body.y = y / sum; body.vx = vx / sum; body.vy = vy / sum;
    }
    return true;
  }
}

/** Relógio de quem assiste. Ao vivo, anda um pouco atrás do último quadro, para haver sempre dois entre os quais interpolar. */
export class Clock {
  tick = 0;
  /** Segundos de atraso ao vivo: a transmissão chega a cada 0,1 s, mas a rede oscila. Cresce quando falta quadro e volta devagar. */
  static readonly DELAY = 0.5;
  static readonly MOST = 1;
  delay = Clock.DELAY;
  follow(dt: number, speed: number, last: number): void {
    const rate = speed * TICKS, delay = this.delay * rate, goal = last - delay, late = (goal - this.tick) / delay;
    // Longe demais: a aba dormiu ou a partida voltou no tempo.
    if (late > 8 || late < -4) { this.tick = Math.max(0, goal); return; }
    // Alcançou o último quadro: a imagem ia parar. Na próxima oscilação haverá mais folga.
    this.delay = this.tick >= last ? Math.min(Clock.MOST, this.delay + dt * 1.5) : Math.max(Clock.DELAY, this.delay - dt * 0.004);
    this.tick = Math.min(last, this.tick + rate * dt * (1 + Math.min(1, Math.max(-0.8, late * 0.5))));
  }
  /** Repetição: para no fim do que já chegou. */
  play(dt: number, speed: number, reach: number | null): void { if (reach !== null) this.tick = Math.min(reach, this.tick + speed * TICKS * dt); }
}
