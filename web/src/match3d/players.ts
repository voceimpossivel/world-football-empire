/** Os 22 jogadores em campo: uma malha só, com a cor de cada parte decidida no desenho, e o corpo e o rosto de cada um esculpidos na hora de vestir. */
import { Bone, BufferAttribute, BufferGeometry, CanvasTexture, Color, DoubleSide, FrontSide, Matrix4, MeshStandardMaterial, Object3D, Skeleton, SkinnedMesh, Sphere, SRGBColorSpace, Texture, Vector3, Vector4, type IUniform } from 'three';
import type { Measure, PlayerAsset } from './asset.ts';
import type { Kit } from './kit.ts';
import { underRoof, type Opening } from './light.ts';
import { SKINS, type Look } from './look.ts';
import type { Motion } from './motion.ts';
import { Sculptor } from './sculpt.ts';

const VERTEX = /* glsl */ `
attribute float region; attribute vec3 rest;
varying vec3 vRest; varying vec3 vRestN; varying float vRegion; varying vec2 vAtlas;`;
const FRAGMENT = /* glsl */ `
uniform sampler2D uAtlas, uNames, uCloth, uFace, uFields; uniform vec4 uName; uniform vec3 uSkin, uGlove, uHair, uShirt, uTrim, uInk, uEdge, uShorts, uSocks, uBoots, uEye, uBrows; uniform vec4 uCut, uBeard; uniform int uPattern; uniform float uSock, uKeeper, uDark, uBrow, uRows;
varying vec3 vRest; varying vec3 vRestN; varying float vRegion; varying vec2 vAtlas;
float grain(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float noise(vec3 x) {
  vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(grain(i), grain(i + vec3(1, 0, 0)), f.x), mix(grain(i + vec3(0, 1, 0)), grain(i + vec3(1, 1, 0)), f.x), f.y), mix(mix(grain(i + vec3(0, 0, 1)), grain(i + vec3(1, 0, 1)), f.x), mix(grain(i + vec3(0, 1, 1)), grain(i + vec3(1, 1, 1)), f.x), f.y), f.z);
}
/** Quanto cabelo há no ponto, de 0 a 1: fields.r é a distância da linha; uCut traz recuo, degradê, cobertura e crespo. */
float hairiness(vec3 p, float line) {
  float front = smoothstep(0.09, 0.14, p.z), inside = (line - 0.5) / 8.0 - uCut.x * front + 0.005 * (noise(p * vec3(110.0, 60.0, 60.0)) - 0.5), high = smoothstep(1.672, 1.752, p.y);
  float bare = uCut.x > 0.0 ? smoothstep(1.765, 1.79, p.y) * smoothstep(-0.02, 0.05, p.z) : 0.0;
  return smoothstep(-0.003, 0.006, inside) * mix(1.0, high, uCut.y) * mix(uCut.z, uCut.z * 0.55, bare);
}
/** Fio liso ou crespo: claro e escuro em volta de 1. */
float strands(vec3 p) {
  float straight = noise(vec3(p.x * 900.0, p.y * 130.0, p.z * 170.0)) * 0.6 + noise(vec3(p.x * 340.0, p.y * 50.0, p.z * 60.0)) * 0.4, curly = noise(p * 620.0) * 0.5 + noise(p * 260.0) * 0.5;
  float row = abs(fract(atan(p.x, p.y - 1.69) * 4.6) - 0.5), braid = smoothstep(0.03, 0.4, row) * (0.65 + 0.35 * sin(p.z * 700.0 + p.y * 500.0 + sign(fract(atan(p.x, p.y - 1.69) * 4.6) - 0.5) * 1.5));
  return mix(mix(straight, curly, uCut.w), braid, uRows * 0.8);
}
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
vec3 tone = uSkin * 0.9 * tint; float rough = 0.52; float bump = 0.0;
if (part == 6 || part == 4) {
  // Rosto: a textura traz a pele clara à esquerda e a escura à direita; a cor é a do jogador.
  vec3 f = texture2D(uFields, vAtlas).rgb, d = mix(texture2D(uFace, vAtlas * vec2(0.5, 1.0)).rgb, texture2D(uFace, vAtlas * vec2(0.5, 1.0) + vec2(0.5, 0.0)).rgb, uDark) * 2.0;
  float thread = strands(vRest), much = hairiness(vRest, f.r), beard = (f.g - 0.5) / 20.0;
  float chin = (1.0 - smoothstep(0.022, 0.034, abs(vRest.x))) * smoothstep(0.1, 0.12, vRest.z), lip = smoothstep(1.617, 1.622, vRest.y) * (1.0 - smoothstep(0.03, 0.036, abs(vRest.x)));
  float rough_ = smoothstep(-0.002, uBeard.y > 0.001 ? 0.006 : 0.016, beard) * mix(uBeard.x * mix(1.0, chin, uBeard.z), uBeard.w, lip);
  if (part == 4) {
    bool jaw = vRegion > 4.2; float there = jaw ? rough_ : much, fray = noise(vRest * (jaw ? 1500.0 : 1100.0));
    if (there < 0.32 + 0.5 * fray || (jaw && uBeard.y < 0.001)) discard;
    // Fundo dos fios mais escuro que a ponta.
    tone = uHair * (0.45 + 1.05 * thread); rough = 0.7; bump = thread;
    // Entre uma trança e outra aparece o couro cabeludo; na nuca, onde ela pende, só sombra.
    if (!jaw) tone = mix(tone, mix(uHair * 0.25, uSkin * 0.45, smoothstep(1.68, 1.71, vRest.y)), uRows * (1.0 - smoothstep(0.02, 0.09, abs(fract(atan(vRest.x, vRest.y - 1.69) * 4.6) - 0.5))));
  } else {
    // Perto da emenda do pescoço, as duas peles vão para o mesmo tom liso.
    float neck = (1.0 - smoothstep(1.605, 1.65, vRest.y)) * (1.0 - smoothstep(0.095, 0.125, vRest.z));
    tone = uSkin * 0.9 * mix(d, vec3(0.94), neck);
    float lips = 1.0 - smoothstep(0.75, 1.1, length(vec2(vRest.x / 0.0265, (vRest.y - 1.6135) / 0.0105))); tone *= mix(vec3(1.0), vec3(1.0, 0.74, 0.74), lips);
    // Raiz do cabelo e da barba pintada na pele, com grão de fio cortado.
    float root = noise(vRest * 1400.0), dots = 0.72 + 0.56 * root;
    float cover = clamp(max(much * 0.93, rough_ * 0.78) * dots, 0.0, 1.0);
    tone = mix(tone, uHair * (0.8 + 0.5 * thread), cover);
    float brow = smoothstep(0.42 - 0.40 * uBrow, 0.62 - 0.42 * uBrow, f.b) * (0.75 + 0.35 * noise(vec3(vRest.x * 1500.0, vRest.y * 700.0, 0.0)));
    tone = mix(tone, uBrows * 0.9, clamp(brow, 0.0, 0.94));
    // Testa, nariz e lábios brilham mais que a bochecha.
    float oily = smoothstep(0.13, 0.17, vRest.z); rough = mix(mix(0.58, 0.46, oily), 0.85, max(cover, brow)); rough = mix(rough, 0.52, neck * (1.0 - cover)); bump = d.g * 0.6 * (1.0 - neck);
  }
} else if (part == 0) {
  tone = mix(tone, uSkin * 0.9 * vec3(0.94), smoothstep(1.5, 1.55, vRest.y) * (1.0 - smoothstep(0.08, 0.11, abs(vRest.x))));
  float leg = edge(uSock - vRest.y) * step(abs(vRest.x), 0.5);
  vec3 sock = mix(uSocks, uTrim, 1.0 - edge(abs(vRest.y - uSock + 0.03) - 0.012));
  // Luvas do goleiro: do punho para a ponta dos dedos.
  float glove = uKeeper * step(0.4, abs(vRest.x)) * edge(dot(vec3(abs(vRest.x), vRest.yz) - vec3(0.518, 1.112, 0.214), vec3(0.502, -0.480, 0.716)) + 0.035);
  tone = mix(mix(tone, sock, leg), uGlove * mix(0.6, 1.1, shade), glove); rough = mix(rough, 0.9, leg);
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
else if (part == 3) {
  // Chuteira: sola escura, faixa na lateral e malha fina no cabedal.
  float sole = 1.0 - edge(vRest.y - 0.017), band = (1.0 - edge(abs(vRest.z + vRest.y * 0.8 - 0.118) - 0.010)) * smoothstep(0.35, 0.6, abs(vRestN.x));
  float over = abs(abs(vRest.x) - 0.206 - 0.08 * vRest.z) , lace = (1.0 - edge(over - 0.013)) * (1.0 - edge(abs(fract(vRest.z / 0.013) - 0.5) - 0.2)) * step(0.07, vRest.z) * step(vRest.z, 0.135) * smoothstep(0.3, 0.6, vRestN.y);
  vec3 upper = uBoots * mix(1.0, shade, 0.35) * (0.93 + 0.1 * noise(vRest * 420.0)); float light_ = dot(uBoots, vec3(0.33));
  tone = vRegion > 3.2 ? uSocks : mix(mix(upper, light_ > 0.35 ? vec3(0.03) : vec3(0.75), max(band, lace)), vec3(0.035), sole);
}
else {
  // Olho: branco, íris e pupila, com a sombra da pálpebra em cima.
  vec2 at = vec2(abs(vRest.x) - 0.0303, vRest.y - 1.6888); float r = length(at), ray = noise(vec3(atan(at.y, at.x) * 9.0, r * 900.0, 1.0));
  vec3 iris = uEye * (0.55 + 0.7 * ray) * (0.8 + 0.6 * smoothstep(0.002, 0.0052, r));
  tone = mix(mix(vec3(0.0), iris, smoothstep(0.0020, 0.0024, r)), mix(vec3(0.02), vec3(0.50, 0.47, 0.45), smoothstep(0.0056, 0.0064, r)), smoothstep(0.0052, 0.0060, r));
  tone *= 0.55 + 0.45 * smoothstep(0.0065, 0.001, at.y);
}
if (part == 1 || part == 2) rough = 0.74; else if (part == 3) rough = vRegion > 3.2 ? 0.9 : 0.34; else if (part == 5) rough = 0.08;
diffuseColor.rgb = tone;`;
/** Dobras do tecido. O lado da textura sai das derivadas na tela: a malha não guarda tangente. */
const FOLDS = /* glsl */ `#include <normal_fragment_maps>
if (part == 1 || part == 2) {
  vec2 at = (vAtlas - vec2(0.5)) / vec2(0.25, 0.5); vec3 n = texture2D(uCloth, at).xyz * 2.0 - 1.0; n.xy *= 1.5;
  vec3 px = dFdx(vViewPosition), py = dFdy(vViewPosition), a = cross(py, normal), b = cross(normal, px); vec2 tx = dFdx(at), ty = dFdy(at);
  vec3 T = a * tx.x + b * ty.x, B = a * tx.y + b * ty.y; float k = max(dot(T, T), dot(B, B));
  if (k > 0.0) { k = inversesqrt(k) * -sign(dot(cross(px, py), normal)); normal = normalize(T * (n.x * k) + B * (n.y * k) + normal * n.z); }
} else if (bump > 0.0) {
  // Relevo dos fios e dos poros, tirado do claro e escuro.
  vec3 px = dFdx(vViewPosition), py = dFdy(vViewPosition), r1 = cross(py, normal), r2 = cross(normal, px); float det = dot(px, r1), h = part == 4 ? 0.0016 : 0.0009, lod = 1.0 - smoothstep(0.0006, 0.003, length(px));
  normal = normalize(abs(det) * normal - sign(det) * (dFdx(bump) * r1 + dFdy(bump) * r2) * h * lod);
}`;

