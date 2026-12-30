/** Luz da cena. De dia, um sol baixo e a sombra que a cobertura do estádio faz no campo; à noite, os refletores da cobertura. */
import { BackSide, BoxGeometry, Color, DirectionalLight, HemisphereLight, Mesh, MeshBasicMaterial, PlaneGeometry, PMREMGenerator, Scene, ShaderChunk, ShaderMaterial, SphereGeometry, Vector3, type IUniform, type Material, type Texture, type WebGLRenderer } from 'three';

/** Do campo para o sol: de lado e um pouco por trás, para o corpo ter claro e escuro e a sombra vir para a câmera. */
export const SUN = new Vector3(-36, 38, -34).normalize();
/** À noite a luz mais forte vem do alto, do mesmo lado. */
export const LAMP = new Vector3(-20, 52, -30).normalize();
/** Abertura da cobertura: meia medida em x e z, raio dos cantos e altura. */
export interface Opening { x: number; z: number; r: number; y: number; /** Centro, quando um lado cobre mais que o outro. */ cx: number; cz: number; /** Contorno da primeira fileira. */ inner: { x: number; z: number; r: number }; /** 0 de dia, 1 à noite. Um só para todos os materiais da cena. */ night: IUniform<number> }

/** Conta de quanto sol chega a um ponto, para usar em qualquer material. A sombra do estádio é fixa: sai da geometria, sem mapa. */
export const sunGlsl = (o: Opening, /** Fora do estádio: de dia sempre há sol; à noite, só a sobra dos refletores. */ outdoors = false): string => /* glsl */ `
uniform float uNight;
float boxed(vec3 p, vec2 size, float r) { vec2 q = abs(p.xz) - (size - r); return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r; }
float openSky(vec3 p) {
  // Refletores apontados para o campo: a arquibancada recebe só a sobra.
  if (uNight > 0.5) return p.y > ${o.y.toFixed(2)} ? 0.0 : mix(1.0, 0.07, smoothstep(-7.0, 9.0, boxed(p, vec2(${o.inner.x.toFixed(2)}, ${o.inner.z.toFixed(2)}), ${o.inner.r.toFixed(2)})));
  ${outdoors ? 'return 1.0;' : ''}
  vec3 s = vec3(${SUN.toArray().map((v) => v.toFixed(5)).join(', ')});
  if (p.y > ${o.y.toFixed(2)}) return 1.0;
  float far = (${o.y.toFixed(2)} - p.y) / s.y, d = boxed(vec3(p.x + s.x * far - ${o.cx.toFixed(2)}, 0.0, p.z + s.z * far - ${o.cz.toFixed(2)}), vec2(${o.x.toFixed(2)}, ${o.z.toFixed(2)}), ${o.r.toFixed(2)});
  return 1.0 - smoothstep(-0.35, 0.35, d);
}`;
/** Faz o material receber a sombra do estádio. Encadeia com o que o material já mudar no desenho. */
export function underRoof<M extends Material>(m: M, o: Opening, outdoors = false): M {
  const before = m.onBeforeCompile.bind(m), key = m.customProgramCacheKey();
  m.onBeforeCompile = (s, r) => {
    before(s, r); s.uniforms['uNight'] = o.night;
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vGround;').replace('#include <project_vertex>', `#include <project_vertex>
      vec4 ground = vec4(transformed, 1.0);
      #ifdef USE_INSTANCING
        ground = instanceMatrix * ground;
      #endif
      vGround = (modelMatrix * ground).xyz;`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vGround;${sunGlsl(o, outdoors)}`)
     .replace('void main() {', 'void main() {\n  float sky = openSky(vGround);');
    // O único sol da cena é a luz direcional 0.
    s.fragmentShader = s.fragmentShader.replace('#include <lights_fragment_begin>', LIGHTS());
    // Lá fora o chão é cinza: o verde do campo não chega às paredes.
    if (outdoors) s.fragmentShader = s.fragmentShader.replace('#include <lights_fragment_maps>', `#include <lights_fragment_maps>\n#if defined(USE_ENVMAP) && defined(STANDARD) && defined(RE_IndirectDiffuse)\n irradiance = mix(vec3(dot(irradiance, vec3(0.3, 0.55, 0.15))), irradiance, 0.12); radiance = mix(vec3(dot(radiance, vec3(0.3, 0.55, 0.15))), radiance, 0.4);\n#endif`);
  };
  m.customProgramCacheKey = () => `${key}|roof${outdoors ? '|out' : ''}`;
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
export function plainSky(): HemisphereLight { return new HemisphereLight('#dfe6ee', '#66763f', 2.4); }

/** Tudo que muda entre dia e noite, fora os materiais. */
/** A revelação da imagem, uma só com ou sem o acabamento de câmera: o celular, que não o tem, via a cena mais escura e fechada.
 *  Contraste dos meios-tons para cima e cor menos viva nas sombras, como na transmissão; pele escura contra a luz não vira silhueta. */
