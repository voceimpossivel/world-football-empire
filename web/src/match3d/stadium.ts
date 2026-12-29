/** Campo com as medidas da simulação, traves, rede e um estádio genérico. Nada aqui representa um estádio de verdade. */
import { BackSide, BoxGeometry, BufferAttribute, BufferGeometry, CanvasTexture, Color, CylinderGeometry, DoubleSide, Group, Mesh, MeshBasicMaterial, MeshStandardMaterial, PlaneGeometry, RepeatWrapping, RingGeometry, ShaderMaterial, SphereGeometry, SRGBColorSpace, type Material, type Object3D, type Texture } from 'three';
import { contrast } from '../app/identity.ts';

/** Letra branca, ou escura quando o fundo é claro. */
const inkOn = (hex: string): string => (contrast(hex, '#ffffff') >= 3 ? '#ffffff' : '#10131a');
export interface Pitch { length: number; width: number }
/** Medidas da regra 1, as mesmas de sim-core/include/wfe/match.hpp. */
const GOAL = { half: 3.66, height: 2.44, post: 0.06, depth: 2 }, BOX = { depth: 16.5, half: 20.16 }, SMALL = { depth: 5.5, half: 9.16 }, SPOT = 11, CIRCLE = 9.15, LINE = 0.12;

function canvasOf(w: number, h: number, draw: (c: CanvasRenderingContext2D) => void): CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = w; canvas.height = h;
  draw(canvas.getContext('2d')!);
  const t = new CanvasTexture(canvas);
  t.colorSpace = SRGBColorSpace; t.anisotropy = 8;
  return t;
}
/** Sorteio fixo: o estádio é o mesmo a cada visita. */
function dice(seed: number): () => number { let s = seed; return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 2 ** 32; }; }

