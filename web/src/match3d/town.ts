/** O que há em volta do estádio: fachada com pilares, esplanada, estacionamento, ruas, casas, prédios e árvores. Tudo inventado; nenhum prédio de verdade. */
import { BoxGeometry, BufferAttribute, BufferGeometry, CircleGeometry, Color, DoubleSide, Group, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial, MeshStandardMaterial, Object3D, PlaneGeometry, SphereGeometry, type Material, type Texture } from 'three';
import type { Layout } from './ground.ts';
import { SUN, underRoof } from './light.ts';
import { dice } from './paint.ts';
import type { Seat } from './crowd.ts';

/** Quadra da cidade, rua, e as faixas em volta do estádio: esplanada e estacionamento, em metros. */
const BLOCK = 74, ROAD = 11, WALK = 16, PARK = 34;
const f = (n: number) => n.toFixed(2);
/** Troca a cor de um material no desenho, com o que ele precisar do vértice. */
function painted<M extends Material>(m: M, key: string, vertex: string, head: string, colour: string, glow = ''): M {
  m.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\n${key === 'lacquer' ? 'attribute float kind;' : ''}\n${head}`).replace('#include <begin_vertex>', `#include <begin_vertex>\n${vertex}`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\n${head}
      float hash2(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5); }`).replace('#include <color_fragment>', `#include <color_fragment>\n${colour}`).replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>\n${glow}`);
  };
  m.customProgramCacheKey = () => key;
  return m;
}

/** Parede de fora: andares abertos entre pilares, como nas rampas e corredores de um estádio. */
export const facade = (o: Layout, photo: Texture): MeshStandardMaterial => underRoof(painted(new MeshStandardMaterial({ map: photo, color: '#a9adb1', roughness: o.style ? 0.45 : 0.9, metalness: o.style ? 0.35 : 0, side: DoubleSide }), `facade${o.style}`, 'vAlong = uv; vUp = position.y; vMapUv = vec2(uv.x, position.y) / 4.8;', 'varying vec2 vAlong; varying float vUp;', /* glsl */ `
  float soft = 1.0 - smoothstep(0.15, 0.7, fwidth(vUp / 4.2)), floor_ = fract(vUp / 4.2), hole = smoothstep(0.24, 0.27, floor_) * (1.0 - smoothstep(0.80, 0.83, floor_));
  float bay = abs(fract(vAlong.x / 7.0) - 0.5) * 2.0; hole *= 1.0 - smoothstep(0.86, 0.9, bay);
${[' diffuseColor.rgb *= 2.0;',
  // Chapas estreitas, cada uma um pouco diferente, com frestas; térreo aberto.
  " float strip = vAlong.x / 1.15, seam = smoothstep(0.02, 0.08, abs(fract(strip) - 0.5) * 2.0) * smoothstep(0.02, 0.07, abs(fract(vUp / 5.6) - 0.02)); diffuseColor.rgb = vec3(0.60, 0.63, 0.66) * mix(0.93, (0.82 + 0.22 * hash2(floor(vec2(strip + 0.5, vUp / 5.6)))) * mix(0.45, 1.0, seam), 1.0 - smoothstep(0.3, 1.2, fwidth(strip))); hole = vUp < 4.6 ? hole : 0.0;",
  ' diffuseColor.rgb *= 2.0; hole = smoothstep(0.20, 0.22, floor_);'][o.style]}
  diffuseColor.rgb = mix(diffuseColor.rgb * 0.62, mix(diffuseColor.rgb * (0.9 + 0.1 * hash2(floor(vAlong / 2.0))), vec3(0.055, 0.06, 0.07), hole), soft);`, 'totalEmissiveRadiance += vec3(1.0, 0.78, 0.48) * hole * soft * uNight * 0.16;'), o.opening, true);