const RAW = 'vec3 CustomToneMapping( vec3 color ) { return color; }';
export const REVEAL = /* glsl */ `vec3 CustomToneMapping( vec3 color ) {
  vec3 t = AgXToneMapping(color); float l = dot(t, vec3(0.2126, 0.7152, 0.0722));
  t = max(mix(vec3(l), t, 0.72 + 0.5 * smoothstep(0.0, 0.16, l)), 0.0);
  return mix(t * 1.1, pow(t, vec3(1.3)) * 1.22, smoothstep(0.0, 0.3, l));
}`;
/** Troca a curva livre do three.js pela nossa, antes de montar qualquer material. */
export function reveal(): void { ShaderChunk.tonemapping_pars_fragment = ShaderChunk.tonemapping_pars_fragment.replace(RAW, REVEAL); }

export const MOODS = {
  day: { from: SUN, colour: '#fff4e4', power: 5.1, fog: '#bcc8d2', around: 1.3, plain: 2.4, exposure: 1.08, sky: { top: '#7f9dbd', low: '#ffffff', glow: 1 } },
  night: { from: LAMP, colour: '#eef4ff', power: 4.9, fog: '#0b1019', around: 0.62, plain: 1.3, exposure: 1.12, sky: { top: '#04070f', low: '#1a2436', glow: 0 } },
} as const;
export type Mood = keyof typeof MOODS;

export function sun(): DirectionalLight {
  const l = new DirectionalLight('#ffe9c4', 5.2);
  l.castShadow = true; l.shadow.mapSize.set(2048, 2048); l.shadow.bias = -0.0003; l.shadow.normalBias = 0.025; l.shadow.radius = 2.2;
  Object.assign(l.shadow.camera, { left: -46, right: 46, top: 30, bottom: -30, near: 10, far: 190 });
  return l;
}

/** Céu fotografado, guardado em raiz (até 4 vezes o branco) e sem o disco do sol, que é a luz direcional. Vai do alto até um pouco abaixo do horizonte. */
const PHOTO = { floor: -2.8125, sun: 304.5 / 512 };
export function sky(photo: Texture, mood: Mood = 'day'): Mesh<SphereGeometry, ShaderMaterial> {
  const SKY = MOODS[mood].sky;
  return new Mesh(new SphereGeometry(400, 32, 16), new ShaderMaterial({
    side: BackSide, depthWrite: false, uniforms: { top: { value: new Color(SKY.top) }, low: { value: new Color(SKY.low) }, sun: { value: SUN }, glow: { value: SKY.glow }, photo: { value: photo } },
    vertexShader: 'varying vec3 d; void main() { d = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `uniform vec3 top, low, sun; uniform float glow; uniform sampler2D photo; varying vec3 d; void main() { vec3 n = normalize(d); float s = max(dot(n, sun), 0.0);
      // Girado para o sol da foto cair no sol da cena. O nível fixo evita a emenda onde o ângulo dá a volta.
      vec2 at = vec2(fract((atan(n.z, n.x) - atan(sun.z, sun.x)) / 6.283185 + ${PHOTO.sun.toFixed(5)}), clamp((degrees(asin(clamp(n.y, -1.0, 1.0))) - ${PHOTO.floor.toFixed(4)}) / ${(90 - PHOTO.floor).toFixed(4)}, 0.004, 0.996));
      vec3 seen = textureLod(photo, at, 0.0).rgb; seen *= seen * 4.0;
      gl_FragColor = vec4(mix(mix(low, top, smoothstep(0.0, 0.7, n.y)), seen * low + vec3(1.0, 0.86, 0.66) * pow(s, 400.0) * 3.0, glow), 1.0);\n#include <colorspace_fragment>\n}`,
  }));
}

/** O que cerca o campo, visto pelos reflexos: céu aberto em cima, arquibancada escura em volta, grama embaixo.
 *  A grama ao sol devolve bastante claridade: sem ela, rosto contra a luz virava silhueta. */
export function surroundings(r: WebGLRenderer, photo: Texture, mood: Mood = 'day'): Texture {
  const dark = mood === 'night', s = new Scene(), dome = sky(photo, mood), gen = new PMREMGenerator(r), wall = new MeshBasicMaterial({ color: dark ? '#1c1f25' : '#7d7973', side: BackSide }), floor = new MeshBasicMaterial({ color: new Color(dark ? '#33451f' : '#4d6330').multiplyScalar(dark ? 1.4 : 1.8) });
  const stand = new Mesh(new BoxGeometry(170, 34, 130), [wall, wall, new MeshBasicMaterial({ visible: false }), floor, wall, wall]), grass = new Mesh(new PlaneGeometry(170, 130), floor);
  stand.position.y = 14; grass.rotation.x = -Math.PI / 2; grass.position.y = -2;
  s.add(dome, stand, grass);
  // Duas fileiras de refletores, que brilham na pele, na bola e nas chuteiras.
  const lamps = [-1, 1].map((z) => { const m = new Mesh(new BoxGeometry(130, 3, 2), new MeshBasicMaterial({ color: new Color('#f2f6ff').multiplyScalar(14) })); m.position.set(0, 30, z * 52); m.visible = dark; s.add(m); return m; });
  const out = gen.fromScene(s, 0.03, 0.5, 900, { size: 64 });
  gen.dispose(); for (const m of [dome, stand, grass, ...lamps]) { m.geometry.dispose(); for (const x of [m.material].flat()) x.dispose(); }
  return out.texture;
}
