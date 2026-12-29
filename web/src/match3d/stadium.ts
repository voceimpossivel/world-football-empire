/** Campo com as medidas da simulação, traves, rede e um estádio genérico. Nada aqui representa um estádio de verdade. */
import { AdditiveBlending, BoxGeometry, BufferAttribute, BufferGeometry, Color, CylinderGeometry, DoubleSide, Group, InstancedMesh, Mesh, MeshBasicMaterial, MeshStandardMaterial, Object3D, PlaneGeometry, Points, PointsMaterial, RepeatWrapping, RingGeometry, SphereGeometry, TorusGeometry, Vector3, type IUniform, type Material, type Texture } from 'three';
import { contrast } from '../app/identity.ts';
import type { Seat } from './crowd.ts';
import { apart } from './kit.ts';
import { underRoof, type Opening } from './light.ts';
import { canvasOf, dice, type Pitch } from './paint.ts';

/** Letra branca, ou escura quando o fundo é claro. */
const inkOn = (hex: string): string => (contrast(hex, '#ffffff') >= 3 ? '#ffffff' : '#10131a');
/** Medidas da regra 1, as mesmas de sim-core/include/wfe/match.hpp. */
const GOAL = { half: 3.66, height: 2.44, post: 0.06, depth: 2 };

export function goal(pitch: Pitch, side: 1 | -1, roof: Opening): Group {
  const g = new Group(), white = underRoof(new MeshStandardMaterial({ color: '#f7f7f5', roughness: 0.3 }), roof), { half, height, post, depth } = GOAL;
  const rod = (len: number, thick = post) => { const m = new Mesh(new CylinderGeometry(thick, thick, len, 10), white); m.castShadow = true; g.add(m); return m; };
  for (const z of [-1, 1]) {
    rod(height + post).position.set(0, (height + post) / 2, z * (half + post));
    const back = rod(Math.hypot(height, depth - 0.8), 0.025); back.position.set(depth / 2 + 0.4, height / 2, z * (half + post)); back.rotation.z = Math.atan2(depth - 0.8, height);
    const top = rod(0.8, 0.025); top.rotation.z = Math.PI / 2; top.position.set(0.4, height + post, z * (half + post));
  }
  const bar = rod(2 * half + 4 * post); bar.rotation.x = Math.PI / 2; bar.position.set(0, height + post, 0);
  // Malha da rede: fundo inclinado, teto e lados.
  const net = canvasOf(64, 64, (c) => { c.strokeStyle = 'rgba(255,255,255,.95)'; c.lineWidth = 5; c.strokeRect(0, 0, 64, 64); });
  net.wrapS = net.wrapT = RepeatWrapping;
  const at: number[] = [], uv: number[] = [], H = height + post, Z = half + post;
  // Cada pano em quadradinhos, para a rede poder esticar com a bola.
  const face = (...q: [number, number, number][]) => {
    const [a, b, c_, d] = q as [[number, number, number], [number, number, number], [number, number, number], [number, number, number]], u = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) / 0.14, v = Math.hypot(d[0] - a[0], d[1] - a[1], d[2] - a[2]) / 0.14;
    const N = 12, M = 6, spot = (s: number, t: number) => [0, 1, 2].map((k) => (a[k]! * (1 - s) + b[k]! * s) * (1 - t) + (d[k]! * (1 - s) + c_[k]! * s) * t);
    for (let i = 0; i < N; i++) for (let j = 0; j < M; j++) for (const [p, r] of [[0, 0], [1, 0], [1, 1], [0, 0], [1, 1], [0, 1]]) { const [s, t] = [(i + p!) / N, (j + r!) / M]; at.push(...spot(s, t)); uv.push(u * s, v * t); }
  };
  face([0.8, H, -Z], [0.8, H, Z], [depth, 0, Z], [depth, 0, -Z]); face([0, H, -Z], [0, H, Z], [0.8, H, Z], [0.8, H, -Z]);
  for (const z of [-Z, Z]) face([0, 0, z], [depth, 0, z], [0.8, H, z], [0, H, z]);
  const mesh = new BufferGeometry().setAttribute('position', new BufferAttribute(new Float32Array(at), 3)).setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2));
  const cloth = new MeshBasicMaterial({ map: net, color: '#dfe5ea', transparent: true, opacity: 0.5, side: DoubleSide, depthWrite: false }), push: IUniform<[number, number, number, number]> = { value: [0, 0, 0, 0] };
  cloth.onBeforeCompile = (s) => {
    s.uniforms['uPush'] = push;
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nuniform vec4 uPush;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvec3 off = position - uPush.xyz; transformed.x += uPush.w * exp(-dot(off, off) * 1.1);');
  };
  cloth.customProgramCacheKey = () => 'net'; g.userData['push'] = push;
  g.add(new Mesh(mesh, cloth));
  g.position.x = side * (pitch.length / 2); g.rotation.y = side > 0 ? 0 : Math.PI;
  return g;
}

