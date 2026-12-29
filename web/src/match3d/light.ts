/** Luz da cena: um sol baixo, o reflexo do céu e do gramado, e a sombra que a cobertura do estádio faz no campo. */
import { BackSide, BoxGeometry, Color, DirectionalLight, HemisphereLight, Mesh, MeshBasicMaterial, PlaneGeometry, PMREMGenerator, Scene, ShaderChunk, ShaderMaterial, SphereGeometry, Vector3, type Material, type Texture, type WebGLRenderer } from 'three';

/** Do campo para o sol: de lado e um pouco por trás, para o corpo ter claro e escuro e a sombra vir para a câmera. */
export const SUN = new Vector3(-36, 38, -34).normalize();
/** Abertura da cobertura: meia medida em x e z, raio dos cantos e altura. */
export interface Opening { x: number; z: number; r: number; y: number }

/** Conta de quanto sol chega a um ponto, para usar em qualquer material. A sombra do estádio é fixa: sai da geometria, sem mapa. */
export const sunGlsl = (o: Opening): string => /* glsl */ `
float openSky(vec3 p) {
  vec3 s = vec3(${SUN.toArray().map((v) => v.toFixed(5)).join(', ')});
  if (p.y > ${o.y.toFixed(2)}) return 1.0;
  float far = (${o.y.toFixed(2)} - p.y) / s.y; vec2 q = abs(p.xz + s.xz * far) - vec2(${(o.x - o.r).toFixed(2)}, ${(o.z - o.r).toFixed(2)});
  float d = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - ${o.r.toFixed(2)};
  return 1.0 - smoothstep(-0.35, 0.35, d);
}`;
/** Faz o material receber a sombra do estádio. Encadeia com o que o material já mudar no desenho. */
export function underRoof<M extends Material>(m: M, o: Opening): M {
  const before = m.onBeforeCompile.bind(m), key = m.customProgramCacheKey();
  m.onBeforeCompile = (s, r) => {
    before(s, r);
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vGround;').replace('#include <project_vertex>', `#include <project_vertex>
      vec4 ground = vec4(transformed, 1.0);
      #ifdef USE_INSTANCING
        ground = instanceMatrix * ground;
      #endif
      vGround = (modelMatrix * ground).xyz;`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vGround;${sunGlsl(o)}`)
     .replace('void main() {', 'void main() {\n  float sky = openSky(vGround);');
    // O único sol da cena é a luz direcional 0.
    s.fragmentShader = s.fragmentShader.replace('#include <lights_fragment_begin>', LIGHTS());
  };
  m.customProgramCacheKey = () => `${key}|roof`;
  return m;
}
const LIGHTS = (): string => ShaderChunk.lights_fragment_begin.replace('getDirectionalLightInfo( directionalLight, directLight );', 'getDirectionalLightInfo( directionalLight, directLight );\n\t\tdirectLight.color *= sky;');

/** Sem placa de vídeo o navegador desenha pelo processador, dezenas de vezes mais devagar. */
export function softwareOnly(): boolean {
  const gl = document.createElement('canvas').getContext('webgl2'), info = gl?.getExtension('WEBGL_debug_renderer_info');
  const name = gl && info ? String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL)) : '';
  gl?.getExtension('WEBGL_lose_context')?.loseContext();
  return /swiftshader|llvmpipe|software|basic render/i.test(name);
}
/** O mesmo claro de céu e grama do reflexo, em uma conta só. */
export const plainSky = (): HemisphereLight => new HemisphereLight('#dfe6ee', '#66763f', 2.4);

export function sun(): DirectionalLight {
  const l = new DirectionalLight('#ffe9c4', 5.2);
  l.castShadow = true; l.shadow.mapSize.set(2048, 2048); l.shadow.bias = -0.0003; l.shadow.normalBias = 0.025; l.shadow.radius = 2.2;
  Object.assign(l.shadow.camera, { left: -46, right: 46, top: 30, bottom: -30, near: 10, far: 190 });
  return l;
}

const SKY = { top: '#5d8fc4', low: '#e6e7e4' };
export function sky(): Mesh {
  return new Mesh(new SphereGeometry(400, 32, 16), new ShaderMaterial({
    side: BackSide, depthWrite: false, uniforms: { top: { value: new Color(SKY.top) }, low: { value: new Color(SKY.low) }, sun: { value: SUN } },
    vertexShader: 'varying vec3 d; void main() { d = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `uniform vec3 top, low, sun; varying vec3 d; void main() { vec3 n = normalize(d); float s = max(dot(n, sun), 0.0);
      gl_FragColor = vec4(mix(low, top, smoothstep(0.0, 0.7, n.y)) + vec3(1.0, 0.82, 0.55) * (pow(s, 6.0) * 0.25 + pow(s, 90.0) * 0.8), 1.0);\n#include <colorspace_fragment>\n}`,
  }));
}

/** O que cerca o campo, visto pelos reflexos: céu aberto em cima, arquibancada escura em volta, grama embaixo. */
export function surroundings(r: WebGLRenderer): Texture {
  const s = new Scene(), dome = sky(), gen = new PMREMGenerator(r), wall = new MeshBasicMaterial({ color: '#6e6b66', side: BackSide }), floor = new MeshBasicMaterial({ color: '#4d6330' });
  const stand = new Mesh(new BoxGeometry(170, 34, 130), [wall, wall, new MeshBasicMaterial({ visible: false }), floor, wall, wall]), grass = new Mesh(new PlaneGeometry(170, 130), floor);
  stand.position.y = 14; grass.rotation.x = -Math.PI / 2; grass.position.y = -2;
  s.add(dome, stand, grass);
  const out = gen.fromScene(s, 0.03, 0.5, 900, { size: 64 });
  gen.dispose(); for (const m of [dome, stand, grass]) { m.geometry.dispose(); for (const x of [m.material].flat()) x.dispose(); }
  return out.texture;
}
