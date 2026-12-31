/** Os 22 jogadores em campo: uma malha só, com a cor de cada parte decidida no desenho, e o corpo e o rosto de cada um esculpidos na hora de vestir. */
import { Bone, BufferAttribute, BufferGeometry, CanvasTexture, Color, DoubleSide, FrontSide, InstancedBufferAttribute, InstancedBufferGeometry, Matrix4, MeshStandardMaterial, Object3D, Skeleton, SkinnedMesh, Sphere, SRGBColorSpace, Texture, Vector3, Vector4, type IUniform, Vector2 } from 'three';
import type { Measure, PlayerAsset } from './asset.ts';
import { hasLocks, Locks } from './locks.ts';
import type { Kit } from './kit.ts';
import { underRoof, type Opening } from './light.ts';
import { SKINS, type Look } from './look.ts';
import type { Motion } from './motion.ts';
import { Sculptor } from './sculpt.ts';

const VERTEX = /* glsl */ `
attribute float region; attribute vec3 rest;
varying vec3 vRest; varying vec3 vRestN; varying float vRegion; varying vec2 vAtlas;`;
/** Camadas de fios, só de perto. */
const LAYERS = 24;
const FRAGMENT = /* glsl */ `
#define THIRD vec2(1.0 / 3.0, 1.0)
#define RELIEF -1.0
// Quanto da cor da pele fica: medido em peles escaneadas, menos laranja que a paleta.
#define FLUSH mix(0.70, 0.60, uDark)
uniform sampler2D uAtlas, uNames, uCloth, uFace, uFields, uLines; uniform vec4 uName; uniform vec3 uSkin, uGlove, uHair, uShirt, uTrim, uInk, uEdge, uShorts, uSocks, uBoots, uEye, uBrows, uTips, uJaw; uniform vec4 uCut, uBeard; uniform int uPattern; uniform float uSock, uKeeper, uDark, uBrow, uRows, uSeed, uAge, uLong, uSweep; uniform vec4 uLid, uArch; uniform vec2 uLine;
// A barba pode ter cor própria (quem descolore só o cabelo).
vec3 maneAt(vec3 p) { return mix(uHair, uJaw, (1.0 - smoothstep(1.650, 1.680, p.y)) * smoothstep(0.0, 0.03, p.z)); }
varying vec3 vRest; varying vec3 vRestN; varying float vRegion; varying vec2 vAtlas; varying vec2 vHollow;
float grain(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float noise(vec3 x) {
  vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(grain(i), grain(i + vec3(1, 0, 0)), f.x), mix(grain(i + vec3(0, 1, 0)), grain(i + vec3(1, 1, 0)), f.x), f.y), mix(mix(grain(i + vec3(0, 0, 1)), grain(i + vec3(1, 0, 1)), f.x), mix(grain(i + vec3(0, 1, 1)), grain(i + vec3(1, 1, 1)), f.x), f.y), f.z);
}
/** Degradê: quanto mais forte, mais alto os lados ficam raspados. */
float fadeAt(float y) { float up = 0.030 * smoothstep(0.75, 1.0, uCut.y); return smoothstep(1.672 + up, 1.752 + up * 0.6, y); }
/** Entradas: o recuo é maior nas têmporas do que no meio da testa. */
vec3 throat(vec3 p) {
  vec3 c = uSkin * 0.74 * mix(vec3(1.0, 0.955, 0.94), vec3(1.0, 0.97, 0.96), uDark); c = mix(vec3(dot(c, vec3(0.30, 0.59, 0.11))), c, FLUSH) * vec3(1.0, 0.985, 1.04);
  c *= mix(vec3(0.93, 0.95, 1.0), vec3(1.0), uDark);
  return c * mix(vec3(1.0), vec3(0.70, 0.62, 0.60), smoothstep(1.50, 1.56, p.y) * (1.0 - smoothstep(1.62, 1.66, p.y)) * smoothstep(0.0, 0.05, p.z) * (1.0 - smoothstep(0.05, 0.10, abs(p.x))) * 0.7);
}
float recess(vec3 p) { return mix(uLine.x, uLine.y, smoothstep(0.012, 0.045, abs(p.x))) * smoothstep(0.09, 0.11, p.z) + (uCut.x + 0.0045) * smoothstep(0.09, 0.14, p.z + 0.03 * smoothstep(0.03, 0.05, abs(p.x))) * mix(0.75, 1.0, smoothstep(0.012, 0.040, abs(p.x))) + 0.0055 * smoothstep(0.070, 0.095, p.z) * smoothstep(0.036, 0.052, abs(p.x)) * (1.0 - smoothstep(0.062, 0.072, abs(p.x))) + (0.0055 * (noise(vec3(p.x * 95.0, uSeed * 7.3, 7.0)) - 0.5) + 0.0060 * (noise(vec3(p.x * 34.0 + 3.0, uSeed * 5.1, 2.0)) - 0.5)) * smoothstep(0.09, 0.11, p.z); }
/** Quanto cabelo há no ponto, de 0 a 1: fields.r é a distância da linha; uCut traz recuo, degradê, cobertura e crespo. */
float hairiness(vec3 p, float line) {
  float inside = (line - 0.5) / 8.0 - recess(p) + 0.005 * (noise(p * vec3(110.0, 60.0, 60.0)) - 0.5), high = fadeAt(p.y);
  float bare = uCut.x > 0.0 && uCut.z < 1.0 ? smoothstep(1.765, 1.79, p.y) * smoothstep(-0.02, 0.05, p.z) : 0.0;
  return smoothstep(-0.003, 0.006, inside) * mix(1.0, high, uCut.y) * mix(uCut.z, uCut.z * 0.55, bare);
}
/** Fio liso ou crespo: claro e escuro em volta de 1. */
float strands(vec3 p) {
#ifdef LITE
  return 0.5;
#else
  float straight = noise(vec3(p.x * 900.0, p.y * 130.0, p.z * 170.0)) * 0.6 + noise(vec3(p.x * 340.0, p.y * 50.0, p.z * 60.0)) * 0.4, curly = noise(p * 620.0) * 0.5 + noise(p * 260.0) * 0.5;
  float row = abs(fract(atan(p.x, p.y - 1.69) * 4.6) - 0.5), braid = smoothstep(0.03, 0.4, row) * (0.65 + 0.35 * sin(p.z * 700.0 + p.y * 500.0 + sign(fract(atan(p.x, p.y - 1.69) * 4.6) - 0.5) * 1.5));
  return mix(mix(straight, curly, uCut.w), braid, uRows * 0.8);
#endif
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
vec3 tone = uSkin * 0.78 * tint; tone = mix(vec3(dot(tone, vec3(0.30, 0.59, 0.11))), tone, FLUSH) * vec3(1.0, 0.985, 1.04); float rough = 0.52; float bump = 0.0; float veil = 1.0, glint = 0.0; vec2 slope = vec2(0.0);
if (part == 6 || part == 4) {
  // Rosto: a textura traz a pele clara à esquerda e a escura à direita; a cor é a do jogador.
  vec3 f = texture2D(uFields, vAtlas).rgb, d = mix(texture2D(uFace, vAtlas * vec2(0.5, 1.0)).rgb, texture2D(uFace, vAtlas * vec2(0.5, 1.0) + vec2(0.5, 0.0)).rgb, uDark) * 2.0;
  float thread = strands(vRest), much = hairiness(vRest, f.r), beard = (f.g - 0.5) / 20.0 + 0.0045 * step(0.0005, uBeard.y) * smoothstep(0.05, 0.08, vRest.z);
  float chin = (1.0 - smoothstep(0.55, 1.12, length(vec2(vRest.x / (0.024 - 0.20 * max(0.0, vRest.y - 1.588)), (vRest.y - 1.586) / 0.026)) + 0.35 * (noise(vRest * 420.0) - 0.5))) * smoothstep(0.1, 0.12, vRest.z), lip = smoothstep(1.617, 1.622, vRest.y) * (1.0 - smoothstep(1.648, 1.656, vRest.y)) * (1.0 - smoothstep(0.03, 0.036, abs(vRest.x))) * smoothstep(0.08, 0.10, vRest.z);
  float rough_ = smoothstep(-0.003, mix(0.016, 0.026, step(0.0005, uBeard.y)), beard + (uBeard.y > 0.0005 ? 0.004 * (noise(vRest * 320.0) - 0.3) : 0.0)) * mix(uBeard.x * mix(1.0, chin, uBeard.z), uBeard.w, lip);
  if (part == 4) {
    bool jaw = vRegion > 4.2; if (!jaw && uLong < 0.002) discard; // Cabeça raspada é só pintura.
#ifdef FUR
    // Camadas da pele até a ponta: em cada uma sobram menos fios, e os de dentro ficam na sombra dos de fora.
    // O bigode é curto demais para ter volume: fica pintado na pele, fio a fio.
    float there = jaw ? rough_ * (1.0 - lip * (1.0 - smoothstep(0.024, 0.032, abs(vRest.x)))) : much;
    // Penteado: o fio nasce num ponto e a ponta cai mais atrás e mais embaixo; crespo cresce reto.
    vec3 lean = jaw ? vec3(0.0, -0.004, 0.0) : (vec3(sign(vRest.x) * 0.10, -0.45, -1.0) + uSweep * smoothstep(1.735, 1.76, vRest.y) * vec3(smoothstep(-0.040, -0.026, vRest.x) * 3.0 - 1.4, 0.0, 0.7)) * uLong * 1.5 * (1.0 - 0.85 * uCut.w), q = vRest - lean * vLayer;
    // Crespo alto: o cacho muda também da raiz à ponta; sem isso as camadas repetem o mesmo desenho e viram espetos.
    if (!jaw) q += vRestN * vLayer * 0.055 * uCut.w * smoothstep(0.0165, 0.022, uLong);
    float wild = mix(noise(vec3(q.x * 1700.0, q.y * 260.0, q.z * 330.0)) * 0.6 + noise(vec3(q.x * 640.0, q.y * 100.0, q.z * 130.0)) * 0.4, noise(q * 1350.0) * 0.6 + noise(q * 480.0) * 0.4, jaw ? max(0.55, uCut.w) : uCut.w);
    // Fio liso anda em mechas: umas acabam antes das outras, e entre elas fica sombra. É o que separa cabelo penteado de escova.
    float lock_ = noise(vec3(q.x * 210.0 + noise(q * 60.0) * 1.6, q.y * 34.0, q.z * 40.0)) * 0.65 + noise(vec3(q.x * 520.0, q.y * 70.0, q.z * 85.0)) * 0.35, flat_ = jaw ? 0.0 : 1.0 - smoothstep(0.25, 0.6, uCut.w);
    // Cacho solto: bolas de fio com sombra entre elas.
    float ring = jaw ? 0.0 : (1.0 - flat_) * smoothstep(0.0105, 0.0125, uLong) * (1.0 - uRows); vec3 curl_ = q + 0.004 * vec3(noise(vRest * 150.0), noise(vRest * 150.0 + 9.0), noise(vRest * 150.0 + 21.0)); lock_ = mix(lock_, smoothstep(0.0, 0.42, abs(noise(curl_ * 150.0) - 0.5) * 2.0) * 0.8 + noise(vRest * 520.0) * 0.2, step(0.01, ring)); flat_ = max(flat_, ring);
    // Na testa os fios rareiam aos poucos: perto da linha só sobram alguns, finos e claros, que deixam ver a pele.
    float front = jaw ? 1.0 : smoothstep(-0.001, 0.024, (f.r - 0.5) / 8.0 - recess(vRest) + 0.007 * (noise(vec3(vRest.x * 420.0, 1.0, 2.0)) - 0.5));
    float thin = 0.18 + 0.85 * front - noise(vec3(q.x * 3400.0, q.y * 420.0, q.z * 420.0)); if (thin < -0.12) discard;
    float need = mix(jaw ? 0.26 : 0.10, jaw ? 0.72 : 0.64, vLayer) * mix(1.0, 0.72, flat_) + flat_ * smoothstep(0.35, 1.0, vLayer) * smoothstep(0.62, 0.30, lock_) * 0.75 + (1.0 - smoothstep(0.1, 0.95, there)) * (jaw ? 1.35 : 1.05);
    // Cabelo raspado à máquina: o couro cabeludo aparece entre os fios, mais em uns pontos que em outros.
    if (!jaw) need += (1.0 - smoothstep(0.004, 0.010, uLong)) * (0.10 + 0.30 * noise(vRest * 75.0 + uSeed * 9.0)) * smoothstep(0.0, 0.5, vLayer + 0.2) + step(uLong, 0.002) * 0.45;
    // A beirada do fio some aos poucos dentro do ponto da tela, em vez de serrilhar.
    float sharp = clamp(fwidth(vRest.x) * 900.0 + fwidth(vRest.y) * 300.0, 0.05, 0.18); veil = clamp((wild - need) / sharp + 0.95, 0.0, 1.0) * clamp(thin / 0.12 + 0.8, 0.0, 1.0);
    if (veil < 0.08 || (jaw && uBeard.y < 0.0005)) discard;
    vec3 dye = jaw ? uJaw : mix(uHair, uTips, smoothstep(0.35, 0.85, vLayer) * smoothstep(1.735, 1.765, vRest.y) * smoothstep(-0.03, 0.05, vRest.z) * smoothstep(0.35, 0.62, lock_));
    tone = dye * mix(jaw ? 0.55 : 0.30, jaw ? 1.40 : 1.25, vLayer) * mix(0.30 + 1.35 * wild, (0.62 + 0.62 * wild) * mix(0.55 + 0.9 * lock_, 0.14 + 3.4 * lock_ * lock_, ring), flat_) * mix(1.15, 1.0, front); tone *= mix(vec3(1.10, 0.97, 0.90), vec3(1.0), smoothstep(0.02, 0.08, dot(dye, vec3(0.33)))); rough = 0.82; bump = wild * 1.6;
#else
    float there = jaw ? rough_ : much, fray = noise(vRest * (jaw ? 1500.0 : 1100.0));
    if (there < 0.32 + 0.5 * fray || (jaw && uBeard.y < 0.0005)) discard;
    // Fundo dos fios mais escuro que a ponta.
    tone = maneAt(vRest) * (0.45 + 1.05 * thread); rough = 0.7; bump = thread;
#endif
    // Entre uma trança e outra aparece o couro cabeludo; na nuca, onde ela pende, só sombra.
    if (!jaw) tone = mix(tone, mix(uHair * 0.25, uSkin * 0.45, smoothstep(1.68, 1.71, vRest.y)), uRows * (1.0 - smoothstep(0.02, 0.09, abs(fract(atan(vRest.x, vRest.y - 1.69) * 4.6) - 0.5))));
  } else {
#ifdef LITE
    // Sem placa de vídeo ninguém chega perto: rosto simples, que se prepara muito mais depressa.
    float lips = 1.0 - smoothstep(0.75, 1.1, length(vec2(vRest.x / 0.0265, (vRest.y - 1.6135) / 0.0105)));
    tone = uSkin * 0.78 * d * mix(vec3(1.0), vec3(1.0, 0.76, 0.76), lips);
    tone = mix(tone, maneAt(vRest), clamp(max(much * 0.93, rough_ * 0.8), 0.0, 1.0)); tone = mix(tone, uBrows, clamp(smoothstep(0.42 - 0.40 * uBrow, 0.62 - 0.42 * uBrow, f.b), 0.0, 0.9)); rough = 0.6;
#else
    float ax = abs(vRest.x), clip_ = length(vec2((ax - 0.0303) / 0.0165, (vRest.y - 1.687) / 0.0075));
    float photo = (texture2D(uLines, vAtlas * THIRD).r - 0.502) * 2.0, fine = photo * (0.20 + 0.62 * uAge * uAge), pore = noise(vRest * 1500.0) - 0.5;
    // Perto da emenda do pescoço, as duas peles vão para o mesmo tom liso.
    float neck = (1.0 - smoothstep(1.628, 1.672, vRest.y)) * (1.0 - smoothstep(0.095, 0.125, vRest.z));
    // Sangue mais perto da pele nas bochechas, no nariz e nas orelhas; olheira; manchas largas, diferentes em cada um.
    float cheek = exp(-pow(length(vec2((ax - 0.043) / 0.024, (vRest.y - 1.655) / 0.02)), 2.0)) * smoothstep(0.08, 0.12, vRest.z), nose = exp(-pow(length(vec2(vRest.x / 0.016, (vRest.y - 1.65) / 0.014)), 2.0)) * smoothstep(0.155, 0.17, vRest.z), ear = smoothstep(0.074, 0.084, ax) * smoothstep(1.63, 1.65, vRest.y), under = exp(-pow(length(vec2((ax - 0.029) / 0.017, (vRest.y - 1.674) / 0.007)), 2.0)) * smoothstep(0.1, 0.13, vRest.z);
    float patches = noise(vRest * 70.0 + uSeed * 37.0) * 0.6 + noise(vRest * 210.0 + uSeed * 11.0) * 0.4 - 0.5, red = (cheek * 0.6 + nose * 0.45 + ear * 0.7) * (0.6 + 0.8 * fract(uSeed * 7.0));
    vec3 skin = mix(d, vec3(0.97, 0.94, 0.87), neck);
    skin *= mix(vec3(1.0), mix(vec3(1.05, 0.82, 0.78), vec3(1.05, 0.9, 0.86), uDark), clamp(red, 0.0, 1.0) * 0.75) * mix(vec3(1.0), vec3(0.86, 0.80, 0.84), under * (0.12 + 0.75 * uAge));
    skin *= 1.0 + (patches * vec3(0.10, 0.16, 0.18) + fine * vec3(0.95, 1.2, 1.3) + pore * 0.09) * (1.0 - neck);
    // Três faixas do rosto: testa dourada, meio corado, queixo mais frio. O sol pega mais no alto da testa, no nariz e nas maçãs.
    float brow_ = smoothstep(1.700, 1.722, vRest.y), low_ = 1.0 - smoothstep(1.600, 1.632, vRest.y), front_ = smoothstep(0.06, 0.12, vRest.z), sunny = clamp(cheek * 0.7 + nose * 0.8 + brow_ * front_ * 0.6, 0.0, 1.0);
    skin *= mix(vec3(1.0), vec3(1.03, 1.0, 0.90), brow_ * front_ * 0.8) * mix(vec3(1.0), vec3(0.90, 0.93, 0.95), low_ * front_ * 0.8) * mix(vec3(1.0), vec3(0.92, 0.80, 0.74), sunny * (0.25 + 0.55 * fract(uSeed * 23.0)) * (1.0 - 0.6 * uDark));
    // Manchas largas e sardas de sol, mais em uns do que em outros.
    float blot = noise(vRest * 38.0 + uSeed * 61.0) - 0.5, freck = smoothstep(0.70, 0.86, noise(vRest * 560.0 + uSeed * 19.0)) * clamp(cheek + nose, 0.0, 1.0) * step(0.6, fract(uSeed * 41.0)) * (1.0 - uDark);
    skin *= (1.0 + blot * vec3(0.10, 0.17, 0.20)) * mix(vec3(1.0), vec3(0.74, 0.62, 0.55), freck * 0.55);
    // Pintas: poucas, em lugares que saem do código de cada um.
    vec3 cell = floor(vRest * 62.0), inside_ = fract(vRest * 62.0) - 0.5; float luck = grain(cell + uSeed * 91.0), mole = step(0.972, luck) * (1.0 - smoothstep(0.05, 0.10, length(inside_ - (vec3(luck * 71.0, luck * 37.0, luck * 53.0) - floor(vec3(luck * 71.0, luck * 37.0, luck * 53.0)) - 0.5) * 0.5)));
    skin *= mix(vec3(1.0), vec3(0.42, 0.33, 0.3), mole * 0.7);
    // Sombra de contato: a luz não chega ao fundo da órbita, ao lado das asas do nariz, às narinas e debaixo do lábio.
    #define PIT(px, py, sx, sy) exp(-pow((ax - (px)) / (sx), 2.0) - pow((vRest.y - (py)) / (sy), 2.0))
    float fore = smoothstep(0.10, 0.13, vRest.z), pit = PIT(0.0165, 1.691, 0.0070, 0.0090) * 0.55 + PIT(0.032, 1.6955, 0.017, 0.0045) * 0.40 + PIT(0.030, 1.6765, 0.014, 0.0040) * (0.06 + 0.26 * uAge) + PIT(0.0205, 1.6435, 0.0028, 0.0075) * 0.25 + PIT(0.0, 1.6325, 0.013, 0.0035) * 0.35 + PIT(0.0, 1.5995, 0.015, 0.0035) * 0.40 + PIT(0.0285 + (1.64 - vRest.y) * 0.35, 1.632, 0.0028, 0.011) * 0.40 * uAge * uAge;
    skin *= mix(vec3(1.0), vec3(0.50, 0.40, 0.38), clamp((1.0 - 0.6 * smoothstep(0.0009, 0.0035, fwidth(vRest.y))) * (pit * 1.35 + PIT(0.0115, 1.668, 0.0040, 0.016) * 0.08 + PIT(0.0072, 1.6395, 0.0036, 0.0022) * 0.9) * fore, 0.0, 1.0));
    // Relevo próprio: o que afunda neste rosto escurece e avermelha, o que salta clareia.
    float sunk = clamp(vHollow.x * 0.8 + vHollow.y * 0.55, -1.0, 1.0) * mix(1.0, 0.5, smoothstep(1.632, 1.645, vRest.y) * (1.0 - smoothstep(0.022, 0.030, ax))) * (1.0 - neck) * smoothstep(1.56, 1.60, vRest.y);
    skin *= mix(vec3(1.0), vec3(0.50, 0.37, 0.32), max(0.0, sunk)) * (1.0 + 0.16 * max(0.0, -sunk));
    // Debaixo do queixo a luz quase não chega.
    skin *= mix(vec3(1.0), vec3(0.55, 0.47, 0.44), smoothstep(1.578, 1.562, vRest.y - 0.18 * (0.13 - vRest.z)) * smoothstep(-0.02, 0.05, vRest.z) * 0.75);
    // Barba feita: sombra fria no queixo e no maxilar de todo adulto, mais forte em quem tem o cabelo escuro.
    skin *= mix(vec3(1.0), vec3(0.84, 0.87, 0.90), smoothstep(-0.002, 0.014, beard) * (1.0 - uDark) * (0.35 + 0.65 * fract(uSeed * 13.0)));
    tone = uSkin * mix(vec3(0.70, 0.685, 0.70), vec3(0.95, 0.93, 0.95), uDark) * skin; tone = mix(vec3(dot(tone, vec3(0.30, 0.59, 0.11))), tone, FLUSH) * vec3(1.0, 0.985, 1.04);
    float mouth = length(vec2(vRest.x / 0.0262, (vRest.y - 1.6138) / (vRest.y > 1.6138 ? 0.0116 : 0.0112))), lips = (1.0 - smoothstep(0.72, 1.12, mouth)) * smoothstep(0.13, 0.14, vRest.z);
    tone *= mix(vec3(1.0), mix(vec3(1.02, 0.76, 0.76), vec3(1.0, 0.78, 0.8), uDark) * (0.92 + 0.22 * noise(vec3(vRest.x * 1500.0, vRest.y * 160.0, 3.0))) * (vRest.y > 1.6142 ? vec3(0.68, 0.61, 0.61) : vec3(0.74, 0.63, 0.63)), lips);
    // Boca fechada: a linha entre os lábios fica na sombra.
    tone *= 1.0 - 0.60 * exp(-pow((vRest.y - 1.6142 - 0.0006 * cos(vRest.x * 130.0)) / 0.0007, 2.0)) * (1.0 - smoothstep(0.022, 0.028, ax)) * smoothstep(0.13, 0.14, vRest.z);
    float within = (1.0 - smoothstep(-0.0012, 0.0002, vRest.z - 0.1580 + 17.0 * vRest.x * vRest.x)) * smoothstep(1.6115, 1.6126, vRest.y) * (1.0 - smoothstep(1.6162, 1.6172, vRest.y)) * smoothstep(0.13, 0.14, vRest.z) * (1.0 - smoothstep(0.024, 0.027, ax));
    tone *= 1.0 - 0.75 * within;
    // Rosto de atleta tem pouca gordura: sombra abaixo do osso da bochecha, na têmpora e na quina do maxilar, e osso mais claro.
    float hollow = exp(-pow(length(vec2((ax - 0.047) * 0.80 + (vRest.y - 1.640) * 0.60, 0.0)) / 0.0125, 2.0) - pow(((vRest.y - 1.640) * 0.80 - (ax - 0.047) * 0.60) / 0.024, 2.0)) * smoothstep(0.03, 0.07, vRest.z);
    float bone = exp(-pow((ax - 0.050) / 0.015, 2.0) - pow((vRest.y - 1.6665 - (ax - 0.050) * 0.35) / 0.0065, 2.0)) * smoothstep(0.05, 0.08, vRest.z);
    float corner = smoothstep(1.617, 1.596, vRest.y - max(0.0, ax - 0.03) * 0.55) * smoothstep(0.012, 0.034, ax) * smoothstep(0.02, 0.05, vRest.z), temple = exp(-pow((ax - 0.066) / 0.012, 2.0) - pow((vRest.y - 1.712) / 0.016, 2.0));
    tone *= mix(vec3(1.0), vec3(0.66, 0.60, 0.58), clamp(hollow * (0.30 + 0.40 * uAge) + corner * 0.60 + temple * 0.32, 0.0, 0.9)) * (1.0 + 0.10 * bone);
    tone = mix(tone, throat(vRest), neck);
    // Cílios: escuros e cerrados em cima, ralos embaixo.
    float lid = smoothstep(0.1, 0.12, vRest.z) * (1.0 - smoothstep(0.55, 0.95, clip_)), above = smoothstep(1.6865, 1.6885, vRest.y);
    // De longe um pixel cobre a pálpebra inteira: cílio e sombra cheios virariam uma venda.
    float near_ = 1.0 - 0.75 * smoothstep(0.0009, 0.0035, fwidth(vRest.y));
    // Cerrado só rente ao olho; dali para cima é pele na sombra, quente, e não cinza.
    float lash = 1.0 - smoothstep(0.36, 0.64, clip_ + 0.20 * (noise(vec3(ax * 2600.0, 3.0, 1.0)) - 0.5));
    tone *= mix(vec3(1.0), mix(vec3(0.76, 0.66, 0.63), vec3(0.62, 0.50, 0.46), above), lid * near_) * (1.0 - lash * lid * mix(0.10, 0.82, above) * near_);
    // Dobra da pálpebra: funda em uns, quase nenhuma em outros; a altura dela também muda.
    float fold = 1.6955 + 0.0022 * uLid.y, crease = exp(-pow((vRest.y - fold + 9.0 * (ax - 0.029) * (ax - 0.029)) / 0.0011, 2.0)) * (1.0 - smoothstep(0.013, 0.018, abs(ax - 0.030))) * smoothstep(0.1, 0.12, vRest.z);
    tone *= mix(vec3(1.0), vec3(0.44, 0.34, 0.32), crease * (0.35 + 0.65 * uLid.x) * near_);
    // Pálpebra de cima mais escura ou mais clara que a pele em volta, e bolsa embaixo.
    float hood = exp(-pow(length(vec2((ax - 0.030) / 0.015, (vRest.y - 1.6935) / 0.0036)), 2.0)) * smoothstep(0.1, 0.12, vRest.z); tone *= 1.0 - hood * 0.30 * uLid.z;
    // Raiz do cabelo e da barba pintada na pele: fios soltos na borda, em vez de uma linha.
    float strand = noise(vec3(vRest.x * 1300.0, vRest.y * 260.0, vRest.z * 420.0)), root = mix(noise(vRest * 1700.0), noise(vec3(vRest.x * 1500.0, vRest.y * 380.0, vRest.z * 900.0)), step(0.9, uBeard.x) * step(uBeard.y, 0.0005) * 0.75), dots = mix(0.72 + 0.56 * root, 0.9 + 0.2 * root, step(0.9, uBeard.x) * step(uBeard.y, 0.0005));
    float line_ = (f.r - 0.5) / 8.0 - recess(vRest), loose = smoothstep(-0.006, 0.002, line_) * mix(smoothstep(0.35, 0.8, strand), 1.0, smoothstep(-0.002, 0.004, line_)) * uCut.z * mix(1.0, fadeAt(vRest.y), uCut.y) * mix(0.85, 0.40, step(uLong, 0.002));
    // Raiz: a pele escurece em degradê até a cor do cabelo, antes da linha. Sem isso a testa clara aparece em dentes entre os fios.
    // Do lado raspado a borda da têmpora é um degradê largo, e a pele aparece entre os fios.
    float side_ = uCut.y * smoothstep(0.050, 0.066, ax) * (1.0 - smoothstep(1.745, 1.775, vRest.y));
    tone = mix(tone, uHair * 0.7, mix(mix(0.66 + 0.16 * strand, 0.88, smoothstep(0.004, 0.010, uLong)), 0.62 + 0.20 * strand, side_) * smoothstep(-0.0065, mix(0.0035, 0.020, side_), line_ + 0.0035 * (strand - 0.5)) * step(0.0005, uLong) * mix(1.0, pow(fadeAt(vRest.y + 0.016), 0.6), uCut.y) * mix(1.0, 0.55, step(uLong, 0.002)));
    tone *= mix(1.0, mix(0.5, 0.78, side_), smoothstep(-0.011, mix(0.001, 0.018, side_), line_) * mix(0.75, 1.0, smoothstep(0.003, 0.011, uLong)) * step(0.0005, uLong) * uCut.z);
    // Degradê: dos lados o cabelo vai ficando curto, até virar sombra, antes de sumir perto da orelha.
    // Cabeça raspada: só a sombra da raiz sobre a pele.
    float sides = max(much * mix(1.0, 0.45, step(uLong, 0.002)), smoothstep(-0.003, 0.006, line_) * uCut.z * uCut.y * 0.78 * smoothstep(1.655, 1.705, vRest.y));
    float burn = exp(-pow((vRest.z - 0.040 - (1.70 - vRest.y) * 0.05) / 0.0125, 2.0)) * smoothstep(0.055, 0.066, ax) * smoothstep(1.638, 1.675, vRest.y) * (1.0 - smoothstep(1.715, 1.735, vRest.y)) * uCut.z;
    sides = max(sides, burn * mix(0.85, 0.5, uCut.y) * (0.45 + 0.75 * strand));
    float shadow_ = smoothstep(-0.004, 0.012, beard) * (uBeard.x > 0.0 || uBeard.w > 0.0 ? 0.0 : 0.16);
    float cover = clamp(max(max(sides * 0.93 * smoothstep(0.70 - 1.1 * smoothstep(-0.005, 0.007, line_), 0.95 - 0.95 * smoothstep(-0.005, 0.007, line_), strand), loose), max(rough_ * 0.95 * mix(1.0, smoothstep(0.25, 0.75, root), uBeard.y > 0.0005 ? 0.45 : uBeard.x > 0.9 ? 0.25 : 0.55), shadow_)) * dots, 0.0, 1.0);
    // Bigode: fios que descem do nariz e abrem para os lados, ralos no meio e nas pontas.
    float whisk = noise(vec3((ax - (1.63 - vRest.y) * 0.7 * smoothstep(0.0, 0.012, ax)) * 2300.0, vRest.y * 260.0, 7.0)) * 0.7 + root * 0.3, styled = lip * (uBeard.x > 0.0 && uBeard.x < 0.9 && uBeard.y < 0.0005 ? 0.0 : 1.0), tash = lip * uBeard.w * smoothstep(0.13, 0.14, vRest.z) * smoothstep(1.6205, 1.6245, vRest.y - ax * -0.12) * (1.0 - smoothstep(1.632, 1.639, vRest.y + ax * 0.22)) * (1.0 - smoothstep(0.027, 0.037, ax)) * (0.85 + 0.15 * smoothstep(0.0, 0.005, ax));
    // Barba aparada: o bigode é a mesma sombra de fios do queixo, só um pouco mais cerrada.
    float cropped = styled * mix(0.6, 1.0, step(0.9, uBeard.x)), join_ = step(0.9, uBeard.x) * (1.0 - 0.85 * uBeard.z) * uBeard.w * exp(-pow((ax - 0.0335 - (1.612 - vRest.y) * 0.15) / 0.0048, 2.0)) * smoothstep(1.590, 1.600, vRest.y) * (1.0 - smoothstep(1.622, 1.631, vRest.y)) * smoothstep(0.1, 0.12, vRest.z); cover = mix(cover, mix(max(smoothstep(0.55 - 0.60 * tash, 0.85 - 0.60 * tash, whisk), tash * 0.6) * smoothstep(0.0, 0.5, tash), tash * 1.35 * mix(0.62, 1.0, smoothstep(0.25, 0.80, 0.5 * root + 0.5 * whisk)), cropped), styled);
    // Ao lado da boca a barba comprida encontra o bigode, sem moldura de pele no meio.
    cover = max(cover, rough_ * 0.95 * dots * step(0.0005, uBeard.y) * smoothstep(0.025, 0.031, ax));
    tone = mix(tone, maneAt(vRest) * mix(0.7 + 0.6 * thread, (0.5 + 0.7 * whisk) * mix(1.0, 0.7, cropped), styled), clamp(max(cover, join_ * 1.1 * mix(0.5, 1.0, root)), 0.0, 0.94));
    // Sobrancelha fio a fio, deitado para fora, mais rala nas pontas.
    // O desenho é de cada um: altura, arco, grossura e comprimento (uArch), com a cauda fina para fora.
    float along = clamp((ax - 0.0125) / (0.0405 * uArch.w), 0.0, 1.0), ridge = 1.6972 + 0.0035 * uArch.x + (0.0019 + 0.0022 * uArch.y) * sin(3.1416 * pow(along, 1.35) * 0.80) + 0.0016 * along , thick = (0.0034 + 0.0048 * uBrow) * uArch.z * mix(0.80, 1.0, smoothstep(0.0, 0.22, along)) * mix(1.0, 0.32, smoothstep(0.45, 1.0, along));
    float slant = vRest.y - ridge, hairs = noise(vec3(ax * 420.0 + slant * 260.0 * (1.0 - along), slant * 1900.0, 1.0)) * 0.6 + noise(vec3(ax * 800.0, slant * 3400.0, 5.0)) * 0.4;
    float brow = (1.0 - smoothstep(0.35, 1.25, abs(slant) / thick + (hairs - 0.5) * 0.6)) * smoothstep(0.0095, 0.0150, ax + (hairs - 0.5) * 0.004) * (1.0 - smoothstep(0.0125 + 0.0385 * uArch.w, 0.0125 + 0.0420 * uArch.w, ax)) * smoothstep(0.06, 0.08, vRest.z) * mix(0.55, 1.0, smoothstep(0.0, 0.30, along)) * (0.72 + 0.45 * smoothstep(0.30, 0.62, hairs));
    tone = mix(tone, mix(uBrows, tone, 0.10) * (0.62 + 0.6 * hairs), clamp(brow * 1.1, 0.0, 0.88) * mix(0.75, 1.0, near_));
    // Testa, nariz e lábios brilham mais que a bochecha, e o brilho quebra nos poros.
    float oily = smoothstep(0.13, 0.17, vRest.z) * 0.7 + lips * 0.15; rough = mix(mix(0.70, 0.52, clamp(oily, 0.0, 1.0)) + pore * 0.30 - fine * 0.4 + patches * 0.08, 0.85, max(cover, brow)); float sweat = (brow_ * front_ + nose + cheek * 0.5) * smoothstep(0.42, 0.72, noise(vRest * 95.0 + uSeed * 7.0)) * (1.0 - max(cover, brow)); rough = mix(rough, 0.30, clamp(sweat, 0.0, 1.0) * 0.6); rough = mix(mix(rough, 0.52, neck * (1.0 - cover)), 1.0, within);
    // O relevo dos poros sai da textura lida um passo ao lado: medido entre pontos da tela, ele viraria quadradinhos.
    vec2 stepX = dFdx(vAtlas), stepY = dFdy(vAtlas); float deep_ = -(0.20 + 0.62 * uAge * uAge) * 2.2 * (1.0 - neck) * (1.0 - max(cover, brow) * 0.6);
    slope = vec2(texture2D(uLines, (vAtlas + stepX) * THIRD).r, texture2D(uLines, (vAtlas + stepY) * THIRD).r) * deep_ - texture2D(uLines, vAtlas * THIRD).r * deep_;
    // Relevo de rostos escaneados: pálpebra, asa do nariz, lábios e sulcos. A textura guarda o passo da altura ao longo de u e de v.
    vec2 rise = (vec2(texture2D(uLines, vAtlas * THIRD + vec2(1.0 / 3.0, 0.0)).r, texture2D(uLines, vAtlas * THIRD + vec2(2.0 / 3.0, 0.0)).r) - 0.502) * 0.6 / 0.0009 * (1.0 - neck) * (1.0 - cover * 0.7) * mix(1.0, 0.15 + 0.85 * uAge, exp(-pow(length(vec2((ax - 0.0315 - (1.640 - vRest.y) * 0.35) / 0.0085, (vRest.y - 1.634) / 0.020)), 4.0))) * mix(1.0, 0.25 + 0.75 * uAge, exp(-pow(length(vec2((ax - 0.036) / 0.026, (vRest.y - 1.678) / 0.010)), 4.0)));
    slope += RELIEF * vec2(dot(rise, stepX), dot(rise, stepY));
    bump = (hairs - 0.5) * brow * 0.35 * (1.0 - neck);
#endif
  }
} else if (part == 0) {
  // O pescoço é a emenda de duas malhas: as duas usam a mesma cor e a mesma sombra (throat), para não se ver onde uma passa por cima da outra.
  tone = mix(tone, throat(vRest), smoothstep(1.5, 1.55, vRest.y) * (1.0 - smoothstep(0.08, 0.11, abs(vRest.x))));
  float leg = edge(uSock - vRest.y) * step(abs(vRest.x), 0.5);
  vec3 sock = mix(uSocks, uTrim, 1.0 - edge(abs(vRest.y - uSock + 0.03) - 0.012));
  // Luvas do goleiro: do punho para a ponta dos dedos.
  float glove = uKeeper * step(0.4, abs(vRest.x)) * edge(dot(vec3(abs(vRest.x), vRest.yz) - vec3(0.518, 1.112, 0.214), vec3(0.502, -0.480, 0.716)) + 0.035);
  tone = mix(mix(tone, sock, leg), uGlove * mix(0.6, 1.1, shade), glove); rough = mix(rough, 0.9, leg);
} else if (part == 1) {
  // Nas costas, atrás do número, o pano é liso: sobre listra ou faixa ninguém o leria. A diagonal e as metades, que têm só uma divisa, seguem inteiras: basta o contorno da letra.
  float plain = (uPattern == 3 || uPattern == 4 ? 0.0 : 1.0) * step(vRestN.z, -0.15) * (1.0 - smoothstep(0.115, 0.12, abs(vRest.x))) * smoothstep(1.075, 1.08, vRest.y) * (1.0 - smoothstep(1.41, 1.415, vRest.y));
  tone = mix(mix(shirt(vRest), uShirt, plain), uTrim, edge(vRegion - 1.14)) * mix(1.0, shade, 0.7);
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
#ifdef LITE
  tone = mix(uEye, vec3(0.45, 0.42, 0.40), smoothstep(0.0052, 0.0062, length(vec2(abs(vRest.x) - 0.0303, vRest.y - 1.6872))));
#else
  // Olho: branco com veias e canto rosado, íris com fibras e borda escura, pupila, e a sombra da pálpebra e dos cílios em cima.
  vec2 at = vec2(abs(vRest.x) - 0.0324, vRest.y - 1.6856); float r = length(at) / (uLid.w * 1.10), turn_ = atan(at.y, at.x), ray = noise(vec3(turn_ * 14.0, r * 700.0, 1.0)) * 0.6 + noise(vec3(turn_ * 5.0, r * 300.0, 4.0)) * 0.4;
  vec3 iris = uEye * mix(1.35, 0.72, smoothstep(0.01, 0.12, dot(uEye, vec3(0.33)))) * (0.5 + 1.0 * ray) * mix(1.45, 0.75, smoothstep(0.0026, 0.0058, r)) * (1.0 - 0.75 * smoothstep(0.0052, 0.0061, r));
  float vein = smoothstep(0.62, 0.8, noise(vec3(at * 520.0, 2.0) + noise(vec3(at * 1100.0, 7.0)))) * smoothstep(0.007, 0.013, r);
  vec3 white = mix(vec3(0.44, 0.42, 0.43), vec3(0.40, 0.25, 0.23), clamp(vein * 0.35 + smoothstep(-0.0105, -0.0145, at.x) * 0.8 + smoothstep(0.008, 0.015, r) * 0.2, 0.0, 1.0));
  // O globo escurece para os cantos, e a borda da íris se desmancha no branco.
  white *= mix(vec3(1.0), vec3(0.34, 0.26, 0.24), smoothstep(0.0050, 0.0112, abs(at.x)));
  // A luz entra por cima e acende o lado de baixo da íris.
  iris *= 0.75 + 0.9 * smoothstep(0.0015, -0.0048, at.y) * (1.0 - smoothstep(0.0046, 0.0058, r));
  // Medido em olhos escaneados: a cor é mais apagada, e o céu refletido deixa a metade de cima da íris acinzentada.
  iris = mix(vec3(dot(iris, vec3(0.30, 0.59, 0.11))), iris, 0.80) * vec3(0.76, 0.68, 0.72); iris += vec3(0.017, 0.018, 0.022) * smoothstep(-0.0006, 0.0022, at.y) * (0.6 + 0.8 * noise(vec3(at * 420.0, 5.0)));
  white *= vec3(0.90, 0.80, 0.77);
  tone = mix(mix(vec3(0.004), iris, smoothstep(0.0020, 0.0027, r)), white, smoothstep(0.0050, 0.0068, r));
  tone *= mix(mix(0.22, 0.65, smoothstep(0.0009, 0.0035, fwidth(vRest.y))), 1.0, smoothstep(0.0044, -0.0012, at.y)) * mix(0.42, 1.0, smoothstep(-0.0058, -0.0010, at.y)) * mix(1.0, 0.80, smoothstep(0.0062, 0.0125, r));
  // Reflexo do céu na córnea, do lado da luz: é o que dá vida ao olhar.
  vec2 spot_ = vec2(vRest.x - sign(vRest.x) * 0.0324, at.y) - vec2(0.0016, 0.0019); glint = (1.0 - smoothstep(0.0004, 0.0009, length(spot_ * vec2(1.0, 0.85)))) + 0.22 * (1.0 - smoothstep(0.0004, 0.0009, length(spot_ + vec2(0.0034, 0.0042))));
#endif
}
if (part == 1 || part == 2) rough = 0.74; else if (part == 3) rough = vRegion > 3.2 ? 0.9 : 0.34; else if (part == 5) rough = mix(0.05, 0.30, smoothstep(0.0062, 0.0080, length(vec2(abs(vRest.x) - 0.0324, vRest.y - 1.6856))));
// O avesso da pele só se vê por uma fresta: na sombra, sem brilho.
if (!gl_FrontFacing && part == 1) tone *= 0.45;
if (!gl_FrontFacing && (part == 6 || part == 4 || part == 0)) { tone *= 0.35; rough = 1.0; bump = 0.0; }
diffuseColor = vec4(tone, veil);`;
/** Dobras do tecido. O lado da textura sai das derivadas na tela: a malha não guarda tangente. */
const FOLDS = /* glsl */ `#include <normal_fragment_maps>
if (part == 1 || part == 2) {
  vec2 at = (vAtlas - vec2(0.5)) / vec2(0.25, 0.5); vec3 n = texture2D(uCloth, at).xyz * 2.0 - 1.0; n.xy *= 1.35;
  vec3 px = dFdx(vViewPosition), py = dFdy(vViewPosition), a = cross(py, normal), b = cross(normal, px); vec2 tx = dFdx(at), ty = dFdy(at);
  vec3 T = a * tx.x + b * ty.x, B = a * tx.y + b * ty.y; float k = max(dot(T, T), dot(B, B));
  if (k > 0.0) { k = inversesqrt(k) * -sign(dot(cross(px, py), normal)); normal = normalize(T * (n.x * k) + B * (n.y * k) + normal * n.z); }
}
#ifndef LITE
else if (bump != 0.0 || part == 6) {
  // Relevo dos fios e dos poros, tirado do claro e escuro.
  vec3 px = dFdx(vViewPosition), py = dFdy(vViewPosition), r1 = cross(py, normal), r2 = cross(normal, px); float det = dot(px, r1), h = part == 4 ? 0.0016 : 0.0009, lod = 1.0 - smoothstep(0.0006, 0.003, length(px));
  normal = normalize(abs(det) * normal - sign(det) * ((dFdx(bump) + slope.x) * r1 + (dFdy(bump) + slope.y) * r2) * h * lod);
}
#endif`;

