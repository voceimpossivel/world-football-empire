import { randomUUID } from 'node:crypto';
import { inTx, type Db, type Tx } from '../../platform/db.ts';
import { AppError } from '../../platform/errors.ts';
import { audit } from '../../platform/audit.ts';
import { counter, histogram, LATENCY, SERVER_NAME } from '../../platform/metrics.ts';
import { BadCheckpoint, EngineSession, runMatch, type Advance, type EngineCommand } from '../engine/contract.ts';
import { engineInput, lockMatch, requireCoach, saveResult, submitCommand, TIME_OUTS, type CommandInput } from './service.ts';
import { Broadcast, type LiveEvent, type Order, type Watcher } from './broadcast.ts';
import { venuesOf } from '../infrastructure/contract.ts';
import { decide, POLICIES, type Control, type Mode, type RollbackReason } from './policy.ts';

const SAFE = 5;               // ticks entre pontos seguros
export const TICK_MS = 20;
const TICKS_PER_SECOND = 1000 / TICK_MS;
const orders = counter('wfe_orders_total', 'Ordens recebidas: written, replayed (repetida), refused (regra) ou failed (sem confirmação).');
const orderLatency = histogram('wfe_order_write_seconds', 'Tempo até a ordem estar gravada no banco, só das gravadas.', LATENCY);

export interface LiveOptions {
  checkpointEvery?: number;   // ticks
  horizonTicks?: number;      // quanto de futuro é reservado por renovação
  leaseMs?: number;           // sem renovar por este tempo, outro processo pode assumir
  now?: () => number;         // relógio monotônico em ms, só para ausência e ritmo
  halfTimeSeconds?: number;   // parada no intervalo quando os dois lados são de pessoas; 0 não para
  floodSeconds?: number;      // parada na tela quando o campo alaga e há pessoa no jogo; a parada de verdade dura minutos, aqui é encurtada; 0 não para
  kickoffSeconds?: number;    // teto da espera, antes do apito, pelas telas que ainda estão carregando; o servidor do jogo liga, 0 não espera
}
export interface Attendance { tick: number; control: Control; lastSeq: number; snapshot: string | null }
/** Este processo não é mais o dono da partida. Não é erro de jogo: pare e deixe o outro seguir. */
export class LostMatch extends Error {}

const floorTo = (n: number, step: number): number => Math.floor(n / step) * step;

async function playable(tx: Tx, matchId: string): Promise<void> {
  const m = await lockMatch(tx, matchId);
  if (m.status !== 'live') throw new AppError('match_not_live');
  const sides = (await tx.query<{ n: number }>('SELECT count(*)::int n FROM matches.lineup WHERE match_id = $1 AND roster_index < 11 GROUP BY side', [matchId])).rows;
  if (sides.length !== 2 || sides.some((x) => x.n !== 11)) throw new Error(`match ${matchId}: lineup is not complete`); // nunca abriria
}
/** Marca a partida para ser simulada ao vivo. Um processo com `LiveMatches` a assume em seguida. */
export function kickOff(db: Db, matchId: string): Promise<void> {
  return inTx(db, async (tx) => {
    await playable(tx, matchId);
    await tx.query('INSERT INTO matches.live (match_id) VALUES ($1) ON CONFLICT DO NOTHING', [matchId]);
  });
}
/** Partida do calendário com hora marcada. Se não terminar em `graceSeconds` além da duração dela, `concludeOverdue` a encerra. */
export async function scheduleKickOff(tx: Tx, k: { matchId: string; at: Date; speed: number; graceSeconds: number }): Promise<void> {
  await playable(tx, k.matchId);
  await tx.query(`INSERT INTO matches.kickoff (match_id, kickoff_at, speed, deadline_at) SELECT id, $2::timestamptz, $3::int, $2::timestamptz + ((half_seconds * (2.5 + CASE WHEN extra_time THEN 0.9 ELSE 0 END) + CASE WHEN shootout THEN 1800 ELSE 0 END) / $3::int + $4) * interval '1 s' FROM matches.match WHERE id = $1`, [k.matchId, k.at, k.speed, k.graceSeconds]);
  await tx.query('INSERT INTO matches.live (match_id, lease_until) VALUES ($1, $2)', [k.matchId, k.at]); // até lá, ninguém pode assumi-la
}