/** Um carro comum, de uns sessenta triângulos: lataria na cor de cada um, vidro, rodas e faróis na cor do vértice. */
function car(): BufferGeometry {
  const at: number[] = [], paint: number[] = [], put = (c: readonly number[], ...p: number[][]) => { for (let i = 1; i + 1 < p.length; i++) for (const q of [p[0]!, p[i]!, p[i + 1]!]) { at.push(...q); paint.push(...c); } };
  const LATA = [1, 1, 1], GLASS = [0.05, 0.06, 0.075], TYRE = [0.03, 0.03, 0.032], W = 0.87;
  // Perfil de lado, da frente (z negativo) para trás: [z, altura, meia largura].
  const low = 0.24, side: [number, number, number][] = [[-2.12, 0.62, 0.72], [-1.95, 0.74, 0.8], [-0.98, 0.93, W], [1.35, 0.97, W], [2.0, 0.93, 0.8], [2.1, 0.6, 0.74]];
  for (let i = 0; i + 1 < side.length; i++) { const [a, h, w] = side[i]!, [b, k, v] = side[i + 1]!; put(LATA, [-w, h, a], [-v, k, b], [v, k, b], [w, h, a]); put(LATA, [w, h, a], [v, k, b], [v, low, b], [w, low, a]); put(LATA, [-w, low, a], [-v, low, b], [-v, k, b], [-w, h, a]); }
  const [f0, b0] = [side[0]!, side.at(-1)!]; put(LATA, [f0[2], low, f0[0]], [-f0[2], low, f0[0]], [-f0[2], f0[1], f0[0]], [f0[2], f0[1], f0[0]]); put(LATA, [-b0[2], low, b0[0]], [b0[2], low, b0[0]], [b0[2], b0[1], b0[0]], [-b0[2], b0[1], b0[0]]);
  // Vidros inclinados e teto.
  const [B, T] = [[-1.0, 1.62, 0.78, 0.93], [-0.32, 1.12, 0.62, 1.44]] as const, [p, q, r, s] = [[-B[2], B[3], B[0]], [B[2], B[3], B[0]], [B[2], 0.96, B[1]], [-B[2], 0.96, B[1]]], [t, u, v, w] = [[-T[2], T[3], T[0]], [T[2], T[3], T[0]], [T[2], T[3], T[1]], [-T[2], T[3], T[1]]];
  put(GLASS, p, t, u, q); put(GLASS, q, u, v, r); put(GLASS, r, v, w, s); put(GLASS, s, w, t, p); put(LATA, t, w, v, u);
  for (const z of [-1.3, 1.3]) for (const x of [-1, 1]) { const ring = Array.from({ length: 8 }, (_, i) => [x * 0.885, 0.32 + 0.32 * Math.sin((-x * i * Math.PI) / 4), z + 0.32 * Math.cos((-x * i * Math.PI) / 4)]); put(TYRE, ...ring); put([0.4, 0.4, 0.42], ...ring.map(([, h, k]) => [x * 0.89, 0.32 + (h! - 0.32) * 0.55, z + (k! - z) * 0.55])); }
  for (const x of [-0.52, 0.52]) { put([1.5, 1.5, 1.45], [x + 0.17, 0.52, -2.13], [x - 0.17, 0.52, -2.13], [x - 0.17, 0.64, -2.13], [x + 0.17, 0.64, -2.13]); put([0.5, 0.02, 0.02], [x - 0.17, 0.62, 2.12], [x + 0.17, 0.62, 2.12], [x + 0.17, 0.78, 2.08], [x - 0.17, 0.78, 2.08]); }
  const g = new BufferGeometry(); g.setAttribute('position', new BufferAttribute(new Float32Array(at), 3)); g.setAttribute('color', new BufferAttribute(new Float32Array(paint), 3)); g.computeVertexNormals();
  return g;
}

