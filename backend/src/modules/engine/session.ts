import { spawn, type ChildProcess } from 'node:child_process';
import { installedRunner, runnerFor, orderLine, protocol, type EngineInput, type EngineResult } from './runner.ts';

export interface Advance { tick: number; hash: string; finished: boolean; /** Duração conhecida: cresce com acréscimos, prorrogação e pênaltis. */ totalTicks?: number; snapshot: string; events: EngineResult['events']; /** Um quadro por tick par do trecho, se pedido. */ frames?: string[]; /** Posse em ticks e fôlego (índice no elenco, 0 a 100) de cada vaga. Ausentes em executável antigo. */ possession?: [number, number]; energy?: [[number, number][], [number, number][]] }
export interface Play { from: number; every: number; frames: string[]; tick: number; hash: string }
/** Uma jogada que o atleta avaliou. Valores em gols; posições em metros no campo; `mate` é o índice no elenco. */
export interface Alternative { kind: 'pass' | 'loft' | 'shot' | 'carry' | 'clear'; x: number; y: number; mate: number; ok: number; win: number; lose: number; value: number; noise: number; chosen: boolean; best: boolean }
/** Decisão com a bola. `options` traz as seis melhores e `considered` o total; `offside`, os companheiros descartados. */
export interface Decision {
  tick: number; team: 0 | 1; player: number; restart: number; ball: [number, number, number]; pressure: number; difficulty: number;
  considered: number; options: Alternative[]; offside: number[]; done: Alternative['kind'] | 'control' | '';
  outcome: 'teammate' | 'self' | 'rival' | 'goal' | 'conceded' | 'restart_for' | 'restart_against' | 'end' | ''; outcomeTick: number; outcomePlayer: number;
}
export interface SavedState { tick: number; hash: string; checkpoint: string }
export type EngineCommand = EngineInput['commands'][number];

/** O checkpoint não serve para este motor ou está corrompido. Tente um anterior. */
export class BadCheckpoint extends Error {}

/** Um processo C++ mantido vivo durante a partida. Depois de qualquer erro ele não serve mais: descarte e retome. */
export class EngineSession {
  readonly #p: ChildProcess;
  readonly #waiting: { ok: (v: Record<string, unknown>) => void; fail: (e: Error) => void }[] = [];
  #dead: Error | undefined;
  #err = '';
  tick = 0; totalTicks = 0; hash = ''; rulesVersion = 0; stateFormat = 0;

  private constructor(runner: string) {
    this.#p = spawn(runner, { stdio: 'pipe' });
    let buffer = '';
    this.#p.stdout!.setEncoding('utf8').on('data', (d: string) => {
      const lines = (buffer + d).split('\n');
      buffer = lines.pop()!;
      for (const l of lines) this.#waiting.shift()?.ok(JSON.parse(l) as Record<string, unknown>);
    });
    this.#p.stderr!.setEncoding('utf8').on('data', (d: string) => { this.#err += d; });
    this.#p.stdin!.on('error', () => {}); // a saída do processo já conta a história
    this.#p.on('error', (e) => this.#die(e));
    this.#p.on('close', (code, signal) => this.#die(code === 3 ? new BadCheckpoint(this.#err.trim()) : new Error(`engine stopped (${signal ?? code}): ${this.#err.trim()}`)));
  }
  #die(e: Error): void {
    this.#dead ??= e;
    for (const w of this.#waiting.splice(0)) w.fail(this.#dead);
  }
  #ask<T>(text: string): Promise<T> {
    if (this.#dead) return Promise.reject(this.#dead);
    return new Promise<T>((ok, fail) => {
      this.#waiting.push({ ok: ok as (v: Record<string, unknown>) => void, fail });
      this.#p.stdin!.write(text);
    });
  }

  /** input.commands é ignorado: quem abre envia o que ainda não está no checkpoint. */
  static async open(input: EngineInput, checkpoint?: string, runner = input.rules === undefined ? installedRunner() : runnerFor(input.rules, null)): Promise<EngineSession> {
    if (!runner) throw new Error('WFE_MATCH_RUNNER is not set');
    const s = new EngineSession(runner);
    const setup = protocol({ ...input, commands: [] }).replace(/RUN\n$/, '');
    const r = await s.#ask<{ tick: number; totalTicks: number; hash: string; rulesVersion: number; stateFormat: number }>(
      `${setup}${checkpoint ? `RESTORE ${checkpoint}\n` : ''}OPEN\n`);
    ({ tick: s.tick, totalTicks: s.totalTicks, hash: s.hash, rulesVersion: s.rulesVersion, stateFormat: s.stateFormat } = r);
    return s;
  }
  send(c: EngineCommand): void {
    if (this.#dead) throw this.#dead;
    this.#p.stdin!.write(`${orderLine(c)}\n`);
  }
  async advance(to: number, frames = false): Promise<Advance> {
    const r = await this.#ask<Advance>(`ADVANCE ${to}${frames ? ' 1' : ''}\n`);
    this.tick = r.tick; this.hash = r.hash; this.totalTicks = r.totalTicks ?? this.totalTicks;
    return r;
  }
  /** Quadros de 25 por segundo, do tick atual até `to`. */
  async play(to: number): Promise<Play> {
    const r = await this.#ask<Play>(`PLAY ${to}\n`);
    this.tick = r.tick; this.hash = r.hash;
    return r;
  }
  /** Joga até `to` anotando cada decisão com a bola. Só existe a partir do estado 3 do motor. */
  async decide(to: number): Promise<Decision[]> {
    const r = await this.#ask<{ decisions: Decision[]; tick: number; hash: string }>(`DECIDE ${to}\n`);
    this.tick = r.tick; this.hash = r.hash;
    return r.decisions;
  }
  checkpoint(): Promise<SavedState> { return this.#ask<SavedState>('CHECKPOINT\n'); }
  /** Encerra o processo e espera ele sair. */
  async close(signal: NodeJS.Signals = 'SIGTERM'): Promise<void> {
    if (this.#p.exitCode !== null || this.#p.signalCode !== null || this.#p.pid === undefined) return;
    await new Promise<void>((ok) => { this.#p.once('close', () => ok()); this.#p.kill(signal); });
  }
}
