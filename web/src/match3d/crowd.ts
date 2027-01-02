/** Torcida: o próprio boneco do jogo, com roupas variadas, fotografado uma vez e repetido milhares de vezes nas fileiras. */
import { Box3, BufferAttribute, Color, Group, Sphere, Vector3, DirectionalLight, DoubleSide, HemisphereLight, InstancedBufferAttribute, InstancedBufferGeometry, LinearFilter, LinearMipmapLinearFilter, Mesh, OrthographicCamera, PlaneGeometry, Scene, ShaderMaterial, SRGBColorSpace, WebGLRenderTarget, type WebGLRenderer } from 'three';
import type { PlayerAsset } from './asset.ts';
import type { Kit } from './kit.ts';
import { SUN, sunGlsl, type Opening } from './light.ts';
import { Motion, type Action } from './motion.ts';
import { dice } from './paint.ts';
import { lookOf } from './look.ts';
import { nameSheet, type Figure, type Squad } from './players.ts';

/** Um lugar na arquibancada: posição dos pés e se é da ala visitante. */
export interface Seat { x: number; y: number; z: number; away: boolean }
const COLS = 16, VISITORS = 24, KINDS = 32, CELL = { w: 64, h: 128, wide: 1.15, tall: 2.3 };
const CLOTHES = ['#e6e3dc', '#23262d', '#7c8696', '#3f6fa8', '#2f4668', '#8c93a0', '#a83232', '#3e6a4c', '#f4f2ee', '#15171b'];

/** De duas em duas fileiras: 32 pessoas paradas, as mesmas 32 comemorando e, com placa de vídeo, as 32 de pé vendo o ataque. Um quarto delas veste a cor do visitante. Uma pessoa por passo: quem chama devolve a vez à página entre uma e outra. */
function* portraits(rt: WebGLRenderTarget, r: WebGLRenderer, squad: Squad, asset: PlayerAsset, kits: { home: Kit; away: Kit }, only: readonly number[], bench: boolean, poses: number): Generator<Promise<unknown> | void> {
  const s = new Scene(), top = new DirectionalLight('#ffffff', 1.7), blank = nameSheet([]), roll = dice(41), view = new OrthographicCamera(-CELL.wide / 2, CELL.wide / 2, CELL.tall - 0.05, -0.05, -5, 5);
  top.position.set(-0.7, 1.4, 0.9); s.add(new HemisphereLight('#ffffff', '#6d6a66', 1.9), top);
  const begin = () => { const old = { target: r.getRenderTarget(), tone: r.toneMapping, shadow: r.shadowMap.enabled, clear: r.getClearAlpha(), auto: r.autoClear };
    r.toneMapping = 0; r.shadowMap.enabled = false; r.setClearAlpha(0); r.autoClear = false;
    return () => { r.setRenderTarget(old.target); r.toneMapping = old.tone; r.shadowMap.enabled = old.shadow; r.setClearAlpha(old.clear); r.autoClear = old.auto; };
  };
  // Só se desfazem no fim: sem ninguém usando, o programa da placa seria apagado e traduzido de novo a cada pessoa.
  const done: Figure[] = [], first = begin(); rt.scissorTest = false; r.setRenderTarget(rt); r.clear(); rt.scissorTest = true; first();
  for (const i of only) {
    const f = squad.create(), team = i < 24 ? kits.home : kits.away, pick = () => staff ? '#1b2130' : CLOTHES[Math.floor(roll() * CLOTHES.length)]!, staff = bench && i % 8 === 7, fan = bench ? !staff : i < 13 || (i >= 24 && i < 29), shirt = fan ? team.shirt : pick(), pants = bench && fan ? team.shorts : ['#1d2431', '#2c2c30', '#3b4a63', '#57504a'][i % 4]!;
    f.dress({ shirt, trim: fan ? team.trim : shirt, ink: shirt, edge: shirt, pattern: fan ? team.pattern : 0, shorts: pants, socks: pants }, { ...lookOf(`fan${i * 13}`), boots: '#1c1c1e' }, blank.texture, [0, 0, 0, 0]);
    // Calça na maior parte da arquibancada e na comissão técnica.
    if (staff || (!bench && i % 5 !== 0)) f.trousers();
    s.add(f.root);
    // Vestir já custa um quadro inteiro num celular: as poses ficam para os seguintes.
    yield;
    // O primeiro traduz o programa da placa sem parar a página.
    if (i === only[0]) { const back = begin(); r.setRenderTarget(rt); const ready = r.compileAsync(s, view); back(); yield ready; }
    for (let wild = 0; wild < poses; wild++) {
      // Mãos juntas à frente do peito leem como palmas; braços no meio do caminho, como quem já vai gritar.
      const m = new Motion(asset), clap: Action = { kind: 'hold', at: 1 }, a: Action | null = wild === 2 ? [clap, null, { kind: 'cheer', at: 0.5 + (i % 5) * 0.05 } as Action, clap][i % 4]! : wild ? { kind: i % 3 ? 'cheer' : 'wings', at: 1 + (i % 7) * 0.3 } : bench || i % 5 < 3 ? { kind: 'sit', at: 0 } : i % 2 ? clap : null, turn = (roll() - 0.5) * 0.7;
      for (let n = 0; n < 15; n++) m.step({ dt: 0.1, game: 0.1, vx: 0, vy: 0, bx: Math.sin(turn), by: -Math.cos(turn), keeper: false, action: a, aim: null });
      f.pose(m, 0, 0);
      const x = (i % COLS) * CELL.w, y = (Math.floor(i / COLS) + wild * 2) * CELL.h;
      rt.viewport.set(x, y, CELL.w, CELL.h); rt.scissor.set(x, y, CELL.w, CELL.h);
      const end = begin(); r.setRenderTarget(rt); r.render(s, view); end();
      yield;
    }
    s.remove(f.root); f.root.removeFromParent(); done.push(f);
    yield;
  }
  for (const f of done) f.dispose(); blank.texture.dispose();
}