/** Os carros prontos de cars.bin: para cada modelo, o número de vértices e, por vértice, posição em milímetros, direção e tipo de peça. */
function readCars(b: ArrayBuffer): BufferGeometry[] {
  const v = new DataView(b), out: BufferGeometry[] = [];
  for (let o = 0; o < b.byteLength;) {
    const n = v.getUint32(o, true), at = new Float32Array(n * 3), to = new Float32Array(n * 3), kind = new Float32Array(n); o += 4;
    for (let i = 0; i < n; i++, o += 10) { for (let j = 0; j < 3; j++) { at[i * 3 + j] = v.getInt16(o + j * 2, true) / 1000; to[i * 3 + j] = v.getInt8(o + 6 + j) / 127; } kind[i] = v.getUint8(o + 9); }
    out.push(new BufferGeometry().setAttribute('position', new BufferAttribute(at, 3)).setAttribute('normal', new BufferAttribute(to, 3)).setAttribute('kind', new BufferAttribute(kind, 1)));
  }
  return out;
}
/** Lataria na cor de cada carro; vidro, faróis, metal, pneus e lanternas nas cores de sempre. */
const lacquer = (o: Layout): MeshStandardMaterial => underRoof(painted(new MeshStandardMaterial({ roughness: 0.24, metalness: 0.3, side: DoubleSide }), 'lacquer', 'vKind = kind;', 'varying float vKind;',
  'int part = int(vKind + 0.5); if (part == 1) diffuseColor.rgb = vec3(0.022, 0.027, 0.032); else if (part == 2) diffuseColor.rgb = vec3(0.85); else if (part == 3) diffuseColor.rgb = vec3(0.38); else if (part == 4) diffuseColor.rgb = vec3(0.022); else if (part == 5) diffuseColor.rgb = vec3(0.42, 0.012, 0.012); else if (part == 6) diffuseColor.rgb = vec3(0.6, 0.2, 0.02);'), o.opening, true);

/** Quatro árvores fotografadas de lado, sempre viradas para a câmera. */
const forest = (o: Layout, photo: Texture): MeshStandardMaterial => underRoof(painted(new MeshStandardMaterial({ map: photo, alphaTest: 0.45, roughness: 1, envMapIntensity: 0.8 }), 'forest',
  'vec2 to = normalize(cameraPosition.xz - instanceMatrix[3].xz); transformed = vec3(position.x * to.y, position.y, -position.x * to.x); vMapUv = vec2((uv.x + floor(fract(instanceMatrix[3].x * 0.713 + instanceMatrix[3].z * 0.391) * 4.0)) / 4.0, uv.y);', '', 'diffuseColor.rgb *= 1.75;'), o.opening, true);

/** Gente chegando pela esplanada, em grupos. Altura negativa: está no chão de fora, não em um degrau. */
export function walkers(o: Layout): Seat[] {
  const roll = dice(77), wide = Math.max(...o.parts.map((q) => q.end), 4), out: Seat[] = [], groups = Math.min(260, Math.round(o.places / 90));
  for (let i = 0; i < groups; i++) { const u = roll() * (o.bowl.length - 1), d = wide + 2.2 + roll() * (WALK - 4.4), n = 1 + Math.floor(roll() * 4), away = roll() < 0.14; for (let k = 0; k < n; k++) { const [x, z] = o.bowl.at(u, d); out.push({ x: x + (roll() - 0.5) * 2.4, y: -0.06, z: z + (roll() - 0.5) * 2.4, away }); } }
  return out;
}