export function grass(pitch: Pitch): Mesh {
  const roll = dice(7);
  const noise = canvasOf(256, 256, (c) => {
    const img = c.createImageData(256, 256);
    for (let i = 0; i < img.data.length; i += 4) { const v = 96 + roll() * 64 + roll() * 64; img.data.set([v, v, v, 255], i); }
    c.putImageData(img, 0, 0);
  });
  noise.wrapS = noise.wrapT = RepeatWrapping;
  const m = new MeshStandardMaterial({ color: '#ffffff', roughness: 0.95 });
  m.onBeforeCompile = (s) => {
    s.uniforms['uNoise'] = { value: noise };
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vField;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvField = position.xy;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vField; uniform sampler2D uNoise;').replace('#include <color_fragment>', /* glsl */ `#include <color_fragment>
      vec2 f = vField; float band = f.x / ${(pitch.length / 20).toFixed(3)}, w = fwidth(band) + 0.02, cut = abs(fract(band * 0.5) - 0.5) * 2.0;
      float mown = smoothstep(0.5 - w, 0.5 + w, cut);
      float inside = step(abs(f.x), ${(pitch.length / 2 + 0.1).toFixed(2)}) * step(abs(f.y), ${(pitch.width / 2 + 0.1).toFixed(2)});
      vec3 g = mix(vec3(0.060, 0.185, 0.034), vec3(0.092, 0.250, 0.045), mix(0.4, mown, inside));
      float n = texture2D(uNoise, f * 0.9).r * 0.5 + texture2D(uNoise, f * 0.071).r * 0.3 + texture2D(uNoise, f * 0.013).r * 0.3;
      diffuseColor.rgb = g * (0.55 + 0.85 * n);`);
  };
  const mesh = new Mesh(new PlaneGeometry(pitch.length + 18, pitch.width + 16), m);
  mesh.rotation.x = -Math.PI / 2; mesh.receiveShadow = true;
  mesh.userData['noise'] = noise;
  return mesh;
}

export function lines(p: Pitch): Mesh {
  const at: number[] = [], L = p.length / 2, W = p.width / 2, y = 0.012;
  const quad = (a: number[], b: number[], c: number[], d: number[]) => at.push(a[0]!, y, a[1]!, b[0]!, y, b[1]!, c[0]!, y, c[1]!, a[0]!, y, a[1]!, c[0]!, y, c[1]!, d[0]!, y, d[1]!);
  const bar = (x1: number, z1: number, x2: number, z2: number) => { const [a, b, c, d] = [Math.min(x1, x2), Math.max(x1, x2), Math.min(z1, z2), Math.max(z1, z2)]; quad([a, d], [b, d], [b, c], [a, c]); };
  const across = (x: number, half: number) => bar(x - LINE / 2, -half, x + LINE / 2, half), along = (x1: number, x2: number, z: number) => bar(x1, z - LINE / 2, x2, z + LINE / 2);
  const arc = (cx: number, cz: number, r: number, from: number, to: number) => {
    const n = Math.max(4, Math.ceil(Math.abs(to - from) * r * 1.5)), e = (k: number, d: number) => { const t = from + ((to - from) * k) / n; return [cx + Math.cos(t) * (r + d), cz - Math.sin(t) * (r + d)]; };
    for (let i = 0; i < n; i++) quad(e(i, -LINE / 2), e(i, LINE / 2), e(i + 1, LINE / 2), e(i + 1, -LINE / 2));
  };
  for (const s of [-1, 1]) {
    across(s * (L - LINE / 2), W); along(-L, L, s * (W - LINE / 2));
    for (const b of [BOX, SMALL]) { across(s * (L - b.depth), b.half); for (const z of [-1, 1]) along(s * (L - b.depth), s * L, z * b.half); }
    arc(s * (L - SPOT), 0, 0.06, 0, 2 * Math.PI);
    const open = Math.acos((BOX.depth - SPOT) / CIRCLE), face = s > 0 ? Math.PI : 0;
    arc(s * (L - SPOT), 0, CIRCLE, face - open, face + open);
    for (const z of [-1, 1]) { const start = s > 0 ? (z > 0 ? Math.PI / 2 : Math.PI) : z > 0 ? 0 : -Math.PI / 2; arc(s * L, z * W, 1, start, start + Math.PI / 2); }
  }
  across(0, W); arc(0, 0, CIRCLE, 0, 2 * Math.PI); arc(0, 0, 0.1, 0, 2 * Math.PI);
  const g = new BufferGeometry().setAttribute('position', new BufferAttribute(new Float32Array(at), 3));
  g.computeVertexNormals();
  const mesh = new Mesh(g, new MeshStandardMaterial({ color: '#f2f5ee', roughness: 0.9, side: DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
  mesh.receiveShadow = true;
  return mesh;
}

export function goal(pitch: Pitch, side: 1 | -1): Group {
  const g = new Group(), white = new MeshStandardMaterial({ color: '#ffffff', roughness: 0.4 }), { half, height, post, depth } = GOAL;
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
  const face = (...q: [number, number, number][]) => {
    const [a, b, , d] = q as [[number, number, number], [number, number, number], [number, number, number], [number, number, number]], u = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) / 0.14, v = Math.hypot(d[0] - a[0], d[1] - a[1], d[2] - a[2]) / 0.14;
    const t = [[0, 0], [u, 0], [u, v], [0, v]];
    for (const i of [0, 1, 2, 0, 2, 3]) { at.push(...q[i]!); uv.push(...t[i]!); }
  };
  face([0.8, H, -Z], [0.8, H, Z], [depth, 0, Z], [depth, 0, -Z]); face([0, H, -Z], [0, H, Z], [0.8, H, Z], [0.8, H, -Z]);
  for (const z of [-Z, Z]) face([0, 0, z], [depth, 0, z], [0.8, H, z], [0, H, z]);
  const mesh = new BufferGeometry().setAttribute('position', new BufferAttribute(new Float32Array(at), 3)).setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2));
  g.add(new Mesh(mesh, new MeshBasicMaterial({ map: net, transparent: true, opacity: 0.55, side: DoubleSide, depthWrite: false })));
  g.position.x = side * (pitch.length / 2); g.rotation.y = side > 0 ? 0 : Math.PI;
  return g;
}

/** Torcida: gente desenhada em fileiras, com as cores dos dois clubes. */
function crowd(colours: readonly string[]): Texture {
  const roll = dice(23), other = ['#d8d4cc', '#2a2d33', '#8d95a3', '#6b5a4c', '#b9a68c'], skin = ['#e3b594', '#bd8560', '#84532f', '#5a3820'];
  const t = canvasOf(1024, 512, (c) => {
    c.fillStyle = '#20242b'; c.fillRect(0, 0, 1024, 512);
    for (let row = 0; row < 16; row++) for (let x = 0; x < 64; x++) {
      const px = x * 16 + 2 + roll() * 3, py = row * 32 + 8 + roll() * 5;
      c.fillStyle = '#343b47'; c.fillRect(x * 16 + 1, row * 32 + 22, 14, 10);
      if (roll() < 0.07) continue;
      c.fillStyle = roll() < 0.62 ? colours[Math.floor(roll() * colours.length)]! : other[Math.floor(roll() * other.length)]!;
      c.beginPath(); c.roundRect(px, py + 8, 12, 18, 4); c.fill();
      c.fillStyle = skin[Math.floor(roll() * skin.length)]!;
      c.beginPath(); c.arc(px + 6, py + 4, 4.2, 0, 7); c.fill();
    }
  });
  t.wrapS = t.wrapT = RepeatWrapping;
  return t;
}
/** Pontos de um retângulo de cantos redondos, afastado `d` do primeiro anel. */
function ring(L: number, W: number, r: number, d: number): [number, number, number][] {
  const out: [number, number, number][] = [], arcs = 10, long = 14, short = 9;
  const corners = [[L - r, W - r, 0], [-(L - r), W - r, 1], [-(L - r), -(W - r), 2], [L - r, -(W - r), 3]] as const;
  let walked = 0, last: [number, number] | null = null;
  const put = (x: number, z: number, bx: number, bz: number) => { if (last) walked += Math.hypot(bx - last[0], bz - last[1]); last = [bx, bz]; out.push([x, z, walked]); };
  corners.forEach(([cx, cz, q], i) => {
    for (let k = 0; k <= arcs; k++) { const t = (q + k / arcs) * (Math.PI / 2), c = Math.cos(t), s = Math.sin(t); put(cx + c * (r + d), cz + s * (r + d), cx + c * r, cz + s * r); }
    const [nx, nz] = corners[(i + 1) % 4]!, steps = i % 2 ? short : long, t = (q + 1) * (Math.PI / 2), c = Math.cos(t), s = Math.sin(t);
    for (let k = 1; k < steps; k++) { const x = cx + ((nx - cx) * k) / steps, z = cz + ((nz - cz) * k) / steps; put(x + c * (r + d), z + s * (r + d), x + c * r, z + s * r); }
  });
  const [x, z] = [L, W - r];
  put(x + d, z, x, z);
  return out;
}
/** Uma faixa em volta do campo entre dois perfis (afastamento, altura). */
function band(L: number, W: number, r: number, a: [number, number], b: [number, number], su: number, sv: number): BufferGeometry {
  const p = ring(L, W, r, a[0]), q = ring(L, W, r, b[0]), at: number[] = [], uv: number[] = [], tall = Math.hypot(b[0] - a[0], b[1] - a[1]) * sv;
  for (let i = 0; i + 1 < p.length; i++) {
    const [p0, p1, q0, q1] = [p[i]!, p[i + 1]!, q[i]!, q[i + 1]!];
    at.push(p0[0], a[1], p0[1], q0[0], b[1], q0[1], p1[0], a[1], p1[1], p1[0], a[1], p1[1], q0[0], b[1], q0[1], q1[0], b[1], q1[1]);
    uv.push(p0[2] * su, 0, p0[2] * su, tall, p1[2] * su, 0, p1[2] * su, 0, p0[2] * su, tall, p1[2] * su, tall);
  }
  const g = new BufferGeometry().setAttribute('position', new BufferAttribute(new Float32Array(at), 3)).setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2));
  g.computeVertexNormals();
  return g;
}

export function stadium(pitch: Pitch, colours: readonly string[], clubs: readonly [string, string]): Group {
  const g = new Group(), L = pitch.length / 2 + 9, W = pitch.width / 2 + 8, r = 12, people = crowd(colours);
  const seats = new MeshStandardMaterial({ map: people, roughness: 1, side: DoubleSide }), wall = new MeshStandardMaterial({ color: '#3a414d', roughness: 0.9, side: DoubleSide }), roof = new MeshStandardMaterial({ color: '#c9d0da', roughness: 0.7, side: DoubleSide });
  const add = (a: [number, number], b: [number, number], m: Material, su = 0.05, sv = 0.05) => { g.add(new Mesh(band(L, W, r, a, b, su, sv), m)); };
  // Arquibancada de baixo, corredor, arquibancada de cima, parede e cobertura.
  const per = 1 / 32, rows = 1 / 12.8;
  add([0, 0], [0, 1.1], wall); add([0, 1.1], [17, 9.6], seats, per, rows); add([17, 9.6], [17, 13], wall); add([17, 13], [36, 27], seats, per, rows);
  add([36, 27], [38, 36], wall); add([38, 36], [17, 33], roof); add([17, 33], [17, 34], wall); add([17, 34], [38, 37], roof);
  const track = new Mesh(new PlaneGeometry(2 * L + 90, 2 * W + 90), new MeshStandardMaterial({ color: '#4c5a4c', roughness: 1 }));
  track.rotation.x = -Math.PI / 2; track.position.y = -0.06; track.receiveShadow = true; g.add(track);
  // Placas em volta do campo: o nome do jogo e os dos clubes, sem marca de ninguém.
  const words = ['WORLD FOOTBALL EMPIRE', clubs[0].toUpperCase(), 'WORLD FOOTBALL EMPIRE', clubs[1].toUpperCase()];
  const board = canvasOf(2048, 64, (c) => {
    words.forEach((w, i) => { c.fillStyle = i % 2 ? (colours[i === 1 ? 0 : 1] ?? '#10131a') : '#07101d'; c.fillRect(i * 512, 0, 512, 64); c.fillStyle = i % 2 ? inkOn(colours[i === 1 ? 0 : 1] ?? '#10131a') : '#f5c518'; c.strokeStyle = 'rgba(0,0,0,.6)'; c.lineWidth = 5; c.font = `800 36px 'Archivo Variable', system-ui, sans-serif`; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(w, i * 512 + 256, 34, 480); });
  });
  board.wrapS = RepeatWrapping;
  const place = (length: number, x: number, z: number, turn: number) => {
    const t = board.clone(); t.repeat.set(length / 30, 1); t.needsUpdate = true;
    const m = new Mesh(new BoxGeometry(length, 0.95, 0.12), new MeshStandardMaterial({ map: t, roughness: 0.6, emissive: '#ffffff', emissiveMap: t, emissiveIntensity: 0.25 }));
    m.position.set(x, 0.475, z); m.rotation.y = turn; m.castShadow = true; g.add(m);
  };
  const bx = pitch.length / 2 + 5, bz = pitch.width / 2 + 5;
  place(pitch.length - 4, 0, -bz, 0); for (const s of [-1, 1]) { place(24, s * bx, 20, s * -Math.PI / 2); place(24, s * bx, -20, s * -Math.PI / 2); }
  // Bandeirinhas de escanteio.
  const pole = new MeshStandardMaterial({ color: '#f5c518' }), cloth = new MeshStandardMaterial({ color: '#e0483c', side: DoubleSide });
  for (const x of [-1, 1]) for (const z of [-1, 1]) {
    const p = new Mesh(new CylinderGeometry(0.02, 0.02, 1.5, 6), pole), f = new Mesh(new PlaneGeometry(0.4, 0.3), cloth);
    p.position.set((x * pitch.length) / 2, 0.75, (z * pitch.width) / 2); f.position.set((x * pitch.length) / 2 + 0.2, 1.33, (z * pitch.width) / 2); p.castShadow = true; g.add(p, f);
  }
  return g;
}

export function sky(): Mesh {
  return new Mesh(new SphereGeometry(400, 24, 12), new ShaderMaterial({
    side: BackSide, depthWrite: false, uniforms: { top: { value: new Color('#2f6fb8') }, low: { value: new Color('#cfe2f2') } },
    vertexShader: 'varying float h; void main() { h = normalize(position).y; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: 'uniform vec3 top, low; varying float h; void main() { gl_FragColor = vec4(mix(low, top, smoothstep(0.0, 0.6, h)), 1.0);\n#include <colorspace_fragment>\n}',
  }));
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
/** Marca no chão de quem está com a bola. */
export function marker(): Mesh {
  const m = new Mesh(new RingGeometry(0.55, 0.68, 32), new MeshBasicMaterial({ color: '#f5c518', transparent: true, opacity: 0.9, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }));
  m.rotation.x = -Math.PI / 2; m.position.y = 0.02;
  return m;
}

/** Faixa de um lado ao outro do campo, para a imagem do impedimento. */
export function offsideLine(pitch: Pitch, colour: string): Mesh {
  const m = new Mesh(new PlaneGeometry(0.14, pitch.width), new MeshBasicMaterial({ color: colour, transparent: true, opacity: 0.92, depthWrite: false, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -5, polygonOffsetUnits: -5 }));
  m.rotation.x = -Math.PI / 2; m.position.y = 0.025; m.visible = false;
  return m;
}

export function disposeAll(root: Object3D): void {
  root.traverse((o) => {
    if (!(o instanceof Mesh)) return;
    (o.geometry as BufferGeometry).dispose();
    for (const m of [o.material].flat() as (Material & { map?: Texture | null; emissiveMap?: Texture | null })[]) { m.map?.dispose(); m.emissiveMap?.dispose(); m.dispose(); }
    (o.userData['noise'] as Texture | undefined)?.dispose();
  });
}
