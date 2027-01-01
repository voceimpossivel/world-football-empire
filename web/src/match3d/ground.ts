/** O desenho de cada estádio: contorno, anéis, cobertura e lotação, a partir de medidas públicas. Sem medidas, um estádio comum do tamanho pedido. */
import { BufferAttribute, BufferGeometry } from 'three';
import type { Seat } from './crowd.ts';
import type { Opening } from './light.ts';
import { dice, type Pitch } from './paint.ts';

export type Cover = 'none' | 'partial' | 'full';
export interface Stand { tiers: number; roof: Cover }
/** O que se sabe do estádio. Nulo é desconhecido. `main` fica do lado dos bancos; `left` e `right`, atrás dos gols, vistos de quem está em `opposite`, onde fica a câmera. */
type Side = 'main' | 'opposite' | 'left' | 'right';
/** Um lado como a fonte o descreve: o que ela não diz fica nulo. */
export interface StandFacts { tiers: number | null; roof: Cover | null }
export interface Plan { outline: 'oval' | 'rounded' | 'straight' | null; track: boolean | null; stands: Partial<Record<Side, StandFacts | null>> | null; corners: 'closed' | 'open' | null; seats?: string[] | null; sideGap?: number | null; endGap?: number | null }
export interface Venue { name: string; capacity: number | null; plan: Plan | null; /** O muro de fora visto de cima, em metros a partir do meio do campo: x no comprimento, y para o lado dos bancos. */ wall?: readonly (readonly [number, number])[] | null; /** Tempo do jogo: chuva e estado do gramado. */ weather?: { rain: 'none' | 'light' | 'heavy' | 'storm'; pitch: 'dry' | 'wet' | 'flooded' } }

