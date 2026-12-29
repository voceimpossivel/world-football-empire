/** A cena da partida: recebe quadros, desenha. Não sabe nada de React nem decide nada do jogo. */
import { ACESFilmicToneMapping, Fog, InstancedMesh, Matrix4, LinearFilter, LinearMipmapLinearFilter, PCFShadowMap, PerspectiveCamera, Quaternion, Scene, TextureLoader, Vector3, WebGLRenderer, type CanvasTexture, type Object3D, type Texture } from 'three';
import { shirtName, type ClubLook } from '../app/identity.ts';
import { Actions, nearest, type PlayEvent } from './actions.ts';
import { readPlayer, type PlayerAsset } from './asset.ts';
import { Clock, emptyMoment, PHASE, PLAYERS, RESTART, TICKS, Track } from './frames.ts';
import { kitsFor } from './kit.ts';
import { Motion } from './motion.ts';
import { lookOf, nameSheet, Squad, type Figure } from './players.ts';
import { reviewed, reviewsOf, stillOf, type Review, type Still } from './review.ts';
import { Crowd } from './crowd.ts';
import { plainSky, softwareOnly, SUN, sky, sun, surroundings } from './light.ts';
import type { Pitch } from './paint.ts';
import { ball as makeBall, contacts, disposeAll, goal, lines, marker, offsideLine, openingOf, seatsOf, stadium } from './stadium.ts';
import { grass } from './turf.ts';

export const CAMERAS = ['tv', 'near', 'tactical', 'goal'] as const;
export type CameraMode = (typeof CAMERAS)[number];
export interface Entrant { rosterIndex: number; playerId: string; name: string }
export interface ViewerSide extends ClubLook { lineup: readonly Entrant[] }
export interface Status { tick: number; score: [number, number] | null; /** Falta quadro para continuar. */ waiting: boolean; /** Mostrando a imagem parada do impedimento. */ still: boolean }

/** Segundos parados no instante do gol: a simulação recoloca os times para a saída no mesmo tick, e sem a pausa ninguém veria a bola entrar. */
const CHEER = 2.6, FRAME = 2;
/** Segundos da imagem do impedimento, e até que velocidade ela aparece ao vivo: acima disso, perderia jogo demais. */
const LINES = 3.5, CALM = 2;
const BALL = 0.11, SEEN = 1.25; // desenhada um quarto maior, para aparecer de longe
/** Do melhor ao mais leve: resolução máxima, sombra e parte do público. */
const LEVELS = [{ ratio: 2, shadow: true, crowd: 1 }, { ratio: 1.5, shadow: true, crowd: 1 }, { ratio: 1, shadow: true, crowd: 0.8 }, { ratio: 1, shadow: false, crowd: 0.5 }, { ratio: 0.7, shadow: false, crowd: 0.4 }, { ratio: 0.5, shadow: false, crowd: 0.3 }] as const;

let assets: Promise<[PlayerAsset, Texture, Texture]> | null = null;
/** Baixa uma vez por visita. Se falhar, a próxima tentativa baixa de novo. */
function load(): Promise<[PlayerAsset, Texture, Texture]> {
  assets ??= Promise.all([
    fetch('/match3d/player.bin').then(async (r) => { if (!r.ok) throw new Error('player.bin'); return readPlayer(await r.arrayBuffer()); }),
    new TextureLoader().loadAsync('/match3d/player.webp'), new TextureLoader().loadAsync('/match3d/cloth.webp'), document.fonts.load(`800 40px 'Archivo Variable'`),
  ]).then(([a, t, c]) => [a, t, c] as [PlayerAsset, Texture, Texture]).catch((e: unknown) => { assets = null; throw e; });
  return assets;
}