/** Quem ataca perto do gol levanta a própria torcida; a do outro lado levanta menos. `own`: lado do gol do mandante, -1 ou 1. */
/** Bandeiras na arquibancada: uma a cada tantos torcedores, na cor do time daquele setor, tremulando. */
function flags(seats: Seat[], colours: [string, string], time: { value: number }, night: { value: number }, trims: [string, string] = colours): Mesh {
  const roll = dice(41), some = seats.filter((p) => p.y >= 0.5 && roll() < 0.04).slice(0, 420), g = new InstancedBufferGeometry().copy(new PlaneGeometry(1.25, 0.8, 6, 2).translate(0.66, 1.85, 0) as never) as InstancedBufferGeometry;
  const at = new Float32Array(some.length * 4), tint = new Float32Array(some.length * 3), c = new Color();
  some.forEach((p, i) => { at.set([p.x, p.y, p.z, roll() * 6.283], i * 4); const r = roll(); c.set(r < 0.6 ? colours[p.away ? 1 : 0] : r < 0.75 ? trims[p.away ? 1 : 0] : '#e9ebee'); tint.set([c.r, c.g, c.b], i * 3); });
  g.setAttribute('seat', new InstancedBufferAttribute(at, 4)); g.setAttribute('tint', new InstancedBufferAttribute(tint, 3)); g.instanceCount = some.length;
  const m = new Mesh(g, new ShaderMaterial({
    uniforms: { time, night }, side: DoubleSide,
    vertexShader: /* glsl */ `
attribute vec4 seat; attribute vec3 tint; uniform float time; varying vec3 vTint; varying float vFold; varying vec2 vCloth; varying float vKind;
void main() {
  vTint = tint; vCloth = uv; vKind = fract(seat.w * 3.7);
  // Sempre quase de frente para a câmera; o pano ondula mais longe do mastro.
  vec2 to = normalize(cameraPosition.xz - seat.xz); vec3 side = vec3(to.y, 0.0, -to.x), front = vec3(to.x, 0.0, to.y);
  float wave = sin(position.x * 4.0 - time * 5.0 + seat.w) * position.x / 1.3; vFold = wave;
  float large = 0.7 + 0.6 * fract(seat.w * 7.3);
  vec3 p = seat.xyz + vec3(0.0, 1.85 * (1.0 - large), 0.0) + side * (position.x * large * (0.9 + 0.1 * sin(time + seat.w))) + front * wave * 0.22 + vec3(0.0, position.y * large + wave * 0.08 + sin(time * 1.7 + seat.w) * 0.12, 0.0);
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}`,
    fragmentShader: /* glsl */ `
uniform float night; varying vec3 vTint; varying float vFold; varying vec2 vCloth; varying float vKind;
void main() {
  // Quatro desenhos (faixa, listras em pé, metades e diagonal), para não serem todas a mesma, e o mastro na beirada.
  float mark = vKind < 0.25 ? step(abs(vCloth.y - 0.5), 0.17) : vKind < 0.5 ? step(0.5, fract(vCloth.x * 2.5)) : vKind < 0.75 ? step(0.5, vCloth.y) : step(abs(vCloth.x - vCloth.y), 0.2);
  vec3 k = mix(vTint, vTint.g > 0.6 ? vTint * 0.25 : mix(vTint, vec3(1.0), 0.5), mark);
  if (vCloth.x < 0.06) k = vec3(0.04);
  gl_FragColor = vec4(k * (1.0 - 0.55 * night) * (0.85 + 0.3 * vFold), 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`,
  }));
  m.frustumCulled = false;
  return m;
}
export function heatOf(x: number, length: number, own: number): [number, number] {
  const near = Math.min(1, Math.max(0, (Math.abs(x) - length / 2 + 32) / 20)), home = Math.sign(x) !== own;
  return own === 0 ? [0, 0] : home ? [near * 0.85, near * 0.3] : [near * 0.3, near * 0.85];
}

