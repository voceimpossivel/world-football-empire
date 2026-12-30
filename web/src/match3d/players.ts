/** Os 22 jogadores em campo: uma malha só, com a cor de cada parte decidida no desenho. */
import { Bone, BufferAttribute, BufferGeometry, CanvasTexture, Color, Matrix4, MeshStandardMaterial, Object3D, Skeleton, SkinnedMesh, Sphere, SRGBColorSpace, Texture, Vector3, Vector4, type IUniform } from 'three';
import type { PlayerAsset } from './asset.ts';
import type { Kit } from './kit.ts';
import { underRoof, type Opening } from './light.ts';
import type { Motion } from './motion.ts';

/** Aparência genérica: o jogo não tem dado de pele nem de cabelo de ninguém. Sai do código do atleta, sempre a mesma. */
export interface Look { skin: string; hair: string; style: 0 | 1 | 2; boots: string; height: number }
const SKINS = ['#e3b594', '#d29d78', '#bd8560', '#a06a45', '#84532f', '#653d22', '#4b2c1a'], HAIRS = ['#15110f', '#15110f', '#1f1712', '#2d2018', '#4a3320', '#7a5a34'], BOOTS = ['#f4f4f0', '#1a1c20', '#ff5a1f', '#e8ff3a', '#1fb6ff', '#ff2f6d'];
export function lookOf(playerId: string): Look {
  let h = 0x811c9dc5;
  for (const c of playerId) h = Math.imul(h ^ c.codePointAt(0)!, 0x01000193);
  h ^= h >>> 15; h = Math.imul(h, 0x2c1b3c6d) >>> 0;
  const take = (n: number): number => { const v = h % n; h = Math.imul(h ^ (h >>> 13), 0x5bd1e995) >>> 0; return v; };
  const skin = take(SKINS.length);
  return { skin: SKINS[skin]!, hair: HAIRS[take(skin < 3 ? HAIRS.length : 3)]!, style: take(3) as 0 | 1 | 2, boots: BOOTS[take(BOOTS.length)]!, height: 0.965 + take(80) / 1000 };
}

