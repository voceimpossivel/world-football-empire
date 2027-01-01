/** Escolhe e mistura os movimentos de um jogador a partir do que a simulação manda: posição, velocidade e lances. Sem Three.js. */
import type { Clip, PlayerAsset } from './asset.ts';

/** O que um jogador está fazendo além de andar. Depende só do tick: voltar a repetição mostra o mesmo. */
/** Ponto do campo que as luvas buscam; miss: ele se joga, mas a bola passa. */
export interface Spot { x: number; y: number; z: number; miss: boolean }
export type Action =
  | { kind: 'kick'; /** Segundos de jogo desde o toque; negativo antes dele. */ at: number; power: number; left: boolean }
  | { kind: 'fall'; at: number; /** Segundos no chão, quando o motor diz. */ long?: number }
  | { kind: 'sling'; at: number }
  | { kind: 'head' | 'catch' | 'dive'; at: number; /** Mergulho: -1 para a direita do goleiro, 1 para a esquerda. */ side?: number; /** Altura da bola na defesa. */ high?: number; /** Onde a bola estava quando o goleiro chegou nela, no campo. */ ball?: Spot }
  | { kind: 'raise'; at: number; /** Segundos que faltam para baixar o braço. */ left: number }
  | { kind: 'slide'; /** Negativo antes de ir ao chão. */ at: number; /** Segundos no chão. */ long: number; left: boolean }
  | { kind: 'chest'; at: number }
  | { kind: 'throw'; at: number; /** Segundos desde que a bola saiu das mãos. */ gone?: number }
  | { kind: 'hold' | 'wings' | 'cheer' | 'sit'; at: number };

/** Quanto o boneco é desenhado maior que o atleta: numa tela pequena, do tamanho real quase não se vê quem é quem. */
export const STATURE = { of: 1 };

export interface Step {
  dt: number; /** Segundos de jogo desde o último quadro. */
  game: number;
  vx: number; vy: number;
  /** Direção até a bola. */ bx: number; by: number;
  /** De 0 a 1: braço erguido, o sinal de quem vai bater o escanteio. */ raise?: number;
  /** Aponta para um rumo do campo, com o braço do lado dele. */ point?: { x: number; y: number; w: number };
  /** Rotina de quem vai bater falta ou pênalti, de 0 a 1: agachar para ajeitar a bola e depois respirar, olhando do gol para a bola. */
  stoop?: number; breathe?: number; gaze?: number;
  /** De 0 a 1: as luvas batem uma na outra à frente do peito. */ clap?: number;
  keeper: boolean; action: Action | null;
  /** Para onde o corpo se vira durante o chute, se importa. */ aim: { x: number; y: number } | null;
  /** Passo a mais para alcançar a bola: mexe as pernas, não o rumo. */ sx?: number; sy?: number;
  /** Onde o corpo é desenhado no campo, para o pé de apoio não escorregar. */ px?: number; py?: number;
  /** Toque na bola com o pé. */ foot?: { x: number; y: number; z: number; w: number; key: number; thigh?: boolean } | null;
  /** Machucado: pisa mal com uma das pernas. */ limp?: boolean;
  /** De 0 a 1: bote na bola do rival, com o corpo baixo. */ low?: number;
  /** Finta de corpo: o lado do corte e os segundos desde o toque. */ feint?: { dir: number; at: number } | null;
  /** Na barreira: segundos desde a cobrança, negativo antes dela. */ wall?: number;
  /** Carrinho recebido sem cair: segundos desde o instante em que as pernas se cruzam. */ dodge?: { at: number; trip: boolean };
  /** Protege a bola: direção até o rival que aperta, e quanto. */ guard?: { x: number; y: number; w: number } | null;
}

/** Jeito de se mexer: sai do próprio jogador, e por isso é o mesmo em toda partida. Só aparência: a velocidade é a do motor. */
export interface Manner { /** De 0 a 1: poses e tempos. */ own: number; /** Braços abertos (+) ou colados (-). */ wide: number; /** Cotovelo mais dobrado (+) ou solto (-). */ elbow: number; /** Tronco à frente (+) ou ereto (-). */ trunk: number; /** Quanto os ombros giram a cada passada. */ twist: number; /** Passadas mais curtas e rápidas (+) ou longas (-). */ quick: number; /** Quanto o corpo quica. */ bounce: number }
export function mannerOf(id: string, heightCm = 180): Manner {
  let h = 2166136261; for (const c of id) h = Math.imul(h ^ c.codePointAt(0)!, 16777619);
  // Cada sorteio embaralha de novo: ids parecidos não podem dar jeitos parecidos.
  const roll = (): number => { h = Math.imul(h ^ (h >>> 15), 2246822519); h = Math.imul(h ^ (h >>> 13), 3266489917); h ^= h >>> 16; return (h >>> 0) / 4294967296; }, both = (): number => roll() + roll() - 1;
  // Gente alta dá passadas mais longas; baixa, mais curtas e mais rápidas.
  return { own: roll(), wide: both(), elbow: both(), trunk: both(), twist: 0.5 + 0.5 * both(), quick: Math.min(1, Math.max(-1, both() * 0.6 + (180 - heightCm) / 22)), bounce: 0.5 + 0.5 * both() };
}

/** Fôlego gasto depois de `seconds` nesta velocidade: pique gasta, andar recupera. */
export const breathe = (spent: number, speed: number, seconds: number): number => clamp(spent + seconds * (speed > 5 ? (speed - 5) * 0.06 + 0.05 : speed > 3.5 ? 0.008 : -0.013), 0, 1);

/** Ângulo em torno do eixo vertical para olhar na direção (x, y) do campo. */
export const headingOf = (x: number, y: number): number => Math.atan2(x, -y);
export const turnBetween = (from: number, to: number): number => { const d = (to - from) % (2 * Math.PI); return d > Math.PI ? d - 2 * Math.PI : d < -Math.PI ? d + 2 * Math.PI : d; };
const clamp = (v: number, a: number, b: number): number => Math.min(b, Math.max(a, v));
const smooth = (a: number, b: number, v: number): number => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

