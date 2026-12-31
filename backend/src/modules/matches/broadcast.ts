import type { Advance } from '../engine/contract.ts';
import type { Control } from './policy.ts';
import { SIDES } from './viewer.ts';

/** `order` é a ordem que um aceite aplicou. Fica fora de `detail`, que é igual ao da súmula oficial. */
export type LiveEvent = Advance['events'][number] & { order?: string };
/** Quem assiste. `send` recebe a mensagem pronta e não pode lançar erro; `close` avisa que esta transmissão acabou. */
export interface Watcher { send(message: Buffer): void; close(): void }
type Mask = 0 | 1 | 2 | 3; // bit 0: tem cargo no mandante; bit 1: no visitante

const PING = Buffer.from(':\n\n');
const text = (hex: readonly string[]): string => Buffer.from(hex.join(''), 'hex').toString('base64');
const message = (event: string, data: object, id?: string): Buffer => Buffer.from(`${id ? `id: ${id}\n` : ''}event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);

const FORMATIONS = ['4-4-2', '4-3-3', '3-5-2'] as const; // na ordem do motor
/** Ordens em vigor de um lado, com os mesmos valores que o treinador manda. */
export interface InForce { formation: (typeof FORMATIONS)[number]; line: number; width: number; intensity: number }
export interface Order { type: number; a: number }
/** ready: mandante e visitante já carregaram o campo. seconds: quanto o apito ainda espera, no máximo. */
export interface Kickoff { ready: [boolean, boolean]; seconds: number }
/** left: pausas que sobram ao mandante e ao visitante. by: quem está com o jogo parado. */
export interface TimeOuts { left: [number, number]; by: 'home' | 'away' | null; seconds: number }
const FIELDS = ['formation', 'line', 'width', 'intensity'] as const; // na ordem dos tipos de ordem do motor
/** replaced: a mesma pessoa abriu transmissões demais e esta deu lugar à mais nova. */
export const endMessage = (status: 'completed' | 'void' | 'replaced', hash: string | null): Buffer => message('end', { status, hash });

/**
 * Transmissão de uma partida em Server-Sent Events. Cada mensagem é montada uma vez por tipo de público e a mesma cópia
 * vai para todos. A posição (`id`) conta só os eventos que aquele público vê: um salto na conta denunciaria ordem do rival.
 */
export class Broadcast {
  readonly #watchers = new Map<Watcher, Mask>();
  #timeOuts: TimeOuts | undefined;
  #kickoff: { ready: Kickoff['ready']; until: number } | null = null;
  readonly #seen: Record<Mask, LiveEvent[]> = { 0: [], 1: [], 2: [], 3: [] };
  #epoch: string;
  /** Último trecho de 10 s de jogo em que posse e fôlego foram mandados. */
  #benched = -1;
  /** Cada ordem registrada, por `lado.sequência`: o aceite do motor diz qual valeu, não o que ela pedia. */
  readonly #orders: ReadonlyMap<string, Order>;
  /** Como toda equipe começa no motor (Tactics em match.hpp). */
  readonly #inForce: [InForce, InForce] = [{ formation: '4-4-2', line: 50, width: 50, intensity: 50 }, { formation: '4-4-2', line: 50, width: 50, intensity: 50 }];
  constructor(epoch: string, past: readonly LiveEvent[], orders: ReadonlyMap<string, Order>) { this.#epoch = epoch; this.#orders = orders; this.#note(past); }
  #tactics(m: Mask) { const of = (s: 0 | 1): InForce | null => (m & (1 << s) ? this.#inForce[s] : null); return { home: of(0), away: of(1) }; }

  /** Posse dos dois; o fôlego só de quem a pessoa comanda. */
  static #stats(m: Mask, a: Pick<Advance, 'possession' | 'energy'>) {
    const of = (s: 0 | 1) => (m & (1 << s) && a.energy ? a.energy[s] : null);
    return a.possession ? { stats: { possession: a.possession, energy: { home: of(0), away: of(1) } } } : {};
  }

  /** Vai na hora, porque com o relógio parado não há outra mensagem, e de novo a quem entrar depois. */
  timeOuts(now: TimeOuts, tick: number, control: readonly [Control, Control]): void {
    this.#timeOuts = now;
    for (const [w, m] of this.#watchers) w.send(message('play', { tick, count: 0, frames: '', control: Broadcast.#control(control), orders: null, events: [], timeOuts: now }, this.#id(m)));
  }

  /** Antes do apito: quem já carregou o campo. null no apito. */
  kickoff(now: Kickoff | null, tick: number, control: readonly [Control, Control]): void {
    this.#kickoff = now && { ready: now.ready, until: Date.now() + now.seconds * 1000 };
    for (const [w, m] of this.#watchers) w.send(message('play', { tick, count: 0, frames: '', control: Broadcast.#control(control), orders: null, events: [], kickoff: now }, this.#id(m)));
  }

  get size(): number { return this.#watchers.size; }
  static mask(mine: readonly [boolean, boolean]): Mask { return ((mine[0] ? 1 : 0) + (mine[1] ? 2 : 0)) as Mask; }

  /** Aceite e recusa de ordem são da prancheta de quem mandou. */
  static visible(e: LiveEvent, mask: Mask): boolean { return e.type !== 'command_skipped' && (!e.type.startsWith('command_') || (e.team >= 0 && (mask & (1 << e.team)) !== 0)); }
  #note(events: readonly LiveEvent[]): Record<Mask, LiveEvent[]> {
    const fresh = {} as Record<Mask, LiveEvent[]>;
    // O aceite sai dizendo qual ordem valeu: a súmula de quem mandou precisa disso.
    events = events.map((e) => {
      const o = e.type === 'command_applied' ? this.#orders.get(`${e.team}.${e.seq}`) : undefined;
      return o && FIELDS[o.type] ? { ...e, order: `order=${o.type} value=${o.a}` } : e;
    });
    for (const e of events) {
      const o = e.type === 'command_applied' ? this.#orders.get(`${e.team}.${e.seq}`) : undefined, field = o && FIELDS[o.type];
      if (!field) continue;
      const now = this.#inForce[e.team as 0 | 1];
      if (field === 'formation') now.formation = FORMATIONS[o.a]!; else now[field] = o.a;
    }
    for (const m of [0, 1, 2, 3] as const) { fresh[m] = events.filter((e) => Broadcast.visible(e, m)); this.#seen[m].push(...fresh[m]); }
    return fresh;
  }
  #id(m: Mask): string { return `${this.#epoch}.${m}.${this.#seen[m].length}`; }
  static #event = (e: LiveEvent) => ({ tick: e.tick, type: e.type, side: e.team < 0 ? null : SIDES[e.team]!, detail: e.detail, ...(e.order ? { order: e.order } : {}) });
  static #control = (c: readonly [Control, Control]) => ({ home: c[0], away: c[1] });

  /**
   * Entrega o estado atual e só os eventos que faltam depois de `since`, o último id recebido. Se a partida voltou no tempo
   * ou o público mudou, `reset` é true, e os eventos vêm todos.
   */
  join(w: Watcher, mine: readonly [boolean, boolean], since: string | undefined, now: { tick: number; snapshot: string; control: readonly [Control, Control] } & Pick<Advance, 'possession' | 'energy'>, info: object): () => void {
    const m = Broadcast.mask(mine), all = this.#seen[m], [epoch, mask, n] = (since ?? '').split('.');
    const same = epoch === this.#epoch && mask === String(m) && /^\d{1,6}$/.test(n ?? '') && Number(n) <= all.length;
    const from = same ? Number(n) : 0;
    w.send(message('state', { ...info, tick: now.tick, frame: text([now.snapshot]), control: Broadcast.#control(now.control), orders: this.#tactics(m), reset: since !== undefined && !same, events: all.slice(from).map(Broadcast.#event), ...Broadcast.#stats(m, now), ...(this.#timeOuts ? { timeOuts: this.#timeOuts } : {}), ...(this.#kickoff ? { kickoff: { ready: this.#kickoff.ready, seconds: Math.max(0, Math.ceil((this.#kickoff.until - Date.now()) / 1000)) } } : {}) }, this.#id(m)));
    this.#watchers.set(w, m);
    return () => { this.#watchers.delete(w); };
  }

  push(a: Advance, control: readonly [Control, Control], pace?: { speed: number; times: number }, hold?: number): void {
    const fresh = this.#note(a.events);
    if (!this.#watchers.size) return;
    const bucket = Math.floor(a.tick / 500), bench = bucket !== this.#benched;
    this.#benched = bucket;
    const frames = text(a.frames ?? []), count = a.frames?.length ?? 0, ready = new Map<Mask, Buffer>();
    for (const [w, m] of this.#watchers) {
      let b = ready.get(m);
      if (!b) ready.set(m, b = message('play', { tick: a.tick, count, frames, control: Broadcast.#control(control), orders: fresh[m].some((e) => e.type === 'command_applied') ? this.#tactics(m) : null, events: fresh[m].map(Broadcast.#event), ...pace, ...(hold === undefined ? {} : { hold }), ...(bench ? Broadcast.#stats(m, a) : {}) }, this.#id(m)));
      w.send(b);
    }
  }
  /** Fim de verdade. Sem isto, `close` quer dizer que a partida segue em outro processo: reconectar. */
  end(status: 'completed' | 'void', hash: string | null): void {
    const b = endMessage(status, hash);
    for (const w of this.#watchers.keys()) w.send(b);
  }
  /** Com a partida parada não há mensagem: um comentário diz à tela que a conexão continua de pé. */
  ping(): void { for (const w of this.#watchers.keys()) w.send(PING); }
  close(): void { for (const w of [...this.#watchers.keys()]) w.close(); this.#watchers.clear(); }
}