export class Viewer {
  readonly track: Track;
  readonly clock = new Clock();
  camera: CameraMode = 'tv';
  /** Ao vivo segue a transmissão; senão, toca o que há na memória. */
  live = false;
  playing = true;
  /** Segundos de jogo por segundo real. */
  speed = 1;
  onStatus: (s: Status) => void = () => {};
  readonly #renderer: WebGLRenderer;
  readonly #scene = new Scene();
  readonly #view = new PerspectiveCamera(28, 16 / 9, 0.5, 900);
  readonly #sun = sun();
  readonly #crowd: Crowd;
  readonly #contacts: InstancedMesh;
  readonly #around: Texture | null;
  readonly #ball: Object3D;
  readonly #ring: Object3D;
  readonly #squad: Squad;
  readonly #men: { figure: Figure; motion: Motion; roster: number }[];
  readonly #actions: Actions;
  readonly #now = emptyMoment();
  readonly #after = emptyMoment();
  readonly #pitch: Pitch;
  readonly #label: HTMLElement;
  readonly #sides: [ViewerSide, ViewerSide];
  readonly #dress: (i: number, roster: number) => void;
  readonly #sheets: Texture[] = [];
  readonly #eye = new Vector3();
  readonly #look = new Vector3();
  readonly #watch: ResizeObserver;
  #fov = 28;
  #end: 1 | -1 = 1;
  #goals: number[] = [];
  /** Gol em exibição: o tick dele e há quanto tempo a imagem está parada. */
  #hold: { tick: number; for: number } | null = null;
  #stills: Still[] = [];
  #reviews: Review[] = [];
  /** Tick mostrado no último desenho. */
  #shown = 0;
  /** Impedimento em exibição: a imagem do passe e há quanto tempo está na tela. */
  #still: { of: Still; for: number } | null = null;
  readonly #lines: [Object3D, Object3D];
  readonly #spot = new Matrix4();
  #scored = new Map<number, 'home' | 'away' | null>();
  #party: 'home' | 'away' | null = null;
  #cut = true;
  #last = 0;
  #request = 0;
  #told = 0;
  #carrier = -1;
  #held = 0;
  #seen = true;
  #level = 1;
  #slow = 0;
  #count = 0;
  #begun = 0;
  /** Pausa entre um desenho e outro, em ms. */
  #rest = 0;
  #drawn = 0;
  /** Tempo real e de jogo que passou sem desenho. */
  #owed: [number, number] = [0, 0];
  readonly #sight: IntersectionObserver;

