import { spawn, type ChildProcess } from 'node:child_process';
import { installedRunner, protocol, type EngineInput, type EngineResult } from './runner.ts';

export interface Advance { tick: number; hash: string; finished: boolean; snapshot: string; events: EngineResult['events']; /** Um quadro por tick par do trecho, se pedido. */ frames?: string[] }
export interface Play { from: number; every: number; frames: string[]; tick: number; hash: string }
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
  static async open(input: EngineInput, checkpoint?: string, runner = installedRunner()): Promise<EngineSession> {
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
    this.#p.stdin!.write(`CMD ${c.receivedTick} ${c.team} ${c.seq} ${c.type} ${c.a} ${c.b}\n`);
  }
  async advance(to: number, frames = false): Promise<Advance> {
    const r = await this.#ask<Advance>(`ADVANCE ${to}${frames ? ' 1' : ''}\n`);
    this.tick = r.tick; this.hash = r.hash;
    return r;
  }
  /** Quadros de 25 por segundo, do tick atual até `to`. */
  async play(to: number): Promise<Play> {
    const r = await this.#ask<Play>(`PLAY ${to}\n`);
    this.tick = r.tick; this.hash = r.hash;
    return r;
  }
  checkpoint(): Promise<SavedState> { return this.#ask<SavedState>('CHECKPOINT\n'); }
  /** Encerra o processo e espera ele sair. */
  async close(signal: NodeJS.Signals = 'SIGTERM'): Promise<void> {
    if (this.#p.exitCode !== null || this.#p.signalCode !== null || this.#p.pid === undefined) return;
    await new Promise<void>((ok) => { this.#p.once('close', () => ok()); this.#p.kill(signal); });
  }
}
