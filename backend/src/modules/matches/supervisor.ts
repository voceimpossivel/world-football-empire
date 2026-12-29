import type { Db } from '../../platform/db.ts';
import { AppError } from '../../platform/errors.ts';
import type { CommandInput } from './service.ts';
import { LiveMatch, LostMatch, TICK_MS, type Attendance, type LiveOptions } from './live.ts';

export interface SupervisorOptions extends LiveOptions {
  /** Partidas por processo. Provisório: o número certo sai do laboratório de carga. */
  capacity?: number;
  /** 1 é tempo real. Outros valores servem para testes. */
  speed?: number;
  log?: (message: string, e?: unknown) => void;
}

/**
 * Mantém no ar as partidas marcadas por `kickOff`. Assume as que ninguém está simulando, inclusive as que
 * outro processo largou ao cair. Vários processos podem rodar isto contra o mesmo banco.
 */
export class LiveMatches {
  readonly running = new Map<string, LiveMatch>();
  readonly #tasks = new Set<Promise<void>>();
  readonly #o: SupervisorOptions;
  #timer: NodeJS.Timeout | undefined;
  #polling = false;
  #stopped = false;

  readonly db: Db;
  /** Partida que falha seguidamente espera cada vez mais, até um minuto. */
  readonly #failures = new Map<string, { count: number; retryAt: number }>();

  constructor(db: Db, o: SupervisorOptions = {}) { this.db = db; this.#o = o; }

  start(everyMs = 1000): void { this.#timer = setInterval(() => void this.poll(), everyMs); void this.poll(); }

  async poll(): Promise<void> {
    if (this.#polling || this.#stopped) return;
    this.#polling = true;
    try {
      const room = (this.#o.capacity ?? 50) - this.running.size;
      if (room <= 0) return;
      const { rows } = await this.db.query<{ match_id: string }>(
        'SELECT match_id FROM matches.live WHERE owner IS NULL OR lease_until < clock_timestamp() ORDER BY started_at LIMIT $1', [room]);
      for (const { match_id: id } of rows) {
        if (this.#stopped || this.running.has(id) || (this.#failures.get(id)?.retryAt ?? 0) > performance.now()) continue;
        try {
          const live = await LiveMatch.open(this.db, id, this.#o);
          if (this.#stopped) { await live.stop(); return; }
          if (live.recoveries > 0) this.#o.log?.(`partida ${id} retomada do tick ${live.resumedFrom} até ${live.head}, ${live.rejectedCheckpoints} checkpoints recusados`);
          this.running.set(id, live);
          const task = this.#play(live).finally(() => { this.running.delete(id); this.#tasks.delete(task); });
          this.#tasks.add(task);
        } catch (e) {
          if (!(e instanceof AppError && e.code === 'conflict')) this.#failed(id, `partida ${id} não abriu`, e); // conflito: outro processo chegou antes
        }
      }
    } catch (e) { this.#o.log?.('busca de partidas', e); } finally { this.#polling = false; }
  }

  async #play(live: LiveMatch): Promise<void> {
    const t0 = performance.now(), from = live.head, step = TICK_MS / (this.#o.speed ?? 1);
    let nextCheck = 0;
    try {
      while (!live.finished) {
        await new Promise((ok) => setTimeout(ok, Math.max(1, Math.min(100, 5 * step))));
        if (live.failed) throw live.failed;
        // Se o processo atrasar, alcança o relógio em vez de esticar a partida.
        await live.advanceTo(from + Math.floor((performance.now() - t0) / step));
        if (performance.now() >= nextCheck) { nextCheck = performance.now() + 1000; if (await live.checkAttendance()) return; }
      }
      await live.finish();
      this.#failures.delete(live.matchId);
    } catch (e) {
      if (!(e instanceof LostMatch)) this.#failed(live.matchId, `partida ${live.matchId} interrompida no tick ${live.head}`, e);
    } finally { await live.stop(); }
  }

  #failed(id: string, message: string, e: unknown): void {
    const count = (this.#failures.get(id)?.count ?? 0) + 1;
    this.#failures.set(id, { count, retryAt: performance.now() + Math.min(60_000, 500 * 2 ** count) });
    this.#o.log?.(message, e);
  }

  #get(matchId: string): LiveMatch {
    const live = this.running.get(matchId);
    if (!live) throw new AppError('match_server_unavailable');
    return live;
  }
  submit = async (c: CommandInput): Promise<{ seq: number; replayed: boolean }> => this.#get(c.matchId).submit(c);
  attend = async (matchId: string, userId: string, side: 0 | 1): Promise<Attendance> => this.#get(matchId).attend(userId, side);

  /** Solta todas as partidas para que outro processo as assuma sem esperar o prazo. */
  async stop(): Promise<void> {
    this.#stopped = true;
    clearInterval(this.#timer);
    while (this.#polling) await new Promise((ok) => setTimeout(ok, 5));
    await Promise.all([...this.running.values()].map((l) => l.stop()));
    await Promise.all(this.#tasks);
  }
}