type V3 = [number, number, number];
type Q = [number, number, number, number];
const unit = (v: V3): V3 => { const l = Math.hypot(...v) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
/** Giro que leva a direção `a` à direção `b`. */
const between = (a: V3, b: V3): Q => { const c = cross(a, b), w = 1 + a[0] * b[0] + a[1] * b[1] + a[2] * b[2], l = Math.hypot(...c, w) || 1; return [c[0] / l, c[1] / l, c[2] / l, w / l]; };
const times = ([x, y, z, w]: Q, [a, b, c, d]: Q): Q => [w * a + x * d + y * c - z * b, w * b - x * c + y * d + z * a, w * c + x * b - y * a + z * d, w * d - x * a - y * b - z * c];
const rotate = (q: Q, v: V3): V3 => { const u: V3 = [q[0], q[1], q[2]], t = cross(u, v).map((x) => x * 2) as V3, k = cross(u, t); return [v[0] + q[3] * t[0] + k[0], v[1] + q[3] * t[1] + k[1], v[2] + q[3] * t[2] + k[2]]; };

/** Mais passos por segundo que isto viram um borrão, como na partida a oito vezes o relógio. */
const FASTEST = 2.6;
const LADDER = ['walk', 'jog', 'run', 'sprint'] as const;
/** Quanto do corpo cada movimento comanda. */
const RIGHT = new Set(['clavicleR', 'armR', 'forearmR', 'handR']);
/** Do osso até a sola, a pele ou o tecido, em metros. */
const SKIN: Record<string, number> = { hips: 0.12, shin: 0.06, foot: 0.08, toe: 0.04, hand: 0.03, head: 0.1 };
/** Do tornozelo ao bico da chuteira, em metros. */
const TOE = 0.16;
const UPPER = new Set(['waist', 'spine', 'chest', 'neck', 'head', 'clavicleL', 'armL', 'forearmL', 'handL', 'clavicleR', 'armR', 'forearmR', 'handR']);

export class Motion {
  readonly quat: Float32Array;
  readonly hips = new Float32Array(3);
  heading = 0;
  /** Inclinação lateral do corpo inteiro, no mergulho. */ roll = 0;
  /** Quanto o corpo sai do chão no mergulho, em metros. */ lift = 0;
  /** Quanto o corpo inteiro sai do ponto da simulação para as luvas chegarem na bola: esquerda e frente, em metros. */ readonly shift: [number, number] = [0, 0];
  /** Bola do mergulho, vista do corpo: esquerda, altura e frente. */ #save: V3 | null = null;
  /** Corpo jogado para a frente ao arrancar e para trás ao frear. */ pitch = 0;
  /** Corpo inclinado para dentro da curva. */ tilt = 0;
  readonly #a: PlayerAsset;
  readonly #n: number;
  readonly #upper: boolean[];
  readonly #right: boolean[];
  #phase = Math.random();
  #idle = Math.random() * 3;
  #speed = 0;
  #side = 0;
  #front = 1;
  #fresh = true;
  #was: [number, number] = [0, 0];
  /** Para onde a cabeça se vira, a partir do peito. */ #gaze = 0;
  /** De 0 a 1: corpo baixo e braços abertos ao frear ou cortar. */ #brace = 0;
  /** De 0 a 1: pés à frente do corpo, segurando a corrida. */ #brake = 0;
  /** De 0 a 1: arrancada, com o corpo à frente, passos curtos e braços fortes. */ #drive = 0;
  /** Quanto falta para o corpo olhar para onde quer: o tronco chega antes das pernas. */ #lead = 0;
  /** Proteção da bola: força, e de que lado está o rival. */ #guard = 0; #rival = 0;
  readonly #neck: number;
  readonly #head: number;
  /** Jeito próprio de cada um. */ manner: Manner = mannerOf(`${Math.random()}`);
  /** De 0 a 1: fôlego gasto nos últimos piques. */ spent = 0;
  get #own(): number { return this.manner.own; }
  constructor(asset: PlayerAsset) { this.#at = ((map) => (n: string) => map.get(n)!)(new Map(asset.bones.map((b, i) => [b.name, i]))); this.#a = asset; this.#n = asset.bones.length; this.quat = new Float32Array(this.#n * 4); this.#upper = asset.bones.map((b) => UPPER.has(b.name)); this.#right = asset.bones.map((b) => RIGHT.has(b.name)); this.#neck = asset.bones.findIndex((b) => b.name === 'neck'); this.#head = asset.bones.findIndex((b) => b.name === 'head'); }

  #backing = false;
  #asking = 0;
  #pointing = 0;
  #towards = 0;
  /** Depois de um salto no tempo: nada de girar ou frear devagar até a situação nova. */
  reset(): void { this.#fresh = true; }

  step(world: Step): void {
    // Com o boneco desenhado maior, o campo fica menor para ele: assim o pé segue chegando na bola e sem escorregar.
    const k = STATURE.of, f = world.foot, s: Step = k === 1 ? world : { ...world, vx: world.vx / k, vy: world.vy / k, bx: world.bx / k, by: world.by / k,
      ...(world.sx === undefined ? {} : { sx: world.sx / k }), ...(world.sy === undefined ? {} : { sy: world.sy / k }),
      ...(world.px === undefined ? {} : { px: world.px / k }), ...(world.py === undefined ? {} : { py: world.py / k }),
      ...(f ? { foot: { ...f, x: f.x / k, y: f.y / k, z: f.z / k } } : {}) };
    const speed = Math.hypot(s.vx, s.vy), wx = s.vx + (s.sx ?? 0), wy = s.vy + (s.sy ?? 0), pace = Math.hypot(wx, wy), ease = this.#fresh ? 1 : 1 - Math.exp(-s.dt * 10);
    // Correndo, olha para onde vai; devagar, para a bola.
    // Sem a bola, quem teria de lhe dar as costas recua de frente para ela, e só vira quando aperta. Decide de uma vez,
    // com folga entre entrar e sair: a meio caminho o boneco corria de lado, que é onde o pé mais escorrega.
    const travel = headingOf(s.vx, s.vy), ball = headingOf(s.bx, s.by), runs = smooth(s.keeper ? 3 : 0.9, s.keeper ? 4.5 : 1.8, speed);
    this.#backing = !s.keeper && !s.action && Math.hypot(s.bx, s.by) > 2.5 && speed < (this.#backing ? 2.2 : 1.7) && Math.abs(turnBetween(ball, travel)) > (this.#backing ? 1.8 : 2.2);
    let want = runs > 0 && !this.#backing ? ball + turnBetween(ball, travel) * runs : ball;
    if (s.aim) { const aim = headingOf(s.aim.x, s.aim.y); want = speed > 2 ? travel + clamp(turnBetween(travel, aim), -0.9, 0.9) : aim; }
    // No mergulho o goleiro fica de frente para o campo, para onde quer que tenha corrido.
    if (s.action?.kind === 'dive' && s.px !== undefined) want = headingOf(-Math.sign(s.px) || 1, 0);
    const turn = turnBetween(this.heading, want);
    // Ninguém dá meia-volta num instante: sem lance que peça pressa, o corpo vira no máximo 400 graus por segundo.
    const swing = clamp(turn, -1, 1) * Math.min(1, s.dt * 9) + (Math.abs(turn) > 1 ? turn - clamp(turn, -1, 1) : 0) * Math.min(1, s.dt * 5), most = (s.action || s.aim ? 20 : s.keeper ? 12 : 7) * s.dt;
    this.heading += this.#fresh ? turn : clamp(swing, -most, most);
    this.#speed += (pace - this.#speed) * ease;
    this.#lead += ((s.action ? 0 : clamp(turnBetween(this.heading, want), -1.2, 1.2) * (1 - smooth(2, 4, speed))) - this.#lead) * ease;
    const off = pace > 0.2 ? turnBetween(this.heading, headingOf(wx, wy)) : 0;
    this.#front += (Math.cos(off) - this.#front) * ease;
    this.#side += (Math.sin(off) - this.#side) * ease;
    this.#weigh(s, ease);
    this.#move(s); this.#tire(s);
    this.#ritual(s);
    const rise = Math.min(1, s.dt * 8);
    this.#pointing += ((s.point && this.#speed < 3 ? s.point.w * (1 - smooth(2, 3, this.#speed)) : 0) - this.#pointing) * rise; if (s.point) this.#towards = headingOf(s.point.x, s.point.y);
    this.#asking += ((s.raise ?? 0) - this.#asking) * rise;
    if (this.#pointing > 0.02) {
      const to = turnBetween(this.heading, this.#towards), n = to > 0 ? 'L' : 'R', way: V3 = [Math.abs(Math.sin(to)), 0.08, Math.max(-0.2, Math.cos(to))];
      this.#arm(n, way, way, this.#pointing);
    }
    if (this.#asking > 0.02) this.#arm('R', [0.3, 0.95, 0.12], [0.02, 1, 0.08], this.#asking); this.#gait(s); this.#alert(s);
    // Depois da espera do goleiro, que também posiciona os braços.
    if (s.clap) for (const n of ['L', 'R'] as const) this.#arm(n, [0.2, -0.55, 0.8], [-0.75, 0.3, 0.6], s.clap);
    this.#shield(s); this.#fresh = false;
    if (this.#drive > 0.05) this.#over('sprint', this.#phase, this.#drive * 0.7, true);
    this.#plant(s); this.#hop(s);
    // Giro parado: cintura e peito vão à frente das pernas.
    if (Math.abs(this.#lead) > 0.05) for (const n of ['waist', 'spine', 'chest']) this.#twist(this.#at(n), this.#lead * 0.16);
    if (this.#brace > 0.05 && !s.action) for (const n of ['L', 'R'] as const) this.#arm(n, [0.75, -0.7, -0.05], [0.35, -0.35, 0.8], this.#brace * 0.45);
    // Finta: o corpo ameaça para um lado e sai para o outro, com os ombros à frente.
    if (s.feint && !s.action) {
      const { dir, at } = s.feint, bluff = smooth(-0.42, -0.2, at) * (1 - smooth(-0.12, 0.04, at)), away = smooth(-0.08, 0.1, at) * (1 - smooth(0.2, 0.44, at)), sway = (bluff - away * 0.8) * dir;
      this.tilt = clamp(this.tilt + sway * 0.21, -0.3, 0.3); this.hips[1]! -= 0.05 * (bluff + away);
      for (const n of ['waist', 'spine', 'chest']) this.#twist(this.#at(n), -sway * 0.17);
    }
    // Braço de quem protege a bola: aberto para o lado do rival, na altura do peito dele.
    if (this.#guard > 0.05 && !s.action) { const n = Math.sin(this.#rival) > 0 ? 'L' : 'R', back = Math.cos(this.#rival); this.#arm(n, [0.9, -0.42, 0.55 * back], [0.55, -0.1, 0.35 + 0.3 * back], this.#guard * 0.8); }
    this.#act(s);
    // Quatérnios somados precisam voltar ao tamanho 1.
    for (let i = 0; i < this.quat.length; i += 4) { const q = this.quat, l = Math.hypot(q[i]!, q[i + 1]!, q[i + 2]!, q[i + 3]!) || 1; q[i]! /= l; q[i + 1]! /= l; q[i + 2]! /= l; q[i + 3]! /= l; }
    // No chão de verdade: o movimento gravado de se levantar deixava o corpo no ar.
    const rises = s.action?.kind === 'slide' ? smooth(0, 0.12, Math.max(this.#sliding(s.action), smooth(s.action.long - 0.05, s.action.long + 0.1, s.action.at) * (1 - smooth(s.action.long + 0.5, s.action.long + 0.9, s.action.at)))) : s.action?.kind === 'fall' ? this.#falling(s.action)[1] : s.action?.kind === 'dive' ? smooth(1.3, 1.75, s.action.at) * (1 - smooth(2.2, 2.8, s.action.at)) : 0;
    if (rises > 0) this.hips[1]! -= this.lowest() * rises;
    // Mancando: o corpo cai para o lado da perna ruim a cada passada.
    if (s.limp) { const sink = Math.max(0, Math.sin(2 * Math.PI * this.#phase)) * smooth(0.3, 1.2, this.#speed); this.roll += 0.13 * sink; this.hips[1]! -= 0.05 * sink; }
    if (s.foot && s.foot.w > 0 && (!s.action || s.action.kind === 'kick' || s.action.kind === 'chest')) this.#touch(s.foot, s.action?.kind === 'kick' && Math.abs(s.action.at) < 0.1 ? (s.action as { left: boolean }).left : null);
    this.#twist(this.#neck, this.#gaze * 0.4); this.#twist(this.#head, this.#gaze * 0.45);
    if (s.action?.kind === 'sit') this.#sit();
    const party = s.action?.kind === 'wings' || s.action?.kind === 'cheer' ? smooth(0.4, 0.9, s.action.at) : 0;
    if (party > 0) { this.#lift(this.#neck, 0.06 * party); this.#lift(this.#head, 0.08 * party); }
  }

  /** Inclinação pela curva, sem a finta. */
  #lean = 0;
  /** Peso do corpo, tirado da aceleração, e o olhar na bola. */
  #weigh(s: Step, ease: number): void {
    const [ox, oy] = this.#was, soft = this.#fresh ? 1 : 1 - Math.exp(-s.dt * 7), h = this.heading, live = !this.#fresh && s.game > 1e-4;
    // Direita, esquerda, frente: a aceleração vista do corpo. Reposição de bola não conta como arrancada.
    let ax = live ? (s.vx - ox) / s.game : 0, ay = live ? (s.vy - oy) / s.game : 0;
    if (Math.hypot(ax, ay) > 25) ax = ay = 0;
    const front = ax * Math.sin(h) - ay * Math.cos(h), left = ax * Math.cos(h) + ay * Math.sin(h), down = s.action?.kind === 'fall' || s.action?.kind === 'slide' || s.action?.kind === 'dive';
    this.#drive += ((down || s.keeper ? 0 : smooth(2.5, 6, front) * (1 - smooth(4, 6.5, Math.hypot(s.vx, s.vy)))) - this.#drive) * soft;
    this.pitch += ((down ? 0 : clamp(front * 0.03, -0.12, 0.17) + 0.13 * this.#drive) - this.pitch) * soft;
    this.#lean += ((down ? 0 : clamp(-left * 0.032, -0.2, 0.2)) - this.#lean) * soft; this.tilt = this.#lean;
    // Freada e corte: a força fora da linha da corrida ou contra ela abaixa o corpo e abre os braços.
    const pace = Math.hypot(s.vx, s.vy), push = pace > 0.3 ? (ax * s.vx + ay * s.vy) / pace : 0, turn = pace > 0.3 ? Math.abs(ax * s.vy - ay * s.vx) / pace : 0, hard = down ? 0 : Math.max(s.low ?? 0, 0.55 * (s.guard?.w ?? 0), smooth(3, 10, Math.hypot(Math.max(0, -push), turn)) * smooth(0.6, 2.4, pace));
    const g = down ? null : s.guard; if (g) this.#rival = turnBetween(h, headingOf(g.x, g.y)); this.#guard += ((g?.w ?? 0) - this.#guard) * soft;
    this.#brace += (hard - this.#brace) * (hard > this.#brace ? soft : this.#fresh ? 1 : 1 - Math.exp(-s.dt * 4));
    this.#brake += ((down ? 0 : smooth(3, 9, -push) * smooth(0.8, 2.5, pace)) - this.#brake) * soft;
    if (live || this.#fresh) this.#was = [s.vx, s.vy];
    const near = smooth(0.4, 1.2, Math.hypot(s.bx, s.by)), want = down || s.action?.kind === 'wings' ? 0 : clamp(turnBetween(h, headingOf(s.bx, s.by)) + this.#glance(s), -1.15, 1.15) * near;
    this.#gaze += (want - this.#gaze) * Math.min(ease, this.#fresh ? 1 : 1 - Math.exp(-s.dt * 6));
  }
  /** Onde está cada osso e para onde aponta, vistos do corpo. */
  #stand(): { turns: Q[]; ats: V3[] } {
    const q = this.quat, bones = this.#a.bones, turns: Q[] = [], ats: V3[] = [];
    bones.forEach((b, i) => {
      const own: Q = [q[i * 4]!, q[i * 4 + 1]!, q[i * 4 + 2]!, q[i * 4 + 3]!], up = turns[b.parent], from = bones[b.parent]?.at;
      if (!up || !from) { ats[i] = [this.hips[0]!, b.at[1] + this.hips[1]!, this.hips[2]!]; turns[i] = own; return; }
      const o = rotate(up, [b.at[0] - from[0], b.at[1] - from[1], b.at[2] - from[2]]), p = ats[b.parent]!;
      ats[i] = [p[0] + o[0], p[1] + o[1], p[2] + o[2]]; turns[i] = times(up, own);
    });
    return { turns, ats };
  }
  /** Altura do ponto mais baixo do corpo, com pés, joelhos, mãos e quadril: negativa se entrou no chão. */
  lowest(): number {
    const { ats } = this.#stand();
    return Math.min(...this.#a.bones.map((b, i) => { const skin = SKIN[b.name.replace(/[LR]$/, '')]; return skin === undefined ? Infinity : ats[i]![1] - skin; }));
  }
  /** Tornozelos vistos do corpo: x para a esquerda, y para cima, z para a frente. */
  ankles(): { L: V3; R: V3 } { const { ats } = this.#stand(); return { L: ats[this.#at('footL')]!, R: ats[this.#at('footR')]! }; }

  /** Onde está um osso, visto do corpo em pé. */
  joint(name: string): V3 { return this.#stand().ats[this.#at(name)]!; }
  /** Leva o pé até a bola na hora do toque, dobrando quadril e joelho. */
  #touch(f: NonNullable<Step['foot']>, kick: boolean | null): void {
    const h = this.heading, ahead = f.x * Math.sin(h) - f.y * Math.cos(h), side = f.x * Math.cos(h) + f.y * Math.sin(h), { ats } = this.#stand();
    if (this.#foot.key !== f.key) this.#foot = { key: f.key, left: kick ?? (Math.abs(side) > 0.09 ? side > 0 : ats[this.#at('footL')]![2] > ats[this.#at('footR')]![2]) };
    if (f.thigh) {
      // Domínio na coxa: o joelho sobe para debaixo da bola e a canela fica pendurada.
      const n = this.#foot.left ? 'L' : 'R', at = ats[this.#at(`thigh${n}`)]!, knee = ats[this.#at(`shin${n}`)]!, long = Math.hypot(knee[0] - at[0], knee[1] - at[1], knee[2] - at[2]), dx = side - at[0], away = Math.hypot(dx, ahead) || 1, high = clamp(f.z - 0.16, at[1] - 0.34, at[1] + 0.02), out = Math.sqrt(Math.max(0.01, long * long - (high - at[1]) ** 2));
      this.#leg(n, [at[0] + (dx / away) * (out - 0.07), high - 0.4, at[2] + (ahead / away) * (out - 0.07)], f.w, undefined, [dx / away, 0.3, ahead / away]); 
      // A outra perna aguenta o corpo.
      const o = n === 'L' ? 'R' : 'L', base = ats[this.#at(`thigh${o}`)]!; this.#leg(o, [base[0], 0.1, base[2] - 0.04], f.w); return;
    }
    // O bico do pé encosta na bola; o tornozelo fica atrás dele.
    const hip = ats[this.#at(`thigh${this.#foot.left ? 'L' : 'R'}`)]!, flat = Math.hypot(side - hip[0], ahead) || 1, back = TOE + 0.11;
    this.#leg(this.#foot.left ? 'L' : 'R', [side - ((side - hip[0]) / flat) * back, Math.max(0.1, f.z), ahead - (ahead / flat) * back], f.w);
  }
  /** Quadril, joelho e tornozelo de uma perna, vistos do corpo. */
  #chain(s: 'L' | 'R'): { turns: Q[]; ats: V3[]; ids: number[] } {
    const q = this.quat, bones = this.#a.bones, ids = [0, this.#at(`thigh${s}`), this.#at(`shin${s}`), this.#at(`foot${s}`)], turns: Q[] = [], ats: V3[] = [];
    ids.forEach((id, n) => {
      const b = bones[id]!, own: Q = [q[id * 4]!, q[id * 4 + 1]!, q[id * 4 + 2]!, q[id * 4 + 3]!];
      if (!n) { ats.push([this.hips[0]!, b.at[1] + this.hips[1]!, this.hips[2]!]); turns.push(own); return; }
      const from = bones[ids[n - 1]!]!.at, up = turns[n - 1]!, o = rotate(up, [b.at[0] - from[0], b.at[1] - from[1], b.at[2] - from[2]]), p = ats[n - 1]!;
      ats.push([p[0] + o[0], p[1] + o[1], p[2] + o[2]]); turns.push(times(up, own));
    });
    return { turns, ats, ids };
  }
  /** Põe o tornozelo em `goal`, visto do corpo, dobrando quadril e joelho. O pé mantém a inclinação que tinha. */
  #leg(s: 'L' | 'R', goal: V3, w: number, { turns, ats } = this.#chain(s), /** Para onde o joelho aponta, se não for para onde já estava. */ toward: V3 | null = null): void {
    const [, a, b, c] = ats as [V3, V3, V3, V3], sub = (p: V3, q: V3): V3 => [p[0] - q[0], p[1] - q[1], p[2] - q[2]], add = (p: V3, q: V3, m = 1): V3 => [p[0] + q[0] * m, p[1] + q[1] * m, p[2] + q[2] * m], dot = (p: V3, q: V3) => p[0] * q[0] + p[1] * q[1] + p[2] * q[2];
    const one = Math.hypot(...sub(b, a)), two = Math.hypot(...sub(c, b)), line = sub(goal, a), far = Math.min((one + two) * 0.995, Math.max(Math.abs(one - two) + 0.05, Math.hypot(...line))), to = unit(line);
    // Joelho para o lado em que já estava, ou para a frente.
    const knee = sub(b, a), off = add(knee, to, -dot(knee, to)), bent = toward ?? (Math.hypot(...off) > 0.03 ? off : [0, 0, 1] as V3), pole = unit(add(bent, to, -dot(bent, to))), along = (one * one + far * far - two * two) / (2 * far), out = Math.sqrt(Math.max(0, one * one - along * along));
    const nb = add(add(a, to, along), pole, out), nc = add(a, to, far), inv = (q: Q): Q => [-q[0], -q[1], -q[2], q[3]];
    const r1 = between(unit(knee), unit(sub(nb, a))), thigh = times(r1, turns[1]!), r2 = between(unit(rotate(r1, sub(c, b))), unit(sub(nc, nb))), shin = times(times(r2, r1), turns[2]!);
    this.#set(`thigh${s}`, times(inv(turns[0]!), thigh), w); this.#set(`shin${s}`, times(inv(thigh), shin), w); this.#set(`foot${s}`, times(inv(shin), turns[3]!), w);
  }
  /** Cada pé: onde o movimento gravado o punha no quadro anterior, no campo, e quanto ele está fora disso para não escorregar. */
  readonly #soles = { L: { x: 0, y: 0, ox: 0, oy: 0, set: false, /** Bico do pé que ficou para trás no giro. */ yaw: 0, /** Passo no lugar, de 0 a 1; 0 é pé no chão. */ go: 0 }, R: { x: 0, y: 0, ox: 0, oy: 0, set: false, yaw: 0, go: 0 } };
  #faced = 0;
  /** Passada do tamanho da velocidade, e pé de apoio firme no gramado enquanto o corpo passa por cima. */
  #plant(s: Step): void {
    const a = s.action, free = (s.wall ?? -1) > -0.15 || (s.dodge !== undefined && !s.dodge.trip && s.dodge.at < 0.4) || s.px === undefined || s.py === undefined || s.game <= 1e-4 || s.game > s.dt * 3 || (a !== null && a.kind !== 'kick' && a.kind !== 'hold' && a.kind !== 'raise' && a.kind !== 'throw' && a.kind !== 'chest' && !(a.kind === 'head' && (a.high ?? 9) < 1.8));
    if (free) { if (s.game > 1e-4) for (const f of Object.values(this.#soles)) f.set = false; else for (const n of ['L', 'R'] as const) if (this.#soles[n].set && s.px !== undefined) this.#shift(n, this.#soles[n].ox, this.#soles[n].oy, 1); return; }
    const h = this.heading, sin = Math.sin(h), cos = Math.cos(h), wx = s.vx + (s.sx ?? 0), wy = s.vy + (s.sy ?? 0), v = Math.hypot(wx, wy), long = clamp(this.#reach, 0.6, 1.7) - 1;
    // Direção da corrida, vista do corpo: esquerda e frente.
    const tl = v > 0.1 ? (wx * cos + wy * sin) / v : 0, tf = v > 0.1 ? (wx * sin - wy * cos) / v : 0, sink = 0.085 * this.#brace + 0.04 * this.#drive, ahead = 0.13 * this.#brake;
    // O quadril desce e os pés ficam onde estavam: quem dobra são os joelhos.
    const stands = v < 0.6 && !a, spun = turnBetween(this.#faced, h); this.#faced = h;
    const feet = { L: this.#chain('L').ats[3]![1], R: this.#chain('R').ats[3]![1] };
    this.hips[1]! -= sink;
    // O pé mais baixo é o de apoio, e segura mais firme: ao arrancar ou andar de lado, o gesto o arrastava pela grama.
    const low = feet.L < feet.R ? 'L' : 'R';
    for (const n of ['L', 'R'] as const) {
      const leg = this.#chain(n), at = leg.ats[3]!, hip = leg.ats[0]!, f = this.#soles[n], far = ((at[0] - hip[0]) * tl + (at[2] - hip[2]) * tf) * long + ahead, l = at[0] + tl * far, z = at[2] + tf * far;
      const x = s.px! + z * sin + l * cos, y = s.py! - z * cos + l * sin, pace = f.set ? Math.hypot(x - f.x, y - f.y) / s.game : 0;
      let up = 0;
      if (!f.set || pace > 14) { f.ox = f.oy = f.yaw = f.go = 0; }
      else if (f.go > 0) {
        // Passo no lugar: o pé sai do chão e vai para debaixo do corpo.
        const was = 1 - smooth(0, 1, f.go); f.go = Math.min(1, f.go + s.game / 0.26); const k = was > 1e-3 ? (1 - smooth(0, 1, f.go)) / was : 0; f.ox *= k; f.oy *= k; f.yaw *= k; up = 0.075 * Math.sin(Math.PI * f.go); if (f.go >= 1) f.go = 0;
      } else if (stands && feet[n] < 0.17 && pace < 3.5) {
        // Parado, os pés ficam onde estão enquanto o corpo gira; quando a perna torce demais, um de cada vez se ajeita.
        f.ox += f.x - x; f.oy += f.y - y; f.yaw -= spun; const o = Math.hypot(f.ox, f.oy), other = this.#soles[n === 'L' ? 'R' : 'L'];
        if ((o > 0.13 || Math.abs(f.yaw) > 0.45) && other.go === 0) f.go = 1e-3;
        if (o > 0.3) { f.ox *= 0.3 / o; f.oy *= 0.3 / o; } f.yaw = clamp(f.yaw, -0.9, 0.9);
      } else if (n === low ? feet[n] < 0.17 && pace < 0.9 * v + 1.6 : feet[n] < 0.11 && pace < 0.45 * v + 0.45) {
        // No chão: fica onde pisou, até a perna não alcançar mais.
        f.ox += f.x - x; f.oy += f.y - y; const o = Math.hypot(f.ox, f.oy), most = 0.3; if (o > most) { f.ox *= most / o; f.oy *= most / o; }
      } else { const k = Math.exp(-s.game * 11); f.ox *= k; f.oy *= k; }
      // O pé que vai no ar desvia do de apoio, que ficou para trás onde pisou.
      const mate = this.#soles[n === 'L' ? 'R' : 'L'];
      if (n !== low && mate.set) { const gx = x + f.ox - mate.x - mate.ox, gy = y + f.oy - mate.y - mate.oy, g = Math.hypot(gx, gy), room = 0.17; if (g < room && g > 0.01) { f.ox += (gx / g) * (room - g); f.oy += (gy / g) * (room - g); } }
      if (!stands && f.go === 0) f.yaw *= Math.exp(-s.game * 11);
      if (Math.abs(f.yaw) > 0.01) leg.turns[3] = times([0, Math.sin(f.yaw / 2), 0, Math.cos(f.yaw / 2)], leg.turns[3]!);
      f.x = x; f.y = y; f.set = true;
      if (Math.hypot(f.ox, f.oy) > 0.004 || Math.abs(far) > 0.004 || sink > 0.004 || up > 0.002 || Math.abs(f.yaw) > 0.01) this.#leg(n, [l + f.ox * cos + f.oy * sin, feet[n] + up, z + f.ox * sin - f.oy * cos], 1, leg);
    }
  }
  #shift(n: 'L' | 'R', ox: number, oy: number, w: number): void { const h = this.heading, leg = this.#chain(n), at = leg.ats[3]!; this.#leg(n, [at[0] + ox * Math.cos(h) + oy * Math.sin(h), at[1], at[2] + ox * Math.sin(h) - oy * Math.cos(h)], w, leg); }
  /** Passada que a velocidade pede, em relação à do movimento gravado. */ #reach = 1;
  #foot: { key: number; left: boolean } = { key: -1, left: false };
  readonly #at: (n: string) => number;
  /** Leva um osso, com força `w`, a uma rotação. */
  #set(name: string, t: Q, w: number): void { const q = this.quat, o = this.#at(name) * 4, s = q[o]! * t[0] + q[o + 1]! * t[1] + q[o + 2]! * t[2] + q[o + 3]! * t[3] < 0 ? -1 : 1; for (let k = 0; k < 4; k++) q[o + k] = q[o + k]! * (1 - w) + t[k]! * s * w; }
  /** Aponta braço e antebraço, vistos do peito: x para fora, y para cima, z para a frente. */
  #arm(side: 'L' | 'R', upper: V3, fore: V3, w: number, /** Giro do antebraço, para a palma olhar para dentro com o braço erguido. */ turn = 0): void {
    const out = side === 'L' ? 1 : -1, bones = this.#a.bones, along = (a: string, b: string): V3 => { const [p, r] = [bones[this.#at(a + side)]!.at, bones[this.#at(b + side)]!.at]; return unit([r[0] - p[0], r[1] - p[1], r[2] - p[2]]); };
    const face = (v: V3): V3 => unit([v[0] * out, v[1], v[2]]), goal = face(upper);
    // O ombro sobe junto com o braço, como no corpo de verdade: sem isso a axila afundava.
    const up = clamp(Math.asin(goal[1]) + 0.5, 0, 1.6) * 0.36 * out, clav: Q = [0, 0, Math.sin(up / 2), Math.cos(up / 2)], arm = between(along('arm', 'forearm'), rotate([0, 0, -clav[2], clav[3]], goal)), whole = times(clav, arm), low = between(along('forearm', 'hand'), rotate([-whole[0], -whole[1], -whole[2], whole[3]], face(fore)));
    this.#set(`clavicle${side}`, clav, w); this.#set(`arm${side}`, arm, w); const axis = along('forearm', 'hand'), twist = (a: number): Q => { const h = (-a * out) / 2; return [axis[0] * Math.sin(h), axis[1] * Math.sin(h), axis[2] * Math.sin(h), Math.cos(h)]; };
    this.#set(`forearm${side}`, times(low, twist(turn * 0.55)), w); this.#set(`hand${side}`, twist(turn * 0.45), w);
  }
  /** Bola recolhida: cotovelos junto do corpo, antebraços fechados em volta dela na altura do peito. */
  // Bola no peito: cotovelos junto do corpo, um antebraço por cima dela e o outro por baixo.
  #hug(w: number): void { if (w <= 0) return; this.#relax(w); this.#arm('L', [0.2, -0.96, 0.06], [-0.5, 0.42, 0.5], w); this.#arm('R', [0.24, -0.9, 0.2], [-0.62, 0.66, 0.34], w); for (const n of ['waist', 'spine', 'chest']) this.#lift(this.#at(n), -0.07 * w); this.#lift(this.#neck, 0.1 * w); }
  /** Em pé, à vontade: pernas firmes, peso em uma delas, braços soltos, respirando. No trecho gravado os joelhos ficavam dobrados e as mãos abertas para os lados. */
  #relax(w: number, legs = w): void {
    const breath = Math.sin(this.#idle * 1.5 + this.#own * 9) * 0.015, bend = (x: number, y = 0): Q => { const l = Math.hypot(x, y) || 1, s = Math.sin(l / 2); return [(x / l) * s, (y / l) * s, 0, Math.cos(l / 2)]; }, close = (x: number, z: number, y: number): Q => times([0, 0, Math.sin(z / 2), Math.cos(z / 2)], bend(x, y)), lazy = this.#own > 0.5 ? 'L' : 'R', loose = 0.1 + 0.12 * ((this.#own * 7) % 1);
    for (const s of ['L', 'R'] as const) {
      const slack = s === lazy ? loose : 0, out = s === 'L' ? 1 : -1;
      this.#set(`thigh${s}`, close(-slack, -out * (0.05 + 0.05 * ((this.#own * 5) % 1)), out * 0.12), legs); this.#set(`shin${s}`, bend(slack * 1.9), legs); this.#set(`foot${s}`, bend(-slack * 0.9), legs); this.#set(`toe${s}`, [0, 0, 0, 1], legs);
      this.#arm(s, [0.16 + breath, -1, -0.05], [0.02, -1, 0.2 + 0.25 * ((this.#own * 13) % 1) + breath], w);
    }
    this.#set('hips', [0, 0, 0, 1], legs); for (const n of ['waist', 'spine', 'chest']) this.#set(n, bend(0.015 + breath * 0.5), w); this.#set('neck', bend(0.03), w); this.#set('head', [0, 0, 0, 1], w);
    for (let i = 0; i < 3; i++) this.hips[i]! *= 1 - legs;
  }
  /** Comemoração em pé: cada um a seu modo, pulando ou socando o ar. */
  #joy(at: number, w: number, star: boolean): void {
    const t = at * (7.5 + this.#own * 2.5) + this.#own * 6, hop = Math.abs(Math.sin(t / 2)), pump = 0.5 + 0.5 * Math.sin(t), kind = star ? (this.#own < 0.4 ? 0 : this.#own < 0.7 ? 4 : 2) : 1 + Math.floor(this.#own * 2.99);
    if (kind === 0) for (const s of ['L', 'R'] as const) this.#arm(s, [0.62, -0.5 + 0.2 * pump, 0.3], [0.1, 0.75 + 0.3 * pump, 0.55], w, 1.5);
    else if (kind === 4) { for (const s of ['L', 'R'] as const) this.#arm(s, [0.28, 0.9, 0.2], [-0.08, 1, 0.1 + 0.08 * pump], w, 1.5); this.#lift(this.#neck, 0.25 * w); }
    else if (kind === 1) for (const s of ['L', 'R'] as const) this.#arm(s, [0.75, 0.45 + 0.3 * pump, 0.3], [0.05, 1, 0.15 + 0.2 * pump], w, 1.5);
    else if (kind === 2) { this.#arm(this.#own > 0.5 ? 'L' : 'R', [0.35, 0.5 + 0.5 * pump, 0.45], [0, 1, 0.3], w, 1.5); this.#arm(this.#own > 0.5 ? 'R' : 'L', [0.35, -0.9, -0.1], [-0.1, 0.1, 1], w); }
    else for (const s of ['L', 'R'] as const) this.#arm(s, [0.45, -0.35, 0.75], [-0.35 - 0.35 * pump, 0.65, 0.75], w, 1.2);
    if (!star && (kind === 1 || kind === 2)) this.lift = Math.max(this.lift, hop * 0.22 * w);
  }
  /** Sentado no banco: coxas para a frente, canelas para baixo e mãos nas pernas. */
  #sit(): void {
    const q = this.quat, bone = (n: string) => this.#a.bones.findIndex((b) => b.name === n), bend = (n: string, x: number) => { const o = bone(n) * 4; q[o] = Math.sin(x / 2); q[o + 1] = q[o + 2] = 0; q[o + 3] = Math.cos(x / 2); };
    bend('hips', 0); this.hips.set([0, -0.4, 0]);
    for (const s of ['L', 'R']) { bend(`thigh${s}`, -1.5); bend(`shin${s}`, 1.5); bend(`foot${s}`, 0); 
      // Braço caído um pouco à frente e mão pousada na coxa.
      const out = s === 'L' ? 1 : -1, at = (n: string) => this.#a.bones[bone(n + s)]!.at, along = (a: string, b: string): V3 => { const [p, r] = [at(a), at(b)]; return unit([r[0] - p[0], r[1] - p[1], r[2] - p[2]]); };
      const arm = between(along('arm', 'forearm'), unit([0.22 * out, -1, 0.3])), fore = between(along('forearm', 'hand'), rotate([-arm[0], -arm[1], -arm[2], arm[3]], unit([-0.2 * out, -0.5, 0.85])));
      q.set(arm, bone(`arm${s}`) * 4); q.set(fore, bone(`forearm${s}`) * 4);
    }
  }
  /** Levanta o rosto: na comemoração gravada a pessoa olhava para o chão. */
  #lift(bone: number, angle: number): void {
    const q = this.quat, o = bone * 4, [c, x] = [Math.cos(-angle / 2), Math.sin(-angle / 2)], [a, b, d, w] = [q[o]!, q[o + 1]!, q[o + 2]!, q[o + 3]!];
    q[o] = c * a + x * w; q[o + 1] = c * b - x * d; q[o + 2] = c * d + x * b; q[o + 3] = c * w - x * a;
  }
  /** Gira um osso em torno da vertical, por fora do movimento gravado. */
  #twist(bone: number, angle: number): void {
    const q = this.quat, o = bone * 4, [c, y] = [Math.cos(angle / 2), Math.sin(angle / 2)], [a, b, d, w] = [q[o]!, q[o + 1]!, q[o + 2]!, q[o + 3]!];
    q[o] = c * a + y * d; q[o + 1] = c * b + y * w; q[o + 2] = c * d - y * a; q[o + 3] = c * w - y * b;
  }

  #move(s: Step): void {
    const c = this.#a.clips, v = this.#speed, set: [Clip, number][] = [];
    const moving = smooth(0.15, 0.9, v), still = c[s.keeper ? 'ready' : 'idle']!;
    const back = Math.max(0, -this.#front), side = Math.abs(this.#side) * (1 - smooth(2, 4, v)), ahead = Math.max(0, this.#front) + (side < Math.abs(this.#side) ? Math.abs(this.#side) - side : 0), all = back + side + ahead || 1;
    if (moving > 0) {
      const at = LADDER.findIndex((n) => c[n]!.speed >= v), up = at < 0 ? LADDER.length - 1 : at, low = Math.max(0, at < 0 ? up : up - 1), a = c[LADDER[low]!]!, b = c[LADDER[up]!]!, k = a === b ? 0 : (v - a.speed) / (b.speed - a.speed);
      set.push([a, (moving * ahead * (1 - k)) / all], [b, (moving * ahead * k) / all], [c['back']!, (moving * back) / all], [c[this.#side > 0 ? 'left' : 'right']!, (moving * side) / all]);
    }
    // Passada: quantos metros cabem em um ciclo da mistura.
    let stride = 0, cycle = 0, sum = 0;
    for (const [clip, w] of set) { stride += clip.speed * clip.seconds * w; cycle += clip.seconds * w; sum += w; }
    if (sum > 0) { stride /= sum; cycle /= sum; const real = s.dt > 0 ? s.game / s.dt : 1; const slow = Math.max(0, 1 - ahead / all), own = 1 + 0.07 * this.manner.quick, pace = Math.min((1.45 + 0.75 * slow + 0.9 * back / all + 0.4 * this.#drive) / cycle, (v / Math.max(0.3, stride)) * (1 + 0.4 * this.#drive)) * own, steps = Math.min(FASTEST, pace * real); this.#reach = moving > 0.3 ? v / Math.max(0.2, stride * pace) : 1; this.#phase = (this.#phase + steps * s.dt) % 1; }
    this.#idle += s.dt;
    set.push([still, 1 - moving]);
    this.quat.fill(0); this.hips.fill(0);
    for (const [clip, w] of set) if (w > 0.001) this.#blend(clip, clip === still ? this.#pingPong(clip, this.#idle) : this.#phase, w);
    // O goleiro também parte da postura solta: a atenção com a bola perto vem toda de `#alert`, sem somar ao agachamento gravado.
    if (moving < 1) this.#relax(1 - moving);
  }
  /** O jeito de correr de cada um, por cima do movimento gravado. */
  #gait(s: Step): void {
    const m = this.manner, w = smooth(1.2, 3.5, this.#speed) * (s.keeper ? 0.5 : 1) * (s.action ? 0.4 : 1);
    if (w <= 0) return;
    const swing = Math.sin(2 * Math.PI * this.#phase);
    for (const n of ['waist', 'spine', 'chest']) { this.#lift(this.#at(n), -0.026 * m.trunk * w); this.#twist(this.#at(n), swing * 0.035 * (m.twist - 0.5) * 2 * w); }
    this.#lift(this.#neck, 0.05 * m.trunk * w);
    for (const n of ['L', 'R'] as const) { const out = n === 'L' ? 1 : -1; this.#roll(this.#at(`arm${n}`), out * 0.17 * m.wide * w); this.#bend(this.#at(`forearm${n}`), -0.26 * m.elbow * w); }
    this.hips[1]! += Math.abs(swing) * 0.02 * (m.bounce - 0.5) * 2 * w;
  }
  /** Fôlego: piques gastam, andar recupera. Parado e longe da bola, quem correu muito respira fundo com as mãos na cintura ou nos joelhos. */
  #tire(s: Step): void {
    if (s.game > 0 && s.game < 1) this.spent = breathe(this.spent, Math.hypot(s.vx, s.vy), s.game);
    const w = s.action || s.keeper || s.guard ? 0 : smooth(0.28, 0.5, this.spent) * (1 - smooth(0.3, 1.1, this.#speed)) * smooth(9, 16, Math.hypot(s.bx, s.by));
    this.#rest += (w - this.#rest) * (this.#fresh ? 1 : 1 - Math.exp(-s.dt * 2.5));
    if (this.#rest < 0.02) return;
    const r = this.#rest, breath = Math.sin(this.#idle * 3.4 + this.#own * 9), low = this.#own > 0.62;
    if (low) { for (const n of ['waist', 'spine', 'chest']) this.#lift(this.#at(n), (-0.36 + breath * 0.012) * r); this.#lift(this.#neck, 0.5 * r); this.hips[1]! -= 0.045 * r; for (const n of ['L', 'R'] as const) { this.#bend(this.#at(`thigh${n}`), -0.36 * r); this.#bend(this.#at(`shin${n}`), 0.62 * r); this.#bend(this.#at(`foot${n}`), -0.26 * r); this.#arm(n, [0.12, -0.3, 0.95], [-0.02, -0.42, 0.91], r); } }
    else { for (const n of ['spine', 'chest']) this.#lift(this.#at(n), (-0.02 + breath * 0.022) * r); for (const n of ['L', 'R'] as const) this.#arm(n, [0.74, -0.66, -0.16], [-0.8, -0.5, 0.32], r); }
  }
  #rest = 0;
  #ritual(s: Step): void {
    const down = s.stoop ?? 0, calm = s.breathe ?? 0;
    if (down > 0.01) {
      for (const n of ['waist', 'spine', 'chest']) this.#lift(this.#at(n), -0.27 * down);
      this.#lift(this.#neck, 0.2 * down);
      for (const n of ['L', 'R'] as const) { this.#bend(this.#at(`thigh${n}`), -1.15 * down); this.#bend(this.#at(`shin${n}`), 1.75 * down); this.#bend(this.#at(`foot${n}`), -0.55 * down); this.#arm(n, [0.12, -0.8, 0.58], [-0.12, -0.78, 0.6], down); }
      this.hips[1]! -= this.lowest() * down;
    }
    if (calm > 0.01) {
      const air = Math.sin(this.#idle * 4.2) * 0.04;
      for (const n of ['spine', 'chest']) this.#lift(this.#at(n), air * calm);
      for (const n of ['L', 'R'] as const) this.#arm(n, [0.74, -0.66, -0.16], [-0.8, -0.5, 0.32], calm);
      // Olha o gol, depois a bola.
      this.#lift(this.#head, (0.3 * (s.gaze ?? 0) - 0.22 * (1 - (s.gaze ?? 0))) * calm);
    }
  }
  /** Goleiro com a bola perto: joelhos dobrados, tronco à frente e luvas abertas, também enquanto se ajeita com passos curtos. */
  #watch = 0;
  #alert(s: Step): void {
    // Em posição de espera sempre que a bola está no terço dele, também nos instantes antes de mergulhar ou encaixar.
    const act = s.action, ready = !act ? 1 : act.kind === 'dive' || act.kind === 'catch' ? 1 - smooth(-0.75, -0.5, act.at) : 0;
    const w = !s.keeper ? 0 : ready * (1 - smooth(28, 36, Math.hypot(s.bx, s.by))) * (1 - smooth(3, 4.5, this.#speed));
    // Saindo do gol em cima da bola: braços abertos e baixos para fechar o ângulo, em vez de correr como jogador de linha.
    const rush = !s.keeper || s.action ? 0 : smooth(3, 4.5, this.#speed) * (1 - smooth(7, 11, Math.hypot(s.bx, s.by)));
    if (rush > 0.01) for (const n of ['L', 'R'] as const) this.#arm(n, [0.75, -0.62, 0.22], [0.62, -0.5, 0.6], rush * 0.8);
    this.#watch += (w - this.#watch) * (this.#fresh ? 1 : 1 - Math.exp(-s.dt * (ready < 1 ? 14 : 4))); // a defesa tem pressa
    const k = this.#watch, bob = Math.sin(this.#idle * 5 + this.#own * 6) * 0.015; if (k < 0.02) return;
    for (const n of ['waist', 'spine', 'chest']) this.#lift(this.#at(n), -0.055 * k);
    this.#lift(this.#neck, 0.13 * k); this.#lift(this.#head, 0.2 * k); // olhos na bola, não no chão this.hips[1]! -= (0.075 + bob) * k;
    for (const n of ['L', 'R'] as const) { this.#bend(this.#at(`thigh${n}`), -0.55 * k); this.#bend(this.#at(`shin${n}`), 0.95 * k); this.#bend(this.#at(`foot${n}`), -0.4 * k); const free = n === 'L' ? this.#own : 1 - this.#own; this.#arm(n, [0.7 + 0.15 * free, -0.66, 0.28 + bob], [0.34 + 0.15 * free, 0.22 + 0.2 * free + bob * 3, 0.9], k); }
    this.hips[1]! -= this.lowest() * k;
    // Parado, abre a base e dá toques curtos com um pé e depois o outro, pronto para sair para qualquer lado.
    const still = k * (1 - smooth(0.3, 1, this.#speed)); if (still < 0.02) return;
    const feet = this.ankles(), beat = Math.sin(this.#idle * 8 + this.#own * 6), busy = smooth(0.2, 0.7, Math.sin(this.#idle * 1.7 + this.#own * 9));
    for (const n of ['L', 'R'] as const) { const out = n === 'L' ? 1 : -1; this.#leg(n, [out * 0.25, feet[n][1] + Math.max(0, beat * out) * 0.05 * busy, feet[n][2]], still, undefined, [out * 0.15, 0, 1]); }
    // Abrir a base pode esticar a perna além do que ela alcança e erguer os dois pés: o quadril desce até o de apoio tocar o gramado.
    this.hips[1]! -= this.lowest() * still;
  }
  /** Barreira: mãos juntas à frente do corpo enquanto espera, e salto com a cobrança. */
  #cover = 0;
  #shield(s: Step): void {
    // Cada um no seu tempo e na sua altura: quem salta tarde salta menos.
    const own = this.#own, late = own * 0.2, high = 0.62 + ((own * 7.3) % 1) * 0.38, at = s.wall === undefined || s.action || this.#speed > 2.5 ? null : s.wall - late;
    this.#cover += ((at === null || at > 0.7 ? 0 : 1) - this.#cover) * (this.#fresh ? 1 : 1 - Math.exp(-s.dt * 6));
    if (this.#cover < 0.02) return;
    const k = this.#cover, leap = at === null ? 0 : smooth(-0.12, 0.08, at) * (1 - smooth(0.6, 0.85, at));
    if (leap > 0) {
      const from = this.hips[1]!; this.#over('jump', (0.72 + (at! - 0.3) * 1.4) / this.#a.clips['jump']!.seconds, leap);
      const up = this.hips[1]! - from; if (up > 0) this.hips[1]! -= up * (1 - high);
      // No ar os joelhos dobram, um mais que o outro, e as pernas se abrem um pouco.
      const air = smooth(0.12, 0.3, at!) * (1 - smooth(0.42, 0.58, at!));
      for (const n of ['L', 'R'] as const) { const b = air * (0.55 + 0.45 * (n === 'L' ? own : 1 - own)); this.#bend(this.#at(`thigh${n}`), -0.3 * b); this.#bend(this.#at(`shin${n}`), 0.85 * b); this.#bend(this.#at(`foot${n}`), 0.25 * b); this.#roll(this.#at(`thigh${n}`), (n === 'L' ? 1 : -1) * 0.07 * air); }
    }
    // À espera, o peso passa de uma perna para a outra, e o corpo se encolhe quando a cobrança se aproxima.
    const wait = k * (1 - leap), t = this.#idle * (0.7 + own * 0.5) + own * 9, sway = Math.sin(t) * wait, dip = (0.35 + 0.65 * (at === null ? 0 : smooth(-1.2, -0.2, at))) * wait;
    this.tilt = clamp(this.tilt + sway * 0.025, -0.3, 0.3);
    for (const n of ['L', 'R'] as const) { const b = dip * (0.6 + 0.4 * (n === 'L' ? sway : -sway)); this.#bend(this.#at(`thigh${n}`), -0.2 * b); this.#bend(this.#at(`shin${n}`), 0.4 * b); this.#bend(this.#at(`foot${n}`), -0.2 * b); }
    this.hips[1]! -= this.lowest() * wait;
    for (const n of ['waist', 'spine', 'chest']) this.#lift(this.#at(n), -0.04 * dip);
    for (const n of ['L', 'R'] as const) this.#arm(n, [0.1 + 0.03 * own, -0.97, 0.22], [-0.42, -0.68 + 0.05 * Math.sin(t * 1.7), 0.6], k * 0.95);
  }
  /** Carrinho recebido sem cair: um pulo por cima da perna do rival, ou um tropeço em que o tronco cai para a frente e volta. */
  #hop(s: Step): void {
    if (!s.dodge) return;
    const { at, trip } = s.dodge, own = this.#own;
    if (trip) {
      const k = smooth(-0.05, 0.16, at) * (1 - smooth(0.32, 0.78, at));
      if (k <= 0) return;
      for (const n of ['waist', 'spine', 'chest']) this.#lift(this.#at(n), -0.17 * k);
      this.#lift(this.#neck, 0.2 * k); this.tilt = clamp(this.tilt + (own - 0.5) * 0.3 * k, -0.3, 0.3);
      for (const n of ['L', 'R'] as const) this.#arm(n, [0.75, -0.35 - 0.2 * own, n === 'L' === own > 0.5 ? 0.7 : 0.1], [0.3, -0.25, 0.8], k * 0.85);
      return;
    }
    // Impulso, voo e chegada com o joelho cedendo.
    const air = smooth(-0.24, -0.02, at) * (1 - smooth(0.12, 0.34, at)), land = smooth(0.26, 0.38, at) * (1 - smooth(0.4, 0.62, at));
    const first = own > 0.5 ? 'L' : 'R';
    this.hips[1]! += (0.14 + 0.08 * own) * air;
    for (const n of ['L', 'R'] as const) {
      const lead = n === first, b = air * (lead ? 1 : 0.7) + land * 0.35;
      this.#bend(this.#at(`thigh${n}`), (lead ? -0.75 : -0.2) * b); this.#bend(this.#at(`shin${n}`), (lead ? 0.75 : 0.95) * b); this.#bend(this.#at(`foot${n}`), 0.2 * b);
      this.#arm(n, [0.85, -0.3, lead ? -0.25 : 0.4], [0.5, 0.05, 0.6], air * 0.6);
    }
    for (const n of ['waist', 'spine']) this.#lift(this.#at(n), -0.07 * (air + land));
    this.hips[1]! -= Math.min(0, this.lowest()) + Math.max(0, this.lowest()) * land;
  }
  /** Gira um osso para o lado, no plano do peito. */
  #roll(bone: number, angle: number): void {
    const q = this.quat, o = bone * 4, [c, z] = [Math.cos(angle / 2), Math.sin(angle / 2)], [a, b, d, w] = [q[o]!, q[o + 1]!, q[o + 2]!, q[o + 3]!];
    q[o] = c * a - z * b; q[o + 1] = c * b + z * a; q[o + 2] = c * d + z * w; q[o + 3] = c * w - z * d;
  }
  /** Dobra um osso em torno do próprio eixo x, depois do movimento gravado. */
  #bend(bone: number, angle: number): void {
    const q = this.quat, o = bone * 4, [c, x] = [Math.cos(angle / 2), Math.sin(angle / 2)], [a, b, d, w] = [q[o]!, q[o + 1]!, q[o + 2]!, q[o + 3]!];
    q[o] = a * c + w * x; q[o + 1] = b * c + d * x; q[o + 2] = d * c - b * x; q[o + 3] = w * c - a * x;
  }
  /** Longe da bola, de tempos em tempos cada um confere os lados por um instante, como quem procura marcação e espaço. */
  #glance(s: Step): number {
    if (s.action || s.guard || s.aim) return 0;
    const beat = 3.2 + 2.6 * this.#own, t = this.#idle / beat + this.#own * 17, turn = Math.floor(t), at = (t - turn) * beat;
    return Math.sin(turn * 12.9898 + this.#own * 78.233) * 1.1 * smooth(0, 0.2, at) * (1 - smooth(0.65, 0.95, at)) * smooth(10, 18, Math.hypot(s.bx, s.by));
  }
  /** Quanto do corpo está no carrinho: desce um pouco antes e leva meio segundo para se levantar. */
  #sliding(a: { at: number; long: number }): number { return smooth(-0.2, 0.08, a.at) * (1 - smooth(a.long + 0.1, a.long + 0.4, a.at)); }
  /** Instante do movimento gravado de se levantar, e quanto ele vale. Quando o motor diz o tempo no chão, cabe nesse tempo. */
  #falling(a: { at: number; long?: number }): [number, number] { const at = a.long === undefined ? a.at : (a.at * 2.9) / (Math.max(0.5, a.long) + 0.75); return [0.12 + 0.88 * smooth(0.5, 2.6, at), smooth(0, a.long === undefined ? 0.3 : 0.45, at) * (1 - smooth(2.3, 2.9, at))]; }
  /** Trecho parado sem emenda: vai e volta. */
  #pingPong(clip: Clip, seconds: number): number { const t = (seconds / clip.seconds) % 2; return (t > 1 ? 2 - t : t) * (1 - 1 / clip.frames); }

  /** Soma um quadro do movimento com peso `w`. at vai de 0 a 1; nos ciclos, o fim emenda no começo. */
  #blend(clip: Clip, at: number, w: number): void {
    const n = this.#n, f = at * (clip.loop && clip.speed ? clip.frames : clip.frames - 1), i = Math.floor(f), k = f - i, wrap = (x: number) => clip.from + (clip.loop && clip.speed ? x % clip.frames : Math.min(x, clip.frames - 1));
    const a = wrap(i), b = wrap(i + 1), { quat, hips } = this.#a;
    for (let j = 0; j < n; j++) {
      const o = j * 4, p = (a * n + j) * 4, q = (b * n + j) * 4;
      let x = quat[p]! * (1 - k) + quat[q]! * k, y = quat[p + 1]! * (1 - k) + quat[q + 1]! * k, z = quat[p + 2]! * (1 - k) + quat[q + 2]! * k, r = quat[p + 3]! * (1 - k) + quat[q + 3]! * k;
      if (x * this.quat[o]! + y * this.quat[o + 1]! + z * this.quat[o + 2]! + r * this.quat[o + 3]! < 0) { x = -x; y = -y; z = -z; r = -r; }
      this.quat[o]! += x * w; this.quat[o + 1]! += y * w; this.quat[o + 2]! += z * w; this.quat[o + 3]! += r * w;
    }
    for (let j = 0; j < 3; j++) this.hips[j]! += (hips[a * 3 + j]! * (1 - k) + hips[b * 3 + j]! * k) * w;
  }
  /** Passa o corpo, ou só da cintura para cima, para outro movimento com força `w`. */
  #over(name: string, at: number, w: number, upper: boolean | readonly boolean[] = false): void {
    if (w <= 0) return;
    const part = upper === true ? this.#upper : upper, clip = this.#a.clips[name]!, before = this.quat.slice(), hips = this.hips.slice();
    for (let j = 0; j < this.#n; j++) { const keep = part && !part[j] ? 1 : 1 - w; for (let i = 0; i < 4; i++) this.quat[j * 4 + i]! *= keep; }
    for (let i = 0; i < 3; i++) this.hips[i]! *= part ? 1 : 1 - w;
    this.#blend(clip, clamp(at, 0, 1), w);
    if (part) { for (let j = 0; j < this.#n; j++) if (!part[j]) for (let i = 0; i < 4; i++) this.quat[j * 4 + i] = before[j * 4 + i]!; this.hips.set(hips); }
  }

  /** A cabeça segue a bola mesmo com o corpo deitado: desfaz a inclinação e vira o pescoço o que o rosto ainda falta. */
  #eyes(s: Step, height: number, w: number): void {
    const h = this.heading, c = Math.cos(this.roll), r = Math.sin(this.roll);
    const left = s.bx * Math.cos(h) + s.by * Math.sin(h) - this.shift[0] - 0.85 * r, up = height - this.lift - 0.16 * Math.abs(r), ahead = s.bx * Math.sin(h) - s.by * Math.cos(h) - this.shift[1];
    const { turns, ats } = this.#stand(), neck = this.#at('neck'), head = this.#at('head'), from = ats[head]!, above = turns[this.#a.bones[neck]!.parent]!;
    const to = unit([left * c + up * r - from[0], up * c - left * r - from[1], ahead - from[2]]), face = rotate(turns[head]!, [0, 0, 1]);
    const full = between(face, to), angle = 2 * Math.acos(clamp(Math.abs(full[3]), 0, 1)), inverse: Q = [-above[0], -above[1], -above[2], above[3]];
    // Pescoço tem limite: além disso, só vira até onde dá.
    this.#set('neck', times(inverse, times(full, turns[neck]!)), w * Math.min(1, 1.1 / Math.max(angle, 1e-3)));
  }
  #act(s: Step): void {
    const a = s.action;
    this.roll = this.lift = 0; this.shift[0] = this.shift[1] = 0; if (a?.kind !== 'dive' && a?.kind !== 'catch') this.#save = null;
    if (!a) return;
    const c = this.#a.clips;
    switch (a.kind) {
      case 'kick': {
        const clip = c[a.left ? 'kickL' : 'kickR']!, w = smooth(-0.3, -0.12, a.at) * (1 - smooth(0.12, 0.38, a.at)) * (0.55 + 0.45 * smooth(9, 22, a.power));
        this.#over(clip.name, (clip.hit! + a.at * 2.2) / clip.seconds, w);
        // Chute forte: braço contrário aberto para equilibrar e tronco sobre a bola, cada um na sua medida. Passe curto: pé virado para fora, de chapa.
        const hard = smooth(10, 20, a.power), free = a.left ? 'R' : 'L', out = a.left ? 1 : -1, own = this.#own;
        this.#arm(free, [0.95, -0.35 + 0.3 * own, 0.1 - 0.35 * own], [0.75, -0.2, 0.5], w * hard * 0.75);
        for (const n of ['waist', 'spine', 'chest']) this.#lift(this.#at(n), (0.07 * this.manner.trunk - 0.05) * w * hard);
        this.#twist(this.#at(`thigh${a.left ? 'L' : 'R'}`), out * 0.55 * w * (1 - hard));
        return;
      }
      case 'head': {
        // Bola na altura da testa se cabeceia do chão; só a mais alta pede salto.
        const clip = c['jump']!, up = smooth(1.75, 2.1, a.high ?? 2.2), w = smooth(-0.4, -0.2, a.at) * (1 - smooth(0.3, 0.6, a.at));
        this.#over('jump', (0.72 + a.at * 1.4) / clip.seconds, w * up);
        // Tronco para trás, e a testa vai na bola.
        const nod = (0.3 * smooth(-0.12, 0.03, a.at) - 0.22 * smooth(-0.4, -0.15, a.at)) * w;
        for (const n of ['waist', 'spine', 'chest', 'neck']) this.#lift(this.#at(n), -nod * 0.6);
        return;
      }
      case 'chest': {
        // Peito aberto para amortecer: tronco para trás, braços abertos e joelhos soltos.
        const w = smooth(-0.3, -0.05, a.at) * (1 - smooth(0.12, 0.45, a.at));
        for (const n of ['waist', 'spine', 'chest']) this.#lift(this.#at(n), 0.13 * w);
        this.#lift(this.#neck, -0.25 * w);
        for (const side of ['L', 'R'] as const) this.#arm(side, [0.85, -0.45, -0.1], [0.45, -0.35, 0.7], w * 0.85);
        return;
      }
      case 'catch': {
        if (a.ball && s.px !== undefined && s.py !== undefined) {
          const h = this.heading, x = a.ball.x - s.px, y = a.ball.y - s.py, w = smooth(-0.45, -0.08, a.at) * (1 - smooth(0.25, 0.7, a.at));
          if (a.at <= 0.03 || !this.#save) this.#save = [x * Math.cos(h) + y * Math.sin(h), a.ball.z, x * Math.sin(h) - y * Math.cos(h)];
          const [l, z, f] = this.#save, low = clamp((1.05 - z) / 0.95, 0, 1);
          // Bola baixa: joelhos e tronco dobram; as luvas vão juntas até a altura dela.
          const feet = this.ankles();
          for (const n of ['hips', 'waist', 'spine', 'chest']) this.#set(n, [0, 0, 0, 1], w);
          const deep = smooth(0.55, 1, low); this.hips[1]! -= (0.17 * low + 0.24 * deep) * w; this.hips[2]! -= 0.12 * low * w;
          for (const n of ['hips', 'waist', 'spine', 'chest']) this.#lift(this.#at(n), -0.32 * low * w);
          // Bola em cima dele, da cintura ao peito: afunda e curva o corpo por cima dela para encaixar, em vez de esperar em pé.
          const belly = (1 - low) * clamp((1.75 - z) / 0.5, 0, 1), curl = belly * w * (0.6 + 0.4 * smooth(0, 0.18, a.at));
          this.hips[1]! -= 0.2 * curl; this.hips[2]! -= 0.1 * curl;
          for (const n of ['waist', 'spine', 'chest']) this.#lift(this.#at(n), -0.16 * curl);
          this.#lift(this.#neck, 0.18 * curl);
          // Pés embaixo do corpo, um pouco separados: sem isso ele parecia sentado no ar.
          for (const n of ['L', 'R'] as const) this.#leg(n, [(n === 'L' ? 1 : -1) * (0.13 + 0.11 * belly), feet[n][1], this.hips[2]! + 0.12 * low + (n === 'L' ? 0.05 + 0.1 * deep : -0.05 - 0.3 * deep)], w, undefined, [0, 0, 1]);
          const { ats: was, turns } = this.#stand(), chest = turns[this.#at('chest')]!, up = z - was[this.#at('armL')]![1], reach = 0.5, ahead = Math.sqrt(Math.max(0.05, reach * reach - Math.min(reach * reach, up * up))), [, dy, dz] = rotate([-chest[0], -chest[1], -chest[2], chest[3]], [0, clamp(up, -reach, reach), ahead]) as V3;
          for (const n of ['L', 'R'] as const) this.#arm(n, [0.1, dy / reach - 0.25, dz / reach], [-0.42, dy / reach + 0.25, dz / reach], w);
          const { ats } = this.#stand(), glove = [0, 1, 2].map((k) => (ats[this.#at('handL')]![k]! + ats[this.#at('handR')]![k]!) / 2) as V3;
          this.shift[0] = clamp(l - glove[0], -0.9, 0.9) * w; this.shift[1] = clamp(f - glove[2] - 0.1, -1.3, 1.3) * w;
          if (z > 1.7) this.lift = clamp(z - glove[1], 0, 0.5) * w;
          this.#hug(smooth(0.1, 0.42, a.at));
          return;
        }
        const clip = c['catch']!; this.#over('catch', (1.35 + a.at * 1.5) / clip.seconds, smooth(-0.5, -0.25, a.at) * (1 - smooth(0.4, 0.9, a.at))); return; }
      case 'dive': {
        // Impulso agachado, voo esticado, queda de lado e volta em pé pelo joelho.
        const w = smooth(-0.4, 0, a.at) * (1 - smooth(1.05, 1.75, a.at)), up = clamp((a.at + 0.3) / 0.75, 0, 1);
        this.#over('jump', 0.38, smooth(-0.6, -0.4, a.at) * (1 - smooth(-0.35, -0.1, a.at)) * 0.8);
        this.#over('reach', 0.5, w);
        this.#over('getup', 0.4 + 0.55 * smooth(1.1, 2.5, a.at), smooth(1.0, 1.5, a.at) * (1 - smooth(2.2, 2.8, a.at)));
        if (a.ball && s.px !== undefined && s.py !== undefined) {
          const h = this.heading, x = a.ball.x - s.px, y = a.ball.y - s.py, side = a.side ?? 1;
          // Até a bola chegar ele mira nela; depois o corpo cai onde estava indo.
          if (a.at <= 0.03 || !this.#save) this.#save = [x * Math.cos(h) + y * Math.sin(h), clamp(a.ball.z, 0.12, 2.5), x * Math.sin(h) - y * Math.cos(h)];
          // Queda rasteira não é tábua: o corpo fecha um pouco por cima da bola, a perna de baixo recolhe e a de cima cruza à frente.
          const bent = clamp((0.95 - this.#save[1]) / 0.65, 0, 1) * w * smooth(-0.3, 0.05, a.at);
          if (bent > 0) {
            for (const n of ['waist', 'spine', 'chest']) this.#lift(this.#at(n), -0.13 * bent);
            const hip = this.#stand().ats[this.#at('hips')]!, under = side > 0 ? 'L' : 'R';
            for (const n of ['L', 'R'] as const) { const out = n === 'L' ? 1 : -1; this.#leg(n, [hip[0] + out * 0.12, hip[1] - (n === under ? 0.6 : 0.68), hip[2] + (n === under ? -0.34 : 0.3)], bent, undefined, [0, 0, 1]); }
          }
          for (const n of ['L', 'R'] as const) this.#arm(n, [0.12, 1, 0.3], [-0.16, 1, 0.12], w);
          // Antes do voo: passo para o lado da bola, quadril baixo, e a perna de apoio empurrando do chão.
          const push = smooth(-0.62, -0.4, a.at) * (1 - smooth(-0.22, -0.02, a.at));
          if (push > 0) {
            const feet = this.ankles(), drive = smooth(-0.34, -0.14, a.at);
            this.hips[0]! += side * (0.1 + 0.16 * drive) * push; this.hips[1]! -= (0.24 - 0.12 * drive) * push;
            for (const n of ['waist', 'spine', 'chest']) this.#lift(this.#at(n), -0.12 * push);
            for (const n of ['L', 'R'] as const) { const out = n === 'L' ? 1 : -1, lead = out === side; this.#leg(n, [out * (lead ? 0.5 : 0.24), feet[n][1] + (lead ? 0.06 * (1 - drive) : 0), lead ? 0.08 : 0], push, undefined, [out * 0.3, 0, 1]); }
          }
          const [l, z, f] = this.#save, { ats } = this.#stand(), hands = [0, 1, 2].map((k) => (ats[this.#at('handL')]![k]! + ats[this.#at('handR')]![k]!) / 2) as V3, long = Math.max(1, hands[1] + 0.08), tilt = Math.acos(clamp((z - 0.45) / long, 0.14, 0.95)), most = a.ball.miss ? 0.5 : 1.7;
          const jump = clamp(z - 0.16 * Math.sin(tilt) - long * Math.cos(tilt), 0.02, 0.8), stay = smooth(-0.4, 0, a.at) * (1 - smooth(1.2, 2.8, a.at));
          this.roll = -side * tilt * smooth(-0.26, 0.02, a.at) * (1 - smooth(1.05, 1.75, a.at)); this.lift = (Math.sin(Math.PI * up) / 0.95) * jump;
          this.shift[0] = clamp(l - side * (long - 0.85) * Math.sin(tilt), -most, most) * stay; this.shift[1] = clamp(f - hands[2] - 0.06, -most, most) * stay;
          this.#eyes(s, a.at < 0 ? z : 0.15, w);
          return;
        }
        this.roll = (a.side ?? 1) * -1.42 * w; this.lift = Math.sin(Math.PI * up) * clamp(0.18 + (a.high ?? 0.6) * 0.42, 0.2, 0.95);
        return;
      }
      case 'fall': { const [at, w] = this.#falling(a); this.#over('getup', at, w); return; }
      case 'slide': {
        // Carrinho: quadril perto do gramado, a perna do lado da bola esticada e a outra dobrada por baixo, tronco para trás e uma mão no chão.
        const w = this.#sliding(a), lead = a.left ? 'L' : 'R', tuck = a.left ? 'R' : 'L', out = a.left ? 1 : -1;
        this.#set('hips', [-Math.sin(0.28), 0, 0, Math.cos(0.28)], w); this.hips[1]! -= 0.7 * w;
        for (const n of ['waist', 'spine', 'chest']) this.#lift(this.#at(n), -0.02 * w);
        this.#lift(this.#neck, -0.32 * w);
        const { ats } = this.#stand(), hip = ats[this.#at('hips')]!;
        this.#leg(lead, [hip[0] + out * 0.1, hip[1] - 0.02, hip[2] + 0.86], w, undefined, [0, 1, 0]);
        this.#leg(tuck, [hip[0] + out * 0.12, hip[1] - 0.08, hip[2] + 0.3], w, undefined, [-out, 0.35, 0.2]);
        this.#arm(tuck, [0.6, -0.7, -0.55], [0.35, -0.9, -0.25], w); this.#arm(lead, [0.85, -0.15, 0.35], [0.4, 0.2, 0.85], w);
        // Levanta-se apoiado no joelho, como quem acaba de cair.
        this.#over('getup', 0.45 + 0.5 * clamp((a.at - a.long) / 0.8, 0, 1), smooth(a.long - 0.1, a.long + 0.2, a.at) * (1 - smooth(a.long + 0.5, a.long + 0.9, a.at))); this.hips[0] = 0; this.hips[2]! *= 1 - smooth(a.long - 0.1, a.long + 0.2, a.at);
        return;
      }
      case 'throw': { const gone = a.gone ?? 0; this.#over('reach', 0.5 - 0.36 * smooth(0, 0.25, gone), smooth(0, 0.2, a.at) * (1 - smooth(0.15, 0.5, gone)), true); return; }
      case 'hold': this.#hug(smooth(0, 0.2, a.at)); return;
      case 'sling': {
        // Passada com a perna esquerda, tronco inclinado e o braço direito solto para a frente, como quem rola a bola.
        const gone = smooth(-0.04, 0.12, a.at), w = smooth(-0.2, -0.06, a.at) * (1 - smooth(0.35, 0.6, a.at));
        if (a.at < 0) this.#hug(1 - smooth(-0.14, -0.02, a.at));
        const feet = this.ankles();
        this.hips[1]! -= 0.14 * w;
        for (const n of ['waist', 'spine', 'chest']) this.#lift(this.#at(n), -0.2 * w);
        this.#lift(this.#neck, 0.3 * w);
        this.#leg('L', [0.14, feet.L[1], this.hips[2]! + 0.42], w);
        this.#leg('R', [-0.14, feet.R[1] + 0.06, this.hips[2]! - 0.3], w);
        this.#arm('R', [0.22, -0.95 + 0.5 * gone, -0.35 + 1.25 * gone], [0, -0.6 + 0.55 * gone, -0.2 + 1.2 * gone], w);
        this.#arm('L', [0.7, -0.55, 0.45], [0.2, -0.3, 0.9], w);
        return;
      }
      case 'raise': this.#over('reach', 0.5, smooth(0, 0.35, a.at) * smooth(0, 0.4, a.left), this.#right); return;
      case 'sit': return;
      case 'wings': this.#joy(a.at, smooth(0.3, 0.8, a.at) * (1 - smooth(7, 8, a.at)), true); return;
      case 'cheer': this.#joy(a.at, smooth(0.3, 0.8, a.at) * (1 - smooth(5, 6, a.at)), false); return;
    }
  }
}