export function town(o: Layout, photo: Texture, wall: Texture, road: Texture, windows: Texture, models: ArrayBuffer | null = null): Group {
  const g = new Group(), roll = dice(41), { inner } = o.opening, wide = Math.max(...o.parts.map((q) => q.end), 4), X = inner.x + wide, Z = inner.z + wide, R = inner.r + wide, m = new Object3D(), paint = new Color();
  const out = (x: number, z: number) => { const [a, b] = [Math.abs(x) - (X - R), Math.abs(z) - (Z - R)]; return Math.hypot(Math.max(a, 0), Math.max(b, 0)) + Math.min(Math.max(a, b), 0) - R; };
  const mesh = (shape: BufferGeometry, mat: MeshStandardMaterial, list: { at: [number, number, number]; size: [number, number, number]; turn: number; colour: Color }[], shade = false) => {
    if (!list.length) return;
    const x = new InstancedMesh(shape, mat, list.length); x.frustumCulled = false; x.receiveShadow = shade;
    list.forEach((e, i) => { m.position.set(...e.at); m.rotation.set(0, e.turn, 0); m.scale.set(...e.size); m.updateMatrix(); x.setMatrixAt(i, m.matrix); x.setColorAt(i, e.colour); });
    g.add(x);
  };
  // Chão: placas da esplanada, vagas, asfalto com faixa, calçada e lote.
  const floor = new Mesh(new PlaneGeometry(1600, 1600), underRoof(painted(new MeshStandardMaterial({ map: road, color: '#ffffff', roughness: 0.95, polygonOffset: true, polygonOffsetFactor: 2, polygonOffsetUnits: 60 }), 'town', 'vSpot = vec2(position.x, -position.y); vMapUv = position.xy / 6.0;', 'varying vec2 vSpot;', /* glsl */ `
    vec2 q = abs(vSpot) - vec2(${f(X - R)}, ${f(Z - R)}); float away = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - ${f(R)}, thin = fwidth(vSpot.x) + fwidth(vSpot.y);
    vec2 cell = mod(vSpot + ${f(BLOCK / 2)}, ${f(BLOCK)}) - ${f(BLOCK / 2)}, edge = ${f(BLOCK / 2)} - abs(cell); float street = min(edge.x, edge.y), along = edge.x < edge.y ? vSpot.y : vSpot.x;
    float grit = 0.92 + 0.16 * hash2(floor(vSpot * 1.5)) * (1.0 - smoothstep(0.3, 1.2, thin));
    // Manchas de óleo e remendo por cima da foto do asfalto, em duas escalas para não repetir.
    float worn = hash2(floor(vSpot / 9.0)) * 0.5 + 0.5 * texture2D(map, vSpot / 71.0).r; grit *= mix(1.0, diffuseColor.r * 2.0, 0.9) * mix(0.8, 1.2, texture2D(map, vSpot / 47.0).r) * (0.9 + 0.2 * worn);
    vec3 tar = vec3(0.060, 0.063, 0.068), slab = vec3(0.235, 0.228, 0.215), lot = mix(vec3(0.120, 0.150, 0.070), vec3(0.200, 0.180, 0.150), hash2(floor((vSpot + ${f(BLOCK / 2)}) / ${f(BLOCK)})));
    float dash = step(street, 0.09 + thin * 0.4) * 0.0 + (1.0 - smoothstep(0.08, 0.14 + thin, street)) * step(0.5, fract(along / 6.0)) * step(${f(ROAD / 2)} + 2.0, max(edge.x, edge.y));
    vec3 city = street < ${f(ROAD / 2)} ? mix(tar, vec3(0.55), dash * 0.8) : street < ${f(ROAD / 2 + 2.6)} ? slab * 0.9 : lot;
    // Vagas pintadas, em fileiras de 16 metros.
    float row = mod(vSpot.y + 400.0, 16.0), slot = abs(fract(vSpot.x / 2.6) - 0.5) * 2.6; vec3 park = mix(tar * 1.25, vec3(0.42), (1.0 - smoothstep(0.05, 0.07 + thin * 0.5, slot)) * step(3.4, abs(row - 8.0)) * step(abs(row - 8.0), 7.7) * 0.75 * (1.0 - smoothstep(0.12, 0.6, thin)));
    float tile = max(1.0 - smoothstep(0.0, 0.05 + thin, abs(fract(vSpot.x / 4.0) - 0.5) * 4.0), 1.0 - smoothstep(0.0, 0.05 + thin, abs(fract(vSpot.y / 4.0) - 0.5) * 4.0)) * (1.0 - smoothstep(0.2, 0.9, thin));
    diffuseColor.rgb = (away < ${f(WALK)} ? slab * (1.0 - 0.25 * tile) : away < ${f(WALK + 1.2)} ? vec3(0.09, 0.13, 0.05) : away < ${f(WALK + PARK)} ? park : city) * grit;`), o.opening, true));
  floor.rotation.x = -Math.PI / 2; floor.position.y = -0.06; floor.receiveShadow = true; g.add(floor);

  type Item = Parameters<typeof mesh>[2][number];
  const blocks: Item[] = [], crowns: Item[] = [], trees: Item[] = [], cars: Item[] = [], autos: Item[] = [], pillars: Item[] = [];
  const tree = (x: number, z: number, s: number) => { crowns.push({ at: [x, s * 1.45, z], size: [s, s * 0.95, s], turn: roll() * 6, colour: new Color().setHSL(0.22 + roll() * 0.08, 0.3 + roll() * 0.18, 0.10 + roll() * 0.09) }); trees.push({ at: [x, 0, z], size: [s * 3.3, s * 3.3, s * 3.3], turn: 0, colour: new Color().setHSL(0.17 + roll() * 0.1, 0.25, 0.68 + roll() * 0.3) }); };
  // Quadras: casas baixas com telhado, e prédios em algumas.
  const far = 5;
  for (let i = -far; i <= far; i++) for (let j = -far; j <= far; j++) {
    const cx = i * BLOCK, cz = j * BLOCK, tall = roll() > 0.62, half = BLOCK / 2 - ROAD / 2 - 3.5, n = tall ? 2 : 4, step = (half * 2) / n;
    for (let a = 0; a < n; a++) for (let b = 0; b < n; b++) {
      const x = cx - half + (a + 0.5) * step, z = cz - half + (b + 0.5) * step, lot = roll(), w = step * (0.62 + roll() * 0.28), d = step * (0.62 + roll() * 0.28);
      if (out(x, z) < WALK + PARK + step * 0.75) continue;
      if (lot < 0.12) { tree(x, z, 2.6 + roll() * 2); continue; }
      const h = tall ? 14 + roll() ** 1.6 * 46 : 3.4 + Math.floor(roll() * 2.6) * 3; // de um a três andares, ou prédio
      blocks.push({ at: [x, h / 2, z], size: [w, h, d], turn: 0, colour: paint.setHSL(0.04 + roll() * 0.09, 0.12 + roll() * 0.4, 0.5 + roll() * 0.34).clone() });
      // Em cima dos prédios: caixa d'água e casa de máquinas.
      if (tall) pillars.push({ at: [x + w * 0.12, h + 1.4, z - d * 0.1], size: [w * 0.3, 2.8, d * 0.26], turn: 0, colour: new Color('#c9c6be') }, { at: [x, h + 0.35, z + d / 2 - 0.1], size: [w, 0.7, 0.2], turn: 0, colour: new Color('#cfccc4') }, { at: [x, h + 0.35, z - d / 2 + 0.1], size: [w, 0.7, 0.2], turn: 0, colour: new Color('#cfccc4') }, { at: [x + w / 2 - 0.1, h + 0.35, z], size: [0.2, 0.7, d], turn: 0, colour: new Color('#cfccc4') }, { at: [x - w / 2 + 0.1, h + 0.35, z], size: [0.2, 0.7, d], turn: 0, colour: new Color('#cfccc4') });
    }
    for (const s of [-1, 1]) for (let k = -2; k <= 2; k++) if (roll() > 0.35) { const [x, z] = [cx + k * 13, cz + s * (BLOCK / 2 - ROAD / 2 - 1.5)]; if (out(x, z) > WALK + PARK + 2) tree(x, z, 1.7 + roll() * 1.3); }
  }
  // Árvores entre a esplanada e o estacionamento, e carros nas vagas.
  for (let u = 0; u < o.bowl.length; u += 9) { const [x, z] = o.bowl.at(u, wide + WALK + 0.6); tree(x, z, 1.7 + roll() * 0.9); }
  const paints = ['#e8e8e6', '#b9bdc2', '#17191c', '#3b3f45', '#8f1d1d', '#1d3a6b', '#d9d6cc', '#5c6067'], size = Math.max(X, Z) + WALK + PARK;
  for (let z = -Math.ceil(size / 16) * 16; z <= size; z += 16) for (const s of [-5.6, 5.6]) for (let x = -Math.ceil(size / 2.6) * 2.6; x <= size; x += 2.6) {
    const at = out(x, z + s); if (at < WALK + 4.5 || at > WALK + PARK - 3 || roll() > 0.62) continue;
    const colour = new Color(paints[Math.floor(roll() * paints.length)]!), dx = (roll() - 0.5) * 0.3; cars.push({ at: [x + dx, 0.62, z + s], size: [1.7, 0.9, 4.1], turn: 0, colour }); const k = 0.96 + roll() * 0.1; autos.push({ at: [x + dx, 0, z + s], size: [k, k * (0.96 + roll() * 0.18), k], turn: (roll() > 0.5 ? Math.PI : 0) + (roll() - 0.5) * 0.05, colour });
  }
  // Postes no estacionamento e nas ruas de perto.
  const post = (x: number, z: number) => { pillars.push({ at: [x, 4.5, z], size: [0.16, 9, 0.16], turn: 0, colour: new Color('#7d848c') }, { at: [x, 9, z], size: [2.6, 0.12, 0.34], turn: 0, colour: new Color('#e9ecef') }); };
  for (let z = -Math.ceil(size / 32) * 32; z <= size; z += 32) for (let x = -Math.ceil(size / 26) * 26; x <= size; x += 26) { const at = out(x, z); if (at > WALK + 3 && at < WALK + PARK + 30) post(x, z); }
  // Pilares da fachada.
  o.parts.forEach((q, k) => {
    if (!q.tiers || o.style) return;
    const { from, long } = o.bowl.parts[k]!, n = Math.max(1, Math.round((long * o.bowl.stretch(from + 0.01, q.end)) / 7)), tall = q.roof ? q.roof.y + 3 : q.top + 1.3;
    for (let i = 0; i <= n; i++) { const [x, z, nx, nz] = o.bowl.at(from + Math.min(long - 1e-3, (i * long) / n), q.end + 0.9); pillars.push({ at: [x, tall / 2, z], size: [1.1, tall, 0.55], turn: Math.atan2(-nz, nx), colour: new Color('#bfc3c6') }); }
  });
  // Muro em volta do campo pequeno, com o portão do lado da tribuna.
  if (o.places < 22000) for (const [u, v] of o.bowl.ring(wide + WALK - 1.5, 3)) { if (Math.abs(u[0]) < 5 && u[1] < 0) continue; const long = Math.hypot(v[0] - u[0], v[1] - u[1]); pillars.push({ at: [(u[0] + v[0]) / 2, 1.3, (u[1] + v[1]) / 2], size: [long + 0.05, 2.6, 0.22], turn: -Math.atan2(v[1] - u[1], v[0] - u[0]), colour: new Color('#d8d5cc') }); }
  // Sombra do sol no chão: cada volume achatado na direção da luz. A sombra calculada em tempo real só cobre o campo.
  const flat = new Matrix4().set(1, -SUN.x / SUN.y, 0, 0, 0, 0, 0, -0.045, 0, -SUN.z / SUN.y, 1, 0, 0, 0, 0, 1), dark = new MeshBasicMaterial({ color: '#2b2f35', side: DoubleSide }), shade = new Group(); shade.name = 'shade';
  const cast = (shape: BoxGeometry | CircleGeometry | SphereGeometry, list: Item[]) => { if (!list.length) return; const x = new InstancedMesh(shape, dark, list.length); list.forEach((e, i) => { m.position.set(...e.at); m.rotation.set(0, e.turn, 0); m.scale.set(...e.size); m.updateMatrix(); x.setMatrixAt(i, m.matrix.premultiply(flat)); }); x.frustumCulled = false; shade.add(x); };
  o.parts.forEach((q, k) => { if (!q.tiers) return; const x = new Mesh(o.bowl.sweep([[q.end + 0.4, 0], [q.end + 0.4, q.roof ? q.roof.y + 3 : q.top + 1.3]], (i) => i === k), dark); x.matrixAutoUpdate = false; x.matrix.copy(flat); x.frustumCulled = false; shade.add(x); });
  const plain = (roughness: number, metalness = 0) => underRoof(new MeshStandardMaterial({ roughness, metalness }), o.opening, true), box = new BoxGeometry(1, 1, 1), ball = new SphereGeometry(1, 8, 6);
  // Copa irregular: esfera com os pontos fora do lugar.
  const p = ball.getAttribute('position') as BufferAttribute; for (let i = 0; i < p.count; i++) { const k = 0.82 + 0.3 * Math.abs(Math.sin(p.getX(i) * 5.1 + p.getY(i) * 7.3 + p.getZ(i) * 4.7)); p.setXYZ(i, p.getX(i) * k, p.getY(i) * k, p.getZ(i) * k); } ball.computeVertexNormals();
  mesh(box, underRoof(painted(new MeshStandardMaterial({ map: windows, roughness: 0.9 }), 'house', `vec3 big = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz)); vBox = (position + vec3(0.0, 0.5, 0.0)) * big; vFace = normal; vTall = big.y; vWho = instanceMatrix[3].x * 0.37 + instanceMatrix[3].z;`, 'varying vec3 vBox; varying vec3 vFace; flat varying float vTall; flat varying float vWho;', /* glsl */ `
    vec2 wall = vec2(abs(vFace.x) > 0.5 ? vBox.z : vBox.x, vBox.y) / vec2(3.1, 3.0), pane = fract(wall); float lift = 1.0 - smoothstep(0.35, 1.1, fwidth(wall.x) + fwidth(wall.y));
    // Quatro paredes fotografadas, uma por prédio; a metade de baixo da folha diz onde há vidro.
    float kind = vTall > 12.0 ? floor(hash2(vec2(vWho, 5.0)) * 4.0) : 3.0 * step(0.5, hash2(vec2(vWho, 5.0))); vec2 leaf = vec2((clamp(pane.x, 0.008, 0.992) + kind) / 4.0, 0.5 + 0.5 * clamp(pane.y, 0.008, 0.992)), dx = dFdx(wall) * vec2(0.25, 0.5), dy = dFdy(wall) * vec2(0.25, 0.5);
    float glass = textureGrad(map, leaf - vec2(0.0, 0.5), dx, dy).r * step(abs(vFace.y), 0.5); vec3 brick = textureGrad(map, leaf, dx, dy).rgb;
    diffuseColor.rgb = vColor.rgb;
    if (vFace.y > 0.5) diffuseColor.rgb = vTall < 12.0 ? vec3(0.30, 0.115, 0.06) * (0.75 + 0.5 * hash2(vec2(vWho, 2.0))) * (0.85 + 0.15 * step(0.5, fract(vBox.x * 1.6))) : vec3(0.19);
    else diffuseColor.rgb = mix(diffuseColor.rgb * mix(0.72, 1.0, smoothstep(0.0, 3.0, vBox.y)) * 0.8, mix(diffuseColor.rgb * mix(0.72, 1.0, smoothstep(0.0, 3.0, vBox.y)) * brick * 1.5, vec3(0.03, 0.042, 0.058) * (0.6 + 0.8 * hash2(floor(wall) + floor(vWho))), glass), lift);`, `totalEmissiveRadiance += vec3(1.0, 0.72, 0.38) * mix(0.10, glass * step(0.62, hash2(floor(wall) + floor(vWho))), lift) * step(abs(vFace.y), 0.5) * uNight * 0.7;`), o.opening, true), blocks);
  const card = new PlaneGeometry(1, 1); card.translate(0, 0.5, 0); { const up = card.getAttribute('normal'); for (let i = 0; i < 4; i++) up.setXYZ(i, SUN.x * 0.6, 0.8, SUN.z * 0.6); }
  mesh(card, forest(o, photo), trees); { const lata = plain(0.28, 0.25); lata.vertexColors = true; lata.side = DoubleSide; mesh(car(), lata, autos); const plainCars = g.children.at(-1)!; plainCars.name = 'cars-plain'; if (models && autos.length) { const fine = new Group(), coat = lacquer(o), list = g.children.length; fine.name = 'cars-fine'; readCars(models).forEach((shape, k, all) => mesh(shape, coat, autos.filter((_, i) => i % all.length === k).map((e) => ({ ...e, size: [e.size[0], e.size[0], e.size[0]] })))); fine.add(...g.children.slice(list)); g.add(fine); } } { const cast_ = plain(0.9); cast_.map = wall; mesh(box, cast_, pillars); }
  cast(box, blocks); cast(ball, crowns); cast(box, cars); cast(box, pillars); g.add(shade);
  // Tudo que é baixo fica junto: de dentro do estádio nada disso aparece.
  const low = new Group(); low.name = 'low'; low.add(floor, shade, ...g.children.filter((c) => c.name.startsWith('cars'))); g.add(low);
  return g;
}