/** Luz que entra na pele e sai ao lado: na passagem da luz para a sombra o vermelho vai mais longe, e a borda contra a luz acende. */
const FLESH = /* glsl */ `
#ifndef LITE
if (part == 5) reflectedLight.directSpecular += vec3(1.0, 0.98, 0.94) * glint * 0.9;
#endif
// Entre os fios o claro do céu se perde: sem isto o cabelo preto fica cinza na partida.
// Tecido, cabelo e olho devolvem só um pouco do verde do gramado: a camisa branca e o cabelo loiro ficavam verdes na sombra.
if (part == 1 || part == 2 || part == 4 || part == 5 || (part == 0 && vRest.y <= uSock)) {
  float soft_ = dot(reflectedLight.indirectDiffuse, vec3(0.30, 0.59, 0.11)); reflectedLight.indirectDiffuse = mix(reflectedLight.indirectDiffuse, soft_ * diffuseColor.rgb / max(dot(diffuseColor.rgb, vec3(0.30, 0.59, 0.11)), 0.001), 0.75);
}
if (part == 5) reflectedLight.indirectSpecular = vec3(dot(reflectedLight.indirectSpecular, vec3(0.30, 0.59, 0.11))) * 0.55;
if (part == 4) { reflectedLight.indirectSpecular *= 0.3; reflectedLight.directSpecular *= 0.45; }
#if NUM_DIR_LIGHTS > 0 && !defined(LITE)
if ((part == 6 || (part == 0 && vRest.y > uSock)) && uHair.r >= 0.0) {
  float lit = dot(geometryNormal, directLight.direction), wrap = max(0.0, (lit + 0.42) / 1.42) - max(0.0, lit), shine = pow(1.0 - max(0.0, dot(geometryNormal, geometryViewDir)), 4.0);
  // O verde do gramado sobe fraco no rosto: a pele devolve quase só o quente.
  float around = dot(reflectedLight.indirectDiffuse, vec3(0.30, 0.59, 0.11)); reflectedLight.indirectDiffuse = mix(reflectedLight.indirectDiffuse, around * diffuseColor.rgb / max(dot(diffuseColor.rgb, vec3(0.30, 0.59, 0.11)), 0.001), 0.7);
  float gleam = dot(reflectedLight.indirectSpecular, vec3(0.30, 0.59, 0.11)); reflectedLight.indirectSpecular = vec3(gleam) * mix(0.25, 1.0, smoothstep(-0.55, 0.15, dot(geometryNormal, (viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz)));
  reflectedLight.directDiffuse += directLight.color * diffuseColor.rgb * RECIPROCAL_PI * wrap * vec3(0.52, 0.22, 0.15) + directLight.color * diffuseColor.rgb * shine * 0.05 * max(0.0, lit + 0.3);
}
#endif`;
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
const DETAILS = ['close', 'play', 'far'] as const;
/** O que os 22 têm em comum: textura, esqueleto e a lista de triângulos de cada distância. Só posição e direção dos pontos são de cada um. */
class Cast {
  readonly asset: PlayerAsset;
  readonly sculptor: Sculptor;
  readonly inverse: Matrix4[];
  readonly maps: Record<'uAtlas' | 'uCloth' | 'uFace' | 'uFields' | 'uLines', Texture>;
  readonly roof: Opening;
  readonly lite: boolean;
  readonly #shared: [string, BufferAttribute][];
  readonly #index = new Map<string, BufferAttribute>();
  #wisps: BufferAttribute | null = null;
  readonly #thin: Record<'play' | 'far', (from: number, n: number) => Uint16Array>;
  constructor(asset: PlayerAsset, measures: Readonly<Record<string, Measure>>, maps: Cast['maps'], roof: Opening, lite: boolean) {
    this.lite = lite;
    this.asset = asset; this.sculptor = new Sculptor(asset, measures); this.maps = maps; this.roof = roof;
    this.inverse = asset.bones.map((b) => new Matrix4().makeTranslation(-b.at[0], -b.at[1], -b.at[2]));
    this.#shared = [['rest', new BufferAttribute(asset.position, 3)], ['atlas', new BufferAttribute(asset.uv, 2, true)], ['region', new BufferAttribute(asset.region, 1)], ['skinIndex', new BufferAttribute(asset.bone, 4)], ['skinWeight', new BufferAttribute(asset.weight, 4, true)]];
    this.#thin = { play: lighter(asset, 0.011), far: lighter(asset, 0.026) };
  }
  #triangles(detail: Detail, hair: boolean, beard: boolean): BufferAttribute {
    const key = `${detail},${hair},${beard}`, old = this.#index.get(key);
    if (old) return old;
    const all = (name: string) => { const [from, n] = this.asset.parts[name]!; return [from, n] as const; }, whole = (name: string) => { const [from, n] = all(name); return this.asset.index.subarray(from, from + n); };
    const lists = detail === 'close' ? ['body', 'face'].map(whole)
      : detail === 'play' ? [whole('body'), whole('far'), ...(hair ? [this.#thin.play(...all('hair'))] : [])] : ['body', 'far', ...(hair ? ['hair'] : [])].map((name) => this.#thin.far(...all(name)));
    const index = new Uint16Array(lists.reduce((n, l) => n + l.length, 0));
    let at = 0;
    for (const l of lists) { index.set(l, at); at += l.length; }
    const made = new BufferAttribute(index, 1);
    this.#index.set(key, made);
    return made;
  }
  /** Uma malha por distância, com os mesmos pontos. */
  meshes(position: BufferAttribute, normal: BufferAttribute, hollow: BufferAttribute): Record<Detail, BufferGeometry> {
    const one = (): BufferGeometry => { const g = new BufferGeometry(); g.setAttribute('position', position).setAttribute('normal', normal).setAttribute('hollow', hollow); for (const [k, a] of this.#shared) g.setAttribute(k, a); g.boundingSphere = REACH; return g; };
    return { close: one(), play: one(), far: one() };
  }
  index(g: Record<Detail, BufferGeometry>, hair: boolean, beard: boolean): void { for (const d of DETAILS) g[d].setIndex(this.#triangles(d, hair, beard)); }
  /** Os mesmos pontos do cabelo e da barba, repetidos em camadas entre a pele e a ponta dos fios. */
  fur(position: BufferAttribute, normal: BufferAttribute, root: BufferAttribute): InstancedBufferGeometry {
    const g = new InstancedBufferGeometry(); g.instanceCount = LAYERS;
    g.setAttribute('position', position).setAttribute('normal', normal).setAttribute('root', root).setAttribute('layer', new InstancedBufferAttribute(Float32Array.from({ length: LAYERS }, (_, i) => (i + 1) / LAYERS), 1));
    for (const [k, a] of this.#shared) g.setAttribute(k, a);
    const [from] = this.asset.parts['hair']!, [at, n] = this.asset.parts['beard']!;
    this.#wisps ??= new BufferAttribute(this.asset.index.slice(from, at + n), 1);
    g.setIndex(this.#wisps); g.boundingSphere = REACH;
    return g;
  }
}

export interface PlayerMaps { atlas: Texture; cloth: Texture; face: Texture; fields: Texture; lines: Texture }
export class Squad {
  readonly root = new Object3D();
  readonly #cast: Cast;
  constructor(asset: PlayerAsset, measures: Readonly<Record<string, Measure>>, maps: PlayerMaps, roof: Opening, /** Aparelho sem placa de vídeo: desenho simples. */ lite = false) { this.#cast = new Cast(asset, measures, { uAtlas: maps.atlas, uCloth: maps.cloth, uFace: maps.face, uFields: maps.fields, uLines: maps.lines }, roof, lite); }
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
  readonly #hem: number;
  readonly #geometry: Record<Detail, BufferGeometry>;
  readonly #position: BufferAttribute;
  readonly #normal: BufferAttribute;
  readonly #cast: Cast;
  /** Cabelo em fios, feito na primeira vez que a câmera chega perto. */
  #fur: SkinnedMesh | null = null;
  /** Mechas por cima dos fios, crescidas quando a câmera chega perto. */
  #locks: { made: Locks; mesh: SkinnedMesh } | null = null;
  #look: Look | null = null;
  #grown: Look | null = null;
  readonly #root: BufferAttribute;
  readonly #hollow: BufferAttribute;
  #hairy = true;
  shown: Detail = 'play';
  readonly #u: Record<string, IUniform>;
  constructor(cast: Cast) {
    const { asset, inverse, roof } = cast;
    this.#cast = cast; this.#hips = asset.bones[0]!.at[1]; this.#hem = asset.hem;
    this.#position = new BufferAttribute(asset.position.slice(), 3); this.#normal = new BufferAttribute(asset.normal.slice(), 3, true);
    this.#root = new BufferAttribute(asset.position.slice(), 3); this.#hollow = new BufferAttribute(new Int8Array(asset.vertices * 2), 2, true);
    this.#geometry = cast.meshes(this.#position, this.#normal, this.#hollow); cast.index(this.#geometry, true, true);
    this.#bones = asset.bones.map((b) => { const o = new Bone(); o.name = b.name; return o; });
    asset.bones.forEach((b, i) => {
      const up = asset.bones[b.parent], o = this.#bones[i]!;
      o.position.set(b.at[0] - (up?.at[0] ?? 0), b.at[1] - (up?.at[1] ?? 0), b.at[2] - (up?.at[2] ?? 0));
      if (up) this.#bones[b.parent]!.add(o);
    });
    const colour = () => ({ value: new Color() });
    this.#u = { ...Object.fromEntries(Object.entries(cast.maps).map(([k, value]) => [k, { value }])), uNames: { value: null }, uName: { value: new Vector4() }, uSkin: colour(), uGlove: colour(), uKeeper: { value: 0 }, uHair: colour(), uTips: colour(), uJaw: colour(), uShirt: colour(), uTrim: colour(), uInk: colour(), uEdge: colour(), uShorts: colour(), uSocks: colour(), uBoots: colour(), uPattern: { value: 0 }, uSock: { value: asset.sock }, uDark: { value: 0 }, uBrow: { value: 0.5 }, uLine: { value: new Vector2() }, uRows: { value: 0 }, uSeed: { value: 0 }, uAge: { value: 0.3 }, uLong: { value: 0.01 }, uSweep: { value: 0 }, /** Com mechas por cima, a camada de baixo encolhe. */ uUnder: { value: 1 }, uLid: { value: new Vector4() }, uArch: { value: new Vector4() }, uEye: colour(), uBrows: colour(), uCut: { value: new Vector4() }, uBeard: { value: new Vector4() } };
    const material = this.#material(roof, false);
    this.#mesh = new SkinnedMesh(this.#geometry.play, material);
    this.#mesh.boundingSphere = REACH;
    this.#mesh.add(this.#bones[0]!);
    this.#mesh.bind(new Skeleton(this.#bones, inverse), new Matrix4());
    this.#mesh.castShadow = true; this.#mesh.receiveShadow = true;
    this.root.add(this.#mesh);
    this.root.rotation.order = 'YXZ';
  }
  #material(roof: Opening, fur: boolean): MeshStandardMaterial {
    const material = new MeshStandardMaterial({ roughness: 0.78, metalness: 0, side: fur ? FrontSide : DoubleSide, shadowSide: FrontSide, alphaToCoverage: fur }); // o avesso da manga aparece com o braço erguido
    material.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, this.#u);
      s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\nattribute vec2 atlas;varying vec2 vHollow;${fur ? '' : 'attribute vec2 hollow;'}${VERTEX}${fur ? '\nattribute vec3 root; attribute float layer; uniform float uUnder; varying float vLayer;' : ''}`).replace('#include <begin_vertex>', '#include <begin_vertex>\nvRest = rest; vRestN = normal; vRegion = region / 40.0; vAtlas = atlas; vHollow = ' + (fur ? 'vec2(0.0)' : 'hollow') + ';' + (fur ? '\nvLayer = layer; transformed = mix(root, position, layer * 1.1 * (vRegion > 4.2 ? 1.0 : uUnder));' : ''));
      s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\n${this.#cast.lite ? '#define LITE\n' : ''}${fur ? '#define FUR\nvarying float vLayer;' : ''}${FRAGMENT}`).replace('#include <color_fragment>', `#include <color_fragment>\n${COLOUR}`)
        .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = rough;').replace('#include <normal_fragment_maps>', FOLDS).replace('#include <lights_fragment_end>', `#include <lights_fragment_end>\n${FLESH}`);
    };
    material.customProgramCacheKey = () => `${fur ? 'fur' : 'player'}${this.#cast.lite}`; underRoof(material, roof);
    return material;
  }
  dress(kit: Kit, look: Look, names: Texture, cell: [number, number, number, number], keeper = false): void {
    const u = this.#u, set = (k: string, hex: string) => (u[k]!.value as Color).set(hex);
    set('uSkin', look.skin); set('uHair', look.hair); set('uJaw', look.whiskers ?? look.hair); set('uBoots', look.boots); set('uShirt', kit.shirt); set('uTrim', kit.trim); set('uInk', kit.ink); set('uEdge', kit.edge); set('uShorts', kit.shorts); set('uSocks', kit.socks);
    u['uPattern']!.value = kit.pattern; u['uNames']!.value = names; (u['uName']!.value as Vector4).set(...cell);
    set('uGlove', GLOVES); u['uKeeper']!.value = keeper ? 1 : 0; 
    set('uEye', look.eyes); set('uBrows', look.brows ?? look.hair); set('uTips', look.tips ?? look.hair); const { cut, beard } = look, tone = luminance(u['uSkin']!.value as Color);
    u['uDark']!.value = 0.8 * Math.min(1, Math.max(0, (PALE - tone) / (PALE - DEEP))) ** 2; (u['uLine']!.value as Vector2).set(cut.line?.[0] ?? 0, cut.line?.[1] ?? 0); u['uBrow']!.value = look.brow; u['uRows']!.value = cut.rows ? 1 : 0; u['uSeed']!.value = look.seed; u['uAge']!.value = look.age; u['uLong']!.value = Math.min(0.022, cut.top); u['uSweep']!.value = cut.sweep ?? 0; (u['uLid']!.value as Vector4).set(...look.lid); (u['uArch']!.value as Vector4).set(...look.arch);
    (u['uCut']!.value as Vector4).set(cut.recede, cut.fade, cut.cover, cut.curl); (u['uBeard']!.value as Vector4).set(beard.density, beard.length, beard.goatee ? 1 : 0, beard.moustache);
    this.#cast.sculptor.carve(look, this.#position.array as Float32Array, this.#normal.array as Int8Array, this.#root.array as Float32Array); if (!this.#cast.lite) { this.#cast.sculptor.hollows(this.#root.array as Float32Array, this.#normal.array as Int8Array, this.#hollow.array as Int8Array); this.#hollow.needsUpdate = true; } this.#root.needsUpdate = true; this.#position.needsUpdate = this.#normal.needsUpdate = true;
    // Cabelo de até 1,5 mm é só cor na pele.
    this.#look = look; this.#grown = null;
    this.#hairy = Math.max(cut.top, cut.side) > 0.0015 || beard.length > 0.0009; this.detail(this.shown);
    this.#cast.index(this.#geometry, Math.max(cut.top, cut.side) > 0.0015, beard.length > 0.0009);
    this.#mesh.scale.setScalar(look.height); this.#fur?.scale.setScalar(look.height); this.#locks?.mesh.scale.setScalar(look.height);
  }
  /** Quanto detalhe desenhar: o rosto inteiro só quando a câmera chega perto. */
  detail(d: Detail): void { this.shown = d; this.#mesh.geometry = this.#geometry[d];
    const on = d === 'close' && this.#hairy;
    if (on && !this.#fur) {
      const f = this.#fur = new SkinnedMesh(this.#cast.fur(this.#position, this.#normal, this.#root), this.#material(this.#cast.roof, true));
      f.boundingSphere = REACH; f.bind(this.#mesh.skeleton, new Matrix4()); f.receiveShadow = true; this.root.add(f);
    }
    if (this.#fur) { this.#fur.visible = on; this.#fur.scale.copy(this.#mesh.scale); }
    const look = this.#look, locks = on && !this.#cast.lite && look !== null && hasLocks(look);
    if (locks && !this.#locks) {
      const made = new Locks(this.#cast.asset, this.#cast.roof), mesh = new SkinnedMesh(made.geometry, made.material);
      mesh.boundingSphere = REACH; mesh.bind(this.#mesh.skeleton, new Matrix4()); mesh.receiveShadow = true; this.root.add(mesh); this.#locks = { made, mesh };
    }
    this.#u['uUnder']!.value = locks ? 0.80 : 1;
    if (locks && this.#grown !== look) { this.#locks!.made.grow(look, this.#root.array as Float32Array, this.#position.array as Float32Array); this.#grown = look; }
    if (this.#locks) { this.#locks.mesh.visible = locks; this.#locks.mesh.scale.copy(this.#mesh.scale); }
  }
  /** Só a camisa, sem o corpo, como no cabide. */
  garment(): void {
    const { index, region } = this.#cast.asset, g = this.#geometry.close.clone(), cloth = (v: number) => Math.round(region[v]! / 40) === 1, list: number[] = [];
    for (let i = 0; i < index.length; i += 3) if (cloth(index[i]!) && cloth(index[i + 1]!) && cloth(index[i + 2]!)) list.push(index[i]!, index[i + 1]!, index[i + 2]!);
    g.setIndex(list); g.setAttribute('position', this.#position).setAttribute('normal', this.#normal);
    this.#mesh.geometry = this.#geometry.close = g;
    if (this.#fur) this.#fur.visible = false;
  }
  pose(m: Motion, x: number, y: number): void {
    const lean = Math.sin(m.roll);
    // Deitado, o tronco fica onde a simulação diz que o jogador está, e não os pés.
    const slide = lean * 0.85;
    const [sin, cos] = [Math.sin(m.heading), Math.cos(m.heading)], left = slide + m.shift[0], front = m.shift[1];
    this.root.position.set(x + cos * left + sin * front, Math.abs(lean) * 0.16 + m.lift, -y - sin * left + cos * front);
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
  dispose(): void { for (const g of Object.values(this.#geometry)) g.dispose(); (this.#mesh.material as MeshStandardMaterial).dispose(); if (this.#fur) { this.#fur.geometry.dispose(); (this.#fur.material as MeshStandardMaterial).dispose(); } this.#locks?.made.dispose(); this.#mesh.skeleton.dispose(); }
}

/** O que vai nas costas de cada um. O número é o da escalação, de 1 em diante: o jogo não guarda o número real de ninguém. */
export interface Back { name: string; /** Nulo fora da partida: o número real não existe no jogo. */ number: number | null }
/** Nomes e números em uma textura só, cinco por linha. */
export function nameSheet(backs: readonly Back[]): { texture: CanvasTexture; cell: (i: number) => [number, number, number, number] } {
  const cols = 5, rows = Math.max(1, Math.ceil(backs.length / cols)), canvas = document.createElement('canvas'), w = 320, h = 293;
  canvas.width = cols * w; canvas.height = rows * h;
  const c = canvas.getContext('2d')!;
  c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillStyle = '#fff'; c.strokeStyle = '#000'; c.lineJoin = 'round';
  backs.forEach((b, i) => {
    const x = (i % cols) * w + w / 2, y = Math.floor(i / cols) * h, put = (text: string, at: number, size: number, line: number) => { c.font = `800 ${size}px 'Archivo Variable', system-ui, sans-serif`; c.lineWidth = line; c.strokeText(text, x, at, w - 24); c.fillText(text, x, at, w - 24); };
    put(b.name.toUpperCase(), y + 38, 50, 8); if (b.number !== null) put(`${b.number}`, y + 190, 216, 14);
  });
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace; texture.anisotropy = 4;
  return { texture, cell: (i) => [(i % cols) / cols, 1 - (Math.floor(i / cols) + 1) / rows, 1 / cols, 1 / rows] };
}
