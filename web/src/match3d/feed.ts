/** De onde vêm os quadros: da transmissão ao vivo ou da repetição de uma partida encerrada. Fora do estado do React, porque muda dez vezes por segundo. */
import { ApiError, type LiveMessage } from '../api/client.ts';
import type { Routes } from '../api/v1.gen.ts';
import { bytesOf, TICKS, Track } from './frames.ts';

export interface PitchSize { length: number; width: number }

/** Guarda os últimos minutos da transmissão, para rever um gol sem pedir nada ao servidor. */
export class LiveFeed {
  readonly track = new Track(15_000);
  pitch: PitchSize | null = null;
  speed = 1;
  push(m: LiveMessage): void {
    if (m.event === 'state') {
      if (m.data.reset) this.track.clear();
      this.pitch = m.data.pitch; this.speed = m.data.speed;
      this.track.add(bytesOf(m.data.frame), 1);
    } else if (m.event === 'play') { this.speed = m.data.speed ?? this.speed; this.track.add(bytesOf(m.data.frames), m.data.count); }
  }
}

type Frames = Routes['getReplayFrames']['response'];
/** O servidor aceita até 1.500 ticks por pedido: 30 segundos de jogo. */
export const WINDOW = 1500;
const AHEAD = 2;

/** Baixa a repetição aos pedaços, um por vez, sempre o que falta mais perto de quem assiste. */
export class Reel {
  readonly track = new Track();
  readonly total: number;
  readonly #ask: (from: number, to: number) => Promise<Frames>;
  readonly #have = new Set<number>();
  readonly #wait: number;
  #busy = false;
  #last: readonly [number, number | null] = [0, null];
  #pause = 0;
  #failed = 0;
  onError: (e: unknown) => void = () => {};
  constructor(total: number, ask: (from: number, to: number) => Promise<Frames>, wait = 1000) { this.total = total; this.#ask = ask; this.#wait = wait; }
  /** Pedaços que faltam a partir de um instante, na ordem em que serão vistos. */
  #missing(ticks: readonly number[]): number | null {
    for (const t of ticks) { const n = Math.min(Math.floor(t / WINDOW), Math.ceil(this.total / WINDOW) - 1); if (!this.#have.has(n)) return n; }
    return null;
  }
  /** Chamado a toda hora por quem assiste. next: para onde vai pular depois, se já se sabe. */
  need(tick: number, next: number | null = null): void {
    this.#last = [tick, next];
    if (this.#busy || Date.now() < this.#pause) return;
    const last = this.total - 1, soon = Array.from({ length: AHEAD }, (_, i) => Math.min(last, tick + (i + 1) * WINDOW));
    const n = this.#missing([tick, ...(next === null ? soon : [Math.min(soon[0]!, next), next, Math.min(last, next + WINDOW)])]);
    if (n === null) return;
    this.#busy = true; let got = false;
    void this.#ask(n * WINDOW, Math.min(this.total, (n + 1) * WINDOW)).then((r) => {
      this.track.add(bytesOf(r.frames), r.count); this.#have.add(n); this.#failed = 0; got = true;
    }).catch((e: unknown) => {
      // Vaga ocupada ou rede: espera e pede de novo. O resto não se resolve sozinho.
      const passing = e instanceof ApiError && ['replay_busy', 'rate_limited', 'offline', 'bad_response', 'internal'].includes(e.code);
      if (passing && this.#failed++ < 8) this.#pause = Date.now() + Math.max((e.retryAfter ?? 0) * 1000, this.#wait * Math.min(8, 2 ** (this.#failed - 1))); else this.onError(e);
    }).finally(() => { this.#busy = false; /* Chegou: pede o seguinte já, sem esperar a cena avisar. */ if (got) this.need(...this.#last); });
  }
}

/** Decisões do árbitro que aparecem sobre o campo, da que mais importa para a que menos, e por quantos segundos. */
const CALLS: Record<string, number> = { goal: 5, red_card: 5, penalty: 4, yellow_card: 4, var_decision: 4, var_check: 60, shootout_goal: 4, shootout_miss: 4, shootout_started: 5, extra_time: 5, extra_half_time: 4, stoppage_time: 6, advantage: 2.5, withdrawn: 5, injury: 4, offside: 3, foul: 2 };
/** Avisos da partida, e não de um dos times. */
const WHOLE = new Set(['stoppage_time', 'extra_time', 'extra_half_time', 'shootout_started']);
/** O aviso a mostrar em um instante. Na partida acelerada dura mais tempo de jogo, para dar tempo de ler. */
export function callAt<E extends { tick: number; type: string; side: 'home' | 'away' | null }>(events: readonly E[], tick: number, speed: number): E | null {
  const ruled = events.findLast((e) => e.type === 'var_decision' && e.tick <= tick)?.tick ?? -1;
  const now = events.filter((e) => (e.side || WHOLE.has(e.type)) && tick >= e.tick && tick - e.tick < (CALLS[e.type] ?? 0) * TICKS * Math.max(1, speed) && !(e.type === 'var_check' && e.tick <= ruled));
  // Falta e cartão chegam juntos: vale o que pesa mais. Fora isso, vale o mais novo.
  const last = now.at(-1)?.tick ?? 0;
  return Object.keys(CALLS).map((type) => now.findLast((e) => e.type === type && last - e.tick < 2 * TICKS)).find((e) => e) ?? null;
}

/** Segundos que ficam na tela depois de cada lance e antes de a bola voltar a rolar. */
const SETTLE = 4, READY = 3;
/** Repetição sem espera: para onde pular quando a bola está parada e nada acontece. Nulo se ainda há o que ver. */
export function skipTo(events: readonly { tick: number; type: string }[], tick: number, resumes: number | null): number | null {
  if (resumes === null || events.some((e) => e.type === 'shootout_started' && e.tick <= tick)) return null;
  // Do último lance até agora, e até o próximo: aviso, cartão e revisão não se cortam.
  if (events.some((e) => e.tick <= tick && tick - e.tick < SETTLE * TICKS)) return null;
  const next = events.reduce((n, e) => (e.tick > tick && e.tick < n ? e.tick : n), resumes), to = Math.min(resumes - READY * TICKS, next - TICKS);
  return to - tick > 2 * TICKS ? to : null;
}

export interface Kicks { home: boolean[]; away: boolean[] }
/** Cobranças da disputa de pênaltis até um instante, na ordem: verdadeiro é gol. Nulo antes da disputa. */
export function kicksAt(events: readonly { tick: number; type: string; side: 'home' | 'away' | null }[], tick: number): Kicks | null {
  const past = events.filter((e) => e.tick <= tick), of = (side: string) => past.filter((e) => e.side === side && (e.type === 'shootout_goal' || e.type === 'shootout_miss')).map((e) => e.type === 'shootout_goal');
  return past.some((e) => e.type === 'shootout_started') ? { home: of('home'), away: of('away') } : null;
}

export interface Clip { fromTick: number; toTick: number }
const BEST = new Set(['goal', 'penalty', 'red_card', 'save', 'woodwork', 'var_check', 'var_decision', 'shootout_goal', 'shootout_miss']);
/** Melhores momentos: os trechos que o servidor recorta em volta de cada lance, juntando os que se sobrepõem. */
export function highlights(events: readonly { type: string; clip: Clip }[]): Clip[] {
  const out: Clip[] = [];
  for (const { clip } of events.filter((e) => BEST.has(e.type)).sort((a, b) => a.clip.fromTick - b.clip.fromTick)) {
    const last = out.at(-1);
    if (last && clip.fromTick <= last.toTick + 2 * TICKS) last.toTick = Math.max(last.toTick, clip.toTick); else out.push({ ...clip });
  }
  return out;
}
/** Onde se está nos melhores momentos: o trecho atual ou, entre dois, o próximo. Nulo depois do último. */
export const clipAt = (clips: readonly Clip[], tick: number): Clip | null => clips.find((c) => tick < c.toTick) ?? null;
