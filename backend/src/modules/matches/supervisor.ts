import { inTx, type Db } from '../../platform/db.ts';
import { AppError } from '../../platform/errors.ts';
import { counter, internalErrors, SERVER_NAME } from '../../platform/metrics.ts';
import { submitCommand, type CommandInput } from './service.ts';
import type { Watcher } from './broadcast.ts';
import { teamSheets, viewer } from './viewer.ts';
import { LiveMatch, LostMatch, TICK_MS, type Attendance, type LiveOptions } from './live.ts';

const resumptions = counter('wfe_match_resumptions_total', 'Partidas retomadas por este processo.');
const rejected = counter('wfe_checkpoints_rejected_total', 'Checkpoints ignorados por corrupção ou versão.');
const failures = counter('wfe_match_failures_total', 'Partidas que falharam ao abrir (open) ou durante a simulação (play).');
const lost = counter('wfe_matches_lost_total', 'Partidas que passaram a outro dono enquanto eram simuladas aqui.');

export interface SupervisorOptions extends LiveOptions {
  /** Partidas por processo. Provisório: o número certo sai do laboratório de carga. */
  capacity?: number;
  /** Conexões para conferir quem assiste. Sem isto, a plateia disputa o banco com a simulação. */
  viewerDb?: Db;
  /** Tempo sem falha para esquecer as anteriores. */
  healthyMs?: number;
  /** Só para testes: multiplica a velocidade de cada partida. */
  speed?: number;
  log?: (message: string, e?: unknown) => void;
}

/**
 * Mantém no ar as partidas marcadas por `kickOff`. Assume as que ninguém está simulando, inclusive as que
 * outro processo largou ao cair. Vários processos podem rodar isto contra o mesmo banco.
 */
