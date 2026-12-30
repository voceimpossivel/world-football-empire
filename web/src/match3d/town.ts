/** O que há em volta do estádio: fachada com pilares, esplanada, estacionamento, ruas, casas, prédios e árvores. Tudo inventado; nenhum prédio de verdade. */
import { BoxGeometry, BufferAttribute, CircleGeometry, Color, DoubleSide, Group, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial, MeshStandardMaterial, Object3D, PlaneGeometry, SphereGeometry, type Material } from 'three';
import type { Layout } from './ground.ts';
import { SUN, underRoof } from './light.ts';
import { dice } from './paint.ts';

/** Quadra da cidade, rua, e as faixas em volta do estádio: esplanada e estacionamento, em metros. */
const BLOCK = 74, ROAD = 11, WALK = 16, PARK = 34;
const f = (n: number) => n.toFixed(2);
/** Troca a cor de um material no desenho, com o que ele precisar do vértice. */
function painted<M extends Material>(m: M, key: string, vertex: string, head: string, colour: string, glow = ''): M {
  m.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\n${head}`).replace('#include <begin_vertex>', `#include <begin_vertex>\n${vertex}`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\n${head}
      float hash2(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5); }`).replace('#include <color_fragment>', `#include <color_fragment>\n${colour}`).replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>\n${glow}`);
  };
  m.customProgramCacheKey = () => key;
  return m;
}

/** Parede de fora: andares abertos entre pilares, como nas rampas e corredores de um estádio. */
export const facade = (o: Layout): MeshStandardMaterial => underRoof(painted(new MeshStandardMaterial({ color: '#a9adb1', roughness: 0.9, side: DoubleSide }), 'facade', 'vAlong = uv; vUp = position.y;', 'varying vec2 vAlong; varying float vUp;', /* glsl */ `
  float soft = 1.0 - smoothstep(0.15, 0.7, fwidth(vUp / 4.2)), floor_ = fract(vUp / 4.2), hole = smoothstep(0.24, 0.27, floor_) * (1.0 - smoothstep(0.80, 0.83, floor_));
  float bay = abs(fract(vAlong.x / 7.0) - 0.5) * 2.0; hole *= 1.0 - smoothstep(0.86, 0.9, bay);
  diffuseColor.rgb = mix(diffuseColor.rgb * 0.62, mix(diffuseColor.rgb * (0.9 + 0.1 * hash2(floor(vAlong / 2.0))), vec3(0.055, 0.06, 0.07), hole), soft);`, 'totalEmissiveRadiance += vec3(1.0, 0.78, 0.48) * hole * soft * uNight * 0.16;'), o.opening, true);