export class LiveMatch {
  readonly owner = randomUUID();
  /** Checkpoints ignorados por corrupção ou versão, ao abrir. */
  rejectedCheckpoints = 0;
  resumedFrom = 0;
  recoveries = 0;
  head = 0;                   // tick até onde a simulação já foi ou está indo
  last: Advance | undefined;
  mode: Mode = 'friendly';
  /** Quantas vezes mais rápido que o tempo real. Igual para os dois lados; só o mundo de uma pessoa a muda com o jogo andando. */
  speed = 1;
  /** Parada a pedido: o relógio não anda. */
  paused = false;
  /** A velocidade marcada para o jogo. */
  #booked = 1;
  get times(): number { return this.speed / this.#booked; }
  /** Intervalos pedidos, antes de multiplicados pela velocidade. */
  #base = { checkpointEvery: 500, horizonTicks: 100 };
  /** A velocidade mudou e a transmissão ainda não disse. */
  #announce = false;
  control: [Control, Control] = ['human', 'human'];
  #o: Required<LiveOptions>;
  readonly #writes = new Map<Promise<unknown>, number>(); // comandos sendo gravados, com o tick que terão
  #horizon = 0;
  #bothHuman = false;
  #halt = 0;                  // segundos de parada a gravar ao fim deste trecho
  #flood: number | null = null; // tick em que o campo alagado para o jogo
  #floodAfterHalf: number | null = null; // no segundo tempo, ticks depois do apito do intervalo: antes dele não se sabe o tick
  #timeOuts = '';
  #kickoff = '';
  #holding = false;
  #released = false;
  #replayTo = 0; // numa retomada, o que já tinha sido reservado não para de novo
  #session!: EngineSession;
  #seen: [number | null, number | null] = [null, null];
  #queue: Promise<unknown> = Promise.resolve();
  #failed: Error | undefined;
  readonly #orders = new Map<string, Order>();
  #air = new Broadcast('0', [], this.#orders);
  #told = 0;                  // eventos já contados
  #unsaved: (LiveEvent & { ordinal: number })[] = [];

  readonly db: Db;
  readonly matchId: string;

  private constructor(db: Db, matchId: string, o: LiveOptions) {
    this.db = db;
    this.matchId = matchId;
    this.#o = { checkpointEvery: 500, horizonTicks: 100, leaseMs: 5000, now: () => performance.now(), halfTimeSeconds: 30, floodSeconds: 15, kickoffSeconds: 0, ...o };
    if (this.#o.checkpointEvery % SAFE || this.#o.horizonTicks % SAFE) throw new Error('intervals must be multiples of a safe point');
  }
  get totalTicks(): number { return this.#session.totalTicks; }
  get finished(): boolean { return this.head >= this.totalTicks; }
  get failed(): Error | undefined { return this.#failed; }

  /** Assume a partida: último checkpoint válido + registro de comandos, refeitos até o horizonte já publicado. */
  static async open(db: Db, matchId: string, o: LiveOptions = {}): Promise<LiveMatch> {
    const live = new LiveMatch(db, matchId, o);
    const { input, saved, rules, epoch, past } = await inTx(db, async (tx) => {
      const m = await lockMatch(tx, matchId);
      if (m.status !== 'live') throw new AppError('match_not_live');
      const row = (await tx.query<{ horizon: string; recoveries: number }>(
        `UPDATE matches.live SET owner = $2, server = $4, lease_until = clock_timestamp() + $3 * interval '1 ms', recoveries = recoveries + 1
         WHERE match_id = $1 AND lease_until < clock_timestamp() RETURNING horizon, recoveries`, [matchId, live.owner, live.#o.leaseMs, SERVER_NAME])).rows[0];
      if (!row) throw new AppError('conflict');
      live.#horizon = Number(row.horizon);
      live.recoveries = row.recoveries;
      const booked = (await tx.query<{ speed: number }>('SELECT speed FROM matches.kickoff WHERE match_id = $1', [matchId])).rows[0];
      // Jogo do calendário vai até o fim mesmo sem ninguém: a história do mundo não depende de quem apareceu.
      live.mode = m.edition_id === null && !booked ? 'friendly' : 'competitive';
      const asked = (await tx.query<{ speed: number | null }>('SELECT speed FROM matches.live WHERE match_id = $1', [matchId])).rows[0]!.speed;
      live.#base = { checkpointEvery: live.#o.checkpointEvery, horizonTicks: live.#o.horizonTicks };
      live.#booked = booked?.speed ?? 1;
      live.#pace(asked ?? live.#booked);
      const sides = await tx.query<{ side: 0 | 1; human: boolean; control: Control | null }>(
        `SELECT s.side, c.control = 'human' human, (SELECT x.control FROM matches.control_change x WHERE x.match_id = $1 AND x.side = s.side ORDER BY id DESC LIMIT 1) control
         FROM matches.match m JOIN calendar.fixture f ON f.id = m.fixture_id CROSS JOIN (VALUES (0), (1)) s(side)
         JOIN clubs.team t ON t.id = CASE s.side WHEN 0 THEN f.home_team_id ELSE f.away_team_id END JOIN clubs.club c ON c.id = t.club_id WHERE m.id = $1`, [matchId]);
      for (const s of sides.rows) {
        live.control[s.side] = s.human ? s.control ?? 'human' : 'autopilot';
        // Depois de uma queda nossa, quem estava presente recebe o prazo inteiro de novo para reconectar.
        const away = live.control[s.side] === 'autopilot' ? POLICIES[live.mode].autopilotAfterMs : 0;
        live.#seen[s.side] = s.human ? live.#o.now() - away : null;
      }
      live.#bothHuman = sides.rows.every((s) => s.human);
      // Campo alagado: o minuto vem do estádio do jogo. Não mexe no motor nem nos ticks, só segura o relógio ali.
      const stop = sides.rows.some((s) => s.human) && live.#o.floodSeconds > 0 ? (await venuesOf(tx, [m.fixture_id])).get(m.fixture_id)?.weather.stop : null;
      if (stop) {
        if (stop.at * 60 <= m.half_seconds) live.#flood = Math.max(2 * SAFE, stop.at * 60 * TICKS_PER_SECOND); // a tela espera o atraso do começo no tick 10
        else live.#floodAfterHalf = (stop.at * 60 - m.half_seconds) * TICKS_PER_SECOND;
      }
      // Antes do apito, espera as telas avisarem que o estádio está pronto: um lado sem pessoa já conta como pronto.
      if (live.#horizon === 0 && live.#o.kickoffSeconds > 0 && sides.rows.some((s) => s.human)) {
        const bots = sides.rows.reduce((n, s) => n | (s.human ? 0 : 1 << s.side), 0);
        live.paused = (await tx.query<{ waiting: boolean }>(
          `UPDATE matches.live SET ready = CASE WHEN (coalesce(ready, 0) | $2::int) = 3 THEN NULL ELSE coalesce(ready, 0) | $2::int END,
             paused_until = CASE WHEN (coalesce(ready, 0) | $2::int) = 3 THEN NULL ELSE clock_timestamp() + make_interval(secs => $3::int) END
           WHERE match_id = $1 RETURNING coalesce(paused_until > clock_timestamp(), false) waiting`, [matchId, bots, live.#o.kickoffSeconds])).rows[0]!.waiting;
      }
      return {
        input: await engineInput(tx, m), rules: m.engine_rules_version,
        saved: (await tx.query<{ tick: number; hash: string; state: Buffer }>('SELECT tick::int, hash, state FROM matches.checkpoint WHERE match_id = $1 ORDER BY tick DESC', [matchId])).rows,
        epoch: (await tx.query<{ id: string }>('SELECT coalesce(max(id), 0) id FROM matches.rollback WHERE match_id = $1', [matchId])).rows[0]!.id,
        past: (await tx.query<LiveEvent & { checkpoint_tick: number }>('SELECT tick::int, type, team, seq, detail, checkpoint_tick::int FROM matches.live_event WHERE match_id = $1 ORDER BY ordinal', [matchId])).rows,
      };
    });
    for (const c of input.commands) live.#orders.set(`${c.team}.${c.seq}`, c);
    // As trocas da comissão não vão ao motor de antemão: só na hora, porque uma ordem da pessoa as cancela.
    const helpers = new Set((await db.query<{ k: string }>(`SELECT side || '.' || seq k FROM matches.command WHERE match_id = $1 AND helper`, [matchId])).rows.map((r) => r.k));
    live.#later = input.commands.filter((c) => helpers.has(`${c.team}.${c.seq}`));
    try {
      // Toda partida tem lances desde o apito inicial. Checkpoint sem nenhum é de antes de eles serem guardados: refaz do início.
      for (const c of [...(past.length ? saved : []), undefined]) {
        try {
          const s = await EngineSession.open(input, c?.state.toString('hex'));
          live.#session = s;
          if (c && (s.hash !== c.hash || s.tick !== c.tick)) { await s.close(); throw new BadCheckpoint('stored hash differs'); }
          break;
        } catch (e) {
          if (!c || !(e instanceof BadCheckpoint)) throw e;
          live.rejectedCheckpoints++;
        }
      }
      if (live.#session.rulesVersion !== rules) throw new Error(`engine rules ${live.#session.rulesVersion}, match expects ${rules}`);
      live.head = live.resumedFrom = live.#session.tick;
      const known = past.filter((e) => e.checkpoint_tick <= live.resumedFrom).map(({ checkpoint_tick: _, ...e }) => e);
      live.#air = new Broadcast(epoch, known, live.#orders);
      live.#told = known.length;
      for (const e of known) live.#afterHalf(e);
      for (const c of input.commands) if (Number(c.receivedTick) >= live.head - SAFE && !helpers.has(`${c.team}.${c.seq}`)) live.#session.send(c);
      live.#later = live.#later.filter((c) => Number(c.receivedTick) >= live.head - SAFE);
      live.#replayTo = live.#horizon;
      live.#tell(await live.#session.advance(live.head)); // quadro atual, mesmo sem nada a refazer
      await live.advanceTo(live.#horizon);
      return live;
    } catch (e) {
      await live.stop();
      throw e;
    }
  }

  /** Os mesmos intervalos em tempo real: jogo mais rápido não escreve mais vezes no banco. */
  #pace(speed: number): void {
    this.speed = speed;
    this.#o = { ...this.#o, checkpointEvery: this.#base.checkpointEvery * speed, horizonTicks: this.#base.horizonTicks * speed };
  }
  /** Esperando as telas para apitar: quem roda a partida confere mais vezes, para não somar espera à de quem joga. */
  get beforeKickoff(): boolean { return this.paused && this.#horizon === 0; }
  /** Aplica a velocidade e a parada gravadas, se alguém as mudou. Devolve true quando algo mudou. */
  async syncSpeed(): Promise<boolean> {
    const row = (await this.db.query<{ speed: number | null; paused: boolean }>(
      'SELECT speed, coalesce(paused_until > clock_timestamp(), false) paused FROM matches.live WHERE match_id = $1 AND owner = $2', [this.matchId, this.owner])).rows[0];
    if (!row) return false;
    const flipped = row.paused !== this.paused;
    this.paused = row.paused;
    if (this.#holding && !row.paused) { this.#holding = false; this.#released = true; }
    if (this.#bothHuman) await this.#syncTimeOuts(this.db);
    if (this.#kickoff || (row.paused && this.#horizon === 0)) await this.#syncKickoff(row.paused);
    if (!row.speed || row.speed === this.speed) return flipped;
    await this.#run(async () => { this.#pace(row.speed!); this.#announce = true; });
    return true;
  }
  /** Enquanto o apito espera, as telas mostram quem já está pronto. */
  async #syncKickoff(waiting: boolean): Promise<void> {
    const r = waiting ? (await this.db.query<{ ready: number; seconds: number }>(
      `SELECT coalesce(ready, 0) ready, greatest(0, coalesce(ceil(extract(epoch FROM paused_until - clock_timestamp())), 0))::int seconds FROM matches.live WHERE match_id = $1`, [this.matchId])).rows[0] : undefined;
    const key = r ? String(r.ready) : '';
    if (key === this.#kickoff) return;
    this.#kickoff = key;
    this.#air.kickoff(r ? { ready: [(r.ready & 1) !== 0, (r.ready & 2) !== 0], seconds: r.seconds } : null, this.head, this.control);
  }

  /** Quantas pausas sobram a cada lado e quem está com o jogo parado; avisa as telas quando muda. */
  async #syncTimeOuts(db: Db): Promise<void> {
    const t = (await db.query<{ home: number; away: number; by: 0 | 1 | null; seconds: number }>(
      `SELECT home_time_outs home, away_time_outs away, time_out_side by, greatest(0, coalesce(ceil(extract(epoch FROM paused_until - clock_timestamp())), 0))::int seconds FROM matches.live WHERE match_id = $1`, [this.matchId])).rows[0];
    if (!t) return;
    const by = t.by !== null && t.seconds > 0 ? (t.by ? 'away' : 'home') : null, key = `${t.home}.${t.away}.${by}`;
    if (key === this.#timeOuts) return;
    this.#timeOuts = key;
    this.#air.timeOuts({ left: [TIME_OUTS - t.home, TIME_OUTS - t.away], by, seconds: by ? t.seconds : 0 }, this.head, this.control);
  }

  /** Parada, a partida não grava checkpoint: a posse se renova por aqui, para outro servidor não assumir. */
  hold(): Promise<void> {
    return this.#run(async () => { await inTx(this.db, (tx) => this.#fence(tx)); this.#air.ping(); });
  }

  #run<T>(work: () => Promise<T>): Promise<T> {
    const p = this.#queue.then(async () => {
      if (this.#failed) throw this.#failed;
      try { return await work(); } catch (e) { this.#failed ??= e as Error; throw e; }
    });
    this.#queue = p.catch(() => {});
    return p;
  }

  /** Simula até o tick pedido. Pode ser chamado de novo antes de terminar: as chamadas entram em fila. */
  advanceTo(target: number): Promise<void> {
    return this.#run(async () => {
      const wanted = floorTo(target, SAFE);
      // A duração cresce durante o jogo: acréscimos, prorrogação e pênaltis só se conhecem quando chegam.
      for (let goal; this.head < (goal = Math.min(wanted, this.totalTicks));) {
        if (this.head >= this.#horizon) await this.#reserve();
        const flood = this.#flood !== null && this.#flood > Math.max(this.head, this.#replayTo) ? this.#flood : Infinity;
        const next = Math.min(goal, this.#horizon, floorTo(this.head, this.#o.checkpointEvery) + this.#o.checkpointEvery, flood);
        // Nenhum tick passa por cima de uma ordem que ainda está sendo gravada.
        const block = [...this.#writes].filter(([, tick]) => tick < next).map(([p]) => p);
        if (block.length) { await Promise.allSettled(block); if (this.#failed) throw this.#failed; continue; }
        this.#later = this.#later.filter((c) => { if (Number(c.receivedTick) >= next) return true; this.#session.send(c); return false; });
        this.head = next; // daqui em diante, novas ordens recebem tick depois deste trecho
        const a = await this.#session.advance(next, this.#air.size > 0);
        if (next === flood) this.#halt = this.#o.floodSeconds;
        this.#tell(a);
        if (next % this.#o.checkpointEvery === 0 && !a.finished) await this.#checkpoint();
        if (this.#halt) { await this.#stopClock(); break; }
      }
    });
  }

  /** O primeiro tempo tem acréscimos: o minuto do segundo só vira tick quando o intervalo chega. */
  #afterHalf(e: { type: string; tick: number }): void {
    if (e.type === 'half_time' && this.#floodAfterHalf !== null) this.#flood = e.tick + this.#floodAfterHalf;
  }

  #tell(a: Advance): void {
    this.last = a;
    for (const e of a.events) { this.#unsaved.push({ ...e, ordinal: this.#told++ }); this.#afterHalf(e); }
    const hold = this.#bothHuman && a.events.some((e) => e.type === 'half_time' && e.tick > this.#replayTo) ? this.#o.halfTimeSeconds : 0;
    this.#halt ||= hold;
    this.#air.push(a, this.control, this.#announce ? { speed: this.speed, times: this.times } : undefined, hold || (this.#released ? 0 : undefined));
    this.#announce = this.#released = false;
  }

  /** Intervalo entre duas pessoas, ou campo alagado: o relógio para, e o prazo anda junto. */
  async #stopClock(): Promise<void> {
    const seconds = this.#halt;
    this.#halt = 0;
    const r = await this.db.query(`UPDATE matches.live SET paused_until = clock_timestamp() + make_interval(secs => $3::int), paused_seconds = paused_seconds + $3::int, ready = 0, time_out_side = NULL WHERE match_id = $1 AND owner = $2`,
      [this.matchId, this.owner, seconds]);
    if (!r.rowCount) throw new LostMatch(`match ${this.matchId} has another owner`);
    this.paused = this.#holding = true;
  }

  async #reserve(): Promise<void> {
    const to = Math.min(this.head + this.#o.horizonTicks, this.totalTicks);
    const r = await this.db.query(
      `UPDATE matches.live SET horizon = greatest(horizon, $3), lease_until = clock_timestamp() + $4 * interval '1 ms' WHERE match_id = $1 AND owner = $2`,
      [this.matchId, this.owner, to, this.#o.leaseMs]);
    if (!r.rowCount) throw new LostMatch(`match ${this.matchId} has another owner`);
    this.#horizon = to;
  }
  async #checkpoint(): Promise<void> {
    const s = await this.#session.checkpoint();
    const r = await this.db.query(
      `WITH m AS (SELECT id FROM matches.match WHERE id = $1 FOR KEY SHARE), -- a mesma ordem de travas do rollback: partida, depois live
       mine AS (SELECT match_id FROM matches.live WHERE match_id = (SELECT id FROM m) AND owner = $2 FOR SHARE), told AS (
         INSERT INTO matches.live_event SELECT match_id, e.ordinal, $3, e.tick, e.type, e.team, e.seq, e.detail
         FROM mine, jsonb_to_recordset($6::jsonb) e(ordinal int, tick bigint, type text, team smallint, seq int, detail text)
         ON CONFLICT (match_id, ordinal) DO UPDATE SET checkpoint_tick = least(live_event.checkpoint_tick, excluded.checkpoint_tick))
       INSERT INTO matches.checkpoint (match_id, tick, hash, state) SELECT match_id, $3, $4, $5 FROM mine
       ON CONFLICT (match_id, tick) DO UPDATE SET hash = excluded.hash, state = excluded.state`,
      [this.matchId, this.owner, s.tick, s.hash, Buffer.from(s.checkpoint, 'hex'), JSON.stringify(this.#unsaved)]);
    if (!r.rowCount) throw new LostMatch(`match ${this.matchId} has another owner`);
    this.#unsaved = [];
  }

  /** Grava a ordem no banco antes de simulá-la. O treinador só recebe a confirmação depois disso. */
  async submit(c: CommandInput): Promise<{ seq: number; replayed: boolean }> {
    const t0 = performance.now();
    try {
      const ack = await this.#submit(c);
      orders.inc({ result: ack.replayed ? 'replayed' : 'written' });
      if (!ack.replayed) orderLatency.observe((performance.now() - t0) / 1000);
      return ack;
    } catch (e) {
      orders.inc({ result: e instanceof AppError && e.code !== 'match_server_unavailable' ? 'refused' : 'failed' });
      throw e;
    }
  }
  /** Poucas ordens da mesma partida no banco ao mesmo tempo: elas esperam umas pelas outras e não podem ocupar todas as conexões. */
  async #submit(c: CommandInput): Promise<{ seq: number; replayed: boolean }> {
    if (this.#waiting.length >= 100) throw new AppError('match_server_unavailable');
    if (this.#sending >= 3) await new Promise<void>((ok) => this.#waiting.push(ok)); else this.#sending++;
    try { return await this.#write(c); } finally { const next = this.#waiting.shift(); if (next) next(); else this.#sending--; }
  }
  /** Ordens da comissão que ainda não chegaram à hora. */
  #later: EngineCommand[] = [];
  #sending = 0;
  readonly #waiting: (() => void)[] = [];
  async #write(c: CommandInput): Promise<{ seq: number; replayed: boolean }> {
    if (this.#failed) throw new AppError('match_server_unavailable');
    // Confere o cargo antes de reservar o tick: a simulação espera a gravação, e estranhos não podem segurá-la.
    // A gravação confere de novo, na mesma transação, porque o cargo pode cair entre uma coisa e outra.
    await inTx(this.db, (tx) => requireCoach(tx, c.matchId, c.side, c.userId)).catch((e: unknown) => { throw e instanceof AppError ? e : new AppError('match_server_unavailable'); });
    if (this.#failed) throw new AppError('match_server_unavailable');
    const tick = this.head + SAFE;
    const write: Promise<{ seq: number; replayed: boolean }> = submitCommand(this.db, c, tick, this.owner, this.totalTicks).then((ack) => {
      if (!ack.replayed) this.#orders.set(`${c.side}.${ack.seq}`, c);
      if (!ack.replayed) this.#later = this.#later.filter((x) => x.team !== c.side || Number(x.receivedTick) < tick);
      if (!ack.replayed) this.#session.send({ receivedTick: String(tick), team: c.side, seq: ack.seq, type: c.type, a: c.a, b: c.b ?? 0 } satisfies EngineCommand);
      return ack;
    }).finally(() => this.#writes.delete(write));
    this.#writes.set(write, tick);
    try {
      const ack = await write;
      // A ordem já vale: um problema ao anotar a presença derruba a sessão, não a confirmação.
      await this.#present(c.side).catch((e: Error) => { this.#failed ??= e; });
      return ack;
    } catch (e) {
      // Erro de regra: nada foi gravado. Qualquer outro deixa dúvida, e só o banco sabe a resposta: abandona e retoma.
      if (!(e instanceof AppError)) this.#failed ??= e as Error;
      throw e instanceof AppError ? e : new AppError('match_server_unavailable');
    }
  }

  /** Sinal de vida e reconexão: devolve onde a partida está e a última ordem registrada do lado. */
  async attend(userId: string, side: 0 | 1): Promise<Attendance> {
    if (this.#failed) throw new AppError('match_server_unavailable');
    const lastSeq = await inTx(this.db, async (tx) => {
      await requireCoach(tx, this.matchId, side, userId);
      return (await tx.query<{ n: number }>('SELECT coalesce(max(seq), 0) n FROM matches.command WHERE match_id = $1 AND side = $2', [this.matchId, side])).rows[0]!.n;
    });
    // Sem conseguir anotar a troca de controle, a sessão não serve mais: retoma-se a partir do banco.
    await this.#present(side).catch((e: Error) => { this.#failed ??= e; throw new AppError('match_server_unavailable'); });
    return { tick: this.last?.tick ?? this.head, control: this.control[side], lastSeq, snapshot: this.last?.snapshot ?? null };
  }
  /** Passa a transmitir para `w`. Só sai o que já está garantido no banco: nada mostrado aqui muda depois de uma queda. */
  async watch(w: Watcher, mine: readonly [boolean, boolean], since: string | undefined, info: object): Promise<() => void> {
    // Entra entre dois avanços: no meio de um, que já foi pedido sem quadros, faltaria um pedaço.
    try {
      return await this.#run(async () => this.#air.join(w, mine, since, { tick: this.last!.tick, snapshot: this.last!.snapshot, control: this.control, ...(this.last!.possession ? { possession: this.last!.possession, energy: this.last!.energy! } : {}) }, { ...info, totalTicks: this.totalTicks }));
    } catch { throw new AppError('match_server_unavailable'); }
  }
  get watchers(): number { return this.#air.size; }

  async #present(side: 0 | 1): Promise<void> {
    if (this.#seen[side] === null) return;
    this.#seen[side] = this.#o.now();
    await this.checkAttendance();
  }

  /** Aplica a política de ausência. Devolve true se a partida foi encerrada sem resultado. */
  async checkAttendance(): Promise<boolean> {
    const now = this.#o.now();
    const d = decide(this.mode, this.#seen.map((s) => (s === null ? null : now - s)) as [number | null, number | null]);
    for (const side of [0, 1] as const) {
      if (this.#seen[side] === null || d.control[side] === this.control[side]) continue;
      this.control[side] = d.control[side];
      await this.db.query('INSERT INTO matches.control_change (match_id, side, tick, control) VALUES ($1,$2,$3,$4)', [this.matchId, side, this.head, d.control[side]]);
    }
    if (d.void) await this.#run(() => inTx(this.db, async (tx) => {
      await this.#fence(tx);
      await tx.query(`UPDATE matches.match SET status = 'void' WHERE id = $1`, [this.matchId]);
      await this.#cleanup(tx);
    }));
    if (d.void) this.#air.end('void', null);
    return d.void;
  }

  async #fence(tx: Tx) {
    const m = await lockMatch(tx, this.matchId);
    // Renova o prazo: refazer a partida para oficializá-la pode demorar mais que ele.
    if (!(await tx.query(`UPDATE matches.live SET lease_until = clock_timestamp() + $3 * interval '1 ms' WHERE match_id = $1 AND owner = $2`, [this.matchId, this.owner, this.#o.leaseMs])).rowCount) throw new LostMatch(`match ${this.matchId} has another owner`);
    return m;
  }
  async #cleanup(tx: Tx): Promise<void> {
    await tx.query('DELETE FROM matches.checkpoint WHERE match_id = $1', [this.matchId]);
    await tx.query('DELETE FROM matches.live_event WHERE match_id = $1', [this.matchId]);
    await tx.query('DELETE FROM matches.live WHERE match_id = $1', [this.matchId]);
  }

  /**
   * Oficializa o resultado. A partida é refeita inteira a partir do registro e precisa dar o mesmo hash
   * do que foi mostrado ao vivo; se não der, nada é gravado e a partida fica aberta para investigação.
   */
  finish(): Promise<{ hash: string }> {
    return this.#run(async () => {
      if (!this.last?.finished) throw new Error('match is not over');
      const shown = this.last.hash;
      const r = await runMatch(await inTx(this.db, async (tx) => engineInput(tx, await this.#fence(tx))));
      const done = await inTx(this.db, async (tx) => {
        const m = await this.#fence(tx);
        if (r.hash !== shown) throw new Error(`match ${this.matchId}: live result ${shown} is not reproduced by the log (${r.hash})`);
        await saveResult(tx, m, r);
        await this.#cleanup(tx);
        return { hash: r.hash };
      });
      this.#air.end('completed', done.hash);
      return done;
    });
  }

  /** Solta a partida sem encerrá-la; outro processo pode assumir na hora. */
  async stop(): Promise<void> {
    this.#failed ??= new LostMatch('stopped');
    await this.#queue;
    this.#air.close();
    await this.#session?.close();
    await this.db.query('UPDATE matches.live SET owner = NULL, lease_until = now() WHERE match_id = $1 AND owner = $2', [this.matchId, this.owner]).catch(() => {});
  }
}

/**
 * Volta a partida a um checkpoint e abre mão do que veio depois. É decisão de operação, nunca do treinador:
 * uma queda se resolve com a retomada, que não perde nada. As ordens do trecho desfeito deixam de valer,
 * mas continuam no registro. Quem estiver simulando perde a partida, e o supervisor a reabre no ponto novo.
 */
export function rollback(db: Db, r: { matchId: string; toTick: number; reason: RollbackReason; note: string; actorUserId: string }): Promise<{ tick: number; voided: number }> {
  return inTx(db, async (tx) => {
    const m = await lockMatch(tx, r.matchId);
    if (m.status !== 'live') throw new AppError('match_not_live');
    if (!POLICIES[m.edition_id === null ? 'friendly' : 'competitive'].rollbackReasons.includes(r.reason)) throw new AppError('forbidden');
    const live = (await tx.query<{ horizon: number }>('SELECT horizon::int FROM matches.live WHERE match_id = $1', [r.matchId])).rows[0];
    if (!live) throw new AppError('match_not_live');
    if (r.toTick > live.horizon) throw new AppError('invalid_request', ['toTick']);
    const tick = (await tx.query<{ tick: number }>('SELECT coalesce(max(tick), 0)::int tick FROM matches.checkpoint WHERE match_id = $1 AND tick <= $2', [r.matchId, r.toTick])).rows[0]!.tick;
    const id = (await tx.query<{ id: string }>(
      'INSERT INTO matches.rollback (match_id, from_tick, to_tick, reason, note, actor_user_id) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id', [r.matchId, live.horizon, tick, r.reason, r.note, r.actorUserId])).rows[0]!.id;
    // O plano do treinador da IA foi declarado antes do apito e continua valendo: quem volta no tempo é a partida, não ele.
    const voided = (await tx.query(
      `INSERT INTO matches.command_void SELECT match_id, side, seq, $3 FROM matches.command WHERE match_id = $1 AND received_tick >= $2 AND user_id IS NOT NULL ON CONFLICT DO NOTHING`, [r.matchId, tick, id])).rowCount!;
    await tx.query('DELETE FROM matches.checkpoint WHERE match_id = $1 AND tick > $2', [r.matchId, tick]);
    await tx.query('DELETE FROM matches.live_event WHERE match_id = $1 AND checkpoint_tick > $2', [r.matchId, tick]);
    await tx.query('UPDATE matches.live SET owner = NULL, lease_until = now(), horizon = $2 WHERE match_id = $1', [r.matchId, tick]);
    await audit(tx, r.actorUserId, 'match.rollback', `match:${r.matchId}`, { fromTick: live.horizon, toTick: tick, reason: r.reason, voided });
    return { tick, voided };
  });
}
