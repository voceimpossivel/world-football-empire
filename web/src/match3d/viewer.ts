/** A cena da partida: recebe quadros, desenha. Não sabe nada de React nem decide nada do jogo. */
import { dimOf, soak, Weather } from './rain.ts';
import { apart, asides, holder, keeperNear, Lean, reaches, runup, skirt, tuck } from './touch.ts';
import { DoubleSide, SRGBColorSpace, CustomToneMapping, Color, Euler, Fog, type Group, InstancedMesh, Light, Matrix4, Mesh, LinearFilter, LinearMipmapLinearFilter, PCFShadowMap, PerspectiveCamera, Quaternion, RepeatWrapping, Scene, Source, HemisphereLight, type IUniform, Vector3, WebGLRenderer, type Object3D, Texture, type Material, PlaneGeometry, MeshBasicMaterial, Sprite, SpriteMaterial, CanvasTexture } from 'three';
import { shirtName, type ClubLook } from '../app/identity.ts';
import { Actions, nearest, type PlayEvent } from './actions.ts';
import { image, load, type Model } from './model.ts';
import { Clock, emptyMoment, PHASE, PLAYERS, RESTART, TICKS, Track } from './frames.ts';
import { kicksAt, skipTo } from './feed.ts';
import { CLOSE, FRAME, GoalShow } from './goalshow.ts';
import { revelAt, type Runner } from './revel.ts';
import { Officials } from './officials.ts';
import { kitsFor } from './kit.ts';
import { Lens } from './lens.ts';
import { leaversAt, MOST } from './leavers.ts';
import { breathe, mannerOf, Motion, type Manner, STATURE } from './motion.ts';
import { lookFor, lookOf } from './look.ts';
import { nameSheet, Squad, type Figure, type PlayerMaps } from './players.ts';
import { recapOf, reviewed, reviewsOf, stillOf, type Review, type Still } from './review.ts';
import { cuesBetween, Sound, tension } from './sound.ts';
import { Crowd, heatOf } from './crowd.ts';
import { town, walkers } from './town.ts';
import { MOODS, plainSky, reveal, softwareOnly, sky, sun, surroundings, type Mood, type Opening } from './light.ts';
import { LATER, bytes, picture } from './files.ts';
import { canvasOf, type Pitch } from './paint.ts';
import { shirtOf } from './shirt.ts';
import { parseDetail } from '../app/game.ts';
import { ball as makeBall, benchSeats, contacts, STREAKS, streaks, disposeAll, goal, handheld, marker, offsideLine, type Screens, stadium } from './stadium.ts';
import { layoutOf, seatsOf, type Layout, type Venue } from './ground.ts';
import { grass, tufts } from './turf.ts';

export const CAMERAS = ['tv', 'near', 'tactical', 'goal', 'air'] as const;
export type CameraMode = (typeof CAMERAS)[number];
export interface Entrant { rosterIndex: number; playerId: string; name: string; heightCm?: number }
export interface ViewerSide extends ClubLook { lineup: readonly Entrant[] }
export interface Status { tick: number; score: [number, number] | null; /** Falta quadro para continuar. */ waiting: boolean; /** Mostrando a imagem parada do impedimento. */ still: boolean; /** Revendo o gol em câmera lenta. */ again: boolean }

/** Segundos da imagem do impedimento, e até que velocidade ela aparece ao vivo: acima disso, perderia jogo demais. */
const LINES = 3.5, CALM = 2;
const BALL = 0.11, SEEN = 1.25; // desenhada um quarto maior, para aparecer de longe
/** Do melhor ao mais leve, sem nunca descer de um ponto de imagem por ponto da tela: abaixo disso tudo virava borrão. resolução máxima, sombra, parte do público e acabamento de câmera. */
/** Celular: a placa desenha por blocos, e o acabamento de câmera custa a ela mais que a cena inteira. Começa no meio e só sobe se sobrar folga. Sombra e nitidez ficam em todos: quem não acompanha desenha metade dos quadros, em ritmo constante, em vez de perder a imagem. */
const POCKET = [{ ratio: 2, shadow: true, crowd: 1, lens: false }, { ratio: 1.6, shadow: true, crowd: 0.95, lens: false }, { ratio: 1.3, shadow: true, crowd: 0.85, lens: false }] as const;
/** Sem placa de vídeo quem desenha é o processador: menos pontos e descanso entre os quadros, para os botões responderem desde o começo. */
const BARE = [{ ratio: 0.6, shadow: false, crowd: 0.35, lens: false }] as const;
const pocket = (): boolean => matchMedia('(pointer: coarse)').matches && Math.min(screen.width, screen.height) < 820;
const LEVELS = [{ ratio: 2, shadow: true, crowd: 1, lens: true }, { ratio: 1.5, shadow: true, crowd: 1, lens: true }, { ratio: 1, shadow: true, crowd: 1, lens: true }, { ratio: 1, shadow: true, crowd: 0.8, lens: false }, { ratio: 1, shadow: false, crowd: 0.6, lens: false }, { ratio: 1, shadow: false, crowd: 0.35, lens: false }] as const;

interface Stage extends Model { heaven: Texture; field: Texture; cement: Texture }
/** O que fica em volta do estádio: chega depois, com a partida já na tela. */
interface Around { trees: Texture; tar: Texture; windows: Texture; cars: ArrayBuffer | null }
let around: Promise<Around> | null = null;
function loadAround(): Promise<Around> {
  around ??= Promise.all([image('trees'), image('asphalt'), image('walls'), bytes('cars.bin').catch(() => null)]).then(([trees, tar, windows, cars]) => ({ trees, tar, windows, cars })).catch((e: unknown) => { around = null; throw e; });
  return around;
}
/** O jogador e o que aparece com ele no primeiro quadro: céu, gramado e concreto. O rosto e os dois últimos entram em miniatura. */
const loadScene = async (): Promise<Stage> => { const [player, heaven, field, cement] = await Promise.all([load('face-mini'), image('sky'), image('turf-mini'), image('concrete-mini')]); return { ...player, heaven, field, cement }; };

const SPOT = new Vector3();
/** Pontos do alto da arquibancada; onde não há arquibancada, o chão. */
const rimOf = (o: Layout): Vector3[] => o.bowl.parts.flatMap((s, i) => { const p = o.parts[i]!, n = Math.max(3, Math.ceil(s.long / 8)); return Array.from({ length: n }, (_, k) => { const [x, z] = o.bowl.at(s.from + ((k + 0.5) / n) * s.long, p.end); return new Vector3(x, p.top, z); }); });

