import { inTx, type Db, type Tx } from '../../platform/db.ts';
import { AppError } from '../../platform/errors.ts';
import { concludeOverdue, scheduleKickOff } from '../../modules/matches/contract.ts';
import { lockUniverse, markOpened, pacedUniverses, paceFailed, paceHealthy, paceState, skipMissed, type UniverseClock } from '../../modules/world/contract.ts';
import { lockWorld, moveOn, overdueWorlds, privateWorld, resultOnlyClubs } from '../../modules/permissions/contract.ts';
import { ASIDE_AFTER, partOf } from './aside.ts';
import { haltOnNews, watchAdvance } from '../happenings.ts';
import { closeDay, openDay, playDay, playResultsFirst } from './clock.ts';

export interface PacerOptions {
  /** Partidas da IA simultâneas, por universo. */
  parallel?: number;
  /** Além da duração, quanto uma partida ao vivo pode atrasar antes de ser concluída sem servidor. */
  graceSeconds?: number;
  /** Universos processados ao mesmo tempo. */
  universes?: number;
  onError?: (where: string, e: unknown) => void;
}
/** busy: outro servidor está cuidando dele. waiting: só falta terminar uma partida ao vivo. */
export type Step = 'idle' | 'busy' | 'skipped' | 'opened' | 'waiting' | 'closed';

/**
 * Faz o que estiver na hora em um universo com ritmo, no máximo um dia. Pode ser interrompido em qualquer ponto e repetido:
 * o que foi feito está no banco, e o relógio do universo recusa ser avançado duas vezes.
 */
export async function stepUniverse(db: Db, universeId: string, o: PacerOptions = {}): Promise<Step> {
  // Trava da conexão, não da transação: vale pelo dia inteiro e some sozinha se o servidor cair. Mesmo que ela se perca, dois servidores não estragam o dia.
  const guard = await db.connect(), key = `wfe.pace:${universeId}`;
  let clean = false;
  try {
    if (!(await guard.query<{ ok: boolean }>('SELECT pg_try_advisory_lock(hashtextextended($1, 0)) ok', [key])).rows[0]!.ok) { clean = true; return 'busy'; }
    try { return await step(db, universeId, o); } finally { clean = await guard.query('SELECT pg_advisory_unlock(hashtextextended($1, 0))', [key]).then(() => true, () => false); }
  } finally { guard.release(!clean); }
}

async function step(db: Db, id: string, o: PacerOptions): Promise<Step> {
  const s = await paceState(db, id);
  if (!s) return 'idle';
  let done: Step = 'idle', u: UniverseClock;
  if (!s.opened) {
    if (s.paused || !s.openDue) return 'idle';
    if (s.missed) { await inTx(db, (tx) => skipMissed(tx, id)); return 'skipped'; }
    await watchAdvance(db, id);
    await playResultsFirst(db, id, (tx, clock) => resultOnlyClubs(tx, clock.id, clock.day));
    try { u = await openDay(db, id, (tx, clock) => bookLive(tx, clock, o.graceSeconds ?? 600)); } catch (e) {
      if (e instanceof AppError && e.code === 'conflict') return 'idle'; // pausado ou aberto entre a leitura e a trava
      throw e;
    }
    done = 'opened';
  } else u = await inTx(db, (tx) => lockUniverse(tx, id));
  await playDay(db, u, o.parallel);

  const { rows: live } = await db.query<{ id: string; overdue: boolean }>(
    `SELECT m.id, k.deadline_at + coalesce(l.paused_seconds, 0) * interval '1 s' <= clock_timestamp() overdue
     FROM matches.match m JOIN matches.kickoff k ON k.match_id = m.id JOIN calendar.fixture f ON f.id = m.fixture_id LEFT JOIN matches.live l ON l.match_id = m.id
     WHERE f.universe_id = $1 AND f.world_day = $2 AND m.status = 'live' ORDER BY m.id`, [u.id, u.day]);
  for (const m of live) if (m.overdue) await concludeOverdue(db, m.id);
  const now = (await paceState(db, id))!;
  if (now.paused || !now.closeDue) return done;
  if (live.some((m) => !m.overdue)) return 'waiting';
  await closeDay(db, u, { aside: s.failures >= ASIDE_AFTER });
  await haltOnNews(db, u);
  return 'closed';
}