export class Crowd {
  /** Um desenho por setor da arquibancada: o que está fora da câmera sai de graça. */
  readonly mesh: Group;
  readonly #sectors: { geo: InstancedBufferGeometry; n: number }[] = [];
  /** Fotografa uma pessoa a cada passo. Precisa ir até o fim antes do primeiro desenho. */ readonly portraits: Generator<Promise<unknown> | void>;
  readonly #rt: WebGLRenderTarget;
  readonly #geometry = new InstancedBufferGeometry();
  readonly #u = { map: { value: null as unknown }, time: { value: 0 }, joy: { value: [0, 0] }, heat: { value: [0, 0] }, uNight: { value: 0 }, uHome: { value: new Color('#ffffff') }, uAway: { value: new Color('#ffffff') }, uHomeT: { value: new Color('#ffffff') }, uAwayT: { value: new Color('#ffffff') } };
  constructor(r: WebGLRenderer, squad: Squad, asset: PlayerAsset, kits: { home: Kit; away: Kit }, seats: Seat[], roof: Opening, /** Quantas pessoas diferentes: fotografar cada uma custa tempo, décimos de segundo sem placa de vídeo. */ cast: 'all' | 'some' | 'bare', /** Reservas e comissão: sentados, com o uniforme do time, e em pé só no gol. */ bench = false) {
    const all = Array.from({ length: KINDS }, (_, i) => i), few = cast === 'bare', only = bench ? (few ? [0, 1, 7, 24, 25, 31] : cast === 'some' ? [0, 1, 2, 7, 24, 25, 26, 31] : [0, 1, 2, 3, 4, 5, 6, 7, 24, 25, 26, 27, 28, 29, 30, 31]) : few ? [0, 1, 2, 18, 19, 24, 25] : cast === 'some' ? [0, 1, 2, 3, 4, 8, 13, 15, 17, 18, 21, 24, 25, 27, 30, 31] : all, home = only.filter((i) => i < VISITORS), away = only.filter((i) => i >= VISITORS);
    this.#u.uNight = roof.night; this.#u.uHome.value = new Color(kits.home.shirt); this.#u.uAway.value = new Color(kits.away.shirt); this.#u.uHomeT.value = new Color(kits.home.trim); this.#u.uAwayT.value = new Color(kits.away.trim);
    const poses = few || bench ? 2 : 3, rows = poses * 2;
    this.#rt = new WebGLRenderTarget(COLS * CELL.w, rows * CELL.h, { generateMipmaps: true, minFilter: LinearMipmapLinearFilter, magFilter: LinearFilter, samples: 4 });
    this.#rt.texture.colorSpace = SRGBColorSpace; this.#rt.texture.anisotropy = 4; this.portraits = portraits(this.#rt, r, squad, asset, kits, only, bench, poses); this.#u.map.value = this.#rt.texture;
    // Embaralhados: tirar gente em aparelho lento deixa falhas espalhadas, e não um setor vazio.
    const roll = dice(97), g = this.#geometry;
    if (!bench) for (let i = seats.length - 1; i > 0; i--) { const j = Math.floor(roll() * (i + 1)); [seats[i], seats[j]] = [seats[j]!, seats[i]!]; }
    // Setores em volta do campo, em ordem: cada um vira um desenho com a sua caixa, e a câmera descarta os que estão fora do quadro.
    const SECTORS = 12, sector = (p: Seat) => Math.floor(((Math.atan2(p.z, p.x) + Math.PI) / (2 * Math.PI)) * SECTORS) % SECTORS;
    seats.sort((a, b) => sector(a) - sector(b));
    const at = new Float32Array(seats.length * 4), who = new Float32Array(seats.length * 2);
    // Ninguém senta no mesmo ponto da cadeira nem tem a mesma altura: sem isso a torcida vira uma grade. Banco e gente de fora ficam no lugar.
    const loose = (v: number, k: number, free: boolean) => (free ? v + (roll() - 0.5) * k : v);
    // Cadeiras vazias aqui e ali (tamanho zero) e alguns em pé: é o que desfaz as fileiras de soldados.
    seats.forEach((p, i) => { const free = !bench && p.y >= 0, chance = free ? roll() : 0.5; at.set([loose(p.x, 0.36, free), free ? p.y + roll() * 0.09 + (chance > 0.9 ? 0.28 : 0) : p.y, loose(p.z, 0.36, free), chance < 0.07 ? 0 : 0.82 + roll() * 0.33], i * 4); who.set([p.away ? away[bench ? i % away.length : Math.floor(roll() * away.length)]! : home[bench ? i % home.length : Math.floor(roll() * home.length)]!, roll()], i * 2); });
    g.setAttribute('position', new BufferAttribute(new Float32Array([-0.5, 0, 0, 0.5, 0, 0, 0.5, 1, 0, -0.5, 1, 0]), 3)); g.setIndex([0, 1, 2, 0, 2, 3]);
    const material = new ShaderMaterial({
      uniforms: this.#u, alphaToCoverage: true,
      vertexShader: /* glsl */ `
attribute vec4 seat; attribute vec2 who; uniform float time; uniform vec2 joy, heat; varying vec2 vAt; varying float vTall; varying float vDepth; varying vec3 vGround; varying float vTone; varying float vOut; varying float vCoat; varying float vSide;
void main() {
  vSide = position.x; vCoat = fract(who.y * 53.0);
  vOut = step(seat.y, -0.01);
  float away = step(23.5, who.x), glad = step(who.y * 0.9 + 0.05, away > 0.5 ? joy.y : joy.x), beat = time * (5.0 + who.y * 3.0) + who.y * 40.0;
  vec2 cell = vec2(mod(who.x, ${COLS}.0), floor(who.x / ${COLS}.0) + glad * 2.0);
  // Levanta para ver o ataque: uns logo, outros quase no chute.
  ${poses > 2 ? 'cell.y += (1.0 - glad) * step(fract(who.y * 29.0) * 0.9 + 0.08, away > 0.5 ? heat.y : heat.x) * 4.0;' : ''}
  vAt = (cell + vec2(fract(who.y * 7.0) > 0.5 ? 0.5 - position.x : position.x + 0.5, position.y)) / vec2(${COLS}.0, ${rows}.0); vTall = position.y;
  vec3 p = seat.xyz; p.y += glad * abs(sin(beat)) * 0.16; vGround = p + vec3(0.0, 1.2, 0.0); vTone = 0.62 + 0.55 * fract(who.y * 17.0);
  // Manchas de alguns metros mais claras ou escuras: a arquibancada de verdade não tem um tom só.
  vTone *= 1.0 + 0.2 * sin(p.x * 0.53 + p.z * 0.31) * sin(p.z * 0.47 - p.x * 0.19 + p.y * 0.8);
  // Sempre de frente para a câmera.
  vec2 to = normalize(cameraPosition.xz - p.xz); vec3 side = vec3(to.y, 0.0, -to.x);
  // Cada um numa postura: inclinado para um lado, afundado na cadeira ou esticado. Sem isso as fileiras saem em fila de soldados.
  float sits = (1.0 - glad) * step(0.0, seat.y) * step(fract(who.y * 71.0), 0.42);
  p += side * (fract(who.y * 43.0) - 0.5) * 0.34 * position.y; p.y -= sits * (0.16 + 0.2 * fract(who.y * 11.0)); p.y += position.y * (fract(who.y * 97.0) - 0.5) * 0.22;
  p += side * (position.x + sin(time * 0.7 + who.y * 50.0) * 0.012 * position.y) * ${CELL.wide.toFixed(2)} * seat.w; p.y += position.y * ${CELL.tall.toFixed(2)} * seat.w - 0.05;
  // Quem está colado na câmera sai da frente dela.
  if (distance(cameraPosition, seat.xyz) < 11.0) p = seat.xyz;
  vec4 v = viewMatrix * vec4(p, 1.0); vDepth = -v.z; gl_Position = projectionMatrix * v;
}`,
      fragmentShader: /* glsl */ `
uniform sampler2D map; uniform vec3 uHome; uniform vec3 uAway; uniform vec3 uHomeT; uniform vec3 uAwayT; varying vec2 vAt; varying float vTall; varying float vDepth; varying vec3 vGround; varying float vTone; varying float vOut; varying float vCoat; varying float vSide;
${sunGlsl(roof)}
void main() {
  vec4 c = texture2D(map, vAt);
  // De longe a miniatura da imagem fica transparente demais: devolve o corpo.
  float a = clamp((c.a - 0.35) / max(fwidth(c.a), 0.12) + 0.5, 0.0, 1.0); if (a < 0.05) discard;
  vec3 k = c.rgb / max(c.a, 0.2) * vTone; k = mix(vec3(dot(k, vec3(0.3, 0.6, 0.1))), k, 0.9);
  // Um em cada três está de agasalho: preto, cinza-escuro ou jeans por cima da camisa. Sem isso cada setor é um bloco de uma cor só.
  // Só cores escuras: um agasalho claro parecia um retângulo de vidro no meio da torcida.
  float coat = step(vCoat, 0.34) * step(0.42, vTall) * step(vTall, 0.69) * step(abs(vSide), 0.15);
  vec3 cloth = vCoat < 0.18 ? vec3(0.025, 0.027, 0.032) : vCoat < 0.26 ? vec3(0.075, 0.08, 0.085) : vec3(0.05, 0.09, 0.17);
  k = mix(k, cloth * (0.35 + 1.6 * min(0.3, dot(k, vec3(0.3, 0.6, 0.1)))), coat * 0.85);
  float rnd = fract(sin(dot(floor(vGround.xz * 3.0), vec2(12.9898, 78.233))) * 43758.5453);
  vec3 team = vGround.z > 0.0 ? uAway : uHome, det = vGround.z > 0.0 ? uAwayT : uHomeT;
  k = mix(k, team * clamp(dot(k, vec3(0.3, 0.6, 0.1)) * 2.4 + 0.12, 0.0, 1.3), step(0.33, rnd) * 0.9);
  k = mix(k, det * clamp(dot(k, vec3(0.3, 0.6, 0.1)) * 2.4 + 0.12, 0.0, 1.3), step(0.18, rnd) * (1.0 - step(0.33, rnd)) * 0.9);
  k *= mix(vec3(0.34, 0.355, 0.385), vec3(1.5, 1.38, 1.2), mix(openSky(vGround), 1.0 - uNight, vOut) * ${(0.55 + 0.45 * SUN.y).toFixed(2)}) * mix(0.35, 1.0, smoothstep(0.12, 0.55, vTall));
  k *= mix(vec3(1.0), vec3(0.40, 0.44, 0.54), uNight);
  gl_FragColor = vec4(mix(k, mix(vec3(0.55, 0.62, 0.70), vec3(0.02, 0.03, 0.05), uNight), smoothstep(90.0, 420.0, vDepth) * 0.15) * 1.3, a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`,
    });
    this.mesh = new Group();
    for (let k = 0, s = 0; k < SECTORS; k++) {
      let e = s; while (e < seats.length && sector(seats[e]!) === k) e++;
      if (e > s) {
        const box = new Box3(); for (let i = s; i < e; i++) box.expandByPoint(new Vector3(seats[i]!.x, seats[i]!.y + 0.5, seats[i]!.z));
        const geo = new InstancedBufferGeometry(); geo.setAttribute('position', g.getAttribute('position')); geo.setIndex(g.getIndex());
        geo.setAttribute('seat', new InstancedBufferAttribute(at.subarray(s * 4, e * 4), 4)); geo.setAttribute('who', new InstancedBufferAttribute(who.subarray(s * 2, e * 2), 2));
        geo.instanceCount = e - s; geo.boundingSphere = box.getBoundingSphere(new Sphere()); geo.boundingSphere.radius += 2;
        this.#sectors.push({ geo, n: e - s }); this.mesh.add(new Mesh(geo, material));
      }
      s = e;
    }
    if (!bench) this.mesh.add(flags(seats, [kits.home.shirt, kits.away.shirt], this.#u.time, roof.night, [kits.home.trim, kits.away.trim]));
  }
  /** Parte do público que cabe no aparelho, de 0 a 1. */
  set share(k: number) { for (const { geo, n } of this.#sectors) geo.instanceCount = Math.round(n * k); }
  /** Quanto cada torcida comemora e quanto ela se levanta para ver o ataque, mandante e visitante, de 0 a 1. */
  step(dt: number, home: number, away: number, heat: readonly [number, number] = [0, 0]): void {
    this.#u.time.value += dt; const j = this.#u.joy.value, ease = (now: number, to: number) => now + (to - now) * Math.min(1, dt * (to > now ? 5 : 0.8));
    j[0] = ease(j[0]!, home); j[1] = ease(j[1]!, away);
    const h = this.#u.heat.value; for (const i of [0, 1]) h[i] = h[i]! + (heat[i]! - h[i]!) * Math.min(1, dt * (heat[i]! > h[i]! ? 1.6 : 0.35));
  }
  dispose(): void { this.#rt.dispose(); }
}
