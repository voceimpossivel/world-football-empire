/** Gramado e linhas. A grama é a foto de um campo de verdade, vista de cima (turf.webp, quatro metros de lado); faixas de corte, desgaste e cal são contas. */
import { InstancedMesh, Matrix4, Mesh, MeshStandardMaterial, NoColorSpace, PlaneGeometry, RepeatWrapping, type CanvasTexture, type Texture } from 'three';
import type { Layout } from './ground.ts';
import { underRoof, type Opening } from './light.ts';
import { canvasOf, dice, type Pitch } from './paint.ts';
/** Medidas da regra 1, as mesmas de sim-core/include/wfe/match.hpp. */
const BOX = { depth: 16.5, half: 20.16 }, SMALL = { depth: 5.5, half: 9.16 }, SPOT = 11, CIRCLE = 9.15;

/** Folhas de grama vistas de cima, repetindo sem emenda. Vermelho: altura; verde: variação de cor. */
function blades(): CanvasTexture {
  const N = 1024, roll = dice(7), t = canvasOf(N, N, (c) => {
    c.fillStyle = 'rgb(70,128,0)'; c.fillRect(0, 0, N, N); c.lineCap = 'round';
    for (let i = 0; i < 26_000; i++) {
      const x = roll() * N, y = roll() * N, a = roll() * 6.283, l = 9 + roll() * 17, h = Math.round(40 + 200 * ((i / 26_000) * 0.6 + roll() * 0.4)), dx = Math.cos(a) * l, dy = Math.sin(a) * l;
      c.strokeStyle = `rgb(${h},${Math.round(60 + roll() * 150)},0)`; c.lineWidth = 1.4 + roll() * 1.8;
      for (const ox of x < 30 ? [0, N] : x > N - 30 ? [0, -N] : [0]) for (const oy of y < 30 ? [0, N] : y > N - 30 ? [0, -N] : [0]) { c.beginPath(); c.moveTo(x + ox, y + oy); c.lineTo(x + ox + dx, y + oy + dy); c.stroke(); }
    }
  });
  t.wrapS = t.wrapT = RepeatWrapping; t.colorSpace = NoColorSpace; t.anisotropy = 8;
  return t;
}
/** Manchas largas e suaves, para a repetição da textura não aparecer. */
function patches(): CanvasTexture {
  const N = 256, roll = dice(31), grid = (n: number) => Array.from({ length: n * n }, roll), layers = [4, 9, 19, 41].map((n) => ({ n, g: grid(n) }));
  const t = canvasOf(N, N, (c) => {
    const img = c.createImageData(N, N), soft = (v: number) => v * v * (3 - 2 * v);
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      let v = 0, k = 0.5;
      for (const { n, g } of layers) { const u = (x / N) * n, w = (y / N) * n, i = Math.floor(u), j = Math.floor(w), a = soft(u - i), b = soft(w - j), at = (p: number, q: number) => g[(q % n) * n + (p % n)]!; v += k * ((at(i, j) * (1 - a) + at(i + 1, j) * a) * (1 - b) + (at(i, j + 1) * (1 - a) + at(i + 1, j + 1) * a) * b); k /= 2; }
      const s = Math.round((v / 0.9375) * 255); img.data.set([s, s, s, 255], (y * N + x) * 4);
    }
    c.putImageData(img, 0, 0);
  });
  t.wrapS = t.wrapT = RepeatWrapping; t.colorSpace = NoColorSpace;
  return t;
}