export function town(o: Layout): Group {
  const g = new Group(), roll = dice(41), { inner } = o.opening, wide = Math.max(...o.parts.map((q) => q.end), 4), X = inner.x + wide, Z = inner.z + wide, R = inner.r + wide, m = new Object3D(), paint = new Color();
  const out = (x: number, z: number) => { const [a, b] = [Math.abs(x) - (X - R), Math.abs(z) - (Z - R)]; return Math.hypot(Math.max(a, 0), Math.max(b, 0)) + Math.min(Math.max(a, b), 0) - R; };
  const mesh = (shape: BoxGeometry | SphereGeometry, mat: MeshStandardMaterial, list: { at: [number, number, number]; size: [number, number, number]; turn: number; colour: Color }[], shade = false) => {
    if (!list.length) return;
    const x = new InstancedMesh(shape, mat, list.length); x.frustumCulled = false; x.receiveShadow = shade;
    list.forEach((e, i) => { m.position.set(...e.at); m.rotation.set(0, e.turn, 0); m.scale.set(...e.size); m.updateMatrix(); x.setMatrixAt(i, m.matrix); x.setColorAt(i, e.colour); });
    g.add(x);
  };
  // Chão: placas da esplanada, vagas, asfalto com faixa, calçada e lote.
  const floor = new Mesh(new PlaneGeometry(1600, 1600), underRoof(painted(new MeshStandardMaterial({ color: '#ffffff', roughness: 0.95, polygonOffset: true, polygonOffsetFactor: 2, polygonOffsetUnits: 60 }), 'town', 'vSpot = vec2(position.x, -position.y);', 'varying vec2 vSpot;', /* glsl */ `
    vec2 q = abs(vSpot) - vec2(${f(X - R)}, ${f(Z - R)}); float away = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - ${f(R)}, thin = fwidth(vSpot.x) + fwidth(vSpot.y);
    vec2 cell = mod(vSpot + ${f(BLOCK / 2)}, ${f(BLOCK)}) - ${f(BLOCK / 2)}, edge = ${f(BLOCK / 2)} - abs(cell); float street = min(edge.x, edge.y), along = edge.x < edge.y ? vSpot.y : vSpot.x;
    float grit = 0.92 + 0.16 * hash2(floor(vSpot * 1.5)) * (1.0 - smoothstep(0.3, 1.2, thin));
    vec3 tar = vec3(0.060, 0.063, 0.068), slab = vec3(0.235, 0.228, 0.215), lot = mix(vec3(0.120, 0.150, 0.070), vec3(0.200, 0.180, 0.150), hash2(floor((vSpot + ${f(BLOCK / 2)}) / ${f(BLOCK)})));
    float dash = step(street, 0.09 + thin * 0.4) * 0.0 + (1.0 - smoothstep(0.08, 0.14 + thin, street)) * step(0.5, fract(along / 6.0)) * step(${f(ROAD / 2)} + 2.0, max(edge.x, edge.y));
    vec3 city = street < ${f(ROAD / 2)} ? mix(tar, vec3(0.55), dash * 0.8) : street < ${f(ROAD / 2 + 2.6)} ? slab * 0.9 : lot;
    // Vagas pintadas, em fileiras de 16 metros.
    float row = mod(vSpot.y + 400.0, 16.0), slot = abs(fract(vSpot.x / 2.6) - 0.5) * 2.6; vec3 park = mix(tar * 1.25, vec3(0.42), (1.0 - smoothstep(0.05, 0.07 + thin * 0.5, slot)) * step(3.4, abs(row - 8.0)) * step(abs(row - 8.0), 7.7) * 0.75 * (1.0 - smoothstep(0.12, 0.6, thin)));
    float tile = max(1.0 - smoothstep(0.0, 0.05 + thin, abs(fract(vSpot.x / 4.0) - 0.5) * 4.0), 1.0 - smoothstep(0.0, 0.05 + thin, abs(fract(vSpot.y / 4.0) - 0.5) * 4.0)) * (1.0 - smoothstep(0.2, 0.9, thin));
    diffuseColor.rgb = (away < ${f(WALK)} ? slab * (1.0 - 0.25 * tile) : away < ${f(WALK + 1.2)} ? vec3(0.09, 0.13, 0.05) : away < ${f(WALK + PARK)} ? park : city) * grit;`), o.opening, true));
  floor.rotation.x = -Math.PI / 2; floor.position.y = -0.06; floor.receiveShadow = true; g.add(floor);

  type Item = Parameters<typeof mesh>[2][number];
  const blocks: Item[] = [], crowns: Item[] = [], trunks: Item[] = [], cars: Item[] = [], cabins: Item[] = [], pillars: Item[] = [];
  const tree = (x: number, z: number, s: number) => { crowns.push({ at: [x, s * 1.45, z], size: [s, s * 0.95, s], turn: roll() * 6, colour: new Color().setHSL(0.22 + roll() * 0.08, 0.3 + roll() * 0.18, 0.10 + roll() * 0.09) }); trunks.push({ at: [x, s * 0.45, z], size: [0.3, s, 0.3], turn: 0, colour: new Color('#5a4632') }); };
  // Quadras: casas baixas com telhado, e prédios em algumas.
  const far = 5;
  for (let i = -far; i <= far; i++) for (let j = -far; j <= far; j++) {
    const cx = i * BLOCK, cz = j * BLOCK, tall = roll() > 0.62, half = BLOCK / 2 - ROAD / 2 - 3.5, n = tall ? 2 : 4, step = (half * 2) / n;
    for (let a = 0; a < n; a++) for (let b = 0; b < n; b++) {
      const x = cx - half + (a + 0.5) * step, z = cz - half + (b + 0.5) * step, lot = roll(), w = step * (0.62 + roll() * 0.28), d = step * (0.62 + roll() * 0.28);
      if (out(x, z) < WALK + PARK + step * 0.75) continue;
      if (lot < 0.12) { tree(x, z, 2.6 + roll() * 2); continue; }
      const h = tall ? 14 + roll() ** 1.6 * 46 : 3.4 + Math.floor(roll() * 2.6) * 3; // de um a três andares, ou prédio
      blocks.push({ at: [x, h / 2, z], size: [w, h, d], turn: 0, colour: paint.setHSL(0.06 + roll() * 0.07, 0.05 + roll() * 0.22, 0.52 + roll() * 0.32).clone() });
    }
    for (const s of [-1, 1]) for (let k = -2; k <= 2; k++) if (roll() > 0.35) { const [x, z] = [cx + k * 13, cz + s * (BLOCK / 2 - ROAD / 2 - 1.5)]; if (out(x, z) > WALK + PARK + 2) tree(x, z, 1.7 + roll() * 1.3); }
  }
  // Árvores entre a esplanada e o estacionamento, e carros nas vagas.
  for (let u = 0; u < o.bowl.length; u += 9) { const [x, z] = o.bowl.at(u, wide + WALK + 0.6); tree(x, z, 1.7 + roll() * 0.9); }
  const paints = ['#e8e8e6', '#b9bdc2', '#17191c', '#3b3f45', '#8f1d1d', '#1d3a6b', '#d9d6cc', '#5c6067'], size = Math.max(X, Z) + WALK + PARK;
  for (let z = -Math.ceil(size / 16) * 16; z <= size; z += 16) for (const s of [-5.6, 5.6]) for (let x = -Math.ceil(size / 2.6) * 2.6; x <= size; x += 2.6) {
    const at = out(x, z + s); if (at < WALK + 4.5 || at > WALK + PARK - 3 || roll() > 0.62) continue;
    const colour = new Color(paints[Math.floor(roll() * paints.length)]!), dx = (roll() - 0.5) * 0.3; cars.push({ at: [x + dx, 0.62, z + s], size: [1.78, 0.72, 4.2], turn: 0, colour }); cabins.push({ at: [x + dx, 1.18, z + s + 0.2], size: [1.5, 0.52, 2.2], turn: 0, colour: new Color('#1b2026') });
  }
  // Pilares da fachada.
  o.parts.forEach((q, k) => {
    if (!q.tiers) return;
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
  mesh(box, underRoof(painted(new MeshStandardMaterial({ roughness: 0.9 }), 'house', `vec3 big = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz)); vBox = (position + vec3(0.0, 0.5, 0.0)) * big; vFace = normal; vTall = big.y; vWho = instanceMatrix[3].x * 0.37 + instanceMatrix[3].z;`, 'varying vec3 vBox; varying vec3 vFace; varying float vTall; varying float vWho;', /* glsl */ `
    vec2 wall = vec2(abs(vFace.x) > 0.5 ? vBox.z : vBox.x, vBox.y) / vec2(3.1, 3.0), pane = fract(wall); float lift = 1.0 - smoothstep(0.35, 1.1, fwidth(wall.x) + fwidth(wall.y));
    float glass = smoothstep(0.24, 0.28, pane.x) * (1.0 - smoothstep(0.72, 0.76, pane.x)) * smoothstep(0.3, 0.34, pane.y) * (1.0 - smoothstep(0.76, 0.8, pane.y)) * step(abs(vFace.y), 0.5);
    if (vFace.y > 0.5) diffuseColor.rgb = vTall < 12.0 ? vec3(0.30, 0.115, 0.06) * (0.75 + 0.5 * hash2(vec2(vWho, 2.0))) * (0.85 + 0.15 * step(0.5, fract(vBox.x * 1.6))) : vec3(0.19);
    else diffuseColor.rgb = mix(diffuseColor.rgb * mix(0.72, 1.0, smoothstep(0.0, 3.0, vBox.y)), vec3(0.05, 0.065, 0.085), mix(0.22, glass, lift));`, `totalEmissiveRadiance += vec3(1.0, 0.72, 0.38) * mix(0.10, glass * step(0.62, hash2(floor(wall) + floor(vWho))), lift) * step(abs(vFace.y), 0.5) * uNight * 0.7;`), o.opening, true), blocks);
  mesh(ball, plain(1), crowns); mesh(box, plain(1), trunks); mesh(box, plain(0.35, 0.3), cars, true); mesh(box, plain(0.15, 0.4), cabins); mesh(box, plain(0.9), pillars);
  cast(box, blocks); cast(ball, crowns); cast(box, cars); cast(box, pillars); g.add(shade);
  return g;
}