const VERTEX = /* glsl */ `
attribute float region;
varying vec3 vRest; varying vec3 vRestN; varying float vRegion; varying vec2 vAtlas;`;
const FRAGMENT = /* glsl */ `
uniform sampler2D uAtlas, uNames, uCloth; uniform vec4 uName; uniform vec3 uSkin, uGlove, uHair, uShirt, uTrim, uInk, uEdge, uShorts, uSocks, uBoots; uniform int uPattern; uniform float uSock, uShaved, uKeeper;
varying vec3 vRest; varying vec3 vRestN; varying float vRegion; varying vec2 vAtlas;
float edge(float d) { float w = max(fwidth(d), 1e-5); return smoothstep(-w, w, d); }
vec3 shirt(vec3 p) {
  float t = 0.0, torso = 1.0 - edge(abs(p.x) - 0.215);
  if (uPattern == 1) t = edge(abs(fract(p.x / 0.098) - 0.5) - 0.27) * torso;
  else if (uPattern == 2) t = edge(abs(fract(p.y / 0.13) - 0.5) - 0.26);
  else if (uPattern == 3) t = edge(-p.x);
  else if (uPattern == 4) t = (1.0 - edge(abs((p.y - 1.2) + p.x * 1.15 * sign(p.z)) - 0.062)) * torso;
  else if (uPattern == 5) t = (1.0 - edge(abs(p.y - 1.22) - 0.062)) * torso;
  else if (uPattern == 6) t = max((1.0 - edge(abs(p.x) - 0.035)), (1.0 - edge(abs(p.y - 1.27) - 0.035)) * torso);
  else if (uPattern == 7) t = (1.0 - edge(abs(p.y - 1.2 - abs(p.x) * 0.75) - 0.045)) * torso;
  return mix(uShirt, uTrim, t);
}`;
const COLOUR = /* glsl */ `
vec3 tint = texture2D(uAtlas, vAtlas).rgb * 2.0; float shade = tint.g;
// A parte vem inteira; na camisa, a sobra diz quanto falta para a gola ou o punho.
int part = int(vRegion + 0.5);
vec3 tone = uSkin * mix(vec3(1.0), tint, 0.9); float rough = 0.46;
if (part == 0) {
  // Cabelo raspado: a cor cobre o couro cabeludo, com a linha acima da testa e atrás da orelha.
  float scalp = (vRest.y - 1.700) - max(0.0, vRest.z - 0.02) * 0.55 + max(0.0, 0.02 - vRest.z) * 0.95;
  tone = mix(tone, uHair * (0.75 + 0.35 * shade), smoothstep(-0.006, 0.01, scalp) * uShaved);
  float leg = edge(uSock - vRest.y) * step(abs(vRest.x), 0.5);
  vec3 sock = mix(uSocks, uTrim, 1.0 - edge(abs(vRest.y - uSock + 0.03) - 0.012));
  // Luvas do goleiro: do punho para a ponta dos dedos.
  float glove = uKeeper * step(0.4, abs(vRest.x)) * edge(dot(vec3(abs(vRest.x), vRest.yz) - vec3(0.518, 1.112, 0.214), vec3(0.502, -0.480, 0.716)) + 0.035);
  tone = mix(mix(tone, sock, leg), uGlove * mix(0.6, 1.1, shade), glove); rough = mix(rough, 0.9, max(leg, step(0.0, scalp) * uShaved));
} else if (part == 1) {
  tone = mix(shirt(vRest), uTrim, edge(vRegion - 1.14)) * mix(1.0, shade, 0.9);
  // Nome e número nas costas.
  vec2 at = vec2(0.5 - vRest.x / 0.36, (vRest.y - 1.08) / 0.33);
  if (vRestN.z < -0.15 && at.x > 0.0 && at.x < 1.0 && at.y > 0.0 && at.y < 1.0) { vec4 n = texture2D(uNames, uName.xy + at * uName.zw); tone = mix(tone, mix(uEdge, uInk, n.r), n.a); }
} else if (part == 2) {
  tone = mix(uShorts, uTrim, (1.0 - edge(abs(vRest.z + 0.01) - 0.014)) * step(0.1, abs(vRest.x))) * mix(1.0, shade, 0.9);
  // O mesmo número, pequeno, na perna do calção.
  vec2 at = (vRest.xy - vec2(0.085, 0.655)) / vec2(0.125, 0.115);
  if (vRestN.z > 0.2 && at.x > 0.0 && at.x < 1.0 && at.y > 0.0 && at.y < 1.0) { vec4 n = texture2D(uNames, uName.xy + at * vec2(1.0, 0.74) * uName.zw); tone = mix(tone, distance(uInk, uShorts) < 0.35 ? uEdge : uInk, n.a * n.r); }
}
else if (part == 3) tone = vRegion > 3.2 ? uSocks : uBoots * shade;
else if (part == 4) tone = uHair * (0.35 + 0.8 * shade);
else tone = vec3(shade * 0.5);
if (part == 1 || part == 2) rough = 0.74; else if (part == 3) rough = vRegion > 3.2 ? 0.9 : 0.34; else if (part == 4) rough = 0.62; else if (part == 5) rough = 0.12;
diffuseColor.rgb = tone;`;
/** Dobras do tecido. O lado da textura sai das derivadas na tela: a malha não guarda tangente. */
const FOLDS = /* glsl */ `#include <normal_fragment_maps>
if (part == 1 || part == 2) {
  vec2 at = (vAtlas - vec2(0.5)) / vec2(0.25, 0.5); vec3 n = texture2D(uCloth, at).xyz * 2.0 - 1.0; n.xy *= 1.5;
  vec3 px = dFdx(vViewPosition), py = dFdy(vViewPosition), a = cross(py, normal), b = cross(normal, px); vec2 tx = dFdx(at), ty = dFdy(at);
  vec3 T = a * tx.x + b * ty.x, B = a * tx.y + b * ty.y; float k = max(dot(T, T), dot(B, B));
  if (k > 0.0) { k = inversesqrt(k) * -sign(dot(cross(px, py), normal)); normal = normalize(T * (n.x * k) + B * (n.y * k) + normal * n.z); }
}`;

