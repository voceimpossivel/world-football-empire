import type { Advance } from '../engine/contract.ts';
import type { Control } from './policy.ts';
import { SIDES } from './viewer.ts';

export type LiveEvent = Advance['events'][number];
/** Quem assiste. `send` recebe a mensagem pronta e não pode lançar erro; `close` avisa que esta transmissão acabou. */
export interface Watcher { send(message: Buffer): void; close(): void }
type Mask = 0 | 1 | 2 | 3; // bit 0: tem cargo no mandante; bit 1: no visitante

const text = (hex: readonly string[]): string => Buffer.from(hex.join(''), 'hex').toString('base64');
const message = (event: string, data: object, id?: string): Buffer => Buffer.from(`${id ? `id: ${id}\n` : ''}event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);

/**
 * Transmissão de uma partida em Server-Sent Events. Cada mensagem é montada uma vez por tipo de público e a mesma cópia
 * vai para todos. A posição (`id`) conta só os eventos que aquele público vê: um salto na conta denunciaria ordem do rival.
 */
export class Broadcast {
  readonly #watchers = new Map<Watcher, Mask>();
  readonly #seen: Record<Mask, LiveEvent[]> = { 0: [], 1: [], 2: [], 3: [] };
  #epoch: string;
  constructor(epoch: string, past: readonly LiveEvent[]) { this.#epoch = epoch; this.#note(past); }

  get size(): number { return this.#watchers.size; }
  static mask(mine: readonly [boolean, boolean]): Mask { return ((mine[0] ? 1 : 0) + (mine[1] ? 2 : 0)) as Mask; }

  /** Aceite e recusa de ordem são da prancheta de quem mandou. */
  static visible(e: LiveEvent, mask: Mask): boolean { return !e.type.startsWith('command_') || (e.team >= 0 && (mask & (1 << e.team)) !== 0); }
  #note(events: readonly LiveEvent[]): Record<Mask, LiveEvent[]> {
    const fresh = {} as Record<Mask, LiveEvent[]>;
    for (const m of [0, 1, 2, 3] as const) { fresh[m] = events.filter((e) => Broadcast.visible(e, m)); this.#seen[m].push(...fresh[m]); }
    return fresh;
  }
  #id(m: Mask): string { return `${this.#epoch}.${m}.${this.#seen[m].length}`; }
  static #event = (e: LiveEvent) => ({ tick: e.tick, type: e.type, side: e.team < 0 ? null : SIDES[e.team]!, detail: e.detail });
  static #control = (c: readonly [Control, Control]) => ({ home: c[0], away: c[1] });

  /**
   * Entrega o estado atual e só os eventos que faltam depois de `since`, o último id recebido. Se a partida voltou no tempo
   * ou o público mudou, `reset` é true, e os eventos vêm todos.
   */
  join(w: Watcher, mine: readonly [boolean, boolean], since: string | undefined, now: { tick: number; snapshot: string; control: readonly [Control, Control] }, info: object): () => void {
    const m = Broadcast.mask(mine), all = this.#seen[m], [epoch, mask, n] = (since ?? '').split('.');
    const same = epoch === this.#epoch && mask === String(m) && /^\d{1,6}$/.test(n ?? '') && Number(n) <= all.length;
    const from = same ? Number(n) : 0;
    w.send(message('state', { ...info, tick: now.tick, frame: text([now.snapshot]), control: Broadcast.#control(now.control), reset: since !== undefined && !same, events: all.slice(from).map(Broadcast.#event) }, this.#id(m)));
    this.#watchers.set(w, m);
    return () => { this.#watchers.delete(w); };
  }

  push(a: Advance, control: readonly [Control, Control]): void {
    const fresh = this.#note(a.events);
    if (!this.#watchers.size) return;
    const frames = text(a.frames ?? []), count = a.frames?.length ?? 0, ready = new Map<Mask, Buffer>();
    for (const [w, m] of this.#watchers) {
      let b = ready.get(m);
      if (!b) ready.set(m, b = message('play', { tick: a.tick, count, frames, control: Broadcast.#control(control), events: fresh[m].map(Broadcast.#event) }, this.#id(m)));
      w.send(b);
    }
  }
  /** Fim de verdade. Sem isto, `close` quer dizer que a partida segue em outro processo: reconectar. */
  end(status: 'completed' | 'void', hash: string | null): void {
    const b = message('end', { status, hash });
    for (const w of this.#watchers.keys()) w.send(b);
  }
  close(): void { for (const w of [...this.#watchers.keys()]) w.close(); this.#watchers.clear(); }
}
