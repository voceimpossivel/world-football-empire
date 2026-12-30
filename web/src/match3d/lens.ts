/** O caminho da cena até a tela, como em uma câmera: sombra nos cantos, fundo um pouco fora de foco, brilho das luzes, cor e grão. */
import { DepthTexture, FloatType, HalfFloatType, LinearFilter, Mesh, NearestFilter, NoBlending, OrthographicCamera, PlaneGeometry, ShaderMaterial, UnsignedByteType, UnsignedIntType, Vector2, WebGLRenderTarget, type IUniform, type PerspectiveCamera, type Scene, type WebGLRenderer } from 'three';

const VERTEX = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
/** Distância até a câmera, em metros, pela profundidade guardada. */
const DEPTH = /* glsl */ `
uniform sampler2D tDepth; uniform vec2 uClip;
float far(vec2 p) { float z = texture2D(tDepth, p).r * 2.0 - 1.0; return 2.0 * uClip.x * uClip.y / (uClip.y + uClip.x - z * (uClip.y - uClip.x)); }`;
/** Quanto um ponto atrás da jogada sai de foco, de 0 a 1. */
const SOFT = /* glsl */ `uniform vec2 uFocus; float soft(float d) { return clamp((1.0 - uFocus.x / max(d, 0.1)) * uFocus.y, 0.0, 1.0); }`;

function pass(fragment: string, uniforms: Record<string, IUniform>): ShaderMaterial {
  return new ShaderMaterial({ uniforms, vertexShader: VERTEX, fragmentShader: `varying vec2 vUv;\n${fragment}`, depthTest: false, depthWrite: false, blending: NoBlending, toneMapped: false });
}

