/** Retratos dos atletas fora da partida: o mesmo jogador em 3D, com a camisa do clube, sobre fundo transparente. */
import { ACESFilmicToneMapping, BufferGeometry, DirectionalLight, CanvasTexture, DoubleSide, Float32BufferAttribute, LinearFilter, LinearMipmapLinearFilter, Mesh, MeshStandardMaterial, PerspectiveCamera, Scene, TextureLoader, WebGLRenderer, type Texture } from 'three';
import { shirtName, type ClubLook } from '../app/identity.ts';
import { type Kit, kitOf } from './kit.ts';
import { type Opening, softwareOnly, surroundings } from './light.ts';
import { executiveOf, lookFor, portraitOf, type Sex } from './look.ts';
import { image, load, type Model } from './model.ts';
import { Motion } from './motion.ts';
import { nameSheet, Squad, type Figure, type PlayerMaps } from './players.ts';

export interface Sitter { id: string; name: string; club: ClubLook; keeper: boolean; heightCm?: number }
/** `back`: as costas da camisa, com o nome. `body`: o atleta, do joelho para cima. */
type Framing = 'back' | 'body' | 'bust';

/** O céu ilumina o atleta também no retrato. */
interface Posed extends Model { heaven: Texture }
const posed = async (): Promise<Posed> => { const [model, heaven] = await Promise.all([load(), image('sky')]); return { ...model, heaven }; };