  static async open(canvas: HTMLCanvasElement, label: HTMLElement, o: { pitch: Pitch; home: ViewerSide; away: ViewerSide; track: Track; /** Ainda há quem assista? A tela pode fechar durante a carga. */ wanted: () => boolean }): Promise<Viewer | null> {
    const [asset, atlas, cloth] = await load();
    return !o.wanted() ? null : new Viewer(canvas, label, o, asset, atlas, cloth);
  }
  private constructor(canvas: HTMLCanvasElement, label: HTMLElement, o: { pitch: Pitch; home: ViewerSide; away: ViewerSide; track: Track }, asset: PlayerAsset, atlas: Texture, cloth: Texture) {
    this.#pitch = o.pitch; this.#label = label; this.#sides = [o.home, o.away];
    this.track = o.track; this.#actions = new Actions(this.track);
    const weak = softwareOnly(), r = this.#renderer = new WebGLRenderer({ canvas, antialias: !weak, powerPreference: 'high-performance' });
    r.toneMapping = ACESFilmicToneMapping; r.toneMappingExposure = 1.08; r.shadowMap.enabled = true; r.shadowMap.type = PCFShadowMap;
    // As texturas morrem com a cena; as imagens ficam guardadas.
    const [mine, folds] = [atlas, cloth].map((x) => { const t = x.clone(); t.minFilter = LinearMipmapLinearFilter; t.magFilter = LinearFilter; t.anisotropy = 4; t.needsUpdate = true; return t; }) as [Texture, Texture];
    const kits = kitsFor(o.home, o.away), s = this.#scene;
    s.fog = new Fog('#b9c9d6', 130, 520); this.#around = weak ? null : surroundings(r); s.environment = this.#around; s.environmentIntensity = 1.4; if (weak) s.add(plainSky());
    const roof = openingOf(o.pitch), turf = grass(o.pitch, roof), leaf = (turf.userData['more'] as CanvasTexture[])[0]!;
    this.#contacts = contacts(PLAYERS);
    this.#ball = makeBall(BALL * SEEN); this.#ring = marker(); this.#lines = [offsideLine(o.pitch, '#4cc9ff'), offsideLine(o.pitch, '#ff3b4e')];
    s.add(sky(), turf, lines(o.pitch, roof, leaf), goal(o.pitch, 1, roof), goal(o.pitch, -1, roof), stadium(o.pitch, [kits.home.shirt, kits.away.shirt, kits.home.trim], [o.home.name, o.away.name], roof), this.#contacts, this.#ball, this.#ring, ...this.#lines, this.#sun, this.#sun.target);
    this.#squad = new Squad(asset, mine, folds, roof);
    this.#crowd = new Crowd(r, this.#squad, asset, kits, seatsOf(o.pitch), roof, weak); s.add(this.#crowd.mesh, this.#squad.root);
    this.#men = Array.from({ length: PLAYERS }, () => ({ figure: this.#squad.create(), motion: new Motion(asset), roster: -1 }));
    const sheets = this.#sides.map((side) => { const list = [...side.lineup], sheet = nameSheet(list.map((p) => shirtName(p.name))); this.#sheets.push(sheet.texture); return { list, sheet }; });
    this.#dress = (i, roster) => {
      const home = i < 11, { list, sheet } = sheets[home ? 0 : 1]!, at = list.findIndex((p) => p.rosterIndex === roster), keeper = i % 11 === 0;
      this.#men[i]!.figure.dress(keeper ? (home ? kits.homeKeeper : kits.awayKeeper) : home ? kits.home : kits.away, lookOf(list[at]?.playerId ?? `${i}`), sheet.texture, at < 0 ? [0, 0, 0, 0] : sheet.cell(at));
    };
    this.#watch = new ResizeObserver(() => this.#fit()); this.#watch.observe(canvas);
    this.#sight = new IntersectionObserver((e) => { this.#seen = e.at(-1)!.isIntersecting; }); this.#sight.observe(canvas);
    if (weak) this.#level = LEVELS.length - 1;
    this.#fit();
    this.#request = requestAnimationFrame(this.#frame);
  }
  set events(list: readonly PlayEvent[]) { this.#actions.events = list; const goals = list.filter((e) => e.type === 'goal'); this.#goals = goals.map((e) => e.tick); this.#scored = new Map(goals.map((e) => [e.tick, e.side])); this.#stills = list.map(stillOf).filter((s) => s !== null); this.#reviews = reviewsOf(list); }
  /** Vai direto para um instante. */
  seek(tick: number): void { this.#hold = null; this.#still = null; this.clock.tick = tick; this.#jump(); }
  /** Próximo quadro sem transição: câmera corta e ninguém desliza até o lugar. */
  #jump(): void { this.#cut = true; for (const m of this.#men) m.motion.reset(); }

  #fit(): void {
    const { clientWidth: w, clientHeight: h } = this.#renderer.domElement, { ratio, shadow, crowd } = LEVELS[this.#level]!;
    if (!w || !h) return;
    this.#renderer.setPixelRatio(Math.min(devicePixelRatio, ratio));
    this.#renderer.setSize(w, h, false);
    this.#sun.castShadow = shadow; this.#crowd.share = crowd;
    this.#view.aspect = w / h;
  }
  /** Aparelho lento perde nitidez antes de perder fluidez. */
  #pace(ms: number): void {
    if (ms > 3000) return; // aba escondida
    this.#slow += ms; this.#count++;
    // Muito lento decide logo, para a página não ficar presa esperando a conta.
    if (this.#count < 45 && this.#slow < 1500) return;
    const mean = this.#slow / this.#count, last = LEVELS.length - 1;
    this.#slow = this.#count = 0;
    if (mean > 30 && this.#level < last) { this.#level = mean > 90 ? last : this.#level + 1; this.#fit(); }
    // Sobe só no começo, para não ficar trocando.
    else if (mean < 17.5 && this.#level > 0 && this.#begun < 4) { this.#begun++; this.#level--; this.#fit(); }
    // No mínimo e ainda pesado: desenha menos vezes e deixa folga para os botões responderem.
    if (this.#level === last && mean > 50) this.#rest = Math.min(400, mean * 2);
  }

  readonly #frame = (at: number): void => {
    this.#request = requestAnimationFrame(this.#frame);
    const dt = Math.min(0.1, (at - this.#last) / 1000 || 0), before = this.clock.tick;
    if (this.#last) this.#pace(at - this.#last);
    this.#last = at;
    const reach = this.live ? this.track.last : this.track.reach(this.clock.tick);
    const hold = this.#hold, still = this.#still;
    if (still) { if (this.live || this.playing) still.for += dt; if (still.for > LINES) { this.#still = null; this.#jump(); } }
    else if (hold) { if (this.live || this.playing) hold.for += dt; if (hold.for > CHEER) { this.#hold = null; this.clock.tick = hold.tick; this.#jump(); } }
    else if (this.live) this.clock.follow(dt, this.speed, this.track.last); else if (this.playing) this.clock.play(dt, this.speed, reach);
    // Passou por um gol agora: fica no último quadro antes da recolocação.
    const scored = this.#hold || this.clock.tick - before > 10 * TICKS ? undefined : this.#goals.find((g) => g > before && g <= this.clock.tick);
    if (scored !== undefined) { this.#hold = { tick: scored, for: 0 }; this.#party = this.#scored.get(scored) ?? null; this.clock.tick = scored - FRAME; }
    // Passou por um impedimento medido: mostra o instante do passe, se ele estiver na memória, e volta de onde parou.
    if (!this.#hold && !this.#still && this.clock.tick - before <= 10 * TICKS && !(this.live && this.speed > CALM)) {
      const of = this.#stills.find((s) => s.tick > before && s.tick <= this.clock.tick && this.track.reach(s.pass) !== null);
      if (of) { this.#still = { of, for: 0 }; this.#jump(); }
    }
    const tick = this.clock.tick, waiting = reach === null || (!this.live && this.playing && tick >= reach);
    if (at - this.#told > 150) { this.#told = at; const shown = this.#hold?.tick ?? tick; this.onStatus({ tick: shown, score: this.#hold && this.track.sample(shown + 2 * FRAME, this.#after) ? this.#after.score : this.#now.score, waiting, still: this.#still !== null }); }
    if (Math.abs(tick - before) > 3 * TICKS * Math.max(1, this.speed * 0.2)) this.#jump();
    if (!this.#seen || reach === null || !this.track.sample(this.#screen(tick), this.#now)) return;
    const seen = this.#now.tick, step = seen - this.#shown;
    this.#shown = seen;
    // Do campo parado para o lance revisto, e de volta: corte.
    if (Math.abs(step) > 3 * TICKS * Math.max(1, this.speed * 0.2)) this.#jump();
    this.#owed[0] += dt; this.#owed[1] += Math.min(1, Math.max(0, step) / TICKS);
    if (at - this.#drawn < this.#rest) return;
    const [real, game] = this.#owed;
    this.#drawn = at; this.#owed = [0, 0];
    this.#draw(real, game);
  };

  /** O tick que vai para a tela: o do relógio, o do passe no impedimento ou o do lance em revisão, se ainda estiver na memória. */
  #screen(tick: number): number {
    if (this.#still) return this.#still.of.pass;
    const r = this.#hold || this.speed > CALM ? undefined : this.#reviews.find((x) => tick >= x.from + TICKS && tick < x.to), at = r ? reviewed(r, tick) : tick;
    return r && this.track.reach(at) === null ? tick : at;
  }
  #draw(dt: number, game: number): void {
    const m = this.#now, b = m.ball, still = this.#hold !== null || this.#still !== null, acts = this.#actions.read(m, Math.min(4, Math.max(1, this.speed / 1.5)), this.#hold);
    const hold = nearest(m, 2.2), inHands = m.phase === PHASE.keeperHolds || (m.phase === PHASE.restart && m.restart === RESTART.throwIn);
    m.players.forEach((p, i) => {
      const man = this.#men[i]!;
      if (p.roster !== man.roster) { man.roster = p.roster; man.motion.reset(); this.#dress(i, p.roster); }
      man.figure.root.visible = p.on;
      if (!p.on) return;
      man.motion.step({ dt, game, vx: still ? 0 : p.vx, vy: still ? 0 : p.vy, bx: b.x - p.x, by: b.y - p.y, keeper: i % 11 === 0, ...acts[i]! });
      man.figure.pose(man.motion, p.x, p.y);
    });
    // Pés no ar, sombra de contato mais fraca e larga.
    this.#men.forEach((man, i) => {
      const at = man.figure.root.position, lying = Math.min(1, Math.abs(Math.sin(man.motion.roll)) + Math.max(0, -man.motion.hips[1]! * 1.6)), size = man.figure.root.visible ? 1.15 + lying * 0.9 : 0;
      this.#contacts.setMatrixAt(i, this.#spot.makeScale(size, 1, size).setPosition(at.x, 0.016, at.z));
    });
    this.#contacts.instanceMatrix.needsUpdate = true;
    const party = this.#hold ? this.#party : null;
    this.#crowd.step(dt, party === 'home' ? 0.95 : 0.03, party === 'away' ? 0.95 : 0.03);
    const from = this.#ball.position.clone();
    if (inHands && hold >= 0) this.#men[hold]!.figure.hands(this.#ball.position); else this.#ball.position.set(b.x, b.z + BALL * SEEN, -b.y);
    const moved = this.#ball.position.clone().sub(from), far = moved.length();
    if (far > 1e-4 && far < 5) this.#ball.quaternion.premultiply(new Quaternion().setFromAxisAngle(new Vector3(moved.z, 0, -moved.x).normalize(), Math.min(1.2, far / BALL)));
    if (this.#still) { this.#carrier = -1; this.#ring.visible = false; } else this.#who(dt);
    const marks = this.#still?.of;
    this.#lines.forEach((l, i) => { l.visible = marks !== undefined; if (marks) l.position.x = i ? marks.x : marks.line; });
    this.#shoot(dt);
    this.#renderer.render(this.#scene, this.#view);
    this.#tag();
  }

  /** Quem está com a bola. Só troca quando outro fica claramente com ela. */
  #who(dt: number): void {
    const m = this.#now, i = m.ball.z < 2.2 ? nearest(m, 1.8) : -1;
    this.#held += dt;
    if (i >= 0 && i !== this.#carrier && this.#held > 0.25) { this.#carrier = i; this.#held = 0; } else if (i === this.#carrier) this.#held = 0; else if (this.#held > 1.2) this.#carrier = -1;
    const p = m.players[this.#carrier];
    this.#ring.visible = p?.on === true;
    if (p) { this.#ring.position.x = p.x; this.#ring.position.z = -p.y; }
  }
  #tag(): void {
    const p = this.#now.players[this.#carrier], el = this.#label, home = this.#carrier < 11, name = p && this.#sides[home ? 0 : 1].lineup.find((e) => e.rosterIndex === p.roster)?.name;
    if (!p?.on || !name) { el.hidden = true; return; }
    const at = new Vector3(p.x, 2.15, -p.y).project(this.#view);
    el.hidden = at.z > 1 || Math.abs(at.x) > 0.96 || Math.abs(at.y) > 0.96;
    if (el.textContent !== name) el.textContent = name;
    const { clientWidth: w, clientHeight: h } = this.#renderer.domElement;
    el.style.transform = `translate(${(((at.x + 1) / 2) * w).toFixed(1)}px, ${(((1 - at.y) / 2) * h).toFixed(1)}px) translate(-50%, -100%)`;
  }

  #shoot(dt: number): void {
    const { ball: b } = this.#now, L = this.#pitch.length / 2, W = this.#pitch.width / 2, v = this.#view, limit = (x: number, m: number) => Math.min(m, Math.max(-m, x));
    // Um pouco à frente da bola, para onde a jogada vai.
    const x = limit(b.x + limit(b.vx * 0.35, 7), L), z = limit(-(b.y + limit(b.vy * 0.2, 4)), W), eye = new Vector3(), look = new Vector3();
    let wide: number; // metros que cabem na largura da imagem
    switch (this.camera) {
      case 'tv': eye.set(x * 0.74, 17, W + 25); look.set(x * 0.97, 0.5, z * 0.8 - 1); wide = 37; break;
      case 'near': eye.set(x * 0.94, 6.5, Math.min(W + 12, z + 24)); look.set(x, 1, z); wide = 19; break;
      case 'tactical': eye.set(x * 0.45, 74, W + 36); look.set(x * 0.5, 0, 1); wide = 96; break;
      case 'goal': if (Math.abs(b.x) > 14) this.#end = b.x > 0 ? 1 : -1; eye.set(this.#end * (L + 7.5), 7.5, z * 0.35); look.set(b.x, 0.8, -b.y); wide = 40; break;
    }
    // De lado e na altura da linha: ela aparece reta na imagem, e ninguém fica à frente ou atrás por ilusão.
    const marks = this.#still?.of;
    if (marks) {
      const at = (marks.line + marks.x) / 2, body = this.#now.players.find((p, i) => p.roster === marks.player && (i < 11) === marks.home), deep = body ? -body.y : z;
      eye.set(at, 13, Math.min(W + 20, deep + 40)); look.set(at, 0.6, deep); wide = Math.min(34, 13 + Math.abs(marks.line - marks.x) * 5);
    }
    // Em tela em pé cabe menos campo de lado: abre a lente, mas não a ponto de sumirem os jogadores.
    const dist = eye.distanceTo(look), narrow = Math.min(1, v.aspect / 1.6), fov = Math.min(62, (2 * Math.atan((wide * (0.45 + 0.55 * narrow)) / v.aspect / 2 / dist) * 180) / Math.PI);
    const k = this.#cut ? 1 : 1 - Math.exp(-dt * (this.camera === 'near' ? 4.5 : 3.2) * Math.min(3, Math.max(1, this.speed / 2)));
    this.#eye.lerp(eye, k); this.#look.lerp(look, k); this.#fov += (fov - this.#fov) * k;
    this.#cut = false;
    v.position.copy(this.#eye); v.lookAt(this.#look); v.fov = this.#fov; v.updateProjectionMatrix(); v.updateMatrixWorld();
    // A sombra acompanha a jogada em passos inteiros, para a borda não tremer.
    const sx = Math.round(limit(this.#look.x, L - 20) / 4) * 4, sz = Math.round((this.#look.z * 0.6) / 4) * 4;
    this.#sun.target.position.set(sx, 0, sz); this.#sun.position.copy(SUN).multiplyScalar(90).add(this.#sun.target.position);
  }
  cut(): void { this.#cut = true; }

  dispose(): void {
    cancelAnimationFrame(this.#request); this.#watch.disconnect(); this.#sight.disconnect();
    for (const m of this.#men) m.figure.dispose();
    this.#squad.dispose(); for (const t of this.#sheets) t.dispose();
    disposeAll(this.#scene); this.#crowd.dispose(); this.#around?.dispose(); this.#sun.dispose(); this.#renderer.dispose(); this.#renderer.forceContextLoss();
  }
}