/** Contorno de cantos redondos em volta do campo: para cada distância andada no anel de dentro, o ponto afastado `d` para fora. */
export class Bowl {
  readonly length: number;
  readonly #sides: { from: number; long: number; round: boolean; at: (s: number, d: number) => [number, number, number, number] }[] = [];
  readonly r: number;
  /** Quanto a fundura muda em cada ponto do contorno, para acompanhar o muro verdadeiro. */
  #deep: number[] | null = null;
  constructor(L: number, W: number, r: number) {
    this.r = r;
    let from = 0;
    const add = (long: number, round: boolean, at: (s: number, d: number) => [number, number, number, number]) => { this.#sides.push({ from, long, round, at }); from += long; };
    [[1, 1], [-1, 1], [-1, -1], [1, -1]].forEach(([sx, sz], q) => {
      const cx = sx! * (L - r), cz = sz! * (W - r), next = q % 2 ? 2 * (W - r) : 2 * (L - r), end = ((q + 1) * Math.PI) / 2, [nx, nz] = [Math.cos(end), Math.sin(end)];
      add((r * Math.PI) / 2, true, (s, d) => { const a = (q * Math.PI) / 2 + s / r, [c, n] = [Math.cos(a), Math.sin(a)]; return [cx + c * (r + d), cz + n * (r + d), c, n]; });
      add(next, false, (s, d) => [cx + nx * (r + d) - nz * s, cz + nz * (r + d) + nx * s, nx, nz]);
    });
    this.length = from;
  }
  /** Trecho do contorno: pares são cantos, ímpares os lados (1 da câmera, 3 e 7 atrás dos gols, 5 dos bancos). */
  part(u: number): number { return this.#sides.indexOf(this.#side(u)); }
  /** Começo e tamanho de cada trecho. */
  get parts(): readonly { from: number; long: number; round: boolean }[] { return this.#sides; }
  #side(u: number) { return this.#sides.findLast((x) => u >= x.from) ?? this.#sides[0]!; }
  /** x, z e a direção para fora. */
  at(u: number, d: number): [number, number, number, number] { const s = this.#side(u); return s.at(u - s.from, d > 0 ? d * this.deep(u) : d); }
  deep(u: number): number { const k = this.#deep; if (!k) return 1; const at = (u / this.length) * k.length, i = Math.floor(at), f = at - i; return k[i % k.length]! * (1 - f) + k[(i + 1) % k.length]! * f; }
  /** Estica ou encolhe a arquibancada, ponto a ponto, até o muro `wall`; `end` é a fundura do desenho. */
  fit(wall: readonly (readonly [number, number])[], end: number): void {
    this.#deep = null;
    const n = 96, raw = Array.from({ length: n }, (_, i): number | null => {
      const [x, z, nx, nz] = this.at((i / n) * this.length, 0); let far = -9;
      wall.forEach(([ax, ay], k) => { const [bx, by] = wall[(k + 1) % wall.length]!, [az, ex, ez] = [-ay, bx - ax, ay - by], cross = nx * ez - nz * ex; if (Math.abs(cross) < 1e-9) return; const t = ((ax - x) * ez - (az - z) * ex) / cross, s = ((ax - x) * nz - (az - z) * nx) / cross; if (s >= 0 && s <= 1 && t > far) far = t; });
      return far > -9 ? Math.min(1.7, Math.max(0.22, (far - 1.5) / end)) : null;
    });
    const known = raw.filter((k) => k !== null); if (known.length < n * 0.6) return;
    const mean = known.reduce((a, b) => a + b, 0) / known.length, all = raw.map((k) => k ?? mean);
    // Média de uns 15 metros: canto de prédio não vira dobra na arquibancada.
    this.#deep = all.map((_, i) => [-2, -1, 0, 1, 2].reduce((sum, j) => sum + all[(i + j + n) % n]!, 0) / 5);
  }
  /** O contorno afastado `d`, em pedaços de mais ou menos `step` metros. */
  ring(d: number, step: number): [[number, number], [number, number]][] { const p: [number, number][] = []; for (let u = 0; u < this.length - 1e-6;) { const [x, z] = this.at(u, d); p.push([x, z]); u += step / this.stretch(u, d); } return p.map((a, i) => [a, p[(i + 1) % p.length]!]); }
  /** Quanto um passo no anel de dentro cresce no anel afastado `d`: só nos cantos. */
  stretch(u: number, d: number): number { const s = this.#side(u); return s.round ? (this.r + (d > 0 ? d * this.deep(u) : d)) / this.r : 1; }
  /** Onde cortar o contorno para os cantos saírem redondos. */
  cuts(): number[] { return [...this.#sides.flatMap((s) => { const n = Math.max(1, Math.round(s.long / (s.round ? 1.6 : 9))); return Array.from({ length: n }, (_, k) => s.from + (s.long * k) / n); }), this.length - 1e-6]; }
  /** Faixa contínua que segue um perfil de pontos (afastamento, altura), com quinas vivas. uv: metros andados e metros de perfil. */
  sweep(profile: readonly [number, number][], /** Só nestes trechos. */ only?: (part: number, u: number) => boolean): BufferGeometry {
    const at: number[] = [], uv: number[] = [], u = this.cuts();
    let v = 0;
    profile.slice(1).forEach((b, k) => {
      const a = profile[k]!, tall = Math.hypot(b[0] - a[0], b[1] - a[1]);
      for (let i = 0; i + 1 < u.length; i++) {
        const mid = (u[i]! + u[i + 1]!) / 2;
        if (only && !only(this.part(mid), mid)) continue;
        const [p, q] = [u[i]!, u[i + 1]!], A = this.at(p, a[0]), B = this.at(q, a[0]), C = this.at(p, b[0]), D = this.at(q, b[0]);
        at.push(A[0], a[1], A[1], C[0], b[1], C[1], B[0], a[1], B[1], B[0], a[1], B[1], C[0], b[1], C[1], D[0], b[1], D[1]);
        uv.push(p, v, p, v + tall, q, v, q, v, p, v + tall, q, v + tall);
      }
      v += tall;
    });
    const g = new BufferGeometry().setAttribute('position', new BufferAttribute(new Float32Array(at), 3)).setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2));
    g.computeVertexNormals();
    return g;
  }
}

/** Um anel: afastamento e altura da primeira fileira, número de fileiras, fundura e degrau de cada uma. */
export interface Tier { d: number; h: number; rows: number; deep: number; rise: number }
/** Um trecho do contorno: quantos anéis tem, onde acaba, até que altura vai e onde começa a cobertura. */
export interface Part { tiers: number; end: number; top: number; roof: { d: number; y: number } | null; /** Canto coberto só em parte, na curva que continua o lado vizinho: de `a` a `b`, de 0 a 1 do canto. */ brim?: { d: number; y: number; a: number; b: number } }
export interface Layout { /** Até onde vai a grama: meias medidas e raio dos cantos. */ lawn: { x: number; z: number; r: number }; bowl: Bowl; tiers: Tier[]; parts: Part[]; opening: Opening; track: boolean; seats: string[] | null; /** Lugares do desenho. */ places: number; /** Revestimento de fora: 0 andares de concreto abertos, 1 chapas de metal em pé, 2 vidro escuro com faixas claras. É sorteado pelo nome: as fichas não dizem como é a fachada. */ style: number; /** Onde fica a câmera de transmissão. */ desk: { y: number; z: number } }

export const AISLE = 13, GAP = 1.3;
const RISE = [0.34, 0.5, 0.58, 0.62], SHARE = [[1], [0.465, 0.535], [0.4, 0.2, 0.4], [0.34, 0.2, 0.2, 0.26]], SPACE = 0.56;
const USUAL: Plan = { outline: 'rounded', track: false, stands: null, corners: 'closed', seats: null, sideGap: null, endGap: null };
/** Sem ficha, o tamanho decide: arquibancada só de um lado no campo pequeno, anel fechado e coberto no grande. */
const guess = (capacity: number, track: boolean): Record<Side, Stand> => {
  const all = (tiers: number, roof: Cover): Stand => ({ tiers, roof });
  // Com pista de atletismo, o comum é um anel só, com cobertura na tribuna principal.
  if (track && capacity < 60000) return { main: all(1, 'partial'), opposite: all(1, 'none'), left: all(1, 'none'), right: all(1, 'none') };
  if (capacity < 3000) return { main: all(1, 'partial'), opposite: all(1, 'none'), left: all(0, 'none'), right: all(0, 'none') };
  if (capacity < 12000) return { main: all(1, 'full'), opposite: all(1, 'none'), left: all(1, 'none'), right: all(1, 'none') };
  if (capacity < 28000) return { main: all(2, 'full'), opposite: all(1, 'none'), left: all(1, 'none'), right: all(1, 'none') };
  return { main: all(2, 'full'), opposite: all(2, 'full'), left: all(2, 'full'), right: all(2, 'full') };
};
/** `alone`: só um lado tem o segundo anel; o de baixo, que dá a volta, leva a maior parte das fileiras. */
const ring = (n: number, rows: number, alone = false): Tier[] => {
  const out: Tier[] = [];
  for (let k = 0; k < n; k++) {
    const last = out.at(-1), deep = k ? 0.8 : 0.82, count = Math.max(2, Math.round(rows * (alone && n === 2 ? [0.74, 0.26] : SHARE[n - 1]!)[k]!));
    out.push({ d: last ? last.d + last.rows * last.deep + 0.6 : 0.6, h: last ? last.h + last.rows * last.rise + 3.15 : 1.25, rows: count, deep, rise: RISE[k]! });
  }
  return out;
};

export function layoutOf(p: Pitch, venue: Venue | null, night: Opening['night'] = { value: 0 }): Layout {
  const plan = venue?.plan ?? USUAL, capacity = Math.max(300, venue?.capacity ?? 41000), track = plan.track === true, usual = guess(capacity, track);
  // Lado sem número de anéis, com os outros três conhecidos: não passa deles, e acima de 70 mil lugares os acompanha, porque só assim a lotação cabe.
  const told = Object.values(plan.stands ?? {}).flatMap((s) => (s?.tiers ? [s.tiers] : [])), highest = Math.max(0, ...told);
  // Quando a fonte descreve o lado e não fala em cobertura, o mais provável é não haver.
  const stand = (s: Side): Stand => { const [known, base] = [plan.stands?.[s], usual[s]]; return { tiers: known?.tiers ?? (told.length < 3 ? base.tiers : capacity < 70000 ? Math.min(base.tiers, highest) : highest), roof: known?.roof ?? (known ? (s === 'main' ? 'partial' : 'none') : base.roof) }; };
  const outline = plan.outline ?? (plan.corners === 'open' ? 'straight' : track ? 'oval' : 'rounded'), L = p.length / 2 + (plan.endGap ?? (track ? 27 : 9)), W = p.width / 2 + (plan.sideGap ?? (track ? 19 : 8));
  const bowl = new Bowl(L, W, outline === 'oval' ? W * 0.94 : outline === 'straight' ? 2 : 12), shut = (plan.corners ?? (outline === 'straight' ? 'open' : 'closed')) === 'closed';
  const line = (['opposite', 'left', 'main', 'right'] as const).map(stand).map((s) => ({ tiers: Math.max(0, Math.min(4, Math.round(s.tiers))), roof: s.roof })), most = Math.max(1, ...line.map((s) => s.tiers));
  // Canto fechado acompanha o vizinho mais baixo; a cobertura só dá a volta quando os dois lados a têm.
  const round = Array.from({ length: 8 }, (_, i): Stand => {
    if (i % 2) return line[(i - 1) / 2]!;
    const a = line[(i / 2 + 3) % 4]!, b = line[i / 2]!, low = a.tiers <= b.tiers ? a : b;
    return !shut || !low.tiers ? { tiers: 0, roof: 'none' } : { tiers: low.tiers, roof: a.tiers === b.tiers && a.roof !== 'none' && b.roof !== 'none' ? low.roof : 'none' };
  });
  const places = (tiers: Tier[]) => round.reduce((n, s, i) => n + tiers.slice(0, s.tiers).reduce((m, t) => { for (let k = 0; k < t.rows; k++) { const d = t.d + (k + 0.45) * t.deep, part = bowl.parts[i]!; m += (part.long * bowl.stretch(part.from + 0.01, d) * (1 - GAP / AISLE)) / SPACE; } return m; }, 0), 0);
  const alone = line.filter((s) => s.tiers === most).length === 1;
  let rows = most * 2;
  while (rows < (most > 1 && !alone ? 95 : 118) && places(ring(most, rows, alone)) < capacity) rows++;
  const tiers = ring(most, rows, alone), parts = round.map((s): Part => {
    const t = tiers[s.tiers - 1];
    if (!t) return { tiers: 0, end: 0, top: 0, roof: null };
    const end = t.d + t.rows * t.deep, top = t.h + t.rows * t.rise;
    return { tiers: s.tiers, end, top, roof: s.roof === 'none' ? null : { d: end * (s.roof === 'full' ? 0.39 : 0.66), y: top + Math.min(6.6, 3 + end * 0.12) } };
  });
  // No oval o lado reto é curto: a cobertura de um lado segue pela curva até o meio do canto.
  if (bowl.r > 20) for (let i = 0; i < 8; i += 2) {
    const p = parts[i]!, before = parts[(i + 7) % 8]!, after = parts[i + 1]!, side = before.roof ? before : after;
    if (p.tiers && !p.roof && !before.roof !== !after.roof && side.tiers === p.tiers) p.brim = { ...side.roof!, a: side === before ? 0 : 0.5, b: side === before ? 0.5 : 1 };
  }
  const total = Math.round(places(tiers));
  if (venue?.wall && venue.wall.length > 2) bowl.fit(venue.wall, Math.max(1, ...parts.map((s) => s.end)));
  // A sombra sai de um retângulo de cantos redondos: a borda da cobertura, ou o alto da arquibancada onde não há cobertura.
  const reach = (i: number) => (parts[i]!.roof?.d ?? (parts[i]!.tiers ? parts[i]!.end : 60)) * bowl.deep(bowl.parts[i]!.from + bowl.parts[i]!.long / 2), y = Math.max(6, ...parts.map((s) => s.roof?.y ?? s.top)), [front, left, back, right] = [reach(1), reach(3), reach(5), reach(7)];
  const opening: Opening = { x: L + (left + right) / 2, z: W + (front + back) / 2, r: bowl.r + Math.min(front, left, back, right), y, cx: (right - left) / 2, cz: (front - back) / 2, inner: { x: L, z: W, r: bowl.r }, night };
  // A cabine fica no alto da arquibancada da câmera, sem ninguém na frente.
  const k = bowl.deep(bowl.parts[1]!.from + bowl.parts[1]!.long / 2), z = Math.min(p.width / 2 + 38, parts[1]!.tiers ? W + Math.max(14, parts[1]!.end * k - 1) : Infinity), d = (z - W) / k, near = tiers.slice(0, parts[1]!.tiers).reduce((h, t) => (d >= t.d ? t.h + Math.min(t.rows, (d - t.d) / t.deep) * t.rise : h), 0);
  const edge = track ? 10.6 : 0.4, lawn = { x: L - edge, z: W - edge, r: Math.max(1, bowl.r - edge) };
  return { lawn, bowl, tiers, parts, opening, track, seats: plan.seats?.length ? plan.seats : null, places: total, style: capacity < 22000 ? 0 : [...(venue?.name ?? '')].reduce((h, c) => (h * 31 + c.codePointAt(0)!) % 997, 0) % 3, desk: { y: Math.max(24, near + 2.1), z } };
}

/** Mais gente que isso não muda a imagem, só pesa. */
const MOST = 46000;
/** Lugares ocupados. O visitante fica em um canto, como de costume. `full`: parte da lotação, de 0 a 1. */
export function seatsOf(o: Layout, full = 0.94): Seat[] {
  const { bowl, opening: { inner } } = o, roll = dice(5), out: Seat[] = [], keep = Math.min(full, MOST / o.places);
  for (const [i, t] of o.tiers.entries()) for (let k = 0; k < t.rows; k++) {
    const d = t.d + (k + 0.45) * t.deep;
    for (let u = roll() * 0.5; u < bowl.length;) {
      const wide = bowl.stretch(u, d), [x, z] = bowl.at(u, d);
      // Estádio vazio enche primeiro as fileiras do meio, e não por igual.
      if (o.parts[bowl.part(u)]!.tiers > i && u % AISLE > GAP / wide && roll() < keep * (1 + (1 - keep) * (0.6 - Math.abs(k / t.rows - 0.4) * 1.6))) out.push({ x: x + (roll() - 0.5) * 0.12, y: t.h + k * t.rise, z: z + (roll() - 0.5) * 0.12, away: x > inner.x * 0.58 && z < -inner.z * 0.62 });
      u += (0.52 + roll() * 0.08) / wide;
    }
  }
  return out;
}