const GLOVES = '#f3f5f7';
/** Malha com menos triângulos, para quem está longe: junta os pontos que caem no mesmo cubo. Usa os mesmos vértices.
 *  Na emenda da textura há um ponto para cada lado, no mesmo lugar: o cubo prefere um deles, para a emenda não abrir. */
function lighter(a: PlayerAsset, size: number): (from: number, n: number) => Uint16Array {
  const all = Array.from({ length: a.vertices }, (_, i) => i), spot = (i: number, by: number) => [0, 1, 2].map((k) => Math.floor(a.position[i * 3 + k]! / by)).join(), side = (i: number) => `${Math.round(a.region[i]! / 40)},${a.uv[i * 2]! >> 12},${a.uv[i * 2 + 1]! >> 12}`;
  const at = all.map((i) => spot(i, 1e-4)), sides = new Map<string, Set<string>>(), middle = new Map<string, number>(), best = new Map<string, number>();
  for (const i of all) { const s = sides.get(at[i]!); if (s) s.add(side(i)); else sides.set(at[i]!, new Set([side(i)])); }
  const cell = all.map((i) => spot(i, size)), far = (i: number, j: number) => [0, 1, 2].reduce((d, k) => d + (a.position[i * 3 + k]! - a.position[j * 3 + k]!) ** 2, 0);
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

/** De perto, com o rosto inteiro; na partida, com o rosto simples; e de longe, com um terço dos triângulos. */
type Detail = 'close' | 'play' | 'far';
/** O que os 22 têm em comum: textura, esqueleto e a lista de triângulos de cada distância. Só posição e direção dos pontos são de cada um. */
class Cast {
  readonly asset: PlayerAsset;
  readonly sculptor: Sculptor;
  readonly inverse: Matrix4[];
  readonly maps: Record<'uAtlas' | 'uCloth' | 'uFace' | 'uFields', Texture>;
  readonly roof: Opening;
  readonly #shared: [string, BufferAttribute][];
  readonly #index = new Map<string, BufferAttribute>();
  readonly #thin: Record<'play' | 'far', (from: number, n: number) => Uint16Array>;
  constructor(asset: PlayerAsset, measures: Readonly<Record<string, Measure>>, maps: Cast['maps'], roof: Opening) {
    this.asset = asset; this.sculptor = new Sculptor(asset, measures); this.maps = maps; this.roof = roof;
    this.inverse = asset.bones.map((b) => new Matrix4().makeTranslation(-b.at[0], -b.at[1], -b.at[2]));
    this.#shared = [['rest', new BufferAttribute(asset.position, 3)], ['atlas', new BufferAttribute(asset.uv, 2, true)], ['region', new BufferAttribute(asset.region, 1)], ['skinIndex', new BufferAttribute(asset.bone, 4)], ['skinWeight', new BufferAttribute(asset.weight, 4, true)]];
    this.#thin = { play: lighter(asset, 0.011), far: lighter(asset, 0.026) };
  }
  #triangles(detail: Detail, hair: boolean, beard: boolean): BufferAttribute {
    const key = `${detail},${hair},${beard}`, old = this.#index.get(key);
    if (old) return old;
    const all = (name: string) => { const [from, n] = this.asset.parts[name]!; return [from, n] as const; }, whole = (name: string) => { const [from, n] = all(name); return this.asset.index.subarray(from, from + n); };
    const lists = detail === 'close' ? ['body', 'face', ...(hair ? ['hair'] : []), ...(beard ? ['beard'] : [])].map(whole)
      : detail === 'play' ? [whole('body'), whole('far'), ...(hair ? [this.#thin.play(...all('hair'))] : [])] : ['body', 'far', ...(hair ? ['hair'] : [])].map((name) => this.#thin.far(...all(name)));
    const index = new Uint16Array(lists.reduce((n, l) => n + l.length, 0));
    let at = 0;
    for (const l of lists) { index.set(l, at); at += l.length; }
    const made = new BufferAttribute(index, 1);
    this.#index.set(key, made);
    return made;
  }
  /** Uma malha por distância, com os mesmos pontos. */
  meshes(position: BufferAttribute, normal: BufferAttribute): Record<Detail, BufferGeometry> {
    const one = (): BufferGeometry => { const g = new BufferGeometry(); g.setAttribute('position', position).setAttribute('normal', normal); for (const [k, a] of this.#shared) g.setAttribute(k, a); g.boundingSphere = REACH; return g; };
    return { close: one(), play: one(), far: one() };
  }
  index(g: Record<Detail, BufferGeometry>, hair: boolean, beard: boolean): void { for (const d of ['close', 'play', 'far'] as const) g[d].setIndex(this.#triangles(d, hair, beard)); }
}

export interface PlayerMaps { atlas: Texture; cloth: Texture; face: Texture; fields: Texture }
export class Squad {
  readonly root = new Object3D();
  readonly #cast: Cast;
  constructor(asset: PlayerAsset, measures: Readonly<Record<string, Measure>>, maps: PlayerMaps, roof: Opening) { this.#cast = new Cast(asset, measures, { uAtlas: maps.atlas, uCloth: maps.cloth, uFace: maps.face, uFields: maps.fields }, roof); }
  create(): Figure { const f = new Figure(this.#cast); this.root.add(f.root); return f; }
  dispose(): void { for (const t of Object.values(this.#cast.maps)) t.dispose(); }
}

const luminance = (c: Color): number => 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;
const [PALE, DEEP] = [SKINS[0]!, SKINS.at(-1)!].map((c) => luminance(new Color(c))) as [number, number];
export class Figure {
  readonly root = new Object3D();
  readonly #bones: Bone[];
  readonly #mesh: SkinnedMesh;
  readonly #hips: number;
  readonly #geometry: Record<Detail, BufferGeometry>;
  readonly #position: BufferAttribute;
  readonly #normal: BufferAttribute;
  readonly #cast: Cast;
  shown: Detail = 'play';
  readonly #u: Record<string, IUniform>;
  constructor(cast: Cast) {
    const { asset, inverse, roof } = cast;
    this.#cast = cast; this.#hips = asset.bones[0]!.at[1];
    this.#position = new BufferAttribute(asset.position.slice(), 3); this.#normal = new BufferAttribute(asset.normal.slice(), 3, true);
    this.#geometry = cast.meshes(this.#position, this.#normal); cast.index(this.#geometry, true, true);
    this.#bones = asset.bones.map((b) => { const o = new Bone(); o.name = b.name; return o; });
    asset.bones.forEach((b, i) => {
      const up = asset.bones[b.parent], o = this.#bones[i]!;
      o.position.set(b.at[0] - (up?.at[0] ?? 0), b.at[1] - (up?.at[1] ?? 0), b.at[2] - (up?.at[2] ?? 0));
      if (up) this.#bones[b.parent]!.add(o);
    });
    const colour = () => ({ value: new Color() });
    this.#u = { ...Object.fromEntries(Object.entries(cast.maps).map(([k, value]) => [k, { value }])), uNames: { value: null }, uName: { value: new Vector4() }, uSkin: colour(), uGlove: colour(), uKeeper: { value: 0 }, uHair: colour(), uShirt: colour(), uTrim: colour(), uInk: colour(), uEdge: colour(), uShorts: colour(), uSocks: colour(), uBoots: colour(), uPattern: { value: 0 }, uSock: { value: asset.sock }, uDark: { value: 0 }, uBrow: { value: 0.5 }, uRows: { value: 0 }, uEye: colour(), uBrows: colour(), uCut: { value: new Vector4() }, uBeard: { value: new Vector4() } };
    const material = new MeshStandardMaterial({ roughness: 0.78, metalness: 0, side: DoubleSide, shadowSide: FrontSide }); // o avesso da manga aparece com o braço erguido
    material.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, this.#u);
      s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\nattribute vec2 atlas;${VERTEX}`).replace('#include <begin_vertex>', '#include <begin_vertex>\nvRest = rest; vRestN = normal; vRegion = region / 40.0; vAtlas = atlas;');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\n${FRAGMENT}`).replace('#include <color_fragment>', `#include <color_fragment>\n${COLOUR}`)
        .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = rough;').replace('#include <normal_fragment_maps>', FOLDS);
    };
    material.customProgramCacheKey = () => 'player'; underRoof(material, roof);
    this.#mesh = new SkinnedMesh(this.#geometry.play, material);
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
    set('uGlove', GLOVES); u['uKeeper']!.value = keeper ? 1 : 0; 
    set('uEye', look.eyes); set('uBrows', look.brows ?? look.hair); const { cut, beard } = look, tone = luminance(u['uSkin']!.value as Color);
    u['uDark']!.value = 0.8 * Math.min(1, Math.max(0, (PALE - tone) / (PALE - DEEP))) ** 2; u['uBrow']!.value = look.brow; u['uRows']!.value = cut.rows ? 1 : 0;
    (u['uCut']!.value as Vector4).set(cut.recede, cut.fade, cut.cover, cut.curl); (u['uBeard']!.value as Vector4).set(beard.density, beard.length, beard.goatee ? 1 : 0, beard.moustache);
    this.#cast.sculptor.carve(look, this.#position.array as Float32Array, this.#normal.array as Int8Array); this.#position.needsUpdate = this.#normal.needsUpdate = true;
    // Cabelo de até 1,5 mm é só cor na pele.
    this.#cast.index(this.#geometry, Math.max(cut.top, cut.side) > 0.0015, beard.length > 0.001);
    this.#mesh.scale.setScalar(look.height);
  }
  /** Quanto detalhe desenhar: o rosto inteiro só quando a câmera chega perto. */
  detail(d: Detail): void { this.shown = d; this.#mesh.geometry = this.#geometry[d]; }
  pose(m: Motion, x: number, y: number): void {
    const lean = Math.sin(m.roll);
    // Deitado, o tronco fica onde a simulação diz que o jogador está, e não os pés.
    const slide = lean * 0.85;
    this.root.position.set(x + Math.cos(m.heading) * slide, Math.abs(lean) * 0.16 + m.lift, -y - Math.sin(m.heading) * slide);
    this.root.rotation.set(m.pitch, m.heading, m.roll + m.tilt);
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
  dispose(): void { for (const g of Object.values(this.#geometry)) g.dispose(); (this.#mesh.material as MeshStandardMaterial).dispose(); this.#mesh.skeleton.dispose(); }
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
