/** Retratos dos atletas fora da partida: o mesmo jogador em 3D, com a camisa do clube, sobre fundo transparente. */
import { ACESFilmicToneMapping, BufferAttribute, BufferGeometry, Color, DirectionalLight, LinearFilter, LinearMipmapLinearFilter, Mesh, MeshStandardMaterial, PerspectiveCamera, Scene, WebGLRenderer, type Texture } from 'three';
import { shirtName, type ClubLook } from '../app/identity.ts';
import { type Kit, kitOf } from './kit.ts';
import { type Opening, softwareOnly, surroundings } from './light.ts';
import { executiveOf, lookFor, portraitOf } from './look.ts';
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
  readonly #camera = new PerspectiveCamera(20, 1, 0.1, 60);
  readonly #figure: Figure;
  readonly #squad: Squad;
  readonly #motion: Motion;
  /** Luz de frente, só no busto: a pele escura não some. */
  readonly #front = new DirectionalLight('#ffffff', 0);
  readonly #model: Model;
  readonly #neck: [number, number][];
  #sheet: Texture | null = null;
  #suit: Mesh | null = null;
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
  sitExecutive(id: string, suit: BufferGeometry): void {
    paint(suit, id);
    const sheet = nameSheet([{ name: '', number: null }]);
    this.#sheet?.dispose(); this.#sheet = sheet.texture;
    const look = executiveOf(id);
    this.#figure.dress(suitOf(id), look, sheet.texture, sheet.cell(0)); this.#figure.suit(true);
    this.#figure.detail('close'); this.#tall = 1.8 * look.height;
    this.#motion.reset();
    this.#suit ??= new Mesh(suit, new MeshStandardMaterial({ vertexColors: true, roughness: 0.72, metalness: 0 }));
    this.#figure.wear(this.#suit);
  }
  draw(framing: Framing, w: number, h: number, ratio: number, /** Giro em radianos; 0 olha para a câmera. */ turn: number, dt = 0): void {
    const r = this.renderer, c = this.#camera;
    r.setPixelRatio(ratio); r.setSize(w, h, false); c.aspect = w / h;
    // A cabeça acompanha o corpo: quem olha decide de que lado vê.
    if (framing !== 'bust') this.#motion.step({ dt, game: dt, vx: 0, vy: 0, bx: Math.sin(turn) * 30, by: -Math.cos(turn) * 30, keeper: false, action: null, aim: null });
    this.#motion.heading = turn; if (framing !== 'bust') this.#lift(); this.#figure.pose(this.#motion, 0, 0);
    this.#front.intensity = framing === 'bust' ? 1.3 : 0;
    if (framing === 'bust') { const at = this.#tall * 0.894; c.position.set(0, at, 2.1); c.lookAt(0, at, 0); c.fov = 2 * Math.atan((this.#tall * 0.139) / 2.1) * 180 / Math.PI; }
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
  dispose(): void { this.#figure.dispose(); this.#squad.dispose(); this.#sheet?.dispose(); this.#scene.environment?.dispose(); this.renderer.dispose(); this.renderer.forceContextLoss(); }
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

/** Paletó de dirigente (suit.bin, de build-player-3d.py): malha parada no repouso. A cor vem do código do dirigente, e é pintada antes de cada desenho. */
let suitGeometry: Promise<BufferGeometry> | null = null;
const TIES = ['#4a0f16', '#1d3557', '#5c4a12', '#2d5a3d', '#3b1f4a'];
function hashOf(id: string): number { let h = 0x811c9dc5; for (const c of id) h = Math.imul(h ^ c.codePointAt(0)!, 0x01000193) >>> 0; return h; }
/** Pinta o paletó: grafite, lapela um tom acima, camisa branca na abertura em V e gravata comprida. */
function paint(g: BufferGeometry, id: string): void {
  const h = hashOf(id), pos = g.getAttribute('position').array as Float32Array, nor = g.getAttribute('normal').array as Float32Array;
  const col = (g.getAttribute('color') as BufferAttribute).array as Float32Array;
  const base = new Color(SUITS[h % SUITS.length]!), lapel = base.clone().offsetHSL(0, 0, 0.05), shirt = new Color('#ece9e2'), tie = new Color(TIES[(h >>> 8) % TIES.length]!);
  for (let i = 0; i < pos.length / 3; i++) {
    const x = Math.abs(pos[i * 3]!), y = pos[i * 3 + 1]!, front = nor[i * 3 + 2]! > 0.1;
    const vee = 0.03 + (1.44 - y) * 0.1, taper = 0.008 + (1.42 - y) * 0.02;
    let c = base;
    if (front && y > 1.2 && y < 1.44) {
      if (x < vee) c = shirt;
      else if (x < vee + 0.05) c = lapel;
    }
    // Gravata: comprida, do nó para baixo, mais larga embaixo.
    if (front && y > 1.14 && y < 1.42 && x < taper) c = tie;
    col.set([c.r, c.g, c.b], i * 3);
  }
  (g.getAttribute('color') as BufferAttribute).needsUpdate = true;
}
function loadSuit(): Promise<BufferGeometry> {
  suitGeometry ??= fetch('/match3d/suit.bin').then((r) => r.arrayBuffer()).then((buf) => {
    const size = new DataView(buf).getUint32(0, true), head = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, size))) as { vertices: number; triangles: number };
    const at = 4 + size, n = head.vertices;
    const pos = new Float32Array(buf, at, n * 3), nor = new Float32Array(buf, at + n * 12, n * 3), idx = new Uint16Array(buf, at + n * 24, head.triangles * 3);
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(pos.slice(), 3)); g.setAttribute('normal', new BufferAttribute(nor.slice(), 3)); g.setAttribute('color', new BufferAttribute(new Float32Array(n * 3), 3));
    g.setIndex(new BufferAttribute(idx.slice(), 1));
    return g;
  });
  return suitGeometry;
}
const executives = new Map<string, string>();
/** Dirigente em 3D, do joelho para cima, como imagem. Inventado: nenhum rosto de pessoa real. Mesma fila dos outros desenhos. */
export function executive(id: string, wanted: () => boolean, size = SIZE): Promise<string | null> {
  const key = `${id}|${size}`, ready = executives.get(key);
  if (ready) return Promise.resolve(ready);
  const next = line.then(async () => {
    if (executives.has(key)) return executives.get(key)!;
    if (tired || !wanted()) return null;
    const model = await posed();
    clearTimeout(rest);
    studio ??= new Studio(document.createElement('canvas'), model);
    studio.sitExecutive(id, await loadSuit()); studio.draw('bust', size, size, 1, 0);
    const url = studio.renderer.domElement.toDataURL('image/webp', 0.88);
    executives.set(key, url);
    rest = window.setTimeout(() => { studio?.dispose(); studio = null; }, REST);
    await pause();
    return url;
  });
  line = next.catch(() => null);
  return next;
}