/** Contorno de cantos redondos em volta do campo: para cada distância andada no anel de dentro, o ponto afastado `d` para fora. */
class Bowl {
  readonly length: number;
  readonly #sides: { from: number; long: number; at: (s: number, d: number) => [number, number, number, number] }[] = [];
  readonly r: number;
  constructor(L: number, W: number, r: number) {
    this.r = r;
    let from = 0;
    const add = (long: number, at: (s: number, d: number) => [number, number, number, number]) => { this.#sides.push({ from, long, at }); from += long; };
    [[1, 1], [-1, 1], [-1, -1], [1, -1]].forEach(([sx, sz], q) => {
      const cx = sx! * (L - r), cz = sz! * (W - r), next = q % 2 ? 2 * (W - r) : 2 * (L - r), end = ((q + 1) * Math.PI) / 2, [nx, nz] = [Math.cos(end), Math.sin(end)];
      add((r * Math.PI) / 2, (s, d) => { const a = (q * Math.PI) / 2 + s / r, [c, n] = [Math.cos(a), Math.sin(a)]; return [cx + c * (r + d), cz + n * (r + d), c, n]; });
      add(next, (s, d) => [cx + nx * (r + d) - nz * s, cz + nz * (r + d) + nx * s, nx, nz]);
    });
    this.length = from;
  }
  #side(u: number) { return this.#sides.findLast((x) => u >= x.from) ?? this.#sides[0]!; }
  /** x, z e a direção para fora. */
  at(u: number, d: number): [number, number, number, number] { const s = this.#side(u); return s.at(u - s.from, d); }
  /** Quanto um passo no anel de dentro cresce no anel afastado `d`: só nos cantos. */
  stretch(u: number, d: number): number { const s = this.#side(u); return s.long < this.r * 1.6 ? (this.r + d) / this.r : 1; }
  /** Onde cortar o contorno para os cantos saírem redondos. */
  cuts(): number[] { return [...this.#sides.flatMap((s) => { const n = Math.max(1, Math.round(s.long / (s.long < this.r * 1.6 ? 1.6 : 9))); return Array.from({ length: n }, (_, k) => s.from + (s.long * k) / n); }), this.length - 1e-6]; }
  /** Faixa contínua que segue um perfil de pontos (afastamento, altura), com quinas vivas. uv: metros andados e metros de perfil. */
  sweep(profile: readonly [number, number][]): BufferGeometry {
    const at: number[] = [], uv: number[] = [], u = this.cuts();
    let v = 0;
    profile.slice(1).forEach((b, k) => {
      const a = profile[k]!, tall = Math.hypot(b[0] - a[0], b[1] - a[1]);
      for (let i = 0; i + 1 < u.length; i++) {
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

/** Dois anéis de arquibancada: afastamento e altura da primeira fileira, número de fileiras, fundura e degrau de cada uma. */
const TIERS = [{ d: 0.6, h: 1.25, rows: 20, deep: 0.82, rise: 0.41 }, { d: 17.6, h: 12.6, rows: 23, deep: 0.8, rise: 0.6 }] as const;
const AISLE = 13, GAP = 1.3, ROOF = { d: 14, y: 33 }, CORNER = 12;
const bowlOf = (p: Pitch): Bowl => new Bowl(p.length / 2 + 9, p.width / 2 + 8, CORNER);
/** Abertura da cobertura, que decide onde bate sol. */
export const openingOf = (p: Pitch): Opening => ({ x: p.length / 2 + 9 + ROOF.d, z: p.width / 2 + 8 + ROOF.d, r: CORNER + ROOF.d, y: ROOF.y, night: { value: 0 } });

/** Lugares ocupados. O visitante fica em um canto, como de costume. */
export function seatsOf(p: Pitch): Seat[] {
  const bowl = bowlOf(p), roll = dice(5), out: Seat[] = [];
  for (const t of TIERS) for (let k = 0; k < t.rows; k++) {
    const d = t.d + (k + 0.45) * t.deep;
    for (let u = roll() * 0.5; u < bowl.length;) {
      const wide = bowl.stretch(u, d), [x, z] = bowl.at(u, d);
      if (u % AISLE > GAP / wide && roll() > 0.06) out.push({ x: x + (roll() - 0.5) * 0.12, y: t.h + k * t.rise, z: z + (roll() - 0.5) * 0.12, away: x > 36 && z < -26 });
      u += (0.52 + roll() * 0.08) / wide;
    }
  }
  return out;
}

/** Os dois telões, com o placar da imagem. */
export interface Screens { show: (score: readonly [number, number] | null, /** Gols na disputa de pênaltis. */ kicks?: readonly [number, number] | null) => void }
function screens(p: Pitch, colours: readonly string[], clubs: readonly [string, string]): Group {
  const g = new Group(), W = 1024, H = 384;
  let last = '';
  const paint = (c: CanvasRenderingContext2D, score: readonly [number, number] | null, kicks: readonly [number, number] | null = null) => {
    c.fillStyle = '#060b14'; c.fillRect(0, 0, W, H); c.textAlign = 'center'; c.textBaseline = 'middle';
    clubs.forEach((name, i) => {
      const x = i * (W / 2); c.fillStyle = colours[i]!; c.fillRect(x + 16, 16, W / 2 - 32, 104); c.fillStyle = inkOn(colours[i]!); c.font = `800 60px 'Archivo Variable', system-ui, sans-serif`; c.fillText(name.toUpperCase(), x + W / 4, 72, W / 2 - 64);
      if (score) { c.fillStyle = '#fff'; c.font = `800 230px 'Archivo Variable', system-ui, sans-serif`; c.fillText(`${score[i]}`, x + W / 4 - (kicks ? 70 : 0), 262); }
      if (kicks) { c.fillStyle = '#ffd400'; c.font = `800 130px 'Archivo Variable', system-ui, sans-serif`; c.fillText(`(${kicks[i]})`, x + W / 4 + 110, 272); }
    });
    c.fillStyle = 'rgba(0,0,0,.2)'; for (let y = 0; y < H; y += 6) c.fillRect(0, y, W, 2);
  };
  const map = canvasOf(W, H, (c) => paint(c, null)), face = new MeshBasicMaterial({ map, fog: false }), back = new MeshStandardMaterial({ color: '#181b21', roughness: 0.8 });
  for (const s of [-1, 1]) { const m = new Mesh(new BoxGeometry(17, 6.4, 0.6), [back, back, back, back, face, back]); m.position.set(s * (p.length / 2 + 9 + ROOF.d + 1.2), ROOF.y - 5.4, 0); for (const x of [-6, 6]) { const rod = new Mesh(new BoxGeometry(0.18, 3, 0.18), back); rod.position.set(x, 4.4, 0); m.add(rod); } m.rotation.y = (-s * Math.PI) / 2; g.add(m); }
  g.userData['screens'] = { show: (score, kicks = null) => { const now = `${score}|${kicks}`; if (now === last) return; last = now; paint((map.image as HTMLCanvasElement).getContext('2d')!, score, kicks); map.needsUpdate = true; } } satisfies Screens;
  return g;
}

export function stadium(pitch: Pitch, colours: readonly string[], clubs: readonly [string, string], roof: Opening): Group {
  const g = new Group(), bowl = bowlOf(pitch);
  const solid = (color: string, more: object = {}) => underRoof(new MeshStandardMaterial({ color, roughness: 0.9, side: DoubleSide, ...more }), roof);
  const put = (profile: [number, number][], m: Material, shade = false) => { const x = new Mesh(bowl.sweep(profile), m); x.receiveShadow = shade; g.add(x); };
  const concrete = solid('#8d9097'), dark = solid('#2b3038'), steel = solid('#c4cad2', { roughness: 0.45, metalness: 0.5 });
  // Degraus: piso de concreto e, no espelho, os assentos na cor do mandante, com escadas a cada treze metros.
  const step = new MeshStandardMaterial({ color: '#ffffff', roughness: 0.75, side: DoubleSide }), seat = new Color(apart(colours[0]!, '#ffffff') < 90 ? colours[2] ?? '#2a3a5c' : colours[0]!).multiplyScalar(0.55);
  step.onBeforeCompile = (s) => {
    s.uniforms['uSeat'] = { value: seat };
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vWalk; varying float vFlat; attribute float flat01;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvWalk = uv; vFlat = flat01;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vWalk; varying float vFlat; uniform vec3 uSeat;').replace('#include <color_fragment>', `#include <color_fragment>
      float way = mod(vWalk.x, ${AISLE.toFixed(1)}), stair = 1.0 - smoothstep(${(GAP - 0.05).toFixed(2)}, ${(GAP + 0.05).toFixed(2)}, way), chair = smoothstep(0.03, 0.07, abs(fract(vWalk.x / 0.55) - 0.5)), near = 1.0 - smoothstep(0.1, 0.5, fwidth(vWalk.x / 0.55));
      vec3 floor_ = vec3(0.20, 0.21, 0.225), chairs = uSeat * mix(0.85, mix(0.35, 1.0, chair), near);
      diffuseColor.rgb = mix(mix(chairs, floor_ * 0.7, step(0.5, vFlat)), floor_ * mix(0.85, 0.6, vFlat), stair);`);
  };
  step.customProgramCacheKey = () => 'steps'; underRoof(step, roof);
  for (const t of TIERS) {
    const line: [number, number][] = [[t.d, t.h]];
    // O encosto sobe acima do piso de trás: esconde o degrau e dá volume à fileira.
    for (let k = 0; k < t.rows; k++) { const d = t.d + (k + 1) * t.deep, h = t.h + k * t.rise; line.push([d, h], [d, h + t.rise]); }
    const x = bowl.sweep(line), n = x.getAttribute('position').count, each = n / (line.length - 1), flat = new Float32Array(n);
    for (let i = 0; i < n; i++) flat[i] = Math.floor(i / each) % 2 ? 0 : 1;
    x.setAttribute('flat01', new BufferAttribute(flat, 1)); g.add(new Mesh(x, step));
  }
  const [low, high] = TIERS, back = low.d + low.rows * low.deep, top: [number, number] = [high.d + high.rows * high.deep, high.h + high.rows * high.rise];
  put([[0, 0], [0, 1.25], [0.12, 1.25], [low.d, low.h]], solid('#3b424c')); put([[back, low.h + low.rows * low.rise], [back, 11.3]], dark); put([[back, 10.4], [high.d - 1.2, 10.4], [high.d - 1.2, 13.4], [high.d - 1.05, 13.4], [high.d, high.h]], concrete);
  put([top, [top[0], ROOF.y + 3]], dark);
  // Guarda-corpo no alto da mureta: três tubos e um poste a cada dois metros.
  for (const y of [1.42, 1.62, 1.82]) g.add(new Mesh(bowl.sweep([[0.04, y], [0.09, y + 0.045]]), steel));
  { const n = Math.round(bowl.length / 2), post = new InstancedMesh(new BoxGeometry(0.05, 0.62, 0.05), steel, n), o = new Object3D(); for (let i = 0; i < n; i++) { const [x, z] = bowl.at((i * bowl.length) / n, 0.06); o.position.set(x, 1.55, z); o.updateMatrix(); post.setMatrixAt(i, o.matrix); } post.frustumCulled = false; g.add(post); }
  // Anel de painéis entre os dois andares, aceso, com o nome do jogo e dos clubes.
  const words = ['WORLD FOOTBALL EMPIRE', clubs[0].toUpperCase(), 'WORLD FOOTBALL EMPIRE', clubs[1].toUpperCase()], plate = (i: number) => (i % 2 ? (colours[i === 1 ? 0 : 1] ?? '#10131a') : '#07101d');
  const board = canvasOf(2048, 64, (c) => {
    words.forEach((w, i) => { c.fillStyle = plate(i); c.fillRect(i * 512, 0, 512, 64); c.fillStyle = i % 2 ? inkOn(plate(i)) : '#f5c518'; c.font = `800 36px 'Archivo Variable', system-ui, sans-serif`; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(w, i * 512 + 256, 34, 480); });
    // Pontos de luz do painel.
    c.fillStyle = 'rgba(0,0,0,.16)'; for (let x = 0; x < 2048; x += 4) c.fillRect(x, 0, 1, 64); for (let y = 0; y < 64; y += 4) c.fillRect(0, y, 2048, 1);
  });
  board.wrapS = RepeatWrapping;
  const lit = (t: Texture) => new MeshStandardMaterial({ color: '#111111', roughness: 0.35, emissive: '#ffffff', emissiveMap: t, emissiveIntensity: 1.1, side: DoubleSide });
  const ribbon = bowl.sweep([[high.d - 1.24, 11.5], [high.d - 1.24, 12.9]]), uv = ribbon.getAttribute('uv') as BufferAttribute, loops = Math.round(bowl.length / 45);
  for (let i = 0; i < uv.count; i++) uv.setXY(i, (uv.getX(i) / bowl.length) * loops, uv.getY(i) / 1.4);
  g.add(new Mesh(ribbon, lit(board)));
  // Cobertura: telha, treliças, borda e refletores.
  put([[top[0] + 1, ROOF.y + 3], [ROOF.d, ROOF.y]], solid('#e4e8ec', { roughness: 0.6 })); put([[ROOF.d, ROOF.y - 0.9], [ROOF.d, ROOF.y + 0.5], [ROOF.d + 0.4, ROOF.y + 0.5]], steel);
  const ribs = Math.round(bowl.length / 8), span = top[0] - ROOF.d, rib = new InstancedMesh(new BoxGeometry(span, 0.55, 0.22), steel, ribs), lamps = new InstancedMesh(new BoxGeometry(0.25, 0.7, 3.2), new MeshBasicMaterial({ color: new Color('#fff8e6').multiplyScalar(2.2) }), ribs), o = new Object3D();
  for (let i = 0; i < ribs; i++) {
    const u = (i * bowl.length) / ribs, [x, z, nx, nz] = bowl.at(u, ROOF.d + span / 2), [lx, lz] = bowl.at(u, ROOF.d - 0.15);
    o.position.set(x, ROOF.y + 0.75, z); o.rotation.set(0, Math.atan2(-nz, nx), Math.atan2(3, span + 1)); o.rotation.order = 'YXZ'; o.updateMatrix(); rib.setMatrixAt(i, o.matrix);
    o.position.set(lx, ROOF.y - 0.4, lz); o.rotation.set(0, Math.atan2(-nz, nx), 0); o.updateMatrix(); lamps.setMatrixAt(i, o.matrix);
  }
  rib.frustumCulled = lamps.frustumCulled = false; g.add(rib, lamps);
  // Clarão em volta de cada refletor, só à noite.
  const glow = canvasOf(64, 64, (c) => { const r = c.createRadialGradient(32, 32, 0, 32, 32, 32); r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(0.18, 'rgba(225,235,255,.42)'); r.addColorStop(1, 'rgba(200,220,255,0)'); c.fillStyle = r; c.fillRect(0, 0, 64, 64); });
  const spots = new Float32Array(Array.from({ length: ribs }, (_, i) => { const [x, z] = bowl.at((i * bowl.length) / ribs, ROOF.d - 0.4); return [x, ROOF.y - 0.4, z]; }).flat());
  const halo = new Points(new BufferGeometry().setAttribute('position', new BufferAttribute(spots, 3)), new PointsMaterial({ map: glow, size: 9, transparent: true, blending: AdditiveBlending, depthWrite: false, fog: false }));
  halo.name = 'halo'; halo.visible = false; halo.frustumCulled = false; g.add(halo);
  const track = new Mesh(new PlaneGeometry(2 * pitch.length, 2 * pitch.width), solid('#5b6470'));
  track.rotation.x = -Math.PI / 2; track.position.y = -0.06; track.receiveShadow = true; g.add(track);
  // Painéis em volta do campo.
  const place = (length: number, x: number, z: number, turn: number) => {
    const t = board.clone(); t.repeat.set(length / 30, 1); t.needsUpdate = true;
    const m = new Mesh(new BoxGeometry(length, 0.95, 0.1), [dark, dark, dark, dark, lit(t), dark]), foot = new Mesh(new BoxGeometry(length, 0.06, 0.7), dark);
    foot.position.set(0, -0.45, -0.35); m.add(foot);
    m.position.set(x, 0.5, z); m.rotation.y = turn; m.castShadow = true; g.add(m);
  };
  const bx = pitch.length / 2 + 5, bz = pitch.width / 2 + 5;
  place(pitch.length - 4, 0, -bz, 0); for (const s of [-1, 1]) { place(24, s * bx, 20, s * -Math.PI / 2); place(24, s * bx, -20, s * -Math.PI / 2); }
  g.add(benches(pitch, colours, roof));
  const big = screens(pitch, colours, clubs); g.add(big); g.userData['screens'] = big.userData['screens'];
  // Bandeirinhas de escanteio.
  const pole = solid('#f2f2f2'), cloth = solid('#e8402f');
  for (const x of [-1, 1]) for (const z of [-1, 1]) {
    const p = new Mesh(new CylinderGeometry(0.02, 0.02, 1.5, 6), pole), f = new Mesh(new PlaneGeometry(0.42, 0.32), cloth);
    p.position.set((x * pitch.length) / 2, 0.75, (z * pitch.width) / 2); f.position.set((x * pitch.length) / 2 + 0.22, 1.33, (z * pitch.width) / 2); p.castShadow = f.castShadow = true; g.add(p, f);
  }
  return g;
}

/** Oito pessoas em cada banco: sete reservas e alguém da comissão. O mandante fica à esquerda da câmera. */
export const benchSeats = (p: Pitch): Seat[] => [-1, 1].flatMap((s) => Array.from({ length: 8 }, (_, i) => ({ x: s * 14 - 4.5 + 0.55 + (i + 2) * 0.72, y: 0, z: -(p.width / 2 + 3.2) - 0.55, away: s > 0 })));
/** Os dois bancos de reservas, com cobertura curva, atrás da linha lateral do outro lado da câmera. */
function benches(p: Pitch, colours: readonly string[], roof: Opening): Group {
  const g = new Group(), glass = underRoof(new MeshStandardMaterial({ color: '#b9cbd8', roughness: 0.12, metalness: 0.1, transparent: true, opacity: 0.38, side: DoubleSide }), roof), frame = underRoof(new MeshStandardMaterial({ color: '#e9ecef', roughness: 0.4, metalness: 0.4 }), roof);
  const shade = underRoof(new MeshStandardMaterial({ color: '#1c222b', roughness: 0.55 }), roof);
  for (const s of [-1, 1]) {
    const one = new Group(), long = 9, shell = new Mesh(new CylinderGeometry(1.75, 1.75, long, 14, 1, true, Math.PI * 0.62, Math.PI * 0.62), glass);
    shell.rotation.z = Math.PI / 2; shell.position.y = 0.35; one.add(shell);
    const seat = new MeshStandardMaterial({ color: new Color(colours[s < 0 ? 0 : 1]!).multiplyScalar(0.7), roughness: 0.6 }); underRoof(seat, roof);
    const chairs = new InstancedMesh(new BoxGeometry(0.52, 0.75, 0.1), seat, 24), o = new Object3D();
    for (let i = 0; i < 24; i++) { const flat = i % 2; o.position.set(-long / 2 + 0.55 + (i >> 1) * 0.72, flat ? 0.5 : 0.9, flat ? -0.65 : -0.92); o.rotation.x = flat ? Math.PI / 2 : 0; o.scale.y = flat ? 0.65 : 1; o.updateMatrix(); chairs.setMatrixAt(i, o.matrix); }
    chairs.castShadow = true; one.add(chairs);
    // Fundo e laterais fechados embaixo: sem eles as placas apareciam através do banco.
    const rear = new Mesh(new BoxGeometry(long, 1.45, 0.06), shade), base = new Mesh(new BoxGeometry(long, 0.1, 2), shade); rear.position.set(0, 0.73, -1.32); base.position.set(0, 0.05, -0.55); rear.castShadow = rear.receiveShadow = base.receiveShadow = true; one.add(rear, base);
    for (const x of [-long / 2, long / 2]) { const side = new Mesh(new BoxGeometry(0.05, 1.1, 1.1), shade); side.position.set(x, 0.55, -0.8); one.add(side); }
    for (const x of [-long / 2, 0, long / 2]) { const rib = new Mesh(new TorusGeometry(1.76, 0.04, 6, 16, Math.PI * 0.62), frame); rib.rotation.set(0, Math.PI / 2, 0); rib.position.set(x, 0.35, 0); one.add(rib); }
    one.position.set(s * 14, 0, -(p.width / 2 + 3.2)); g.add(one);
  }
  return g;
}

/** Bola branca com doze gomos escuros, nos vértices de um icosaedro. */
export function ball(radius: number): Mesh {
  const p = (1 + Math.sqrt(5)) / 2, n = Math.hypot(1, p), dots = [[0, 1, p], [0, 1, -p], [0, -1, p], [0, -1, -p], [1, p, 0], [1, -p, 0], [-1, p, 0], [-1, -p, 0], [p, 0, 1], [p, 0, -1], [-p, 0, 1], [-p, 0, -1]].map((v) => v.map((x) => x / n));
  const map = canvasOf(256, 128, (c) => {
    const img = c.createImageData(256, 128);
    for (let y = 0; y < 128; y++) for (let x = 0; x < 256; x++) {
      const v = ((y + 0.5) / 128) * Math.PI, u = ((x + 0.5) / 256) * 2 * Math.PI, d = [-Math.cos(u) * Math.sin(v), Math.cos(v), Math.sin(u) * Math.sin(v)];
      const near = Math.max(...dots.map((q) => q[0]! * d[0]! + q[1]! * d[1]! + q[2]! * d[2]!)), g = near > 0.945 ? 28 : near > 0.93 ? 150 : 246;
      img.data.set([g, g, g, 255], (y * 256 + x) * 4);
    }
    c.putImageData(img, 0, 0);
  });
  const m = new Mesh(new SphereGeometry(radius, 20, 14), new MeshStandardMaterial({ map, roughness: 0.45 }));
  m.castShadow = true;
  return m;
}
/** Escuro macio sob cada jogador, onde o corpo tapa a luz do céu: é o que prende o pé ao chão. */
export function contacts(n: number): InstancedMesh {
  const spot = canvasOf(64, 64, (c) => { const g = c.createRadialGradient(32, 32, 0, 32, 32, 32); g.addColorStop(0, 'rgba(0,0,0,.85)'); g.addColorStop(0.35, 'rgba(0,0,0,.45)'); g.addColorStop(1, 'rgba(0,0,0,0)'); c.fillStyle = g; c.fillRect(0, 0, 64, 64); });
  const m = new InstancedMesh(new PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new MeshBasicMaterial({ map: spot, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }), n);
  m.frustumCulled = false;
  return m;
}
/** À noite cada torre de refletores faz a sua sombra: três rastros fracos por jogador, além da sombra principal. */
export const STREAKS = 3;
export function streaks(n: number): InstancedMesh {
  const soft = canvasOf(128, 32, (c) => {
    const img = c.createImageData(128, 32);
    for (let y = 0; y < 32; y++) for (let x = 0; x < 128; x++) { const u = x / 127, v = Math.abs(y - 15.5) / 15.5, wide = 0.35 + 0.65 * u; img.data[(y * 128 + x) * 4 + 3] = 150 * Math.max(0, 1 - (v / wide) ** 2) * (1 - u) ** 1.2 * Math.min(1, u * 12 + 0.3); }
    c.putImageData(img, 0, 0);
  });
  const m = new InstancedMesh(new PlaneGeometry(1, 1).translate(0.5, 0, 0).rotateX(-Math.PI / 2), new MeshBasicMaterial({ map: soft, transparent: true, opacity: 0.75, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }), n * STREAKS);
  m.frustumCulled = false; m.visible = false;
  return m;
}
/** Cartão ou bandeirinha, para a mão direita. O punho aponta para baixo e para a frente no corpo em repouso. */
export function handheld(what: 'flag' | 'card'): { root: Object3D; colour: (hex: string) => void } {
  const root = new Object3D(), m = new MeshStandardMaterial({ color: '#ffd400', roughness: 0.6, side: DoubleSide });
  const along = new Object3D(); along.position.set(-0.05, -0.05, 0.075); along.quaternion.setFromUnitVectors(new Vector3(0, 1, 0), new Vector3(-0.502, -0.48, 0.716).normalize()); root.add(along);
  if (what === 'card') { const c = new Mesh(new BoxGeometry(0.085, 0.12, 0.004), m); c.position.y = 0.1; along.add(c); }
  else { const pole = new Mesh(new CylinderGeometry(0.008, 0.008, 0.55, 6), new MeshStandardMaterial({ color: '#1a1a1a' })), cloth = new Mesh(new PlaneGeometry(0.34, 0.3, 4, 1), m); pole.position.y = 0.2; cloth.position.x = 0.17; const turn = new Object3D(); turn.position.y = 0.33; turn.rotation.y = 0.9; turn.add(cloth); along.add(pole, turn); m.color.set('#ff7a00'); for (const x of [pole, cloth]) x.castShadow = true; }
  return { root, colour: (hex) => { m.color.set(hex); } };
}
/** Marca no chão de quem está com a bola. */
export function marker(): Mesh {
  const m = new Mesh(new RingGeometry(0.55, 0.68, 32), new MeshBasicMaterial({ color: '#f5c518', transparent: true, opacity: 0.9, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }));
  m.rotation.x = -Math.PI / 2; m.position.y = 0.02;
  return m;
}

/** Faixa de um lado ao outro do campo, para a imagem do impedimento. */
export function offsideLine(pitch: Pitch, colour: string): Mesh {
  const m = new Mesh(new PlaneGeometry(0.08, pitch.width), new MeshBasicMaterial({ color: colour, transparent: true, opacity: 0.92, depthWrite: false, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -5, polygonOffsetUnits: -5 }));
  m.rotation.x = -Math.PI / 2; m.position.y = 0.025; m.visible = false;
  return m;
}

export function disposeAll(root: Object3D): void {
  root.traverse((o) => {
    if (!(o instanceof Mesh || o instanceof Points)) return;
    (o.geometry as BufferGeometry).dispose();
    for (const m of [o.material].flat() as (Material & { map?: Texture | null; emissiveMap?: Texture | null })[]) { m.map?.dispose(); m.emissiveMap?.dispose(); m.dispose(); }
    for (const t of (o.userData['more'] as Texture[] | undefined) ?? []) t.dispose();
  });
}