class Studio {
  readonly renderer: WebGLRenderer;
  readonly #scene = new Scene();
  #hood: Mesh | null = null;
  #hoodJob: Promise<void> | null = null;
  readonly #camera = new PerspectiveCamera(20, 1, 0.1, 60);
  readonly #figure: Figure;
  readonly #squad: Squad;
  readonly #motion: Motion;
  /** Luz de frente, só no busto: a pele escura não some. */
  readonly #front = new DirectionalLight('#ffffff', 0);
  readonly #model: Model;
  readonly #neck: [number, number][];
  #sheet: Texture | null = null;
  #tall = 1.8;
  constructor(canvas: HTMLCanvasElement, { heaven, ...model }: Posed) {
    this.#model = model; this.#neck = model.asset.bones.flatMap((b, i): [number, number][] => (b.name === 'neck' ? [[i, -0.16]] : b.name === 'head' ? [[i, -0.2]] : []));
    const r = this.renderer = new WebGLRenderer({ canvas, alpha: true, antialias: true, preserveDrawingBuffer: true });
    r.toneMapping = ACESFilmicToneMapping; r.toneMappingExposure = 1.05; r.setClearColor(0, 0);
    // Longe de qualquer cobertura: a luz do estúdio chega inteira.
    const roof: Opening = { x: 70, z: 50, r: 20, y: 40, cx: 0, cz: 0, inner: { x: 70, z: 50, r: 20 }, night: { value: 1 } };
    const maps = Object.fromEntries(Object.entries(model.maps).map(([k, x]: [string, Texture]) => { const t = x.clone(); t.minFilter = LinearMipmapLinearFilter; t.magFilter = LinearFilter; t.anisotropy = 4; t.needsUpdate = true; return [k, t]; })) as unknown as PlayerMaps;
    this.#squad = new Squad(model.asset, model.measures, maps, roof, false);
    this.#figure = this.#squad.create(); this.#motion = new Motion(model.asset);
    const lamp = (colour: string, power: number, at: [number, number, number]) => { const l = new DirectionalLight(colour, power); l.position.set(...at); this.#scene.add(l); };
    lamp('#fff1dc', 2.6, [-2.4, 2.6, 3.2]); lamp('#bcd4ff', 3.4, [2.6, 2.2, -2.8]); lamp('#ffffff', 1.6, [-2.8, 2.4, -2.4]); lamp('#ffffff', 0.7, [1.4, 1, 4]);
    this.#scene.environment = surroundings(r, heaven, 'night'); this.#scene.environmentIntensity = 0.95;
    this.#front.position.set(0, 1.4, 4); this.#scene.add(this.#front);
    this.#scene.add(this.#squad.root);
  }
  /** Diz se o rosto veio de foto com licença livre. Se não veio, é inventado, e a página diz isso. */
  sit(p: Sitter, garment = false): boolean {
    const kits = kitOf(p.club), sheet = nameSheet([{ name: shirtName(p.name), number: null }]);
    this.#sheet?.dispose(); this.#sheet = sheet.texture;
    const who = { playerId: p.id, name: p.name, ...(p.heightCm ? { heightCm: p.heightCm } : {}) }, { portraits } = this.#model, look = lookFor(who, p.club.name, portraits);
    this.#figure.dress(p.keeper ? kits.keeper : kits.home, look, sheet.texture, sheet.cell(0), p.keeper); this.#figure.suit(false);
    this.#figure.detail('close'); if (garment) this.#figure.garment(); this.#tall = 1.8 * look.height;
    this.#motion.reset();
    return portraitOf(who, p.club.name, portraits) !== null;
  }
  /** Dirigente: terno escuro e camisa branca, rosto inventado. Sem foto de ninguém. */
  /** Espera o cabelo de mulher (malha e textura) carregar, antes de desenhar. */
  /** Caixa da cabeça esculpida, para conferir o cabelo. */
  headBox(): { min: number[]; max: number[] } { return this.#figure.headBox(); }
  ready(): Promise<void> { return this.#hoodJob ?? Promise.resolve(); }
  sitExecutive(id: string, sex: Sex = 'm'): void {
    const sheet = nameSheet([{ name: '', number: null }]);
    this.#sheet?.dispose(); this.#sheet = sheet.texture;
    const look = executiveOf(id, sex);
    this.#figure.dress(suitOf(id), look, sheet.texture, sheet.cell(0)); this.#figure.suit(true);
    this.#figure.detail('close'); this.#tall = 1.8 * look.height;
    if (this.#hood) { this.#scene.remove(this.#hood); this.#hood = null; }
    const kind = (look.cut as { mesh?: string }).mesh;
    if (sex === 'f' && kind) this.#hoodJob = womanHair(kind, look.hair, this.#figure.headBox()).then((m) => { this.#hood = m; this.#scene.add(m); });
    this.#motion.reset();
  }
  draw(framing: Framing, w: number, h: number, ratio: number, /** Giro em radianos; 0 olha para a câmera. */ turn: number, dt = 0): void {
    const r = this.renderer, c = this.#camera;
    r.setPixelRatio(ratio); r.setSize(w, h, false); c.aspect = w / h;
    // A cabeça acompanha o corpo: quem olha decide de que lado vê.
    if (framing !== 'bust') this.#motion.step({ dt, game: dt, vx: 0, vy: 0, bx: Math.sin(turn) * 30, by: -Math.cos(turn) * 30, keeper: false, action: null, aim: null });
    this.#motion.heading = turn; if (framing !== 'bust') this.#lift(); this.#figure.pose(this.#motion, 0, 0);
    this.#front.intensity = framing === 'bust' ? 1.3 : 0;
    if (framing === 'bust') { const at = this.#tall * 0.955; c.position.set(0, at, 2.1); c.lookAt(0, at, 0); c.fov = 2 * Math.atan((this.#tall * 0.139) / 2.1) * 180 / Math.PI; }
    else if (framing === 'back') { const y = this.#tall * 0.662; c.position.set(-0.015, y + 0.22, 2.6); c.lookAt(-0.015, y, 0); c.fov = 16.8; }
    else { // Do joelho para cima: o rosto e a camisa ficam grandes.
      const at = this.#tall * 0.655; c.position.set(0, at + 0.15, 7); c.lookAt(0, at, 0); c.fov = 2 * Math.atan((this.#tall * 0.39) / 7) * 180 / Math.PI; }
    c.updateProjectionMatrix(); r.render(this.#scene, c);
  }
  /** Parado em campo o jogador olha para o chão perto dele; no retrato, ergue o rosto para a câmera. */
  #lift(): void {
    const { quat } = this.#motion;
    for (const [i, a] of this.#neck) { const o = i * 4, s = Math.sin(a / 2), c = Math.cos(a / 2), [x, y, z, w] = [quat[o]!, quat[o + 1]!, quat[o + 2]!, quat[o + 3]!]; quat.set([x * c + w * s, y * c + z * s, z * c - y * s, w * c - x * s], o); }
  }
  dispose(): void { this.#hood?.geometry.dispose(); this.#figure.dispose(); this.#squad.dispose(); this.#sheet?.dispose(); this.#scene.environment?.dispose(); this.renderer.dispose(); this.renderer.forceContextLoss(); }
}

/** Atleta que gira com o dedo ou o mouse. Desenha só quando algo muda, ou respirando se `alive`. */
export async function stand(canvas: HTMLCanvasElement, p: Sitter, alive: boolean, wanted: () => boolean): Promise<{ known: boolean; /** Gira e devolve o ângulo, de -180 a 180 graus. */ turn: (by: number) => number; dispose: () => void } | null> {
  const model = await posed();
  if (!wanted()) return null;
  const s = new Studio(canvas, model), known = s.sit(p);
  let turn = 0.32, last = 0, request = 0, /** Sem placa de vídeo o desenho não aparece no tempo medido aqui, mas prende a página: fica parado desde o começo. */ weak = softwareOnly();
  const draw = (dt: number) => { const { clientWidth: w, clientHeight: h } = canvas; if (w && h) s.draw('body', w, h, Math.min(devicePixelRatio, 2), turn, dt); };
  const frame = (at: number) => {
    request = requestAnimationFrame(frame);
    const dt = Math.min(0.1, (at - last) / 1000 || 0); last = at;
    const from = performance.now(); draw(dt);
    // Aparelho que não acompanha fica com a imagem parada.
    if (performance.now() - from > 60) { weak = true; cancelAnimationFrame(request); }
  };
  draw(0); if (alive && !weak) request = requestAnimationFrame(frame);
  const watch = new ResizeObserver(() => draw(0)); watch.observe(canvas);
  return { known, turn: (by) => { turn += by; if (by && (!alive || weak)) draw(0); return Math.round(Math.atan2(Math.sin(turn), Math.cos(turn)) * 180 / Math.PI); }, dispose: () => { cancelAnimationFrame(request); watch.disconnect(); s.dispose(); } };
}

/** Terno escuro, camisa branca. O mesmo código sempre dá o mesmo terno. */
const SUITS = ['#1b2029', '#22262e', '#262b36', '#1a1d24', '#2b2a33'];
function hashOf(id: string): number { let h = 0x811c9dc5; for (const c of id) h = Math.imul(h ^ c.codePointAt(0)!, 0x01000193) >>> 0; return h; }
/** Camiseta por baixo do paletó: da mesma cor, para a gola branca não aparecer. */
function suitOf(id: string): Kit {
  const suit = SUITS[hashOf(id) % SUITS.length]!;
  return { shirt: suit, trim: suit, ink: suit, edge: suit, pattern: 0, shorts: suit, socks: suit };
}
const SIZE = 176, SLOW = 900, REST = 20_000;
const done = new Map<string, string>();
let studio: Studio | null = null, line: Promise<unknown> = Promise.resolve(), tired = false, rest = 0;
const pause = () => new Promise<void>((ok) => { setTimeout(ok, 8); });
/** Camisa do atleta, de costas, para listas: um desenho por vez, guardado enquanto a página estiver aberta. Nulo se o aparelho for lento demais. */
export function jersey(p: Sitter, wanted: () => boolean, /** Lado da imagem, em pontos. */ size = SIZE): Promise<string | null> {
  const key = [p.id, p.club.name, p.keeper, size].join('|'), ready = done.get(key);
  if (ready) return Promise.resolve(ready);
  const next = line.then(async () => {
    if (done.has(key)) return done.get(key)!;
    if (tired || !wanted()) return null;
    const model = await posed(), first = !studio;
    clearTimeout(rest);
    studio ??= new Studio(document.createElement('canvas'), model);
    const from = performance.now();
    studio.sit(p, true); studio.draw('back', size, size, 1, Math.PI);
    const url = studio.renderer.domElement.toDataURL('image/webp', 0.88);
    // O primeiro desenho inclui a montagem do estúdio.
    if (!first && size === SIZE && performance.now() - from > SLOW) tired = true;
    done.set(key, url);
    rest = window.setTimeout(() => { studio?.dispose(); studio = null; }, REST);
    await pause();
    return url;
  });
  line = next.catch(() => null);
  return next;
}

/** Cabelo de mulher: malha do MakeHuman (long01 solto, ponytail01 preso, bob02 médio), ajustada à cabeça do Figure, com a textura do próprio MakeHuman. */
const hairs = new Map<string, Promise<{ geo: BufferGeometry; map: Texture }>>();
function hairMesh(kind: string): Promise<{ geo: BufferGeometry; map: Texture }> {
  let job = hairs.get(kind);
  if (!job) {
    job = (async () => {
      const j = await (await fetch(`/match3d/hair/${kind}.json`)).json();
      const geo = new BufferGeometry();
      geo.setAttribute('position', new Float32BufferAttribute(j.pos, 3)); geo.setAttribute('uv', new Float32BufferAttribute(j.uv, 2));
      geo.setIndex(j.idx); geo.computeVertexNormals();
      // O alfa do fio vira o canal verde (alphaMap); a cor vem do material, então o grisalho aparece.
      const img = await new TextureLoader().loadAsync(`/match3d/hair/${kind}.webp`);
      const cv = document.createElement('canvas'); cv.width = img.image.width; cv.height = img.image.height;
      const cx = cv.getContext('2d')!; cx.drawImage(img.image, 0, 0); const d = cx.getImageData(0, 0, cv.width, cv.height);
      for (let i = 0; i < d.data.length; i += 4) { const a = d.data[i + 3]!; d.data[i] = 255; d.data[i + 1] = a; d.data[i + 2] = 255; d.data[i + 3] = 255; }
      cx.putImageData(d, 0, 0);
      const map = new CanvasTexture(cv);
      return { geo, map };
    })();
    hairs.set(kind, job);
  }
  return job;
}
async function womanHair(kind: string, colour: string, head: { min: number[]; max: number[] }): Promise<Mesh> {
  const { geo, map } = await hairMesh(kind);
  // Cabelo alinhado à cabeça esculpida do Figure: mesmo topo, centro igual, 5% mais largo que o crânio.
  const p = geo.getAttribute('position') as Float32BufferAttribute;
  let hx = 0, hz = 0, hy = -9, hmin = 9, n = 0;
  for (let i = 0; i < p.count; i++) { hy = Math.max(hy, p.getY(i)); hmin = Math.min(hmin, p.getY(i)); hx = Math.max(hx, Math.abs(p.getX(i))); }
  void hz; void n;
  const s = (1.05 * (head.max[0]! - head.min[0]!) / 2) / hx, ox = (head.max[0]! + head.min[0]!) / 2, oz = (head.max[2]! + head.min[2]!) / 2;
  for (let i = 0; i < p.count; i++) p.setXYZ(i, ox + p.getX(i) * s, head.max[1]! + (p.getY(i) - hy) * s + 0.01, oz + p.getZ(i) * s);
  p.needsUpdate = true; geo.computeVertexNormals(); void hmin;
  return new Mesh(geo, new MeshStandardMaterial({ alphaMap: map, alphaTest: 0.15, color: colour, roughness: 0.85, metalness: 0, side: DoubleSide }));
}

const executives = new Map<string, string>();
/** Dirigente em 3D, só cabeça e pescoço, como imagem com fundo transparente. Inventado: nenhum rosto de pessoa real. Mesma fila dos outros desenhos. */
export function executive(id: string, wanted: () => boolean, size = SIZE, sex: Sex = 'm'): Promise<string | null> {
  const key = `${id}|${sex}|${size}`, ready = executives.get(key);
  if (ready) return Promise.resolve(ready);
  const next = line.then(async () => {
    if (executives.has(key)) return executives.get(key)!;
    if (tired || !wanted()) return null;
    const model = await posed();
    clearTimeout(rest);
    studio ??= new Studio(document.createElement('canvas'), model);
    studio.sitExecutive(id, sex); await studio.ready(); studio.draw('bust', size, size, 1, 0);
    const url = studio.renderer.domElement.toDataURL('image/webp', 0.88);
    executives.set(key, url);
    rest = window.setTimeout(() => { studio?.dispose(); studio = null; }, REST);
    await pause();
    return url;
  });
  line = next.catch(() => null);
  return next;
}