const GLOVES = '#f3f5f7';
/** Malha com menos triângulos, para quem está longe: junta os pontos que caem no mesmo cubo de 2,6 cm. Usa os mesmos vértices.
 *  Na emenda da textura há um ponto para cada lado, no mesmo lugar: o cubo prefere um deles, para a emenda não abrir. */
function lighter(a: PlayerAsset): (from: number, n: number) => Uint16Array {
  const CELL = 0.026, all = Array.from({ length: a.vertices }, (_, i) => i), spot = (i: number, by: number) => [0, 1, 2].map((k) => Math.floor(a.position[i * 3 + k]! / by)).join(), side = (i: number) => `${Math.round(a.region[i]! / 50)},${a.uv[i * 2]! >> 12},${a.uv[i * 2 + 1]! >> 12}`;
  const at = all.map((i) => spot(i, 1e-4)), sides = new Map<string, Set<string>>(), middle = new Map<string, number>(), best = new Map<string, number>();
  for (const i of all) { const s = sides.get(at[i]!); if (s) s.add(side(i)); else sides.set(at[i]!, new Set([side(i)])); }
  const cell = all.map((i) => spot(i, CELL)), far = (i: number, j: number) => [0, 1, 2].reduce((d, k) => d + (a.position[i * 3 + k]! - a.position[j * 3 + k]!) ** 2, 0);
  for (const i of all) { const old = middle.get(cell[i]!); if (old === undefined || (sides.get(at[i]!)!.size > sides.get(at[old]!)!.size)) middle.set(cell[i]!, i); }
  const key = all.map((i) => `${cell[i]}|${side(i)}`);
  for (const i of all) { const old = best.get(key[i]!), m = middle.get(cell[i]!)!; if (old === undefined || far(i, m) < far(old, m)) best.set(key[i]!, i); }
  const to = Uint16Array.from(key, (k) => best.get(k)!);
  return (from, n) => {
    const out: number[] = [], seen = new Set<string>();
    for (let t = from; t < from + n; t += 3) {
      const [x, y, z] = [to[a.index[t]!]!, to[a.index[t + 1]!]!, to[a.index[t + 2]!]!], key = [x, y, z].sort((p, q) => p - q).join();
      if (x === y || y === z || x === z || seen.has(key)) continue;
      seen.add(key); out.push(x, y, z);
    }
    return Uint16Array.from(out);
  };
}

const REACH = new Sphere(new Vector3(0, 0.9, 0), 1.7);