/** Devolve a vez à página: cliques, rolagem e textos passam na frente. */
const breath = (): Promise<void> => new Promise((ok) => { setTimeout(ok); });
const bits = (from: CanvasImageSource): Promise<ImageBitmap> => createImageBitmap(from, { imageOrientation: 'flipY', premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
/** Espera o que mudou na página aparecer na tela. Escondida, a página não desenha. */
const painted = (): Promise<void> => new Promise((ok) => { if (document.hidden) setTimeout(ok); else requestAnimationFrame(() => requestAnimationFrame(() => ok())); });
let turns: Promise<boolean> | null = null;
/** A foto já virada, onde o navegador vira de verdade (os antigos ignoram o pedido e ela sairia de cabeça para baixo). Senão, a própria foto. */
async function flipped(full: HTMLImageElement): Promise<HTMLImageElement | ImageBitmap> {
  turns ??= (async () => {
    const c = document.createElement('canvas'); c.width = 1; c.height = 2; const g = c.getContext('2d')!; g.fillStyle = '#fff'; g.fillRect(0, 0, 1, 1); g.fillStyle = '#000'; g.fillRect(0, 1, 1, 1);
    const b = await bits(c); g.clearRect(0, 0, 1, 2); g.drawImage(b, 0, 0); b.close(); return g.getImageData(0, 0, 1, 1).data[0]! < 128;
  })().catch(() => false);
  return (await turns) ? bits(full).catch(() => full) : full;
}

/** Leva `at` até `to` como uma mola amortecida, que chega sem passar do ponto. */
const PULL = new Vector3();
/** Alguém em pé em (x, z) fica na frente da bola, vista de `eye`? */
export const blocks = (eye: { x: number; z: number }, ball: { x: number; z: number }, x: number, z: number): boolean => {
  const ax = ball.x - eye.x, az = ball.z - eye.z, l = Math.hypot(ax, az) || 1, along = ((x - eye.x) * ax + (z - eye.z) * az) / (l * l);
  return along > -0.1 && along < 0.9 && Math.abs((x - eye.x) * az - (z - eye.z) * ax) / l < 0.8;
};
function ease(at: Vector3, speed: Vector3, to: Vector3, w: number, dt: number): void {
  const fade = Math.exp(-w * dt), off = at.sub(to);
  PULL.copy(off).multiplyScalar(w).add(speed);
  speed.addScaledVector(PULL, -w * dt).multiplyScalar(fade);
  off.addScaledVector(PULL, dt).multiplyScalar(fade).add(to);
}

/** Um material usado por peça solta e por peça repetida faz a placa trocar de programa duas vezes por quadro: cada uma fica com o seu. */
function unshare(root: Object3D): void {
  const plain = new Set<Material>(), copies = new Map<Material, Material>();
  // Transparente de dois lados é desenhado em duas passadas que trocam de programa a cada quadro; uma basta.
  root.traverse((o) => { if (o instanceof Mesh) for (const m of [o.material].flat()) { if (m.transparent && m.side === DoubleSide) m.forceSinglePass = true; if (!(o instanceof InstancedMesh)) plain.add(m); } });
  root.traverse((o) => {
    if (!(o instanceof InstancedMesh) || Array.isArray(o.material) || !plain.has(o.material)) return;
    const m = o.material as Material;
    let copy = copies.get(m);
    if (!copy) { copy = m.clone(); copy.onBeforeCompile = m.onBeforeCompile; copy.customProgramCacheKey = m.customProgramCacheKey; copies.set(m, copy); }
    o.material = copy;
  });
}

export class Viewer {
  readonly track: Track;
  readonly clock = new Clock();
  camera: CameraMode = 'tv';
  /** Ordem vigente de cada lado (linha, vinda da transmissão); só a câmera tática desenha a linha. */
  orders: { home?: { line: number; width?: number } | null; away?: { line: number; width?: number } | null } | null | undefined = null;
  #line: Mesh[] = [];
  #shirts: string[] = ['#ffffff', '#000000'];
  #tacticalFov = 45;
  #dots: Sprite[] = [];
  #marks?: HTMLDivElement;
  #markEls: HTMLDivElement[] = [];
  #pending: { x: number; y: number; z: number; r: number; fill: string; text: string; ink: string; ring: string; name?: string | undefined; roster?: number | undefined; side?: 'home' | 'away' | undefined }[] = [];
  #tapTimer: number | undefined;
  #tapHandler: ((ev: PointerEvent) => void) | undefined;
  #tapEl?: HTMLDivElement;
  #tags = new Map<string, CanvasTexture>();
  /** Ao vivo segue a transmissão; senão, toca o que há na memória. */
  live = false;
  playing = true;
  /** Segundos de jogo por segundo real. */
  speed = 1;
  onStatus: (s: Status) => void = () => {};
  #said = '';
  readonly #renderer: WebGLRenderer;
  /** Nulo em aparelho fraco: a cena vai direto para a tela. */ #lens: Lens | null = null;
  readonly #scene = new Scene();
  readonly #view = new PerspectiveCamera(28, 16 / 9, 0.5, 900);
  readonly #sun = sun();
  #crowd: Crowd;
  #bench: Crowd;
  /** No celular o jogo começa com a torcida simples; esta monta a detalhada para a troca, já com a bola rolando. */
  #richer: (() => Crowd)[] | null = null;
  /** Ao vivo, a troca espera a bola parar de vez (intervalo, tempo pedido, fim): montar a torcida trava o quadro. */
  #stopped: Promise<void> | null = null;
  #resume = (): void => {};
  holdCrowd(): void { this.#stopped ??= new Promise((ok) => { this.#resume = ok; }); }
  rest(): void { this.holdCrowd(); this.#resume(); }
  readonly #contacts: InstancedMesh;
  readonly #weak: boolean;
  readonly #roof: Opening;
  readonly #land: Layout;
  readonly #halo: Object3D;
  readonly #streaks: InstancedMesh;
  readonly #photo: Texture;
  readonly #sky: ReturnType<typeof sky>;
  readonly #plain: HemisphereLight | null;
  readonly #around: Partial<Record<Mood, Texture>> = {};
  #mood: Mood = 'day';
  /** Chuva e poças do jogo, se houver. */
  #weather: Weather | null = null;
  #dim = 1;
  /** O tamanho de quem está no meio da imagem, em pontos da tela: decide a malha. */
  readonly #nets: [IUniform<number[]>, IUniform<number[]>];
  readonly #ball: Object3D;
  readonly #ring: Object3D;
  readonly #squad: Squad;
  readonly #men: { figure: Figure; motion: Motion; lean: Lean; roster: number }[];
  readonly #actions: Actions;
  readonly #officials = new Officials();
  /** Há quantos segundos se comemora. */ #glad = 0;
  readonly #coaches: { figure: Figure; motion: Motion }[];
  /** Todos os que não jogam. */
  /** Grama com volume, só nos planos de perto. */ readonly #tufts: InstancedMesh; readonly #ahead = new Vector3();
  /** A corrida de quem acabou de marcar, enquanto a imagem da partida está parada. */ #revel: Map<number, Runner> | null = null;
  /** Quem está saindo de campo. */ readonly #leaving: { figure: Figure; motion: Motion; who: string }[];
  readonly #extras: { figure: Figure; motion: Motion }[];
  readonly #judges: { figure: Figure; motion: Motion; prop: ReturnType<typeof handheld> }[];
  readonly #now = emptyMoment();
  readonly #after = emptyMoment();
  readonly #pitch: Pitch;
  readonly #label: HTMLElement;
  readonly #sides: [ViewerSide, ViewerSide];
  readonly #dress: (figure: Figure, i: number, roster: number) => void;
  readonly #sheets: Texture[] = [];
  readonly #eye = new Vector3();
  readonly #look = new Vector3();
  /** Velocidade da câmera e do ponto para onde ela olha. */
  readonly #eyeing = new Vector3(); readonly #looking = new Vector3();
  readonly #watch: ResizeObserver;
  #fov = 28;
  #end: 1 | -1 = 1;
  readonly #show = new GoalShow();
  #stills: Still[] = [];
  #reviews: Review[] = [];
  /** Revendo o último lance enquanto a bola está parada, ao vivo. */
  #recap = false;
  /** Tick mostrado no último desenho. */
  #shown = 0;
  /** Impedimento em exibição: a imagem do passe e há quanto tempo está na tela. */
  #still: { of: Still; for: number } | null = null;
  readonly #lines: [Object3D, Object3D];
  readonly #spot = new Matrix4();
  readonly #turn = new Euler();
  readonly #size = new Vector3();
  #scored = new Map<number, 'home' | 'away' | null>();
  #party: 'home' | 'away' | null = null;
  #cut = true;
  #last = 0;
  #request = 0;
  #told = 0;
  /** De 0 (no campo) a 1 (nas mãos). */ #grip = 0;
  readonly #palms = new Vector3();
  #carrier = -1;
  #held = 0;
  readonly #caught = new Vector3();
  #seen = true;
  #level = 1;
  #levels: readonly { ratio: number; shadow: boolean; crowd: number; lens: boolean }[] = LEVELS;
  /** O alto das arquibancadas, em volta: decide se a cidade aparece. */
  readonly #rim: readonly Vector3[];
  #town: Group | null = null;
  /** Volta da câmera aérea, em radianos. */
  #orbit = 0;
  readonly #stands: Group;
  readonly #rough: Texture;
  readonly #small: Record<(typeof LATER)[number], Texture>;
  #gone = false;
  /** Torcida, bancos e cidade já estão na cena. */
  filled = false;
  /** Segundos que a repetição já esperou no apito pelo resto do estádio. */
  #waited = 0;
  /** Partes da arquibancada ainda por desenhar, só sem placa de vídeo. */
  #late: Object3D[] = [];
  #slow = 0;
  /** Metade dos quadros da tela, sempre no mesmo compasso. */
  #steady = false;
  #easing = false;
  #count = 0;
  /** Quadros que atrasaram, quadro normal da tela em milésimos, contas boas seguidas e o melhor nível que ainda se pode tentar. */
  #hitch = 0;
  #beat = 17;
  #good = 0;
  #top = 0;
  /** Pausa entre um desenho e outro, em ms. */
  #rest = 0;
  /** A placa ainda desenha o quadro anterior; só se olha sem placa de vídeo. */
  #drawing = false;
  #drawn = 0;
  /** Tempo real e de jogo que passou sem desenho. */
  #owed: [number, number] = [0, 0];
  readonly #sight: IntersectionObserver;
  #sound: Sound | null = null;
  #list: readonly PlayEvent[] = [];
  readonly #screens: Screens;

  static async open(canvas: HTMLCanvasElement, label: HTMLElement, o: { pitch: Pitch; home: ViewerSide; away: ViewerSide; track: Track; /** O estádio, se conhecido. */ venue?: Venue | null; /** Parte da lotação, de 0 a 1. */ full?: number; /** Ainda há quem assista? A tela pode fechar durante a carga. */ wanted: () => boolean }): Promise<Viewer | null> {
    const model = await loadScene();
    if (!o.wanted()) return null;
    const v = new Viewer(canvas, label, o, model);
    // Em partes: sem placa de vídeo, ou em celular fraco, montar tudo de uma vez congelaria a página por segundos.
    canvas.style.opacity = '0';
    if (v.#weak) for (const _ of v.#prepare()) { await v.#settled(); if (!o.wanted()) { v.dispose(); return null; } } else { await breath(); await v.#compile(v.#scene); if (!o.wanted()) { v.dispose(); return null; } }
    canvas.style.opacity = ''; v.#cut = true;
    v.#request = requestAnimationFrame(v.#frame);
    // Com a bola já rolando na tela, chegam a torcida, os bancos e a cidade, um pouco por quadro.
    void v.#fill().catch(() => { v.filled = true; /* sem a cidade a partida acontece igual */ });
    return v;
  }
  /** Traduz os programas da placa todos ao mesmo tempo e sem parar a página, para o destino em que serão usados. */
  async #compile(what: Object3D): Promise<void> {
    const r = this.#renderer, old = r.getRenderTarget(); r.setRenderTarget(this.#lens?.target ?? null);
    const done = r.compileAsync(what, this.#view, this.#scene); r.setRenderTarget(old); await done;
  }
  /**
   * Espera a placa terminar o que já recebeu. O desenho corre em outro processo: sem esta espera a página parece
   * pronta e fica segundos sem responder aos cliques, enquanto a fila anda.
   */
  async #settled(): Promise<void> {
    const gl = this.#renderer.getContext() as WebGL2RenderingContext, sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0), begun = performance.now();
    gl.flush(); await breath();
    while (sync && !gl.isContextLost() && gl.getSyncParameter(sync, gl.SYNC_STATUS) === gl.UNSIGNALED && performance.now() - begun < 8000) await new Promise((ok) => setTimeout(ok, 15));
    if (sync) gl.deleteSync(sync);
  }
  /** Troca as miniaturas do rosto, do gramado e do concreto pelas fotos inteiras. Sem elas a partida segue com as miniaturas. */
  async #sharpen(): Promise<void> {
    // Já desembrulhada fora da linha do jogo (e virada, porque a placa não vira este formato): subir custa bem menos.
    const ready = LATER.map(async (name) => { const full = await picture(name).catch(() => null); return full && await flipped(full); });
    // Uma foto por quadro: subir as três juntas parava o celular por quase meio segundo com a bola rolando.
    for (const [i, name] of LATER.entries()) {
      const full = await ready[i]!, t = this.#small[name];
      if (this.#gone) return;
      if (!full) continue;
      t.dispose(); t.source = new Source(full); t.flipY = !('close' in full); t.needsUpdate = true; this.#renderer.initTexture(t);
      await new Promise<void>((ok) => { setTimeout(ok, 60); });
    }
  }
  async #fill(): Promise<void> {
    // Vários passos por quadro enquanto couberem em poucos milésimos.
    let since = performance.now();
    for (const o of this.#late) { if (o !== this.#halo || this.#mood !== 'day') o.visible = true; await this.#settled(); await breath(); if (this.#gone) return; }
    if (!this.#richer) { await this.#sharpen(); if (this.#gone) return; }
    // Antes do apito ninguém vê a bola rolar: cada quadro pode trabalhar bem mais, e o campo fica pronto antes.
    const turn = async () => { if (performance.now() - since < (!this.filled && this.clock.tick < 2 * TICKS ? 32 : 6)) return; await new Promise<void>((ok) => { if (this.#weak) setTimeout(ok, 60); else if (document.hidden) setTimeout(ok); else requestAnimationFrame(() => { setTimeout(ok); }); }); since = performance.now(); };
    for (const group of [this.#crowd, this.#bench]) {
      for (const wait of group.portraits) { await wait; if (this.#weak) await this.#settled(); await turn(); if (this.#gone) return; }
      await this.#compile(group.mesh); if (this.#gone) return;
      this.#scene.add(group.mesh);
    }
    const { trees, tar, windows, cars } = await loadAround(); await turn(); if (this.#gone) return;
    const dressed = (t: Texture, anisotropy: number, colour = true) => { const x = t.clone(); if (colour) x.colorSpace = SRGBColorSpace; x.minFilter = LinearMipmapLinearFilter; x.anisotropy = anisotropy; x.needsUpdate = true; return x; };
    const road = dressed(tar, 8, false); road.wrapS = road.wrapT = RepeatWrapping;
    const all = town(this.#land, dressed(trees, 4), this.#rough, road, dressed(windows, 4), this.#weak || this.#levels === POCKET ? null : cars);
    unshare(all);
    await turn(); if (this.#gone) { disposeAll(all); return; }
    await this.#compile(all); if (this.#gone) { disposeAll(all); return; }
    // A cidade só aparece por cima da arquibancada, muitas vezes no lance do gol: as fotos dela sobem antes, uma por quadro, e não todas juntas naquela hora.
    const photos = new Set<Texture>(); all.traverse((o) => { if (o instanceof Mesh) for (const m of [o.material].flat()) for (const v of Object.values(m)) if (v instanceof Texture) photos.add(v); });
    for (const t of photos) { this.#renderer.initTexture(t); await turn(); if (this.#gone) { disposeAll(all); return; } }
    this.#town = all; this.#stands.add(all); this.#dressTown(); this.filled = true;
    if (!this.#richer) return;
    await this.#stopped; if (this.#gone) return;
    // A troca trava a imagem por um instante: o selo cobre o campo, e precisa aparecer na tela antes.
    const box = this.#renderer.domElement.parentElement;
    box?.setAttribute('data-swapping', '');
    await painted(); if (this.#gone) return;
    await this.#sharpen(); if (this.#gone) return;
    for (const [i, make] of this.#richer.entries()) {
      await turn(); if (this.#gone) return;
      const group = make();
      for (const wait of group.portraits) { await wait; await turn(); if (this.#gone) return group.dispose(); }
      await this.#compile(group.mesh); if (this.#gone) return group.dispose();
      const old = i ? this.#bench : this.#crowd;
      if (i) this.#bench = group; else { group.share = this.#levels[this.#level]!.crowd; this.#crowd = group; }
      this.#scene.add(group.mesh); this.#scene.remove(old.mesh); disposeAll(old.mesh); old.dispose();
    }
    await painted();
    box?.removeAttribute('data-swapping');
  }
  /** Carros prontos só onde sobra força; sombra do sol só de dia. */
  #dressTown(): void {
    const lens = this.#levels[this.#level]!.lens, find = (n: string) => this.#town?.getObjectByName(n), fine = find('cars-fine'), easy = find('cars-plain'), shade = find('shade');
    if (fine) fine.visible = lens; if (easy) easy.visible = !fine || !lens; if (shade) shade.visible = this.#mood === 'day';
  }
  /** De dentro do estádio a cidade só aparece por cima da arquibancada: se o alto dela está fora do quadro, não se desenha nada lá fora. */
  #hide(): void {
    if (!this.#town) return;
    const eye = this.#view.position, seen = this.#rim.some((p) => { SPOT.copy(p).project(this.#view); return SPOT.z < 1 && Math.abs(SPOT.x) < 1.25 && SPOT.y < 1.02; });
    this.#town.visible = seen; const low = this.#town.getObjectByName('low'); if (low) low.visible = this.#rim.some((p) => eye.y > p.y * 0.92);
  }
  /**
   * Um primeiro desenho por parte: é nele que a placa traduz os programas e recebe as texturas. Antes de aparecer a
   * imagem entra só o que o jogo pede: céu, gramado, traves, bola e jogadores. A arquibancada vem com a bola rolando.
   */
  *#prepare(): Generator<void> {
    yield;
    const apart = (o: Object3D) => (o.children.length && !(o instanceof Mesh) ? o.children : [o]), drawn = (o: Object3D) => o.visible && !(o instanceof Light);
    this.#late = this.#stands.children.filter(drawn); for (const o of this.#late) o.visible = false;
    const parts = this.#scene.children.filter((o) => o !== this.#stands && o !== this.#squad.root).flatMap(apart).filter(drawn), men = this.#squad.root.children.filter(drawn), first = men.slice(0, 1), rest = men.slice(1);
    for (const o of [...parts, ...men]) o.visible = false;
    // Os jogadores usam os mesmos programas: depois do primeiro, os outros entram juntos.
    for (const group of [...parts.map((o) => [o]), first, rest]) { for (const o of group) o.visible = true; this.#renderer.render(this.#scene, this.#view); for (const o of group) o.visible = false; yield; }
    for (const o of [...parts, ...men]) o.visible = true;
  }
  private constructor(canvas: HTMLCanvasElement, label: HTMLElement, o: { pitch: Pitch; home: ViewerSide; away: ViewerSide; track: Track; venue?: Venue | null; full?: number }, { asset, measures, maps, heaven, field, cement, portraits }: Stage) {
    STATURE.of = pocket() ? 1.14 : 1; // antes de vestir os bonecos
    this.#pitch = o.pitch; this.#label = label; this.#sides = [o.home, o.away];
    this.track = o.track; this.#actions = new Actions(this.track);
    const weak = softwareOnly(), r = this.#renderer = new WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    reveal(); r.toneMapping = CustomToneMapping; r.debug.checkShaderErrors = false; r.shadowMap.enabled = true; r.shadowMap.type = PCFShadowMap;
    // As texturas morrem com a cena; as imagens ficam guardadas.
    const mine = Object.fromEntries(Object.entries(maps).map(([k, x]: [string, Texture]) => { const t = x.clone(); t.minFilter = LinearMipmapLinearFilter; t.magFilter = LinearFilter; t.anisotropy = 4; t.needsUpdate = true; return [k, t]; })) as unknown as PlayerMaps;
    const kits = kitsFor(o.home, o.away), s = this.#scene;
    this.#shirts = [kits.home.shirt, kits.away.shirt];
    s.fog = new Fog('#b9c9d6', 170, 820); this.#weak = weak; this.#plain = weak ? plainSky() : null; if (this.#plain) s.add(this.#plain);
    const land = this.#land = layoutOf(o.pitch, o.venue ?? null), roof = this.#roof = land.opening, lawn = field.clone(), turf = (lawn.colorSpace = SRGBColorSpace, lawn.needsUpdate = true, grass(o.pitch, roof, land.lawn, lawn)); this.#tufts = tufts(o.pitch, roof, land.lawn, turf);
    const air = o.venue?.weather;
    if (air) { soak(turf, air); soak(this.#tufts, air); if (air.rain !== 'none' || air.pitch === 'flooded') { this.#weather = new Weather(air, o.pitch, weak, roof.night); s.add(this.#weather.root); } this.#dim = dimOf(air); this.#sun.intensity = MOODS[this.#mood].power * this.#dim; }
    this.#contacts = contacts(PLAYERS + 5 + MOST + 1);
    this.#ball = makeBall(BALL * SEEN); this.#ring = marker(); this.#lines = [offsideLine(o.pitch, '#4cc9ff'), offsideLine(o.pitch, '#ff3b4e')];
    const posts = [goal(o.pitch, 1, roof), goal(o.pitch, -1, roof)] as const; this.#nets = [posts[0].userData['push'] as IUniform<number[]>, posts[1].userData['push'] as IUniform<number[]>];
    this.#photo = heaven.clone(); this.#photo.generateMipmaps = false; this.#photo.minFilter = LinearFilter; this.#photo.needsUpdate = true; this.#sky = sky(this.#photo); this.#streaks = streaks(PLAYERS + 5 + MOST);
    const rough = this.#rough = cement.clone(); rough.anisotropy = 4; rough.needsUpdate = true;
    this.#small = { face: mine.face, turf: lawn, concrete: rough };
    const stands = stadium(o.pitch, [kits.home.shirt, kits.away.shirt, kits.home.trim], [o.home.name, o.away.name], land, rough); unshare(stands); this.#stands = stands; this.#halo = stands.getObjectByName('halo')!; this.#screens = stands.userData['screens'] as Screens;
    for (const goal of posts) unshare(goal);
    s.add(this.#sky, turf, this.#tufts, ...posts, stands, this.#streaks, this.#contacts, this.#ball, this.#ring, ...this.#lines, this.#sun, this.#sun.target);
    this.#squad = new Squad(asset, measures, mine, roof, weak);
    const phone = !weak && pocket(), crowd = (i: number, cast: 'all' | 'some' | 'bare') => new Crowd(r, this.#squad, asset, kits, i ? benchSeats(o.pitch) : [...seatsOf(land, o.full), ...walkers(land)], roof, cast, i === 1);
    const first = weak || phone ? 'bare' : 'all'; this.#crowd = crowd(0, first); this.#bench = crowd(1, first); if (phone) this.#richer = [0, 1].map((i) => () => crowd(i, 'some')); s.add(this.#squad.root);
    this.#men = Array.from({ length: PLAYERS }, () => ({ figure: this.#squad.create(), motion: new Motion(asset), lean: new Lean(), roster: -1 }));
    const plain = nameSheet([]); this.#sheets.push(plain.texture);
    this.#judges = this.#officials.men.map((_, i) => {
      const figure = this.#squad.create(), prop = handheld(i ? 'flag' : 'card');
      figure.dress(kits.referee, { ...lookOf(`${o.home.name}|${o.away.name}|${i}`), boots: '#16181c' }, plain.texture, [0, 0, 0, 0]); figure.carry(prop.root);
      return { figure, motion: new Motion(asset), prop };
    });
    // Um técnico de cada lado, de roupa escura, em pé na área dele. É figura genérica, não o treinador do clube.
    this.#coaches = this.#sides.map((side, i) => {
      const figure = this.#squad.create(), suit = i ? '#23262d' : '#1b2438';
      figure.dress({ ...kits.referee, shirt: suit, trim: suit, ink: suit, edge: suit, shorts: '#191c22', socks: '#191c22' }, { ...lookOf(`${side.name}|banco`), boots: '#101114' }, plain.texture, [0, 0, 0, 0]); figure.trousers();
      return { figure, motion: new Motion(asset) };
    });
    this.#leaving = Array.from({ length: MOST }, () => ({ figure: this.#squad.create(), motion: new Motion(asset), who: '' }));
    this.#extras = [...this.#judges, ...this.#coaches, ...this.#leaving];
    const sheets = this.#sides.map((side) => { const list = [...side.lineup], sheet = nameSheet(list.map((p) => ({ name: shirtName(p.name), number: shirtOf(p.rosterIndex) }))); this.#sheets.push(sheet.texture); return { list, sheet }; });
    this.#dress = (figure, i, roster) => {
      const home = i < 11, { list, sheet } = sheets[home ? 0 : 1]!, at = list.findIndex((p) => p.rosterIndex === roster), keeper = i % 11 === 0;
      figure.dress(keeper ? (home ? kits.homeKeeper : kits.awayKeeper) : home ? kits.home : kits.away, lookFor(list[at] ?? { playerId: `${i}`, name: '' }, this.#sides[home ? 0 : 1].name, portraits), sheet.texture, at < 0 ? [0, 0, 0, 0] : sheet.cell(at), keeper);
    };
    this.#watch = new ResizeObserver(() => this.#fit()); this.#watch.observe(canvas);
    this.#sight = new IntersectionObserver((e) => { this.#seen = e.at(-1)!.isIntersecting; }); this.#sight.observe(canvas);
    this.#rim = rimOf(land);
    if (pocket()) { this.#levels = POCKET; this.#level = 1; this.#sun.shadow.mapSize.set(1024, 1024); }
    if (weak) { this.#levels = BARE; this.#level = 0; this.#rest = 160; }
    this.night = false;
    this.#fit();
  }
  #mannerFor(i: number, roster: number): Manner { const p = this.#sides[i < 11 ? 0 : 1].lineup.find((x) => x.rosterIndex === roster); return mannerOf(p?.playerId ?? `${i}`, p?.heightCm); }
  /** Dia ou noite. Pode mudar com a partida na tela. */
  set night(yes: boolean) {
    const mood = this.#mood = yes ? 'night' : 'day', m = MOODS[mood], s = this.#scene, u = this.#sky.material.uniforms;
    this.#roof.night.value = yes ? 1 : 0; this.#halo.visible = this.#streaks.visible = yes; this.#dressTown();
    this.#sun.color.set(m.colour); this.#sun.intensity = m.power * this.#dim; (s.fog as Fog).color.set(m.fog); this.#tone();
    (u['top']!.value as Color).set(m.sky.top); (u['low']!.value as Color).set(m.sky.low); u['glow']!.value = m.sky.glow;
    if (this.#plain) this.#plain.intensity = m.plain; else { s.environment = this.#around[mood] ??= surroundings(this.#renderer, this.#photo, mood); s.environmentIntensity = m.around; }
  }
  /** Só depois de um toque da pessoa: antes disso o navegador não deixa tocar nada. */
  set sound(on: boolean) { if (on === (this.#sound !== null)) return; if (on) this.#sound = new Sound(); else { this.#sound?.dispose(); this.#sound = null; } }
  set events(list: readonly PlayEvent[]) { this.#list = list; this.#actions.events = list; const goals = list.filter((e) => e.type === 'goal'); this.#show.goals = goals.map((e) => e.tick); this.#show.kicks = list.filter((e) => e.type === 'shootout_goal' || e.type === 'shootout_miss').map((e) => e.tick); this.#scored = new Map(list.filter((e) => e.type === 'goal' || e.type === 'shootout_goal').map((e) => [e.tick, e.side])); this.#stills = list.map(stillOf).filter((s) => s !== null); this.#reviews = reviewsOf(list); }
  /** Vai direto para um instante. */
  seek(tick: number): void { this.#show.clear(); this.#still = null; this.clock.tick = tick; this.#jump(); }
  get #hold() { return this.#show.hold; }
  /** Próximo quadro sem transição: câmera corta e ninguém desliza até o lugar. */
  /** Depois de um salto, o fôlego de cada um sai do que ele correu nos 60 segundos anteriores: a mesma cena mostra sempre o mesmo cansaço. */
  #winded = false;
  #wind(tick: number): void {
    this.#winded = true; for (const m of this.#men) m.motion.spent = 0;
    for (let t = Math.max(this.track.first, tick - 60 * TICKS); t < tick; t += TICKS / 2) { if (!this.track.sample(t, this.#after)) continue; this.#men.forEach((m, i) => { const p = this.#after.players[i]!; if (p.on) m.motion.spent = breathe(m.motion.spent, Math.hypot(p.vx, p.vy), 0.5); }); }
  }
  #jump(): void { this.#cut = true; for (const m of [...this.#men, ...this.#extras]) m.motion.reset(); for (const m of this.#men) m.lean.reset(); this.#officials.reset(); }

  #fit(): void {
    const { clientWidth: w, clientHeight: h } = this.#renderer.domElement, { ratio, shadow, crowd, lens } = this.#levels[this.#level]!;
    if (!w || !h) return;
    this.#renderer.setPixelRatio(Math.min(devicePixelRatio, ratio));
    this.#renderer.setSize(w, h, false);
    if (lens && Lens.fits(this.#renderer)) { this.#lens ??= new Lens(); this.#lens.size(this.#renderer.domElement.width, this.#renderer.domElement.height); } else { this.#lens?.dispose(); this.#lens = null; }
    this.#tone();
    // A sombra apaga por intensidade. Tirar a luz das que fazem sombra obrigaria a placa a traduzir todos os programas de novo: um tranco de décimos de segundo, justo no aparelho que já sofre.
    if (this.#weak) this.#sun.castShadow = shadow; else { this.#sun.shadow.intensity = shadow ? 1 : 0; this.#sun.shadow.autoUpdate = shadow; }
    this.#crowd.share = crowd;
    this.#dressTown();
    this.#view.aspect = w / h;
  }
  /** A curva do filme muda com o caminho até a tela, para a luz ficar parecida nos dois. */
  #tone(): void { this.#renderer.toneMappingExposure = MOODS[this.#mood].exposure * 1.6; }
  /** Aparelho lento perde acabamento, sombra e parte do público antes de perder fluidez. Conta os trancos, e não a média: 60 por segundo com um tranco a cada meio segundo parece travado. */
  #pace(ms: number): void {
    if (ms > 3000) return; // aba escondida
    this.#slow += ms; this.#count++; if (ms > this.#beat * 1.7 + 4) this.#hitch++;
    // Muito lento decide logo, para a página não ficar presa esperando a conta.
    if (this.#count < 60 && this.#slow < 1500) return;
    const mean = this.#slow / this.#count, rough = this.#hitch / this.#count, last = this.#levels.length - 1;
    this.#slow = this.#count = this.#hitch = 0;
    // O ritmo da tela: 60, 90 ou 120 quadros por segundo.
    if (rough < 0.05) this.#beat = Math.min(17, Math.max(8, mean));
    if (this.#steady) { if (mean > 50 && !this.#weak) this.#rest = Math.min(400, mean * 2); return; }
    const heavy = mean > (this.#levels === POCKET ? 21 : 28) || (rough > 0.12 && this.filled);
    if (heavy && this.#level < last) { this.#top = mean > (this.#levels === POCKET ? 30 : 60) ? last : this.#level + 1; this.#good = 0; void this.#ease(this.#top); }
    // Nem o mais leve acompanha a tela: um quadro sim, outro não. Trinta por segundo sempre iguais correm mais macio que sessenta com falhas.
    else if (heavy && !this.#weak && this.filled) { this.#steady = true; this.#rest = this.#beat * 1.5; }
    // Só sobe depois de um bom tempo sem tranco, e nunca de volta ao que já pesou.
    else if (mean < 17.5 && rough < 0.02) { if (++this.#good >= 6 && this.#level > this.#top) { this.#good = 0; this.#level--; this.#fit(); } }
    else this.#good = 0;
    // Tela de 120 por segundo no celular: 60 bastam, e o aparelho não esquenta.
    if (this.#levels === POCKET && !this.#steady) this.#rest = this.#beat < 9.5 ? 12 : 0;
  }
  /** Muda de nível. Quando o acabamento de câmera sai de cena, os programas do novo caminho são traduzidos antes, com a partida andando. */
  async #ease(to: number): Promise<void> {
    if (this.#easing) return;
    this.#easing = true;
    try {
      if (this.#lens && this.#levels[this.#level]!.lens && !this.#levels[to]!.lens) { const r = this.#renderer, old = r.getRenderTarget(); r.setRenderTarget(null); const done = r.compileAsync(this.#scene, this.#view); r.setRenderTarget(old); await done; }
      if (!this.#gone) { this.#level = to; this.#fit(); }
    } finally { this.#easing = false; }
  }

  readonly #frame = (at: number): void => {
    this.#request = requestAnimationFrame(this.#frame);
    const dt = Math.min(0.1, (at - this.#last) / 1000 || 0), before = this.clock.tick;
    if (this.#last) this.#pace(at - this.#last);
    this.#last = at;
    const reach = this.live ? this.track.last : this.track.reach(this.clock.tick);
    const hold = this.#hold, still = this.#still;
    if (still) { if (this.live || this.playing) still.for += dt; if (still.for > LINES) { this.#still = null; this.#jump(); } }
    else if (hold) { if (this.live || this.playing) this.#celebrate(dt); }
    else if (this.live) this.clock.follow(dt, this.speed, this.track.last); else if (this.playing) {
      // O apito só sai com torcida, banco e cidade prontos: é o preparo deles que dá os trancos. Os times esperam em campo, por no máximo 12 s.
      if (!this.filled && !this.#weak && this.clock.tick < 2 * TICKS && this.#waited < 12) this.#waited += dt; else this.clock.play(dt, this.speed, reach);
    }
    // Passou por um gol agora: fica no último quadro antes da recolocação.
    const stop = this.#show.meet(before, this.clock.tick);
    if (stop !== null) { this.#party = this.#scored.get(this.#hold!.tick) ?? null; this.clock.tick = stop; }
    // Passou por um impedimento medido: mostra o instante do passe, se ele estiver na memória, e volta de onde parou.
    if (!this.#hold && !this.#still && this.clock.tick - before <= 10 * TICKS && !(this.live && this.speed > CALM)) {
      const of = this.#stills.find((s) => s.tick > before && s.tick <= this.clock.tick && this.track.reach(s.pass) !== null);
      if (of) { this.#still = { of, for: 0 }; this.#jump(); }
    }
    // Na repetição, bola parada sem nada acontecendo é cortada, como nos resumos da TV: quase metade de uma partida é espera.
    if (!this.live && this.playing && !this.#hold && !this.#still) { const now = this.clock.tick, back = this.track.resumes(now), to = back !== null && this.track.resumes(now - 3 * TICKS) === back ? skipTo(this.#list, now, back) : null; if (to !== null) { this.clock.tick = to; this.#jump(); } }
    const tick = this.clock.tick, waiting = reach === null || (!this.live && this.playing && tick >= reach);
    if (at - this.#told > 150) { this.#told = at; const shown = this.#hold?.tick ?? tick; 
      const now: Status = { tick: shown, score: this.#hold && this.track.sample(shown + 2 * FRAME, this.#after) ? this.#after.score : this.#now.score, waiting, still: this.#still !== null, again: this.#recap || (this.#hold?.again ?? null) !== null };
      // A tela em volta só é refeita quando muda algo que ela escreve.
      const key = `${Math.floor(now.tick / TICKS)}|${now.score}|${now.waiting}|${now.still}|${now.again}`;
      if (key !== this.#said) { this.#said = key; this.onStatus(now); }
    }
    if (Math.abs(tick - before) > 3 * TICKS * Math.max(1, this.speed * 0.2)) this.#jump();
    if (!this.#seen || reach === null) this.#sound?.step(false, 0, false, []);
    if (!this.#seen || reach === null || !this.track.sample(this.#screen(tick), this.#now)) return;
    tuck(this.track, this.#now);
    const seen = this.#now.tick, step = seen - this.#shown;
    this.#shown = seen;
    if (step < 0 || step > 4 * TICKS || !this.#winded) this.#wind(seen);
    if (this.#sound) {
      const joy = (!this.#hold || this.#hold.again === null) && this.#merry(seen) !== null;
      this.#sound.step(this.live || this.playing, tension(this.#now, this.#pitch.length / 2), joy, this.#still ? [] : cuesBetween(this.#list, this.track.strikes, seen - step, seen, (this.#now.ball.x - this.#look.x) / 30));
    }
    const kicks = kicksAt(this.#list, this.#hold?.tick ?? seen);
    this.#screens.show(this.#hold && this.track.sample(this.#hold.tick + 2 * FRAME, this.#after) ? this.#after.score : this.#now.score, kicks && [kicks.home, kicks.away].map((k) => k.filter(Boolean).length) as [number, number]);
    // Do campo parado para o lance revisto, e de volta: corte.
    if (Math.abs(step) > 3 * TICKS * Math.max(1, this.speed * 0.2)) this.#jump();
    this.#owed[0] += dt; this.#owed[1] += Math.min(1, Math.max(0, step) / TICKS);
    if (this.#drawing || at - this.#drawn < this.#rest) return;
    const [real, game] = this.#owed;
    this.#drawn = at; this.#owed = [0, 0];
    this.#draw(real, game);
    // Descansa tanto quanto o quadro custou.
    if (this.#weak) { const begun = performance.now(); this.#drawing = true; void this.#settled().then(() => { this.#drawing = false; this.#drawn = performance.now(); this.#rest = Math.min(1500, Math.max(160, this.#drawn - begun)); }); }
  };

  /** Bola na rede, corte para o autor e, fora do ao vivo, o gol de novo por trás da rede. */
  #celebrate(dt: number): void {
    const again = !this.live && this.speed <= CALM && this.camera !== 'goal', out = this.#show.step(dt, again ? (tick) => this.track.reach(tick) !== null : null);
    if (out === 'cut') { if (this.#hold?.again) this.#jump(); else if (this.camera === 'tv') this.#cut = true; }
    else if (out) { this.clock.tick = out.tick; this.#jump(); }
  }
  /** Quem festeja agora: o time do gol, ou o da cobrança que acabou de entrar. */
  #merry(tick: number): 'home' | 'away' | null {
    return this.#hold ? this.#party : this.#list.findLast((e) => e.type === 'shootout_goal' && tick >= e.tick && tick - e.tick < 3 * TICKS)?.side ?? null;
  }
  /** Quem fez o gol em exibição: índice em campo, ou -1. */
  #scorer(): number { return this.#hold && this.#hold.again === null ? this.#actions.scorer(this.#hold.tick) : -1; }

  /** O tick que vai para a tela: o do relógio, o do passe no impedimento ou o do lance em revisão, se ainda estiver na memória. */
  #screen(tick: number): number {
    if (this.#still) return this.#still.of.pass;
    if (this.#hold?.again) return Math.min(this.#hold.again, this.#hold.tick - FRAME);
    this.#recap = false;
    const r = this.#hold || this.speed > CALM ? undefined : this.#reviews.find((x) => tick >= x.from + TICKS && tick < x.to), at = r ? reviewed(r, tick) : tick;
    if (!r && this.live && !this.#hold && this.speed <= CALM) {
      const past = recapOf(this.#list, tick, this.track.stopped(tick));
      if (past !== null && this.track.reach(past) !== null) { this.#recap = true; return past; }
    }
    return r && this.track.reach(at) === null ? tick : at;
  }
  /** Faixa fina no gramado na linha média dos jogadores de linha de cada lado (câmera tática). */
  /** Na câmera tática: cada atleta é um disco na cor do time, com o número; a bola fica em destaque. */
  #discs(): void {
    const m = this.#now, tactical = this.camera === 'tactical';
    this.#pending = [];
    if (!this.#dots.length) {
      for (let i = 0; i < 23; i++) { const sp = new Sprite(new SpriteMaterial({ depthTest: false, transparent: true, sizeAttenuation: false })); sp.renderOrder = 9; sp.visible = false; this.#scene.add(sp); this.#dots.push(sp); }
    }
    const tag = (text: string, fill: string, ring: string) => {
      const key = `${fill}|${text}|${ring}`, rgb = [1, 3, 5].map((k) => parseInt(fill.slice(k, k + 2), 16) || 0), light = (rgb[0]! * 0.3 + rgb[1]! * 0.59 + rgb[2]! * 0.11) / 255 > 0.6;
      let t = this.#tags.get(key);
      if (!t) {
        t = canvasOf(128, 128, (c) => {
          c.beginPath(); c.arc(64, 64, 58, 0, Math.PI * 2); c.fillStyle = fill; c.fill();
          c.lineWidth = 10; c.strokeStyle = ring; c.stroke();
          c.fillStyle = light ? '#111111' : '#ffffff'; c.font = 'bold 64px sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(text, 64, 68);
        });
        this.#tags.set(key, t);
      }
      return t;
    };
    for (let i = 0; i < 22; i++) {
      const p = m.players[i], sp = this.#dots[i]!, side = i < 11 ? 0 : 1;
      sp.visible = false;
      if (!p || !p.on) continue;
      const fill = this.#shirts[side]!, ink = '#101418';
      const lum = (parseInt(fill.slice(1, 3), 16) * 0.3 + parseInt(fill.slice(3, 5), 16) * 0.59 + parseInt(fill.slice(5, 7), 16) * 0.11) / 255;
      if (tactical) this.#pending.push({ x: p.x, y: 2.2, z: -p.y, r: 13, fill, text: String(shirtOf(p.roster)), ink: lum > 0.6 ? '#111111' : '#ffffff', ring: ink, name: this.#sides[side]!.lineup.find((e) => e.rosterIndex === p.roster)?.name, roster: p.roster, side: side === 0 ? 'home' : 'away' });
      sp.material.map = tag(String(shirtOf(p.roster)), fill, ink);
      sp.material.needsUpdate = true;
      sp.position.set(p.x, 2.2, -p.y);
      const k = (19 * 2 * Math.tan((this.#fov * Math.PI) / 360)) / Math.max(1, this.#renderer.domElement.height); sp.scale.set(k, k, 1);
    }
    const ball = this.#dots[22]!;
    ball.visible = false;
    if (tactical) this.#pending.push({ x: m.ball.x, y: m.ball.z + 0.4, z: -m.ball.y, r: 7, fill: '#ffe14d', text: '', ink: '#111111', ring: '#101418' });
    ball.material.map = tag('', '#ffe14d', '#101418');
    ball.material.needsUpdate = true;
    ball.position.set(m.ball.x, m.ball.z + 0.4, -m.ball.y);
    const kb = (9.5 * 2 * Math.tan((this.#fov * Math.PI) / 360)) / Math.max(1, this.#renderer.domElement.height); ball.scale.set(kb, kb, 1);
  }

  /** Discos e números numa camada de divs por cima da cena, na posição projetada de cada atleta: 26 px de diâmetro em CSS, em qualquer tela. */
  #marksDraw(): void {
    const el = this.#renderer.domElement, host = el.parentElement;
    if (!host) return;
    if (!this.#marks) {
      this.#marks = document.createElement('div');
      this.#marks.style.cssText = 'position:absolute;inset:0;pointer-events:none;overflow:hidden;';
      host.appendChild(this.#marks);
      this.#tapEl = document.createElement('div');
      this.#tapEl.style.cssText = 'position:absolute;left:0;top:0;transform:translate(-50%,-100%);padding:2px 8px;border-radius:4px;background:rgb(0 12 24 / .85);color:#fff;font:600 13px/1.3 system-ui,sans-serif;white-space:nowrap;display:none;';
      this.#marks.appendChild(this.#tapEl);
      // Toque num disco (câmera tática): mostra o nome do atleta por 2 segundos.
      this.#tapHandler = (ev: PointerEvent) => {
        if (this.camera !== 'tactical') return;
        const r = el.getBoundingClientRect(), x = ev.clientX - r.left, y = ev.clientY - r.top;
        if (x < 0 || y < 0 || x > r.width || y > r.height) return;
        let best: { sx: number; sy: number; name?: string | undefined; roster?: number | undefined; side?: 'home' | 'away' | undefined } | undefined, bd = 24;
        const q = new Vector3();
        for (const d of this.#pending) {
          if (!d.name) continue;
          q.set(d.x, d.y, d.z).project(this.#view);
          const sx = ((q.x + 1) / 2) * r.width, sy = ((1 - q.y) / 2) * r.height, dd = Math.hypot(sx - x, sy - y);
          if (dd < bd) { bd = dd; best = { sx, sy, name: d.name, roster: d.roster, side: d.side }; }
        }
        const te = this.#tapEl;
        if (best && te) {
          // Gols e cartões até agora, tirados da lista de eventos que a partida já manda.
          const now = this.#now.tick, mine = (e: PlayEvent) => e.tick <= now && e.side === best.side && parseDetail(e.detail)('player') === best.roster;
          const goals = this.#list.filter((e) => e.type === 'goal' && mine(e)).length, yel = this.#list.filter((e) => e.type === 'yellow_card' && mine(e)).length, red = this.#list.filter((e) => e.type === 'red_card' && mine(e)).length;
          const parts = [best.name!];
          if (goals > 0) parts.push(`⚽ ${goals}`);
          if (yel > 0) parts.push(`🟨 ${yel}`);
          if (red > 0) parts.push(`🟥 ${red}`);
          te.textContent = parts.join(' · '); te.style.transform = `translate(${best.sx}px, ${best.sy - 16}px) translate(-50%, -100%)`; te.style.display = 'block';
          clearTimeout(this.#tapTimer); this.#tapTimer = window.setTimeout(() => { te.style.display = 'none'; }, 2000);
        }
      };
      document.addEventListener('pointerdown', this.#tapHandler);
    }
    const w = el.clientWidth, h = el.clientHeight, v = this.#view, q = new Vector3();
    const pts: { sx: number; sy: number; d: { x: number; y: number; z: number; r: number; fill: string; text: string; ink: string; ring: string; name?: string | undefined; roster?: number | undefined; side?: 'home' | 'away' | undefined } }[] = [];
    for (const d of this.#pending) {
      q.set(d.x, d.y, d.z).project(v);
      if (q.z > 1 || q.z < -1) continue;
      pts.push({ sx: ((q.x + 1) / 2) * w, sy: ((1 - q.y) / 2) * h, d });
    }
    // Discos que se encostam se afastam alguns pixels, para o número de baixo continuar visível.
    for (let it = 0; it < 4; it++) {
      for (let i = 0; i < pts.length; i++) for (let j = i + 1; j < pts.length; j++) {
        const a = pts[i]!, b = pts[j]!, need = a.d.r + b.d.r + 2, dx = b.sx - a.sx, dy = b.sy - a.sy, dist = Math.hypot(dx, dy) || 0.01;
        if (dist >= need) continue;
        const push = (need - dist) / 2, ux = dx / dist, uy = dy / dist;
        a.sx -= ux * push; a.sy -= uy * push; b.sx += ux * push; b.sy += uy * push;
      }
    }
    // O afastamento não tira ninguém do gramado: cada disco fica dentro da caixa projetada do campo.
    const L = this.#pitch.length / 2, W = this.#pitch.width / 2;
    const cs = [[-L, 0, -W], [L, 0, -W], [-L, 0, W], [L, 0, W]].map(([x, y, z]) => new Vector3(x, y, z).project(v));
    const x0 = Math.min(...cs.map((c) => ((c.x + 1) / 2) * w)), x1 = Math.max(...cs.map((c) => ((c.x + 1) / 2) * w));
    const y0 = Math.min(...cs.map((c) => ((1 - c.y) / 2) * h)), y1 = Math.max(...cs.map((c) => ((1 - c.y) / 2) * h));
    for (const p of pts) {
      p.sx = Math.min(Math.max(p.sx, x0 + p.d.r), x1 - p.d.r);
      p.sy = Math.min(Math.max(p.sy, y0 + p.d.r), y1 - p.d.r);
    }
    let n = 0;
    for (const { sx, sy, d } of pts) {
      let e = this.#markEls[n];
      if (!e) {
        e = document.createElement('div');
        e.style.cssText = 'position:absolute;left:0;top:0;border-radius:50%;box-sizing:border-box;display:flex;align-items:center;justify-content:center;font:700 14px/1 system-ui,sans-serif;';
        this.#marks.appendChild(e); this.#markEls.push(e);
      }
      n++;
      e.style.display = 'flex'; e.style.width = e.style.height = `${d.r * 2}px`;
      e.style.transform = `translate(${sx - d.r}px, ${sy - d.r}px)`;
      e.style.background = d.fill; e.style.border = `2px solid ${d.ring}`; e.style.color = d.ink; e.textContent = d.text;
    }
    for (let i = n; i < this.#markEls.length; i++) this.#markEls[i]!.style.display = 'none';
  }

  #defense(): void {
    const m = this.#now;
    this.#discs();
    if (!this.#line.length) {
      for (const color of [0x4aa8ff, 0xff5a4a]) {
        const mesh = new Mesh(new PlaneGeometry(1, 1), new MeshBasicMaterial({ color, transparent: true, opacity: 0.75, depthWrite: false }));
        mesh.rotation.x = -Math.PI / 2; mesh.renderOrder = 5; mesh.visible = false;
        this.#scene.add(mesh); this.#line.push(mesh);
      }
    }
    for (let side = 0; side < 2; side++) {
      const mesh = this.#line[side]!, base = side * 11;
      // Última linha: entre os quatro de linha mais perto do próprio gol, o mais avançado. Gol próprio = lado do goleiro.
      const keeper = m.players[base];
      const goal = keeper && keeper.x > 0 ? this.#pitch.length / 2 : -this.#pitch.length / 2;
      const back = [];
      for (let i = base + 1; i < base + 11; i++) { const p = m.players[i]; if (p?.on) back.push(p); }
      back.sort((a, b) => Math.abs(a.x - goal) - Math.abs(b.x - goal));
      const line = back.slice(0, 4).reduce<typeof back[number] | null>((best, p) => (!best || Math.abs(p.x - goal) > Math.abs(best.x - goal) ? p : best), null);
      const show = this.camera === 'tactical' && !!keeper?.on && !!line;
      mesh.visible = show;
      if (!show) continue;
      mesh.position.set(line.x, 0.08, 0);
      mesh.scale.set(0.35, this.#pitch.width, 1);
    }
  }

  #draw(dt: number, game: number): void {
    const m = this.#now, b = m.ball, again = this.#hold?.again ?? null, still = (this.#hold !== null && (again === null || again >= this.#hold.tick - FRAME)) || this.#still !== null, acts = this.#actions.read(m, again !== null ? 1 : Math.min(4, Math.max(1, this.speed / 1.5)), again === null ? this.#hold : null);
    this.#gauge();
    this.#defense();
    const inHands = m.phase === PHASE.keeperHolds || (m.phase === PHASE.restart && m.restart === RESTART.throwIn);
    const hold = m.phase === PHASE.keeperHolds ? keeperNear(m) : nearest(m, 2.2), near = still ? null : reaches(this.track, m.tick), spread = near && asides(this.track, m, near), taker = near && runup(this.track, m);
    // O goleiro que defende a cobrança: o do outro lado de quem cobra.
    const keeper = taker ? (taker.player < 11 ? 11 : 0) : -1;
    const room = near && apart(this.track, m, near, spread!);
    const star = this.#scorer(), wait = this.#hold; this.#revel = wait && !wait.kick && star >= 0 ? revelAt(m, star, wait.for, this.#pitch.length / 2, this.#pitch.width / 2) : null;
    m.players.forEach((p, i) => {
      const man = this.#men[i]!, r = this.#revel?.get(i), on = this.live || this.playing;
      if (p.roster !== man.roster) { man.roster = p.roster; man.motion.reset(); man.lean.reset(); this.#dress(man.figure, i, p.roster); man.motion.manner = this.#mannerFor(i, p.roster); }
      man.figure.root.visible = p.on;
      if (!p.on) return;
      const lean = man.lean;
      if (r) lean.reset(); else if (near) lean.step(m, i, near.get(i), game, acts[i]!.dodge && !acts[i]!.dodge!.trip ? undefined : spread!.get(i), taker?.player === i ? taker : undefined, room!.get(i));
      const { x: dx, y: dy } = lean, step = near && !r;
      const line = keeper === i ? this.#onLine() : null;
      man.motion.step({ dt, game: r && on ? dt : game, vx: r ? (on ? r.vx : 0) : still ? 0 : p.vx, vy: r ? (on ? r.vy : 0) : still ? 0 : p.vy, bx: b.x - p.x - dx, by: b.y - p.y - dy, keeper: i % 11 === 0 && taker?.player !== i, raise: taker?.player === i ? this.#signal() : 0, ...(taker?.player === i ? this.#routine() : null), foot: step ? lean.foot : null, sx: step ? lean.vx : 0, sy: (step ? lean.vy : 0) + (line?.speed ?? 0), px: r?.x ?? p.x + dx, py: r?.y ?? p.y + dy + (line?.y ?? 0), clap: line?.clap ?? 0, ...acts[i]! });
      man.figure.pose(man.motion, r?.x ?? p.x + dx, r?.y ?? p.y + dy + (line?.y ?? 0));
    });
    if (!still) skirt(this.track, m, this.#men.map((x) => x.lean));
    this.#weather?.step(still ? 0 : game, m.players);
    this.#officials.step(m, this.#list, still ? 0 : game, this.#pitch.length / 2, this.#pitch.width / 2);
    this.#officials.men.forEach((o, i) => {
      const j = this.#judges[i]!;
      j.motion.step({ dt, game, vx: o.vx, vy: o.vy, bx: b.x - o.x, by: b.y - o.y, px: o.x, py: o.y, keeper: false, action: o.action, aim: null });
      j.figure.pose(j.motion, o.x, o.y);
      j.prop.root.visible = o.holds !== null; if (o.holds === 'yellow' || o.holds === 'red') j.prop.colour(o.holds === 'red' ? '#d81e2c' : '#ffd400');
    });
    const gone = leaversAt(this.track, this.#list, m.tick, this.#pitch.width / 2);
    this.#leaving.forEach((l, i) => {
      const g = gone[i]; l.figure.root.visible = !!g;
      if (!g) return;
      const who = `${g.slot}|${g.roster}`;
      if (l.who !== who) { l.who = who; l.motion.reset(); this.#dress(l.figure, g.slot, g.roster); l.motion.manner = this.#mannerFor(g.slot, g.roster); }
      // De costas para a bola, a caminho da lateral.
      l.motion.step({ dt, game, vx: still ? 0 : g.vx, vy: still ? 0 : g.vy, bx: 0, by: Math.sign(g.y || 1) * 9, keeper: false, action: g.action, aim: null, limp: g.limp });
      l.figure.pose(l.motion, g.x, g.y);
    });
    const party = this.#merry(m.tick);
    this.#glad = party ? this.#glad + dt : 0;
    this.#coaches.forEach((c, i) => {
      const x = i ? 7.5 : -7.5, y = this.#pitch.width / 2 + 2.1;
      c.motion.step({ dt, game, vx: 0, vy: 0, bx: b.x - x, by: b.y - y, keeper: false, action: party === (i ? 'away' : 'home') ? { kind: 'cheer', at: this.#glad } : null, aim: null });
      c.figure.pose(c.motion, x, y);
    });
    const all = [...this.#men, ...this.#extras];
    // Pés no ar, sombra de contato mais fraca e larga.
    all.forEach((man, i) => {
      const at = man.figure.root.position, lying = Math.min(1, Math.abs(Math.sin(man.motion.roll)) + Math.max(0, -man.motion.hips[1]! * 1.6)), size = man.figure.root.visible ? 1.05 + lying * 1.1 : 0;
      this.#contacts.setMatrixAt(i, this.#spot.makeScale(size, 1, size).setPosition(at.x, 0.016, at.z));
    });
    this.#contacts.instanceMatrix.needsUpdate = true;
    if (this.#streaks.visible) {
      all.forEach((man, i) => {
        const at = man.figure.root.position, tall = man.figure.root.visible ? 1 - 0.7 * Math.min(1, Math.abs(Math.sin(man.motion.roll))) : 0;
        for (let k = 0; k < STREAKS; k++) this.#streaks.setMatrixAt(i * STREAKS + k, this.#spot.makeRotationFromEuler(this.#turn.set(0, 0.75 + k * 1.75, 0)).scale(this.#size.set(2.1 * tall, 1, 0.75 * tall)).setPosition(at.x, 0.014, at.z));
      });
      this.#streaks.instanceMatrix.needsUpdate = true;
    }
    this.#crowd.step(dt, party === 'home' ? 0.95 : 0.03, party === 'away' ? 0.95 : 0.03, heatOf(b.x, this.#pitch.length, Math.sign(this.#men[0]!.figure.root.position.x))); this.#bench.step(dt, party === 'home' ? 1 : 0, party === 'away' ? 1 : 0);
    const from = this.#ball.position.clone();
    // Do chão para as mãos, e das mãos para o jogo, a bola faz o caminho em vez de saltar.
    const ground = new Vector3(b.x, Math.max(0, b.z - BALL) + BALL * SEEN, -b.y), held = inHands && hold >= 0;
    // Agarrada, ela parte de onde foi vista por último: o motor já a põe no centro do goleiro, e ela atravessava o corpo.
    if (held && this.#grip === 0) this.#caught.copy(from);
    this.#grip = Math.min(1, Math.max(0, this.#grip + (held ? dt * 6 : -dt * 9)));
    if (held) { this.#men[hold]!.figure.hands(this.#palms); if (this.#palms.distanceTo(this.#grip === 0 ? from : ground) > 4) this.#grip = 1; } else if (this.#palms.distanceTo(ground) > 4) this.#grip = 0;
    this.#ball.position.lerpVectors(held ? this.#caught : ground, this.#palms, this.#grip);
    this.#net();
    // A bola também tem a sua sombra de contato: a do sol é fina demais para o mapa, e sem ela a bola parece flutuar.
    const { x: at, y: up, z: deep } = this.#ball.position, high = Math.max(0, up - BALL * SEEN), wide = high < 3 ? 1.3 + high * 0.3 : 0;
    this.#contacts.setMatrixAt(PLAYERS + 5 + MOST, this.#spot.makeScale(wide, 1, wide).setPosition(at, 0.018, deep));
    this.#contacts.instanceMatrix.needsUpdate = true;
    const moved = this.#ball.position.clone().sub(from), far = moved.length();
    if (far > 1e-4 && far < 5) this.#ball.quaternion.premultiply(new Quaternion().setFromAxisAngle(new Vector3(moved.z, 0, -moved.x).normalize(), Math.min(1.2, far / BALL)));
    if (this.#still) { this.#carrier = -1; this.#ring.visible = false; } else this.#who(dt);
    const marks = this.#still?.of;
    this.#lines.forEach((l, i) => { l.visible = marks !== undefined; if (marks) l.position.x = i ? marks.x : marks.line; });
    this.#shoot(dt);
    // De perto o fundo sai de foco; de longe, só a arquibancada, e pouco.
    const close = this.#hold !== null && !this.#hold.kick && this.#hold.again === null && this.#hold.for > CLOSE;
    // Fica à frente da câmera, onde o chão está perto o bastante para se verem as folhas.
    const lens = this.#view.position, ahead = this.#ahead.setFromMatrixColumn(this.#view.matrixWorld, 2).setY(0).normalize();
    this.#tufts.visible = this.#lens !== null && lens.y < 4 && this.#view.fov < 80; this.#tufts.position.set(lens.x - ahead.x * 12, 0, lens.z - ahead.z * 12);
    if (this.#lens) this.#lens.render(this.#renderer, this.#scene, this.#view, this.#eye.distanceTo(this.#look) * (close ? 1.15 : 1.45), close ? 1.6 : 0.8, dt);
    else this.#renderer.render(this.#scene, this.#view);
    this.#marksDraw();
    this.#tag();
  }

  /** Bola que entrou segue até a rede, que estica, e cai. O lance já terminou no motor: isto é só a imagem dele. */
  #net(): void {
    for (const n of this.#nets) n.value[3] = 0;
    const h = this.#hold, b = this.#now.ball;
    if (!h || !this.#scored.has(h.tick)) return;
    const t = h.again === null ? h.for : (h.again - (h.tick - FRAME)) / TICKS, L = this.#pitch.length / 2, fast = Math.abs(b.vx), side = b.x > 0 ? 1 : -1, r = BALL * SEEN;
    if (t <= 0 || Math.abs(b.x) < L - 2 || fast < 0.5) return;
    // O fundo da rede é inclinado: mais perto da trave no alto.
    const deep = L + 1.85 - Math.min(2.4, b.z) * 0.48, reach = Math.max(0, deep - Math.abs(b.x)) / fast, went = Math.min(t, reach), y = Math.min(3.5, Math.max(-3.5, b.y + b.vy * went)), z = Math.max(0, b.z + b.vz * went - 4.9 * went * went), after = Math.max(0, t - reach);
    const pull = after > 0 ? Math.min(0.55, fast * 0.028) * Math.exp(-after * 2.6) * Math.cos(after * 9) : 0;
    this.#ball.position.set(side * (Math.abs(b.x) + fast * went + Math.max(0, pull) * 0.9 - Math.min(0.5, after * 0.4)), Math.max(0, z - 4.9 * after * after) + r, -y);
    this.#nets[side > 0 ? 0 : 1].value.splice(0, 4, deep - L, z, -y * side, pull);
  }
  /** Cada um com o detalhe que dá para ver: o rosto inteiro só perto da câmera, a malha leve longe. */
  #gauge(): void {
    const v = this.#view, unit = (1.8 / (2 * Math.tan((v.fov * Math.PI) / 360))) * this.#renderer.domElement.height;
    for (const m of [...this.#men, ...this.#extras]) {
      const tall = unit / Math.max(1, v.position.distanceTo(m.figure.root.position)), was = m.figure.shown;
      m.figure.detail(tall > (was === 'close' ? 340 : 400) ? (this.#weak ? 'play' : 'close') : this.#weak || tall < (was === 'far' ? 150 : 125) ? 'far' : 'play');
    }
  }

  /** Quem está com a bola. Só troca quando outro fica claramente com ela. */
  #who(dt: number): void {
    const m = this.#now, i = holder(this.track, m);
    // Some só depois de um instante: em um passe curto o anel não pisca.
    this.#held = i >= 0 ? 0 : this.#held + dt;
    if (i >= 0) this.#carrier = i; else if (this.#held > 0.15) this.#carrier = -1;
    const p = m.players[this.#carrier];
    this.#ring.visible = p?.on === true;
    const at = this.#men[this.#carrier]?.figure.root.position;
    if (at) { this.#ring.position.x = at.x; this.#ring.position.z = at.z; }
  }
  #tag(): void {
    const p = this.#now.players[this.#carrier], el = this.#label, home = this.#carrier < 11, name = p && this.#sides[home ? 0 : 1].lineup.find((e) => e.rosterIndex === p.roster)?.name;
    if (!p?.on || !name) { el.hidden = true; return; }
    // Sobre o jogador desenhado, não sobre a posição do motor: quem recua para bater na bola levava o nome para longe dele.
    const { x, z } = this.#men[this.#carrier]!.figure.root.position, at = new Vector3(x, 2.75 * STATURE.of, z).project(this.#view);
    el.hidden = this.camera === 'air' || this.#closed || at.z > 1 || Math.abs(at.x) > 0.96 || Math.abs(at.y) > 0.96;
    if (el.textContent !== name) el.textContent = name;
    const { clientWidth: w, clientHeight: h } = this.#renderer.domElement;
    el.style.transform = `translate(${(((at.x + 1) / 2) * w).toFixed(1)}px, ${(((1 - at.y) / 2) * h).toFixed(1)}px) translate(-50%, -100%)`;
  }

  #closed = false; #angle = 0;
  /** O goleiro antes de falta e pênalti: balança na linha e bate as luvas; para quando o cobrador parte. */
  #onLine(): { y: number; speed: number; clap: number } | null {
    const { phase, restart, tick } = this.#now;
    if (phase !== PHASE.restart || (restart !== RESTART.direct && restart !== RESTART.penalty)) return null;
    const back = this.track.resumes(tick), since = this.track.settled(tick);
    if (since === null) return null;
    const t = (tick - since) / TICKS, left = back === null ? 9 : (back - tick) / TICKS, ramp = (x: number) => Math.min(1, Math.max(0, x));
    // Bate as luvas duas vezes a cada três segundos, e volta ao balanço.
    const w = ramp(t / 0.5) * ramp((left - 0.4) / 0.5), beat = t % 3, clap = beat < 0.9 ? Math.abs(Math.sin((beat / 0.9) * 2 * Math.PI)) : 0;
    return { y: Math.sin(t * 2.6) * 0.3 * w, speed: Math.cos(t * 2.6) * 0.78 * w, clap: clap * w };
  }
  /** Antes de falta e pênalti: abaixa e ajeita a bola, recua (`runup`), respira e olha para o gol e para a bola. Só com a hora do chute já sabida. */
  #routine(): { stoop: number; breathe: number; gaze: number } | null {
    const { phase, restart, tick } = this.#now, back = phase === PHASE.restart && (restart === RESTART.direct || restart === RESTART.penalty) ? this.track.resumes(tick) : null;
    if (back === null) return null;
    const left = (back - tick) / TICKS, ramp = (x: number) => Math.min(1, Math.max(0, x));
    return { stoop: ramp((3 - left) / 0.3) * ramp((left - 2.2) / 0.3), breathe: ramp((1.45 - left) / 0.3) * ramp((left - 0.6) / 0.2), gaze: ramp((left - 0.9) / 0.15) };
  }
  /** O braço erguido antes do escanteio: sobe quando o cobrador já recuou e desce antes da corrida. */
  #signal(): number {
    const { phase, restart, tick } = this.#now, back = phase === PHASE.restart && restart === RESTART.corner ? this.track.resumes(tick) : null;
    if (back === null) return 0;
    const left = (back - tick) / TICKS, ramp = (x: number) => Math.min(1, Math.max(0, x));
    return ramp((2.1 - left) / 0.35) * ramp((left - 0.65) / 0.3);
  }
  /** Quem a câmera mostra de perto agora: só com a bola parada, o cobrador já nela e folga antes do chute. */
  #closeUp(): number | null {
    const { phase, restart, tick } = this.#now;
    if ((this.camera !== 'tv' && this.camera !== 'near') || this.#hold || this.#still || this.#recap || this.speed > CALM || phase !== PHASE.restart) return null;
    if (restart !== RESTART.corner && restart !== RESTART.direct && restart !== RESTART.penalty) return null;
    const since = this.track.settled(tick); if (since === null || kicksAt(this.#list, tick)) return null;
    // Quando já se sabe a hora do chute, o plano vem nos últimos segundos antes dele; ao vivo sem saber, logo que o cobrador chega.
    const back = this.track.resumes(tick), left = back === null ? null : (back - tick) / TICKS, age = (tick - since) / TICKS;
    return !this.filled || age < 0.3 || (left === null ? age > 3.5 : left < 0.8 || left > 3.2) ? null : this.track.taker(tick);
  }

  #shoot(dt: number): void {
    const { ball: b } = this.#now, L = this.#pitch.length / 2, W = this.#pitch.width / 2, v = this.#view, limit = (x: number, m: number) => Math.min(m, Math.max(-m, x));
    // Um pouco à frente da bola, para onde a jogada vai.
    /* 1 numa tela em pé, 0 numa deitada: em pé, a câmera de TV chega mais perto. */ const tall = limit(1.5 - v.aspect, 0.5) + 0.5;
    const lead = 7 * Math.min(1, v.aspect / 1.2), x = limit(b.x + limit(b.vx * 0.35, lead), L), z = limit(-(b.y + limit(b.vy * 0.2, 4)), W), eye = new Vector3(), look = new Vector3();
    let wide: number; // metros que cabem na largura da imagem
    // Com a bola rolando perto de um dos gols a transmissão chega mais perto: é onde os gestos e a disputa se veem.
    const press = this.#now.phase === PHASE.play ? Math.min(1, Math.max(0, (Math.abs(b.x) - 10) / 18)) : 0;
    // No último terço chega mais um pouco. Com a bola alta ou rápida (lançamento, chute longo) não, para ela não sair do quadro.
    const deep = press * Math.min(1, Math.max(0, (Math.abs(b.x) - 22) / 10)) * (1 - Math.min(1, Math.max(0, (Math.hypot(b.vx, b.vy) - 14) / 8))) * (1 - Math.min(1, Math.max(0, (b.z - 1.5) / 2)));
    switch (this.#hold?.again ? 'goal' : this.#recap ? 'near' : this.camera) {
      case 'tv': eye.set(x * 0.8, this.#land.desk.y, W + 38); look.set(x * 0.97, 0.9, z * (0.8 + 0.15 * tall) - 1); wide = (36 - 10 * tall) * (1 - 0.28 * press * (1 - 0.6 * tall)) * (1 - 0.13 * deep * (1 - tall));
        // Celular deitado: tela pequena, câmera um pouco mais perto. Só com a bola rolando e longe da lateral de baixo, para não cortar quem cobra.
        if (this.#levels === POCKET && this.#now.phase === PHASE.play) wide -= 13 * (1 - tall) * Math.max(0, 1 - Math.max(0, b.y) / (W * 0.6));
        break;
      case 'near': {
        // Em pé sobra altura: a câmera sobe e olha para além da bola, e a tela mostra a jogada em vez de grama vazia aqui na frente.
        eye.set(x * 0.97, 4.4 + 5.2 * tall, Math.min(W + 7, z + 19 - 2 * tall)); look.set(x, 1.1, z - 3.6 * tall); wide = 15 - 2.5 * press - 1.6 * deep; break;
      }
      case 'tactical': {
        // Enquadra o campo inteiro pelos limites do campo e pela proporção da tela (fov 45°, margem de 8 m).
        const t = Math.tan(Math.PI / 8), up = v.aspect < 1, vExt = up ? this.#pitch.length : this.#pitch.width, hExt = up ? this.#pitch.width : this.#pitch.length;
        const m = up ? 24 : 8, D = Math.max((vExt / 2 + m) / t, (hExt / 2 + m) / (t * v.aspect));
        const sh = up ? 0.14 * D * t : 0, zc = up ? 1.5 : 0; eye.set(sh, D * 0.9, D * 0.45 + zc); look.set(sh, 0, zc); wide = 96; this.#tacticalFov = 45; break;
      }
      case 'goal': if (Math.abs(b.x) > 14) this.#end = b.x > 0 ? 1 : -1; eye.set(this.#end * (L + 7.5), 7.5, z * 0.35); look.set(b.x, 0.8, -b.y); wide = 40; break;
      // Do alto e de fora, dando a volta devagar: é onde se vê que estádio é este.
      case 'air': {
        const far = Math.max(...this.#rim.map((p) => Math.hypot(p.x, p.z))), top = Math.max(...this.#rim.map((p) => p.y)), a = 0.9 + (matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : this.#orbit += dt * 0.035), r = (far * 2.1) / Math.max(0.55, Math.min(1, v.aspect / 1.6));
        eye.set(Math.sin(a) * r, top + r * 0.52, Math.cos(a) * r); look.set(0, top * 0.25, 0); wide = far * 2.5; break;
      }
    }
    if (this.#hold?.again) { const s = b.x > 0 ? 1 : -1; eye.set(s * (L + 8.5), 4.4, z * 0.3 + 3.5); look.set(s * Math.min(Math.abs(b.x) - 1, L - 5), 0.9, -b.y * 0.8); wide = 24; }
    // Disputa de pênaltis: por trás de quem cobra. O motor a joga sempre no gol do lado positivo.
    if (this.camera === 'tv' && kicksAt(this.#list, this.#now.tick)) { eye.set(L - 34, 5.2, 7); look.set(L - 3, 1.2, 0); wide = 19; }
    // O autor do gol de frente, com a torcida atrás.
    const star = this.camera === 'tv' && this.#hold && !this.#hold.kick && this.#hold.for > CLOSE ? this.#revel?.get(this.#scorer()) : undefined;
    if (star) { const near = 10.5; const h = this.#men[this.#scorer()]!.motion.heading + 0.35; eye.set(star.x + Math.sin(h) * near, 0.95, -star.y + Math.cos(h) * near); look.set(star.x, 1.15, -star.y); wide = 6.6;
    }
    // Falta direta, escanteio e pênalti: como na transmissão, um plano de perto de quem vai cobrar, e volta antes do chute.
    const taker = this.#closeUp();
    if ((taker !== null) !== this.#closed) {
      this.#closed = taker !== null; this.#cut = true;
      if (taker !== null) {
        // O ângulo se decide no corte e não se mexe mais. De frente para o cobrador; se isso puser a lente fora do campo, atrás de placa ou de grade, vem do lado de dentro.
        const { figure, motion } = this.#men[taker]!, at = figure.root.position, h = motion.heading + 0.55, out = Math.abs(at.x + Math.sin(h) * 10) > L - 1 || Math.abs(at.z + Math.cos(h) * 10) > W - 1;
        this.#angle = out ? Math.atan2(-at.x, -at.z) + 0.35 : h;
      }
    }
    if (taker !== null) {
      const at = this.#men[taker]!.figure.root.position, h = this.#angle;
      const ball = this.#ball.position; this.#ring.visible = false;
      eye.set(at.x + Math.sin(h) * 10, 1.9, at.z + Math.cos(h) * 10); look.set((at.x + ball.x) / 2, 0.95, (at.z + ball.z) / 2); wide = 7.5;
      // Falta e pênalti: por trás e de lado, com o gol e o goleiro à frente.
      if (this.#now.restart !== RESTART.corner) {
        const goal = (this.#now.players[taker < 11 ? 0 : 11]!.x > 0 ? -1 : 1) * L, away = Math.atan2(ball.x - goal, ball.z) - 0.36, far = Math.min(1, 12 / Math.hypot(goal - ball.x, ball.z));
        eye.set(ball.x + Math.sin(away) * 9, 2.5, ball.z + Math.cos(away) * 9); look.set(ball.x + (goal - ball.x) * 0.4 * far, 0.8, ball.z * (1 - 0.4 * far)); wide = 9;
      }
    }
    // De lado e na altura da linha: ela aparece reta na imagem, e ninguém fica à frente ou atrás por ilusão.
    const marks = this.#still?.of;
    if (marks) {
      const at = (marks.line + marks.x) / 2, body = this.#now.players.find((p, i) => p.roster === marks.player && (i < 11) === marks.home), deep = body ? -body.y : z;
      eye.set(at, 13, Math.min(W + 20, deep + 40)); look.set(at, 0.6, deep); wide = Math.min(34, 13 + Math.abs(marks.line - marks.x) * 5);
    }
    // Em tela em pé cabe menos campo de lado: abre a lente, mas não a ponto de sumirem os jogadores.
    const dist = eye.distanceTo(look), narrow = Math.min(1, v.aspect / 1.6), fov = this.camera === 'tactical' ? this.#tacticalFov : Math.min(62, (2 * Math.atan(Math.min((wide * (0.45 + 0.55 * narrow)) / v.aspect, /* tela em pé: jogador maior, e menos arquibancada embaixo */ wide * 0.86) / 2 / dist) * 180) / Math.PI);
    // Tela em pé: a borda de baixo do quadro não passa da beira do campo, senão a arquibancada deste lado tapa o jogo.
    if (this.camera === 'tv' && tall > 0 && !star && eye.z > W + 20) { const low = Math.atan2(eye.y, eye.z - W - 4) - (fov * Math.PI) / 360; if (low > 0.05) look.z = Math.min(look.z, eye.z - (eye.y - look.y) / Math.tan(low)); }
    const rate = (star ? 14 : this.camera === 'near' ? 4.5 : 3.2) * Math.min(3, Math.max(1, this.speed / 2));
    if (this.#cut) { this.#eye.copy(eye); this.#look.copy(look); this.#fov = fov; this.#eyeing.set(0, 0, 0); this.#looking.set(0, 0, 0); }
    else {
      // Câmera com peso, como em um tripé: ganha e perde velocidade aos poucos, em vez de dar um tranco a cada passe.
      ease(this.#eye, this.#eyeing, eye, 2 * rate, dt); ease(this.#look, this.#looking, look, 2 * rate, dt); this.#fov += (fov - this.#fov) * (1 - Math.exp(-dt * rate));
    }
    // Tela estreita: a bola nunca sai do quadro. A câmera anda junto quando ela chega perto da borda.
    if (!this.#hold && !this.#still && (this.camera === 'tv' || this.camera === 'near')) {
      const half = this.#eye.distanceTo(this.#look) * Math.tan((this.#fov * Math.PI) / 360) * v.aspect * 0.62, out = b.x - this.#look.x, push = out - limit(out, half);
      this.#look.x += push; this.#eye.x += push;
      if (push) this.#looking.x = this.#eyeing.x = b.vx * this.speed;
    }
    this.#cut = false;
    // Tática em pé: o campo gira para o comprimento ficar na vertical da tela.
    const upright = this.camera === 'tactical' && v.aspect < 1;
    v.up.set(upright ? 1 : 0, upright ? 0 : 1, 0);
    v.position.copy(this.#eye); v.lookAt(this.#look); v.fov = this.#fov; v.updateProjectionMatrix(); v.updateMatrixWorld(); this.#hide();
    // Câmera próxima: juiz entre a lente e a bola não é desenhado, como quem sai da frente do câmera.
    this.#officials.men.forEach((o, i) => { this.#judges[i]!.figure.root.visible = !(this.camera === 'near' && blocks(v.position, this.#ball.position, o.x, -o.y)); });
    // No plano do cobrador, quem passa rente à lente ou na frente dele também sai.
    if (taker !== null) this.#men.forEach(({ figure }, i) => { const at = figure.root.position; if (i !== taker && (Math.hypot(at.x - v.position.x, at.z - v.position.z) < 6 || blocks(v.position, this.#men[taker]!.figure.root.position, at.x, at.z))) figure.root.visible = false; });
    // A sombra acompanha a jogada em passos inteiros, para a borda não tremer.
    const sx = Math.round(limit(this.#look.x, L - 20) / 4) * 4, sz = Math.round((this.#look.z * 0.6) / 4) * 4;
    this.#sun.target.position.set(sx, 0, sz); this.#sun.position.copy(MOODS[this.#mood].from).multiplyScalar(90).add(this.#sun.target.position);
  }
  cut(): void { this.#cut = true; }

  dispose(): void {
    this.#gone = true; this.sound = false; cancelAnimationFrame(this.#request); this.#watch.disconnect(); this.#sight.disconnect();
    this.#marks?.remove(); if (this.#tapHandler) document.removeEventListener('pointerdown', this.#tapHandler);
    for (const m of [...this.#men, ...this.#extras]) m.figure.dispose();
    this.#squad.dispose(); for (const t of this.#sheets) t.dispose();
    disposeAll(this.#scene); this.#crowd.dispose(); this.#bench.dispose(); for (const t of Object.values(this.#around)) t.dispose(); this.#sun.dispose(); this.#lens?.dispose(); this.#renderer.dispose(); this.#renderer.forceContextLoss();
  }
}