export class LiveMatches {
  readonly running = new Map<string, LiveMatch>();
  /** Tick em que o relógio diz que cada partida deveria estar. */
  readonly #due = new Map<LiveMatch, () => number>();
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
        'SELECT match_id FROM matches.live WHERE lease_until < clock_timestamp() AND match_id <> ALL ($2::bigint[]) ORDER BY started_at LIMIT $1',
        [room, [...this.running.keys(), ...[...this.#failures].filter(([, f]) => f.retryAt > performance.now()).map(([id]) => id)]]); // quem espera nova tentativa não ocupa a vaga de outra
      for (const { match_id: id } of rows) {
        if (this.#stopped || this.running.has(id)) continue;
        try {
          const live = await LiveMatch.open(this.db, id, this.#o);
          if (this.#stopped) { await live.stop(); return; }
          rejected.inc({}, live.rejectedCheckpoints);
          if (live.recoveries > 0) resumptions.inc();
          if (live.recoveries > 0) this.#o.log?.(`partida ${id} retomada do tick ${live.resumedFrom} até ${live.head}, ${live.rejectedCheckpoints} checkpoints recusados`);
          this.running.set(id, live);
          const task = this.#play(live).finally(() => { this.running.delete(id); this.#tasks.delete(task); });
          this.#tasks.add(task);
        } catch (e) {
          if (!(e instanceof AppError && e.code === 'conflict')) await this.#failed(id, `partida ${id} não abriu`, e); // conflito: outro processo chegou antes
        }
      }
    } catch (e) { this.#o.log?.('busca de partidas', e); } finally { this.#polling = false; }
  }

  async #play(live: LiveMatch): Promise<void> {
    const started = performance.now();
    let t0 = started, from = live.head, step = TICK_MS / live.speed / (this.#o.speed ?? 1);
    let nextCheck = 0;
    this.#due.set(live, () => (live.paused ? live.head : from + (performance.now() - t0) / step));
    try {
      while (!live.finished) {
        await new Promise((ok) => setTimeout(ok, Math.max(1, Math.min(100, 5 * step * live.speed))));
        if (live.failed) throw live.failed;
        // Se o processo atrasar, alcança o relógio em vez de esticar a partida.
        if (!live.paused) await live.advanceTo(from + Math.floor((performance.now() - t0) / step));
        if (performance.now() - started > (this.#o.healthyMs ?? 30_000)) this.#failures.delete(live.matchId); // andou bem: a próxima falha recomeça a contagem
        // Velocidade nova, parada ou retomada: o relógio recomeça a contar daqui, sem pular nem esperar o que já passou.
        if (performance.now() >= nextCheck) {
          if (await live.syncSpeed() || live.paused) { t0 = performance.now(); from = live.head; step = TICK_MS / live.speed / (this.#o.speed ?? 1); }
          if (live.paused) await live.hold();
        }
        if (performance.now() >= nextCheck) { nextCheck = performance.now() + (live.beforeKickoff ? 200 : 1000); if (await live.checkAttendance()) { this.#failures.delete(live.matchId); return; } }
      }
      await live.finish();
      this.#failures.delete(live.matchId);
    } catch (e) {
      if (!(e instanceof LostMatch)) await this.#failed(live.matchId, `partida ${live.matchId} interrompida no tick ${live.head}`, e, live.head);
      else if (!this.#stopped) lost.inc();
    } finally { this.#due.delete(live); await live.stop(); }
  }

  /** Maior atraso, em segundos de jogo, entre o relógio e o último quadro simulado. O tempo de uma queda não conta: ali o relógio para. */
  lagSeconds(): number { return Math.max(0, ...this.lags()); }
  lags(): number[] { return [...this.#due].map(([l, due]) => (Math.min(due(), l.totalTicks) - (l.last?.tick ?? l.head)) * TICK_MS / 1000); }

  /** Falhas seguidas da partida, que definem a espera; zero depois de um trecho saudável. */
  streak(id: string): number { return this.#failures.get(id)?.count ?? 0; }

  /** Sem `tick`, a partida nem chegou a abrir. */
  async #failed(id: string, message: string, e: unknown, tick?: number): Promise<void> {
    const count = (this.#failures.get(id)?.count ?? 0) + 1;
    this.#failures.set(id, { count, retryAt: performance.now() + Math.min(60_000, 500 * 2 ** count) });
    this.#o.log?.(message, e);
    const phase = tick === undefined ? 'open' : 'play';
    failures.inc({ phase });
    internalErrors.inc({ where: 'matches' });
    // Banco fora do ar costuma ser a própria causa: aí resta a linha de log acima.
    await this.db.query('INSERT INTO matches.failure (match_id, server, phase, tick, message) VALUES ($1,$2,$3,$4,$5)',
      [id, SERVER_NAME, phase, tick ?? null, (e instanceof Error ? e.message : String(e)).slice(0, 500)]).catch((x: unknown) => this.#o.log?.(`falha da partida ${id} não registrada`, x));
  }

  #get(matchId: string): LiveMatch {
    const live = this.running.get(matchId);
    if (!live) throw new AppError('match_server_unavailable');
    return live;
  }
  submit = async (c: CommandInput): Promise<{ seq: number; replayed: boolean }> => {
    const live = this.running.get(c.matchId);
    if (live) return live.submit(c);
    // Partida encerrada não volta: o registro responde se a ordem reenviada chegou a valer. As demais são de outro processo.
    const m = await this.db.query<{ status: string }>('SELECT status FROM matches.match WHERE id = $1', [c.matchId]).catch(() => { throw new AppError('match_server_unavailable'); });
    if (m.rows[0]?.status === 'live') throw new AppError('match_server_unavailable');
    return submitCommand(this.db, c, 0);
  };
  attend = async (matchId: string, userId: string, side: 0 | 1): Promise<Attendance> => this.#get(matchId).attend(userId, side);

  /** Transmite para `w` até ele sair ou a partida acabar aqui. `since` é o último id que ele recebeu. Devolve como sair. */
  watch = async (matchId: string, userId: string, since: string | undefined, w: Watcher): Promise<() => void> => {
    // A permissão vem antes: quem não pode ver um amistoso não descobre nem que ele está no ar.
    const [v, teams] = await inTx(this.#o.viewerDb ?? this.db, async (tx) => { const x = await viewer(tx, matchId, userId); return [x, await teamSheets(tx, x)] as const; });
    if (v.m.status !== 'live') throw new AppError('match_over');
    const live = this.#get(matchId);
    return live.watch(w, v.mine, since, {
      matchId, tickRate: 1000 / TICK_MS, speed: live.speed, times: live.times, pitch: { length: v.m.pitch_length_m, width: v.m.pitch_width_m, surface: v.m.surface }, teams });
  };
  /** Ainda pode assistir do mesmo jeito? Um cargo dado ou tirado muda o que se vê. */
  mayWatch = async (matchId: string, userId: string): Promise<string> => { const v = await inTx(this.#o.viewerDb ?? this.db, (tx) => viewer(tx, matchId, userId)); return v.mine.join(); };
  watchers(): number { return [...this.running.values()].reduce((n, l) => n + l.watchers, 0); }

  /** Solta todas as partidas para que outro processo as assuma sem esperar o prazo. */
  async stop(): Promise<void> {
    this.#stopped = true;
    clearInterval(this.#timer);
    while (this.#polling) await new Promise((ok) => setTimeout(ok, 5));
    await Promise.all([...this.running.values()].map((l) => l.stop()));
    await Promise.all(this.#tasks);
  }
}