export class Squad {
  readonly root = new Object3D();
  readonly #geometry: BufferGeometry[];
  readonly #inverse: Matrix4[];
  readonly #asset: PlayerAsset;
  readonly #atlas: Texture;
  readonly #hips: number;
  readonly #roof: Opening;
  readonly #cloth: Texture;
  readonly #light: BufferGeometry[];
  constructor(asset: PlayerAsset, atlas: Texture, cloth: Texture, roof: Opening) {
    this.#cloth = cloth;
    this.#roof = roof;
    this.#asset = asset; this.#atlas = atlas; this.#hips = asset.bones[0]!.at[1];
    const shared = new BufferGeometry();
    shared.setAttribute('position', new BufferAttribute(asset.position, 3)).setAttribute('normal', new BufferAttribute(asset.normal, 3, true)).setAttribute('atlas', new BufferAttribute(asset.uv, 2, true))
      .setAttribute('region', new BufferAttribute(asset.region, 1)).setAttribute('skinIndex', new BufferAttribute(asset.bone, 4)).setAttribute('skinWeight', new BufferAttribute(asset.weight, 4, true));
    // Três cabelos: raspado, curto e cheio. Os pontos são os mesmos na memória; muda a lista de triângulos.
    const near = lighter(asset), made = (thin: boolean) => [['body'], ['body', 'hair0'], ['body', 'hair1']].map((parts) => {
      const g = new BufferGeometry(), lists = parts.map((p) => { const [from, n] = asset.parts[p]!; return thin ? near(from, n) : asset.index.subarray(from, from + n); });
      for (const [k, a] of Object.entries(shared.attributes)) g.setAttribute(k, a);
      const index = new Uint16Array(lists.reduce((n, l) => n + l.length, 0));
      let at = 0;
      for (const l of lists) { index.set(l, at); at += l.length; }
      g.setIndex(new BufferAttribute(index, 1)); g.boundingSphere = REACH;
      return g;
    });
    this.#geometry = made(false); this.#light = made(true);
    this.#inverse = asset.bones.map((b) => new Matrix4().makeTranslation(-b.at[0], -b.at[1], -b.at[2]));
  }
  create(): Figure { const f = new Figure(this.#asset, this.#geometry, this.#light, this.#inverse, this.#atlas, this.#cloth, this.#hips, this.#roof); this.root.add(f.root); return f; }
  dispose(): void { for (const g of [...this.#geometry, ...this.#light]) g.dispose(); this.#atlas.dispose(); this.#cloth.dispose(); }
}

export class Figure {
  readonly root = new Object3D();
  readonly #bones: Bone[];
  readonly #mesh: SkinnedMesh;
  readonly #hips: number;
  readonly #hem: number;
  readonly #geometry: BufferGeometry[];
  readonly #light: BufferGeometry[];
  #style = 0;
  readonly #u: Record<string, IUniform>;
  constructor(asset: PlayerAsset, geometry: BufferGeometry[], light: BufferGeometry[], inverse: Matrix4[], atlas: Texture, cloth: Texture, hips: number, roof: Opening) {
    this.#hips = hips; this.#hem = asset.hem; this.#geometry = geometry; this.#light = light;
    this.#bones = asset.bones.map((b) => { const o = new Bone(); o.name = b.name; return o; });
    asset.bones.forEach((b, i) => {
      const up = asset.bones[b.parent], o = this.#bones[i]!;
      o.position.set(b.at[0] - (up?.at[0] ?? 0), b.at[1] - (up?.at[1] ?? 0), b.at[2] - (up?.at[2] ?? 0));
      if (up) this.#bones[b.parent]!.add(o);
    });
    const colour = () => ({ value: new Color() });
    this.#u = { uAtlas: { value: atlas }, uCloth: { value: cloth }, uNames: { value: null }, uName: { value: new Vector4() }, uSkin: colour(), uGlove: colour(), uKeeper: { value: 0 }, uHair: colour(), uShirt: colour(), uTrim: colour(), uInk: colour(), uEdge: colour(), uShorts: colour(), uSocks: colour(), uBoots: colour(), uPattern: { value: 0 }, uSock: { value: asset.sock }, uShaved: { value: 1 } };
    const material = new MeshStandardMaterial({ roughness: 0.78, metalness: 0 });
    material.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, this.#u);
      s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\nattribute vec2 atlas;${VERTEX}`).replace('#include <begin_vertex>', '#include <begin_vertex>\nvRest = position; vRestN = normal; vRegion = region / 50.0; vAtlas = atlas;');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\n${FRAGMENT}`).replace('#include <color_fragment>', `#include <color_fragment>\n${COLOUR}`)
        .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = rough;').replace('#include <normal_fragment_maps>', FOLDS);
    };
    material.customProgramCacheKey = () => 'player'; underRoof(material, roof);
    this.#mesh = new SkinnedMesh(geometry[0]!, material);
    this.#mesh.boundingSphere = REACH;
    this.#mesh.add(this.#bones[0]!);
    this.#mesh.bind(new Skeleton(this.#bones, inverse), new Matrix4());
    this.#mesh.castShadow = true; this.#mesh.receiveShadow = true;
    this.root.add(this.#mesh);
    this.root.rotation.order = 'YXZ';
  }
  dress(kit: Kit, look: Look, names: Texture, cell: [number, number, number, number], keeper = false): void {
    const u = this.#u, set = (k: string, hex: string) => (u[k]!.value as Color).set(hex);
    set('uSkin', look.skin); set('uHair', look.hair); set('uBoots', look.boots); set('uShirt', kit.shirt); set('uTrim', kit.trim); set('uInk', kit.ink); set('uEdge', kit.edge); set('uShorts', kit.shorts); set('uSocks', kit.socks);
    u['uPattern']!.value = kit.pattern; u['uNames']!.value = names; (u['uName']!.value as Vector4).set(...cell);
    set('uGlove', GLOVES); u['uKeeper']!.value = keeper ? 1 : 0; this.#style = look.style; this.far(false);
    this.#mesh.scale.setScalar(look.height);
  }
  /** Troca a malha inteira pela leve, e de volta. */
  far(yes: boolean): void { this.#mesh.geometry = (yes ? this.#light : this.#geometry)[this.#style]!; }
  pose(m: Motion, x: number, y: number): void {
    const lean = Math.sin(m.roll);
    // Deitado, o tronco fica onde a simulação diz que o jogador está, e não os pés.
    const slide = lean * 0.85;
    this.root.position.set(x + Math.cos(m.heading) * slide, Math.abs(lean) * 0.16 + m.lift, -y - Math.sin(m.heading) * slide);
    this.root.rotation.set(m.pitch, m.heading, m.roll + m.tilt);
    this.#bones[0]!.position.set(m.hips[0]!, this.#hips + m.hips[1]!, m.hips[2]!);
    for (let i = 0; i < this.#bones.length; i++) this.#bones[i]!.quaternion.fromArray(m.quat, i * 4);
  }
  /** Calça comprida no lugar do meião. O calção e o meião precisam ser da mesma cor. */
  trousers(): void { this.#u['uSock']!.value = this.#hem + 0.06; }
  /** Prende um objeto na mão direita: cartão, bandeira. */
  carry(o: Object3D): void { this.#bones.find((b) => b.name === 'handR')!.add(o); }
  /** Meio do rosto, no campo. */
  head(out: Vector3): Vector3 { this.root.updateMatrixWorld(); return this.#bones.find((b) => b.name === 'head')!.localToWorld(out.set(0, 0.09, 0)); }
  /** Meio das duas mãos, no campo. */
  hands(out: Vector3): Vector3 {
    this.root.updateMatrixWorld();
    const by = (n: string) => this.#bones.find((b) => b.name === n)!;
    const a = new Vector3().setFromMatrixPosition(by('handL').matrixWorld);
    return out.setFromMatrixPosition(by('handR').matrixWorld).add(a).multiplyScalar(0.5);
  }
  dispose(): void { (this.#mesh.material as MeshStandardMaterial).dispose(); this.#mesh.skeleton.dispose(); }
}

/** O que vai nas costas de cada um. O número é o da escalação, de 1 em diante: o jogo não guarda o número real de ninguém. */
export interface Back { name: string; number: number }
/** Nomes e números em uma textura só, cinco por linha. */
export function nameSheet(backs: readonly Back[]): { texture: CanvasTexture; cell: (i: number) => [number, number, number, number] } {
  const cols = 5, rows = Math.max(1, Math.ceil(backs.length / cols)), canvas = document.createElement('canvas'), w = 320, h = 293;
  canvas.width = cols * w; canvas.height = rows * h;
  const c = canvas.getContext('2d')!;
  c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillStyle = '#fff'; c.strokeStyle = '#000'; c.lineJoin = 'round';
  backs.forEach((b, i) => {
    const x = (i % cols) * w + w / 2, y = Math.floor(i / cols) * h, put = (text: string, at: number, size: number, line: number) => { c.font = `800 ${size}px 'Archivo Variable', system-ui, sans-serif`; c.lineWidth = line; c.strokeText(text, x, at, w - 24); c.fillText(text, x, at, w - 24); };
    put(b.name.toUpperCase(), y + 38, 50, 8); put(`${b.number}`, y + 190, 216, 14);
  });
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace; texture.anisotropy = 4;
  return { texture, cell: (i) => [(i % cols) / cols, 1 - (Math.floor(i / cols) + 1) / rows, 1 / cols, 1 / rows] };
}
