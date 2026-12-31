/** Mechas: tiras finas e transparentes por cima do cabelo em camadas. Só aparecem com a câmera perto do rosto. */
import { BufferAttribute, BufferGeometry, Color, DoubleSide, MeshStandardMaterial } from 'three';
import type { PlayerAsset } from './asset.ts';
import { underRoof, type Opening } from './light.ts';
import type { Look } from './look.ts';

const MOST = 1500, STEPS = 11, SIDE = 2 * (STEPS + 1);
/** Meio da cabeça em repouso: as mechas deitam em volta dele. */
const MIDDLE = [0, 1.692, 0.028] as const;
const smooth = (a: number, b: number, x: number): number => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
/** Celular: metade das mechas, mais largas. */
const few = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
/** Cabelo rente e trançado já ficam bem só em camadas. */
export const hasLocks = ({ cut }: Look): boolean => cut.top > 0.0085 && (cut.top < 0.03 || cut.curl < 0.8) && !cut.rows && !cut.bun && cut.cover > 0.5;

export class Locks {
  readonly geometry = new BufferGeometry();
  readonly material: MeshStandardMaterial;
  readonly #asset: PlayerAsset;
  readonly #colour = { uHair: { value: new Color() }, uTips: { value: new Color() }, uCurl: { value: 0 } };
  constructor(asset: PlayerAsset, roof: Opening) {
    this.#asset = asset;
    const g = this.geometry, n = MOST * SIDE, bone = asset.bones.findIndex((b) => b.name === 'head'), index = new Uint16Array(MOST * STEPS * 6), joint = new Uint8Array(n * 4), weight = new Uint8Array(n * 4);
    for (let i = 0; i < n; i++) { joint[i * 4] = bone; weight[i * 4] = 255; }
    for (let c = 0, at = 0; c < MOST; c++) for (let s = 0; s < STEPS; s++) { const a = c * SIDE + s * 2; index.set([a, a + 1, a + 2, a + 2, a + 1, a + 3], at); at += 6; }
    g.setAttribute('position', new BufferAttribute(new Float32Array(n * 3), 3)).setAttribute('normal', new BufferAttribute(new Float32Array(n * 3), 3)).setAttribute('along', new BufferAttribute(new Float32Array(n * 3), 3)).setAttribute('strip', new BufferAttribute(new Float32Array(n * 4), 4))
      .setAttribute('skinIndex', new BufferAttribute(joint, 4)).setAttribute('skinWeight', new BufferAttribute(weight, 4, true)).setIndex(new BufferAttribute(index, 1));
    const m = this.material = new MeshStandardMaterial({ roughness: 0.92, metalness: 0, side: DoubleSide, alphaToCoverage: true });
    m.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, this.#colour);
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec3 along; attribute vec4 strip; varying vec4 vStrip; varying vec3 vAlong;')
        .replace('#include <skinnormal_vertex>', '#include <skinnormal_vertex>\nvStrip = strip; vAlong = normalize(normalMatrix * (skinMatrix * vec4(along, 0.0)).xyz);');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
varying vec4 vStrip; varying vec3 vAlong; uniform vec3 uHair, uTips; uniform float uCurl;
float grain(float x) { return fract(sin(x * 127.1) * 43758.5453); }`)
        .replace('#include <color_fragment>', `#include <color_fragment>
// Fios lado a lado na tira: cada um tem largura, tom e ponta próprios.
float across = vStrip.x * mix(4.0, 2.0, uCurl) + 0.35 * sin(vStrip.y * 5.0 + vStrip.z * 40.0), id = floor(across), hair_ = grain(id + vStrip.z * 91.0), middle = abs(fract(across) - 0.5) * 2.0, soft = fwidth(across) * 2.0 + 0.05;
float last = 0.62 + 0.38 * hair_, wide = mix(1.0, 0.12, smoothstep(last - 0.55, last, vStrip.y));
float veil = mix((1.0 - smoothstep(wide - soft, wide + soft, middle)), 1.0, smoothstep(0.7, 1.4, soft)) * step(vStrip.y, last);
veil = smoothstep(0.35, 0.65, veil) * smoothstep(0.02, 0.12, vStrip.y); if (veil < 0.1) discard;
diffuseColor.rgb = mix(uHair, uTips, smoothstep(0.3, 0.9, vStrip.y) * step(0.0, vStrip.w)) * mix(0.42, 1.12, smoothstep(0.0, 0.75, vStrip.y)) * (0.62 + 0.75 * hair_) * (0.55 + 0.9 * grain(vStrip.z * 17.0)); diffuseColor.a = veil;`)
        .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
{ float soft_ = dot(reflectedLight.indirectDiffuse, vec3(0.30, 0.59, 0.11)); reflectedLight.indirectDiffuse = mix(reflectedLight.indirectDiffuse, soft_ * diffuseColor.rgb / max(dot(diffuseColor.rgb, vec3(0.30, 0.59, 0.11)), 0.001), 0.75); }
reflectedLight.indirectSpecular *= 0.3; reflectedLight.directSpecular *= 0.45;
#if NUM_DIR_LIGHTS > 0
{ // Brilho que corre atravessado nos fios, e não em mancha redonda.
  vec3 h = normalize(directionalLights[0].direction + normalize(vViewPosition)); float t = dot(normalize(vAlong) + normal * (0.10 + 0.12 * (hair_ - 0.5)), h), s = sqrt(max(0.0, 1.0 - t * t));
  reflectedLight.directSpecular += directionalLights[0].color * (0.005 * pow(s, 110.0) + (0.0015 + 0.22 * diffuseColor.rgb) * pow(s, 24.0)) * smoothstep(-0.2, 0.5, dot(normal, directionalLights[0].direction)) * smoothstep(0.1, 0.6, vStrip.y);
}
#endif`);
    };
    m.customProgramCacheKey = () => 'locks'; underRoof(m, roof);
  }
  /** root: a pele; tip: onde a camada de cabelo termina. As duas já com o rosto deste jogador. */
  grow(look: Look, root: Float32Array, tip: Float32Array): void {
    const { cut } = look, { index, parts, region } = this.#asset, [from, n] = parts['hair']!, g = this.geometry, pos = g.getAttribute('position').array as Float32Array, nor = g.getAttribute('normal').array as Float32Array, dir = g.getAttribute('along').array as Float32Array, strip = g.getAttribute('strip').array as Float32Array;
    this.#colour.uHair.value.set(look.hair); this.#colour.uTips.value.set(look.tips ?? look.hair); this.#colour.uCurl.value = cut.curl;
    let seed = Math.floor(look.seed * 2 ** 31) || 7;
    const roll = (): number => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
    // Sorteia pela área, para as mechas não se juntarem onde a malha é fina.
    const sum = new Float32Array(n / 3), at = (a: Float32Array, i: number, k: number) => a[i * 3 + k]!;
    let total = 0;
    for (let t = 0; t < n / 3; t++) {
      const [a, b, c] = [index[from + t * 3]!, index[from + t * 3 + 1]!, index[from + t * 3 + 2]!], u = [0, 1, 2].map((k) => at(root, b, k) - at(root, a, k)), v = [0, 1, 2].map((k) => at(root, c, k) - at(root, a, k));
      const long = [a, b, c].every((i) => Math.hypot(at(tip, i, 0) - at(root, i, 0), at(tip, i, 1) - at(root, i, 1), at(tip, i, 2) - at(root, i, 2)) > 0.0068) && region[a]! > 0;
      total += long ? Math.hypot(u[1]! * v[2]! - u[2]! * v[1]!, u[2]! * v[0]! - u[0]! * v[2]!, u[0]! * v[1]! - u[1]! * v[0]!) / 2 : 0; sum[t] = total;
    }
    const curly = smooth(0.4, 0.75, cut.curl), count = total ? Math.min(few ? MOST / 2 : MOST, Math.round(total * (curly ? 46000 : 30000) * (few ? 0.5 : 1))) : 0, p = [0, 0, 0], q = [0, 0, 0], out = [0, 0, 0], way = [0, 0, 0], side = [0, 0, 0];
    // O tamanho deste crânio em cada direção: a mecha acompanha a curva dele, em vez de sobrar para fora nas laterais.
    const ROWS = 18, COLS = 36, skull = new Float32Array(ROWS * COLS), held = new Float32Array(ROWS * COLS), cell = (x: number, y: number, z: number, l: number): [number, number] => [Math.acos(Math.max(-1, Math.min(1, y / l))) / Math.PI * ROWS - 0.5, (Math.atan2(x, z) / (2 * Math.PI) + 0.5) * COLS - 0.5];
    for (const i of new Set(index.subarray(from, from + n))) { const x = at(root, i, 0) - MIDDLE[0]!, y = at(root, i, 1) - MIDDLE[1]!, z = at(root, i, 2) - MIDDLE[2]!, l = Math.hypot(x, y, z), [a, b] = cell(x, y, z, l), o = Math.max(0, Math.min(ROWS - 1, Math.round(a))) * COLS + ((Math.round(b) + COLS) % COLS); skull[o]! += l; held[o]!++; }
    const size = (x: number, y: number, z: number, l: number): number => {
      const [a, b] = cell(x, y, z, l), a0 = Math.floor(a), b0 = Math.floor(b); let sum_ = 0, w_ = 0;
      for (let i = 0; i < 2; i++) for (let j = 0; j < 2; j++) { const o = Math.max(0, Math.min(ROWS - 1, a0 + i)) * COLS + ((b0 + j + COLS) % COLS), w = held[o] ? (i ? a - a0 : 1 - a + a0) * (j ? b - b0 : 1 - b + b0) : 0; if (w) { sum_ += (skull[o]! / held[o]!) * w; w_ += w; } }
      return w_ > 0.05 ? sum_ / w_ : 0;
    };
    // Onde o degradê já raspou (fadeAt, em players.ts), não nasce mecha.
    const shaved = 0.03 * smooth(0.75, 1, cut.fade);
    for (let c = 0; c < count; c++) {
      const want = roll() * total; let lo = 0, hi = sum.length - 1; while (lo < hi) { const m = (lo + hi) >> 1; if (sum[m]! < want) lo = m + 1; else hi = m; }
      let u = roll(), v = roll(); if (u + v > 1) { u = 1 - u; v = 1 - v; }
      const share = [1 - u - v, u, v]; let high = 0;
      for (let k = 0; k < 3; k++) { p[k] = 0; q[k] = 0; for (let j = 0; j < 3; j++) { const i = index[from + lo * 3 + j]!; p[k]! += at(root, i, k) * share[j]!; q[k]! += at(tip, i, k) * share[j]!; } }
      let far = 0; for (let k = 0; k < 3; k++) { out[k] = p[k]! - MIDDLE[k]!; far += out[k]! ** 2; } far = Math.sqrt(far);
      for (let k = 0; k < 3; k++) { out[k]! /= far; high += (q[k]! - p[k]!) * out[k]!; }
      // A camada já vem penteada: a mecha segue para onde ela deita.
      const up = smooth(0.55, 0.9, out[1]!), brow = smooth(0.35, 0.8, out[2]!), fringe = cut.fringe ?? 0, lift = (cut.lift ?? 0) * brow, sweep = (cut.sweep ?? 0) * up;
      // Poucos fios soltos caem na testa: finos e curtos, para não virarem pontas grossas.
      const falls = brow > 0.4 && roll() < (curly ? 0.35 : lift > 0.2 ? 0.05 : 0.12), wisp = falls && !curly ? 0.45 : fringe && brow > 0.3 ? 0.7 : 1;
      way[0] = sweep * (p[0]! > -0.032 ? 1.2 : -0.8) + (roll() - 0.5) * 0.9; way[1] = -(1 - up) * 1.0 - (falls ? 0.9 : 0); way[2] = up * (fringe ? (p[2]! > 0.0 ? 1 : -1) : -1) * (1 - sweep * 0.6) + (roll() - 0.5) * 0.3;
      if (fringe && brow > 0.3) { way[0] = 0.75 + (roll() - 0.5) * 0.35; way[1] = -0.75; way[2] = 0.35; } if (lift > 0.2) { way[0]! *= 0.2; way[1] = way[1]! * (1 - 0.7 * lift) + 0.12 * lift; way[2]! -= 1.3 * lift; }
      // Perto do degradê as mechas rareiam e encurtam aos poucos: sem isso o topo termina num degrau.
      const grown = cut.fade > 0.5 && brow < 0.1 ? smooth(1.672 + shaved, 1.752 + shaved * 0.6, p[1]!) : 1, thin = grown < 1 && smooth(0.35, 0.95, grown) < ((c * 0.618) % 1) ? 0 : smooth(0.3, 1, grown);
      const length = (0.35 + 0.65 * thin) * Math.min(curly ? 0.022 : 0.05, Math.max(0.011, high * (curly ? 1.6 : 2.6))) * (0.75 + 0.55 * roll()) * (falls && !curly ? 0.6 : fringe && brow > 0.3 ? 0.95 : 1), wide = (curly ? 0.0029 : 0.0062) * (few ? 1.35 : 1) * wisp * (0.7 + 0.6 * roll()) * (thin > 0.05 ? 0.45 + 0.55 * thin : 0), turn = (roll() < 0.5 ? -1 : 1) * (6 + 4 * roll()), start = roll() * 6.28, mark = roll(), rise = high * ((curly ? 0.78 : 0.9) + (curly ? 0.20 : lift > 0.2 ? 0.12 : cut.lift ? 0.18 : 0.4) * roll() ** 2), wave = curly * (0.0028 + 0.0026 * roll());
      const now = [p[0]!, p[1]!, p[2]!], born = size(p[0]! - MIDDLE[0]!, p[1]! - MIDDLE[1]!, p[2]! - MIDDLE[2]!, far);
      for (let s = 0; s <= STEPS; s++) {
        const t = s / STEPS; let r = 0, d = 0, w = 0;
        for (let k = 0; k < 3; k++) { out[k] = now[k]! - MIDDLE[k]!; r += out[k]! ** 2; } r = Math.sqrt(r); for (let k = 0; k < 3; k++) { out[k]! /= r; d += way[k]! * out[k]!; }
        const flat = way.map((x, k) => x - d * out[k]!); w = Math.hypot(...flat) || 1; for (let k = 0; k < 3; k++) flat[k]! /= w;
        side[0] = flat[1]! * out[2]! - flat[2]! * out[1]!; side[1] = flat[2]! * out[0]! - flat[0]! * out[2]!; side[2] = flat[0]! * out[1]! - flat[1]! * out[0]!;
        // Nasce em pé, dobra e deita; a ponta do liso volta para perto da camada.
        const above = rise * (lift > 0.2 ? Math.sin(Math.min(1, t * 1.5) * 1.57) * (0.9 - 0.8 * t * t) : Math.sin(Math.min(1, t * 1.7) * 1.57) * (1 - (curly ? 0.18 : 0.05) * t * t)), a = start + turn * t, sx = Math.cos(a) * wave * smooth(0, 0.4, t), sy = Math.sin(a) * wave * smooth(0, 0.4, t), thin = wide * (1 - 0.85 * t * t);
        for (let e = 0; e < 2; e++) {
          const i = (c * SIDE + s * 2 + e), h = (e - 0.5) * 2 * thin;
          for (let k = 0; k < 3; k++) { pos[i * 3 + k] = now[k]! + out[k]! * (above + sy) + side[k]! * (h * (1 - 0.6 * curly * Math.abs(Math.sin(a))) + sx) + out[k]! * h * 0.6 * curly * Math.sin(a); nor[i * 3 + k] = out[k]! + side[k]! * (e - 0.5) * 0.9 + flat[k]! * 0.25 * (t - 0.3); dir[i * 3 + k] = flat[k]! + out[k]! * (0.6 - t) * 0.8; }
          strip[i * 4] = e; strip[i * 4 + 1] = t; strip[i * 4 + 2] = mark; strip[i * 4 + 3] = up > 0.2 ? 1 : -1;
        }
        for (let k = 0; k < 3; k++) now[k]! += (flat[k]! * length) / STEPS;
        let l = 0; for (let k = 0; k < 3; k++) l += (now[k]! - MIDDLE[k]!) ** 2; l = Math.sqrt(l); const here = born ? size(now[0]! - MIDDLE[0]!, now[1]! - MIDDLE[1]!, now[2]! - MIDDLE[2]!, l) : 0; l = (here ? far + here - born : r) / l; for (let k = 0; k < 3; k++) now[k] = MIDDLE[k]! + (now[k]! - MIDDLE[k]!) * l;
      }
    }
    g.setDrawRange(0, count * STEPS * 6);
    for (const name of ['position', 'normal', 'along', 'strip']) g.getAttribute(name).needsUpdate = true;
  }
  dispose(): void { this.geometry.dispose(); this.material.dispose(); }
}