export class Lens {
  /** Aparelhos antigos não guardam luz acima do branco: neles a cena vai direto para a tela. */
  static fits(r: WebGLRenderer): boolean { return r.extensions.has('EXT_color_buffer_float') || r.extensions.has('EXT_color_buffer_half_float'); }
  readonly #view = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
  readonly #quad = new Mesh(new PlaneGeometry(2, 2));
  readonly #scene: WebGLRenderTarget;
  readonly #corner = this.#target(UnsignedByteType);
  readonly #cornerSoft = this.#target(UnsignedByteType);
  readonly #back = [this.#target(HalfFloatType), this.#target(HalfFloatType)] as const;
  readonly #glow = [this.#target(HalfFloatType), this.#target(HalfFloatType)] as const;
  readonly #clip = { value: new Vector2() };
  readonly #focus = { value: new Vector2(60, 1) };
  readonly #tan = { value: new Vector2() };
  readonly #px = { value: new Vector2() };
  readonly #time = { value: 0 };
  readonly #ao: ShaderMaterial;
  readonly #smooth: ShaderMaterial;
  readonly #split: ShaderMaterial;
  readonly #blur: ShaderMaterial;
  readonly #bright: ShaderMaterial;
  readonly #out: ShaderMaterial;
  constructor() {
    this.#scene = new WebGLRenderTarget(2, 2, { type: HalfFloatType, samples: 4, depthTexture: new DepthTexture(2, 2, UnsignedIntType) });
    const depth = { value: this.#scene.depthTexture }, scene = { value: this.#scene.texture };
    // Cantos e contatos recebem menos luz do céu: pé no gramado, braço no corpo, degrau da arquibancada.
    this.#ao = pass(/* glsl */ `${DEPTH} uniform vec2 uTan, uPx;
vec3 spot(vec2 p) { float d = far(p); return vec3((p * 2.0 - 1.0) * uTan * d, -d); }
void main() {
  vec3 o = spot(vUv); float dist = -o.z; if (dist > 160.0) { gl_FragColor = vec4(1.0); return; }
  vec2 e = 1.0 / uPx; vec3 r = spot(vUv + vec2(e.x, 0.0)) - o, l = o - spot(vUv - vec2(e.x, 0.0)), u = spot(vUv + vec2(0.0, e.y)) - o, d = o - spot(vUv - vec2(0.0, e.y));
  vec3 n = normalize(cross(abs(r.z) < abs(l.z) ? r : l, abs(u.z) < abs(d.z) ? u : d));
  float reach = 0.55, size = min(reach / (dist * uTan.y) * 0.5, 0.08), turn = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) * 6.2832, sum = 0.0;
  for (int i = 0; i < 12; i++) {
    float k = (float(i) + 0.5) / 12.0, a = turn + float(i) * 2.39996; vec2 at = vUv + vec2(cos(a) * uTan.y / uTan.x, sin(a)) * sqrt(k) * size;
    vec3 v = spot(at) - o; float q = dot(v, v); sum += max(0.0, dot(v, n) - 0.012 - dist * 0.0009) / (q + 0.05) * max(0.0, 1.0 - q / (reach * reach));
  }
  gl_FragColor = vec4(vec3(mix(0.3 + 0.7 * exp(-sum * 0.13), 1.0, smoothstep(90.0, 160.0, dist))), 1.0);
}`, { tDepth: depth, uClip: this.#clip, uTan: this.#tan, uPx: this.#px });
    this.#smooth = pass(/* glsl */ `${DEPTH} uniform sampler2D tAo; uniform vec2 uPx; void main() {
  float d = far(vUv), sum = 0.0, all = 0.0;
  for (int x = -2; x < 2; x++) for (int y = -2; y < 2; y++) { vec2 p = vUv + (vec2(float(x), float(y)) + 0.5) / uPx; float w = max(0.02, 1.0 - abs(far(p) - d) / (0.02 * d + 0.15)); sum += texture2D(tAo, p).r * w; all += w; }
  gl_FragColor = vec4(vec3(sum / all), 1.0); }`, { tDepth: depth, uClip: this.#clip, uPx: this.#px, tAo: { value: this.#corner.texture } });
    // Só o que está atrás entra no desfoque: o contorno de quem está em foco não borra para fora.
    this.#split = pass(/* glsl */ `${DEPTH}${SOFT} uniform sampler2D tScene; void main() { float w = max(soft(far(vUv)), 0.0005); gl_FragColor = vec4(min(texture2D(tScene, vUv).rgb, 12.0) * w, w); }`, { tDepth: depth, uClip: this.#clip, uFocus: this.#focus, tScene: scene });
    this.#blur = pass(/* glsl */ `uniform sampler2D tFrom; uniform vec2 uStep; void main() { vec4 s = vec4(0.0); float all = 0.0; for (int i = -6; i <= 6; i++) { float w = exp(-float(i * i) / 14.0); s += texture2D(tFrom, vUv + uStep * float(i)) * w; all += w; } gl_FragColor = s / all; }`, { tFrom: { value: null }, uStep: { value: new Vector2() } });
    this.#bright = pass(/* glsl */ `uniform sampler2D tScene; void main() { vec3 c = min(texture2D(tScene, vUv).rgb, 24.0); float v = max(c.r, max(c.g, c.b)); gl_FragColor = vec4(c * smoothstep(1.1, 3.0, v), 1.0); }`, { tScene: scene });
    this.#out = pass(/* glsl */ `${DEPTH}${SOFT} uniform sampler2D tScene, tAo, tBack, tGlow; uniform vec2 uPx; uniform float uTime;
float grain(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
void main() {
  vec3 c = texture2D(tScene, vUv).rgb; float s = soft(far(vUv));
  // Pano claro devolve luz para a própria dobra: sem isto a sombra na camisa branca parecia mancha.
  float o = texture2D(tAo, vUv).r; vec3 k = clamp(c, 0.0, 0.9);
  c *= mix(max(vec3(o), ((o * (2.0404 * k - 0.3324) + (0.6417 - 4.7951 * k)) * o + (2.7552 * k + 0.6903)) * o), vec3(1.0), s * 0.6);
  vec4 b = texture2D(tBack, vUv); c = mix(c, b.rgb / max(b.a, 1e-4), smoothstep(0.02, 0.5, s));
  c += texture2D(tGlow, vUv).rgb * 0.16;
  vec2 q = vUv - 0.5; c *= 1.0 - dot(q, q) * 0.55;
  gl_FragColor = vec4(c, 1.0);
  #include <tonemapping_fragment>
  // Revelação: contraste nos meios-tons e cor um pouco menos viva nas sombras, como na transmissão.
  vec3 t = gl_FragColor.rgb; float l = dot(t, vec3(0.2126, 0.7152, 0.0722));
  t = max(mix(vec3(l), t, 0.72 + 0.5 * smoothstep(0.0, 0.16, l)), 0.0); 
  // O contraste vale dos meios-tons para cima: aplicado também às sombras, pele escura contra a luz virava silhueta.
  t = mix(t * 1.3, pow(t, vec3(1.3)) * 1.22, smoothstep(0.0, 0.3, l));
  gl_FragColor.rgb = t;
  #include <colorspace_fragment>
  gl_FragColor.rgb += (grain(gl_FragCoord.xy + fract(uTime) * 91.7) - 0.5) * 0.022;
}`, { tDepth: depth, uClip: this.#clip, uFocus: this.#focus, tScene: scene, tAo: { value: this.#cornerSoft.texture }, tBack: { value: this.#back[0].texture }, tGlow: { value: this.#glow[0].texture }, uPx: this.#px, uTime: this.#time });
    this.#out.toneMapped = true;
    this.#quad.frustumCulled = false;
  }
  #target(type: typeof HalfFloatType | typeof UnsignedByteType | typeof FloatType): WebGLRenderTarget { return new WebGLRenderTarget(2, 2, { type, depthBuffer: false, minFilter: LinearFilter, magFilter: LinearFilter }); }
  /** Onde a cena é desenhada antes do acabamento. */
  get target(): WebGLRenderTarget { return this.#scene; }
  /** Em pontos de verdade da tela. */
  size(w: number, h: number): void {
    this.#scene.setSize(w, h); this.#scene.depthTexture!.minFilter = this.#scene.depthTexture!.magFilter = NearestFilter;
    const [a, b] = [Math.max(1, w >> 1), Math.max(1, h >> 1)];
    for (const t of [this.#corner, this.#cornerSoft, ...this.#back]) t.setSize(a, b);
    for (const t of this.#glow) t.setSize(Math.max(1, w >> 3), Math.max(1, h >> 3));
    this.#px.value.set(a, b);
  }
  #run(r: WebGLRenderer, m: ShaderMaterial, to: WebGLRenderTarget | null): void { this.#quad.material = m; r.setRenderTarget(to); r.render(this.#quad, this.#view); }
  #spread(r: WebGLRenderer, [a, b]: readonly [WebGLRenderTarget, WebGLRenderTarget], k: number): void {
    const u = this.#blur.uniforms, step = u['uStep']!.value as Vector2;
    u['tFrom']!.value = a.texture; step.set(k / a.width, 0); this.#run(r, this.#blur, b);
    u['tFrom']!.value = b.texture; step.set(0, k / a.height); this.#run(r, this.#blur, a);
  }
  /** focus: metros até a jogada. blur: força do desfoque do fundo. */
  render(r: WebGLRenderer, scene: Scene, view: PerspectiveCamera, focus: number, blur: number, dt: number): void {
    this.#clip.value.set(view.near, view.far); this.#focus.value.set(focus, blur); this.#time.value += dt;
    const t = Math.tan((view.fov * Math.PI) / 360); this.#tan.value.set(t * view.aspect, t);
    r.setRenderTarget(this.#scene); r.render(scene, view);
    const auto = r.shadowMap.autoUpdate; r.shadowMap.autoUpdate = false;
    this.#run(r, this.#ao, this.#corner); this.#run(r, this.#smooth, this.#cornerSoft);
    this.#run(r, this.#split, this.#back[0]); this.#spread(r, this.#back, Math.max(0.6, this.#px.value.y / 540));
    this.#run(r, this.#bright, this.#glow[0]); this.#spread(r, this.#glow, 1.6);
    this.#run(r, this.#out, null);
    r.shadowMap.autoUpdate = auto;
  }
  dispose(): void {
    this.#scene.depthTexture?.dispose();
    for (const t of [this.#scene, this.#corner, this.#cornerSoft, ...this.#back, ...this.#glow]) t.dispose();
    for (const m of [this.#ao, this.#smooth, this.#split, this.#blur, this.#bright, this.#out]) m.dispose();
    this.#quad.geometry.dispose();
  }
}