/**
 * Marca a hora das partidas em que alguma equipe principal de clube de pessoa joga; as de base são jogadas na hora, com as outras.
 * Com mais de um horário, elas se dividem por igual, para um amigo poder ver o jogo do outro; e clube que joga duas vezes no dia não o faz na mesma hora.
 */
async function bookLive(tx: Tx, u: UniverseClock, graceSeconds: number): Promise<void> {
  // No solo não há quem esperar: o apito já aguarda a tela carregar, e a espera marcada é só para a partida abrir.
  const solo = (await privateWorld(tx, u.id))?.mode === 'solo';
  const { kickoffs, speed } = await markOpened(tx, u, solo ? 3 : undefined);
  const { rows } = await tx.query<{ id: string; clubs: string[] }>(
    `SELECT m.id, array_agg(c.id::text ORDER BY c.id) clubs FROM matches.match m JOIN calendar.fixture f ON f.id = m.fixture_id
     JOIN clubs.team t ON t.id IN (f.home_team_id, f.away_team_id) JOIN clubs.team_category k ON k.code = t.category JOIN clubs.club c ON c.id = t.club_id
     WHERE f.universe_id = $1 AND f.world_day = $2 AND m.status = 'live' AND k.max_age IS NULL AND c.control = 'human' GROUP BY m.id ORDER BY m.id`, [u.id, u.day]);
  // Sem hora marcada, a partida é jogada na hora, como as da inteligência artificial. Basta um dono querer assistir para ela passar ao vivo.
  const skip = await resultOnlyClubs(tx, u.id, u.day);
  const slots = kickoffs.map((at) => ({ at, games: 0, clubs: new Set<string>() }));
  for (const m of rows.filter((x) => !x.clubs.every((c) => skip.has(c)))) {
    const free = slots.filter((s) => !m.clubs.some((c) => s.clubs.has(c)));
    const slot = (free.length ? free : slots).reduce((a, b) => (b.games < a.games ? b : a)); // empate: o mais cedo
    slot.games++;
    for (const c of m.clubs) slot.clubs.add(c);
    await scheduleKickOff(tx, { matchId: m.id, at: slot.at, speed, graceSeconds });
  }
}

/** Anda com todos os universos que têm ritmo. Vários servidores podem rodar isto contra o mesmo banco; a falha de um universo não para os outros. */
export class Pacer {
  readonly db: Db;
  readonly #o: PacerOptions;
  readonly #busy = new Map<string, Promise<void>>();
  #timer: NodeJS.Timeout | undefined;
  #polling = false;
  #stopped = false;
  constructor(db: Db, o: PacerOptions = {}) { this.db = db; this.#o = o; }

  start(everyMs = 1000): void { this.#timer = setInterval(() => void this.poll(), everyMs); void this.poll(); }
  async poll(): Promise<void> {
    if (this.#polling || this.#stopped) return;
    this.#polling = true;
    try {
      // Acabou a espera por quem não respondeu: o mundo segue com quem está.
      for (const id of await overdueWorlds(this.db)) await inTx(this.db, async (tx) => { if (await lockWorld(tx, id)) await moveOn(tx, id); }).catch((e: unknown) => this.#o.onError?.(`espera do universo ${id}`, e));
      for (const id of await pacedUniverses(this.db)) {
        if (this.#busy.has(id)) continue;
        while (this.#busy.size >= (this.#o.universes ?? 2)) await Promise.race(this.#busy.values());
        if (this.#stopped) return;
        this.#busy.set(id, this.#step(id).finally(() => this.#busy.delete(id)));
      }
    } catch (e) { this.#o.onError?.('world', e); } finally { this.#polling = false; }
  }
  async #step(id: string): Promise<void> {
    try { if ((await stepUniverse(this.db, id, this.#o)) !== 'busy') await paceHealthy(this.db, id); } catch (e) {
      this.#o.onError?.(`world universo ${id}`, e);
      await paceFailed(this.db, id, e instanceof Error ? e.message : String(e), partOf(e)).catch((x: unknown) => this.#o.onError?.(`world universo ${id}`, x));
    }
  }
  /** Espera o que está em andamento. Quem não puder esperar pode morrer: o próximo servidor continua de onde parou. */
  async stop(): Promise<void> {
    this.#stopped = true;
    clearInterval(this.#timer);
    while (this.#polling || this.#busy.size) await new Promise((ok) => setTimeout(ok, 5));
  }
}