type Lawn = Layout['lawn'];
type Sheets = [CanvasTexture, CanvasTexture, Texture];
/** Camadas da grama de pé, e altura dela em metros. */
const LAYERS = 9, TALL = 0.034;
/** Grama com volume para os planos de perto: fatias finas, uma sobre a outra, cada vez com menos folhas. Fica em volta de quem a câmera segue. */
export function tufts(pitch: Pitch, roof: Opening, lawn: Lawn, ground: Mesh): InstancedMesh {
  const size = 34, m = turfMaterial(pitch, roof, lawn, ground.userData['more'] as Sheets, true), mesh = new InstancedMesh(new PlaneGeometry(size, size, 1, 1), m, LAYERS), at = new Matrix4();
  for (let i = 0; i < LAYERS; i++) mesh.setMatrixAt(i, at.makeTranslation(0, 0, ((i + 1) / LAYERS) * TALL));
  mesh.rotation.x = -Math.PI / 2; mesh.receiveShadow = true; mesh.frustumCulled = false; mesh.visible = false;
  return mesh;
}
export function grass(pitch: Pitch, roof: Opening, lawn: Lawn, photo: Texture): Mesh {
  photo.wrapS = photo.wrapT = RepeatWrapping; photo.anisotropy = 8;
  const more: Sheets = [blades(), patches(), photo], mesh = new Mesh(new PlaneGeometry(2 * lawn.x, 2 * lawn.z), turfMaterial(pitch, roof, lawn, more, false));
  mesh.rotation.x = -Math.PI / 2; mesh.receiveShadow = true;
  mesh.userData['more'] = more;
  return mesh;
}
function turfMaterial(pitch: Pitch, roof: Opening, lawn: Lawn, [leaf, patch, photo]: Sheets, tall: boolean): MeshStandardMaterial {
  const f = (n: number) => n.toFixed(2), L = (pitch.length / 2).toFixed(2), W = (pitch.width / 2).toFixed(2);
  const m = new MeshStandardMaterial({ roughness: 1, envMapIntensity: 0.75 });
  m.onBeforeCompile = (s) => {
    s.uniforms['uLeaf'] = { value: leaf }; s.uniforms['uPatch'] = { value: patch }; s.uniforms['uPhoto'] = { value: photo };
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vField; varying float vLayer; varying vec2 vMiddle;').replace('#include <begin_vertex>', `#include <begin_vertex>\nvField = ${tall ? '(modelMatrix * vec4(position, 1.0)).xz * vec2(1.0, -1.0)' : 'position.xy'}; vLayer = ${tall ? `(float(gl_InstanceID) + 1.0) / ${LAYERS}.0` : '0.0'}; vMiddle = ${tall ? 'modelMatrix[3].xz * vec2(1.0, -1.0)' : 'vec2(0.0)'};`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec2 vField; varying float vLayer; uniform sampler2D uLeaf, uPatch, uPhoto; varying vec2 vMiddle;
      // Quanto de uma linha de 12 cm cobre este ponto da imagem. De longe ela fica fraca, mas não some nem falha.
      float lined(float d) { float w = max(fwidth(d), 1e-4); return clamp((0.06 - abs(d)) / w + 0.5, 0.0, 1.0) * pow(min(1.0, 0.12 / w), 0.45); }`).replace('#include <color_fragment>', /* glsl */ `#include <color_fragment>
      vec2 f = vField, q2 = abs(f), e = vec2(${L}, ${W}) - abs(f);
      // A grama acaba na mureta ou na pista, com os cantos redondos.
      vec2 rim = q2 - vec2(${f(lawn.x - lawn.r)}, ${f(lawn.z - lawn.r)}); if (length(max(rim, 0.0)) + min(max(rim.x, rim.y), 0.0) > ${f(lawn.r)}) discard;
      float inside = smoothstep(-0.6, -0.4, min(e.x, e.y));
      vec4 leaf = texture2D(uLeaf, f * 0.31), turned = texture2D(uLeaf, mat2(0.8, 0.6, -0.6, 0.8) * f * 0.137);
      // De perto cada folha aparece: a mesma imagem, bem menor, com a base escura e a ponta clara.
      vec4 blade = texture2D(uLeaf, f * 1.15 + turned.rg * 0.05, -0.8); float from = distance(cameraPosition, vec3(f.x, 0.0, -f.y)), close = 1.0 - smoothstep(9.0, 26.0, from);
      ${tall ? 'float height = (blade.r - 0.2) * 1.7 * smoothstep(17.0, 11.0, length(f - vMiddle)) * (1.0 - smoothstep(18.0, 30.0, from)); if (height < vLayer) discard;' : ''}
      float big = texture2D(uPatch, f * 0.021).r, mid = texture2D(uPatch, f * 0.093 + 0.4).r, fine = texture2D(uPatch, f * 0.61).r;
      // Folha deitada para longe de quem olha brilha; para perto, escurece. É isso que faz as faixas do corte.
      vec2 eye = normalize(cameraPosition.xz - vec2(f.x, -f.y));
      vec2 b = f / vec2(${(pitch.length / 20).toFixed(3)}, ${(pitch.width / 12).toFixed(3)}), w = fwidth(b) + 0.035;
      vec2 cut = smoothstep(0.5 - w, 0.5 + w, abs(fract(b * 0.5 + 0.25) - 0.5) * 2.0) * 2.0 - 1.0;
      float lie = (cut.x * (0.72 + 0.28 * abs(eye.y)) + cut.y * 0.2) * inside;
      // Na foto, a folha deitada para longe é clara e azulada; a virada para cá, escura e viva.
      vec3 g = mix(vec3(0.019, 0.078, 0.007), vec3(0.040, 0.128, 0.022), clamp(0.5 + 0.46 * lie, 0.0, 1.0));
      // Dois recortes da mesma foto, trocados por manchas largas: a repetição de quatro metros não aparece.
      vec3 one = texture2D(uPhoto, f * 0.25).rgb, two = texture2D(uPhoto, vec2(0.37, 0.61) - f * vec2(0.2183, 0.2371)).rgb;
      vec3 real = mix(one, two, smoothstep(0.42, 0.58, mid)) * 2.5; real.b = mix(real.g, real.b, 0.35);
      g *= mix(vec3(1.0), real, 1.25);
      g = mix(g, g * vec3(1.18, 1.03, 0.85), smoothstep(0.5, 0.85, big) * 0.35);
      g *= 0.80 + 0.20 * mid + 0.12 * fine + 0.08 * big;
      g = mix(g, g * vec3(0.93, 1.06, 0.82) * (${tall ? '0.18 + 1.15 * vLayer + 0.45 * blade.g' : '0.42 + 0.75 * blade.r'}), close * ${tall ? '1.0' : '0.75'});
      // Desgaste onde mais se pisa: diante dos gols, marcas de pênalti, meio e o caminho dos assistentes.
      vec2 q = vec2(abs(f.x), f.y);
      float worn = 0.85 * exp(-dot((q - vec2(${L} - 2.2, 0.0)) / vec2(2.6, 3.6), (q - vec2(${L} - 2.2, 0.0)) / vec2(2.6, 3.6)))
        + 0.55 * exp(-dot((q - vec2(${L} - 11.0, 0.0)) / vec2(1.1, 1.1), (q - vec2(${L} - 11.0, 0.0)) / vec2(1.1, 1.1))) + 0.35 * exp(-dot(f / 3.0, f / 3.0)) + 0.35 * exp(-pow((abs(f.y) - ${W} - 0.9) / 0.5, 2.0)) * step(f.x * f.y, 0.0);
      worn = smoothstep(0.35, 0.95, worn * (0.45 + 0.95 * fine + 0.35 * leaf.g));
      g = mix(g, vec3(0.150, 0.118, 0.058) * (0.7 + 0.6 * leaf.r), worn * 0.74);
      // Relevo: manchas de um palmo a dois metros com um lado claro e outro escuro, como grama irregular ao sol.
      float hill = texture2D(uPatch, f * 0.11).r - texture2D(uPatch, f * 0.11 + vec2(0.007, 0.01)).r;
      g *= 1.0 + clamp(hill * 3.2, -0.17, 0.17) * inside;
      // Grão que ainda aparece de longe: as folhas, ampliadas em tufos de um palmo. Sem isso o campo vira um tapete liso na câmera de TV.
      float tuft = texture2D(uLeaf, mat2(0.6, 0.8, -0.8, 0.6) * f * 0.087, -0.7).r;
      g *= 1.0 + (tuft - 0.33) * 0.42 * inside;
      // Falhas na grama só onde mais se joga: duas amostras de tamanhos diferentes, uma girada, para não repetir como carimbo.
      float busy = smoothstep(${L} - 30.0, ${L} - 6.0, q.x) * (1.0 - smoothstep(14.0, 24.0, abs(q.y))) + exp(-dot(f / 11.0, f / 11.0));
      float scuff = smoothstep(0.60, 0.82, texture2D(uPatch, mat2(0.8, 0.6, -0.6, 0.8) * f * 0.29).r) * smoothstep(0.46, 0.70, texture2D(uPatch, f * 0.057 + 0.2).r) * min(1.0, busy) * inside;
      g = mix(g, vec3(0.105, 0.098, 0.040) * (0.7 + 0.6 * leaf.g), scuff * 0.16);
      // Cal, medida pela distância até cada linha.
      vec2 spot = q2 - vec2(${L} - ${f(SPOT)}, 0.0); float white = 0.0;
      white = max(lined(q2.x - ${L} + 0.06) * step(q2.y, ${W}), lined(q2.y - ${W} + 0.06) * step(q2.x, ${L}));
      white = max(white, max(lined(f.x) * step(q2.y, ${W}), lined(length(f) - ${f(CIRCLE)})));
      ${[BOX, SMALL].map((b) => `white = max(white, max(lined(q2.x - ${L} + ${f(b.depth)}) * step(q2.y, ${f(b.half + 0.06)}), lined(q2.y - ${f(b.half)}) * step(${L} - ${f(b.depth + 0.06)}, q2.x) * step(q2.x, ${L})));`).join('\n      ')}
      white = max(white, max(lined(length(spot) - ${f(CIRCLE)}) * step(q2.x, ${L} - ${f(BOX.depth)}), lined(length(q2 - vec2(${L}, ${W})) - 1.0) * step(q2.x, ${L}) * step(q2.y, ${W})));
      float dot_ = min(length(spot), length(f)); white = max(white, 1.0 - smoothstep(0.11, 0.11 + max(0.02, fwidth(dot_)), dot_));
      diffuseColor.rgb = mix(g, vec3(0.80, 0.83, 0.77) * (0.72 + 0.4 * leaf.r), white * (0.62 + 0.38 * smoothstep(0.25, 0.6, leaf.r)));
      diffuseColor.rgb *= diffuse; // 1 no seco; menos no gramado molhado (rain.ts)`);
  };
  m.customProgramCacheKey = () => (tall ? 'turf-tall' : 'turf');
  return underRoof(m, roof);
}
