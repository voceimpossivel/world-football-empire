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
uniform sampler2D uAtlas, uNames, uCloth; uniform vec4 uName; uniform vec3 uSkin, uHair, uShirt, uTrim, uInk, uEdge, uShorts, uSocks, uBoots; uniform int uPattern; uniform float uSock, uShaved;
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
  tone = mix(tone, sock, leg); rough = mix(rough, 0.9, max(leg, step(0.0, scalp) * uShaved));
} else if (part == 1) {
  tone = mix(shirt(vRest), uTrim, edge(vRegion - 1.14)) * mix(1.0, shade, 0.9);
  // Nome nas costas.
  vec2 at = vec2(0.5 - vRest.x / 0.36, (vRest.y - 1.335) / 0.075);
  if (vRestN.z < -0.15 && at.x > 0.0 && at.x < 1.0 && at.y > 0.0 && at.y < 1.0) { vec4 n = texture2D(uNames, uName.xy + at * uName.zw); tone = mix(tone, mix(uEdge, uInk, n.r), n.a); }
} else if (part == 2) tone = mix(uShorts, uTrim, (1.0 - edge(abs(vRest.z + 0.01) - 0.014)) * step(0.1, abs(vRest.x))) * mix(1.0, shade, 0.9);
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
  constructor(asset: PlayerAsset, atlas: Texture, cloth: Texture, roof: Opening) {
    this.#cloth = cloth;
    this.#roof = roof;
    this.#asset = asset; this.#atlas = atlas; this.#hips = asset.bones[0]!.at[1];
    const shared = new BufferGeometry();
    shared.setAttribute('position', new BufferAttribute(asset.position, 3)).setAttribute('normal', new BufferAttribute(asset.normal, 3, true)).setAttribute('atlas', new BufferAttribute(asset.uv, 2, true))
      .setAttribute('region', new BufferAttribute(asset.region, 1)).setAttribute('skinIndex', new BufferAttribute(asset.bone, 4)).setAttribute('skinWeight', new BufferAttribute(asset.weight, 4, true));
    // Três cabelos: raspado, curto e cheio. Os pontos são os mesmos na memória; muda a lista de triângulos.
    this.#geometry = [['body'], ['body', 'hair0'], ['body', 'hair1']].map((parts) => {
      const g = new BufferGeometry(), lists = parts.map((p) => { const [from, n] = asset.parts[p]!; return asset.index.subarray(from, from + n); });
      for (const [k, a] of Object.entries(shared.attributes)) g.setAttribute(k, a);
      const index = new Uint16Array(lists.reduce((n, l) => n + l.length, 0));
      let at = 0;
      for (const l of lists) { index.set(l, at); at += l.length; }
      g.setIndex(new BufferAttribute(index, 1)); g.boundingSphere = REACH;
      return g;
    });
    this.#inverse = asset.bones.map((b) => new Matrix4().makeTranslation(-b.at[0], -b.at[1], -b.at[2]));
  }
  create(): Figure { const f = new Figure(this.#asset, this.#geometry, this.#inverse, this.#atlas, this.#cloth, this.#hips, this.#roof); this.root.add(f.root); return f; }
  dispose(): void { for (const g of this.#geometry) g.dispose(); this.#atlas.dispose(); this.#cloth.dispose(); }
}

export class Figure {
  readonly root = new Object3D();
  readonly #bones: Bone[];
  readonly #mesh: SkinnedMesh;
  readonly #hips: number;
  readonly #geometry: BufferGeometry[];
  readonly #u: Record<string, IUniform>;
  constructor(asset: PlayerAsset, geometry: BufferGeometry[], inverse: Matrix4[], atlas: Texture, cloth: Texture, hips: number, roof: Opening) {
    this.#hips = hips; this.#geometry = geometry;
    this.#bones = asset.bones.map((b) => { const o = new Bone(); o.name = b.name; return o; });
    asset.bones.forEach((b, i) => {
      const up = asset.bones[b.parent], o = this.#bones[i]!;
      o.position.set(b.at[0] - (up?.at[0] ?? 0), b.at[1] - (up?.at[1] ?? 0), b.at[2] - (up?.at[2] ?? 0));
      if (up) this.#bones[b.parent]!.add(o);
    });
    const colour = () => ({ value: new Color() });
    this.#u = { uAtlas: { value: atlas }, uCloth: { value: cloth }, uNames: { value: null }, uName: { value: new Vector4() }, uSkin: colour(), uHair: colour(), uShirt: colour(), uTrim: colour(), uInk: colour(), uEdge: colour(), uShorts: colour(), uSocks: colour(), uBoots: colour(), uPattern: { value: 0 }, uSock: { value: asset.sock }, uShaved: { value: 1 } };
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
  dress(kit: Kit, look: Look, names: Texture, cell: [number, number, number, number]): void {
    const u = this.#u, set = (k: string, hex: string) => (u[k]!.value as Color).set(hex);
    set('uSkin', look.skin); set('uHair', look.hair); set('uBoots', look.boots); set('uShirt', kit.shirt); set('uTrim', kit.trim); set('uInk', kit.ink); set('uEdge', kit.edge); set('uShorts', kit.shorts); set('uSocks', kit.socks);
    u['uPattern']!.value = kit.pattern; u['uNames']!.value = names; (u['uName']!.value as Vector4).set(...cell);
    this.#mesh.geometry = this.#geometry[look.style]!;
    this.#mesh.scale.setScalar(look.height);
  }
  pose(m: Motion, x: number, y: number): void {
    const lean = Math.sin(m.roll);
    // Deitado, o tronco fica onde a simulação diz que o jogador está, e não os pés.
    const slide = lean * 0.85;
    this.root.position.set(x + Math.cos(m.heading) * slide, Math.abs(lean) * 0.16, -y - Math.sin(m.heading) * slide);
    this.root.rotation.set(0, m.heading, m.roll);
    this.#bones[0]!.position.set(m.hips[0]!, this.#hips + m.hips[1]!, m.hips[2]!);
    for (let i = 0; i < this.#bones.length; i++) this.#bones[i]!.quaternion.fromArray(m.quat, i * 4);
  }
  /** Meio das duas mãos, no campo. */
  hands(out: Vector3): Vector3 {
    this.root.updateMatrixWorld();
    const by = (n: string) => this.#bones.find((b) => b.name === n)!;
    const a = new Vector3().setFromMatrixPosition(by('handL').matrixWorld);
    return out.setFromMatrixPosition(by('handR').matrixWorld).add(a).multiplyScalar(0.5);
  }
  dispose(): void { (this.#mesh.material as MeshStandardMaterial).dispose(); this.#mesh.skeleton.dispose(); }
}

/** Nomes das costas em uma textura só, um por linha. */
export function nameSheet(names: readonly string[]): { texture: CanvasTexture; cell: (i: number) => [number, number, number, number] } {
  const rows = Math.max(1, names.length), canvas = document.createElement('canvas'), h = 96;
  canvas.width = 512; canvas.height = rows * h;
  const c = canvas.getContext('2d')!;
  c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillStyle = '#fff'; c.strokeStyle = '#000'; c.lineWidth = 12; c.lineJoin = 'round';
  c.font = `800 76px 'Archivo Variable', system-ui, sans-serif`;
  names.forEach((n, i) => { const at = [n.toUpperCase(), 256, (i + 0.54) * h, 480] as const; c.strokeText(...at); c.fillText(...at); });
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace; texture.anisotropy = 4;
  return { texture, cell: (i) => [0, 1 - (i + 1) / rows, 1, 1 / rows] };
}
