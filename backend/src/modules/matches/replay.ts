import { inTx, type Db, type Tx } from '../../platform/db.ts';
import { AppError } from '../../platform/errors.ts';
import { rolesOf } from '../permissions/contract.ts';
import { BadCheckpoint, EngineSession, runnerFor, type EngineInput } from '../engine/contract.ts';
import { engineInput, type MatchRow } from './service.ts';

const ALIGN = 10;                    // ponto seguro que também tem quadro
/** Um quadro-chave por minuto de jogo. Quanto mais longe, menos espaço e mais espera para chegar a um lance. */
export const KEYFRAME_TICKS = 3000;
export const MAX_WINDOW = 1500;      // 30 segundos por pedido
const CLIP = { before: 400, after: 200 };

export interface ReplayEvent { tick: number; type: string; side: 'home' | 'away' | null; detail: string; clip: { fromTick: number; toTick: number } }
export interface ReplayOrder { tick: number; side: 'home' | 'away'; type: number; a: number; b: number; undone: boolean }
export interface Replay {
  matchId: string; tickRate: number; totalTicks: number; hash: string; engineVersion: string;
  pitch: { length: number; width: number; surface: string };
  teams: Record<'home' | 'away', { clubId: string; teamId: string; players: string[] }>;
  events: ReplayEvent[];
  /** Só as ordens do lado de quem pede: a prancheta do adversário não é pública. */
  orders: ReplayOrder[];
}
export interface Frames { fromTick: number; every: number; frameBytes: number; count: number; frames: string }

interface Access { m: MatchRow; clubs: [string, string]; teams: [string, string]; mine: [boolean, boolean] }
const SIDES = ['home', 'away'] as const;

/**
 * Partida de competição é pública depois do apito final; amistoso é só de quem tem cargo em um dos dois clubes.
 * Quem não pode ver recebe a mesma resposta de partida inexistente. Não trava a linha: ela não muda mais.
 */
async function access(tx: Tx, matchId: string, userId: string): Promise<Access> {
  const r = (await tx.query<MatchRow & { home_team_id: string; away_team_id: string; home_club: string; away_club: string }>(
    `SELECT m.*, f.universe_id, f.edition_id, f.home_team_id, f.away_team_id, h.club_id home_club, a.club_id away_club
     FROM matches.match m JOIN calendar.fixture f ON f.id = m.fixture_id JOIN clubs.team h ON h.id = f.home_team_id JOIN clubs.team a ON a.id = f.away_team_id WHERE m.id = $1`, [matchId])).rows[0];
  if (!r) throw new AppError('match_not_found');
  const roles = new Set((await rolesOf(tx, userId)).map((x) => x.clubId));
  const mine: [boolean, boolean] = [roles.has(r.home_club), roles.has(r.away_club)];
  if (r.edition_id === null && !mine[0] && !mine[1]) throw new AppError('match_not_found');
  if (!r.final_hash) throw new AppError('match_not_completed');
  return { m: r, clubs: [r.home_club, r.away_club], teams: [r.home_team_id, r.away_team_id], mine };
}

/** Tudo que se sabe da partida sem simular nada. */
export function getReplay(db: Db, matchId: string, userId: string): Promise<Replay> {
  return inTx(db, async (tx) => {
    const { m, clubs, teams, mine } = await access(tx, matchId, userId);
    const total = m.half_seconds * 2 * 50;
    const line = (await tx.query<{ side: 0 | 1; player_id: string }>('SELECT side, player_id FROM matches.lineup WHERE match_id = $1 ORDER BY side, roster_index', [matchId])).rows;
    const team = (s: 0 | 1) => ({ clubId: clubs[s], teamId: teams[s], players: line.filter((l) => l.side === s).map((l) => l.player_id) });
    // Aceite e recusa de ordem fazem parte da prancheta de cada lado.
    const events = (await tx.query<{ tick: number; type: string; side: 0 | 1 | null; detail: string }>(
      'SELECT tick::int, type, side, detail FROM matches.match_event WHERE match_id = $1 ORDER BY ordinal', [matchId])).rows
      .filter((e) => !e.type.startsWith('command_') || (e.side !== null && mine[e.side]));
    const orders = (await tx.query<{ tick: number; side: 0 | 1; type: number; a: number; b: number; undone: boolean }>(
      `SELECT received_tick::int tick, side, type, a, b, EXISTS (SELECT 1 FROM matches.command_void v WHERE (v.match_id, v.side, v.seq) = (c.match_id, c.side, c.seq)) undone
       FROM matches.command c WHERE match_id = $1 ORDER BY received_tick, side, seq`, [matchId])).rows.filter((o) => mine[o.side]);
    return {
      matchId, tickRate: 50, totalTicks: total, hash: m.final_hash!, engineVersion: m.engine_version ?? '',
      pitch: { length: m.pitch_length_m, width: m.pitch_width_m, surface: m.surface },
      teams: { home: team(0), away: team(1) },
      events: events.map((e) => ({ tick: e.tick, type: e.type, side: e.side === null ? null : SIDES[e.side], detail: e.detail,
        clip: { fromTick: Math.max(0, e.tick - CLIP.before), toTick: Math.min(total, e.tick + CLIP.after) } })),
      orders: orders.map((o) => ({ ...o, side: SIDES[o.side] })),
    };
  });
}

/**
 * Refaz trechos de partidas concluídas. Tem poucas vagas: replay nunca disputa processador com partida ao vivo
 * além desse limite, e quem não couber tenta de novo.
 */
export class ReplayPlayer {
  #busy = 0;
  readonly #building = new Map<string, Promise<void>>();
  readonly db: Db;
  readonly slots: number;
  constructor(db: Db, slots = 2) { this.db = db; this.slots = slots; }

  /** Quadros de 25 por segundo, já conferidos: saem do mesmo registro que deu o resultado oficial. */
  async frames(matchId: string, userId: string, fromTick: number, toTick: number): Promise<Frames> {
    const { m, input } = await inTx(this.db, async (tx) => {
      const { m } = await access(tx, matchId, userId);
      return { m, input: await engineInput(tx, m) };
    });
    const total = m.half_seconds * 2 * 50;
    if (fromTick > toTick || toTick > total || toTick - fromTick > MAX_WINDOW) throw new AppError('invalid_request', ['fromTick', 'toTick']);
    const from = Math.floor(fromTick / ALIGN) * ALIGN, to = Math.min(total, Math.ceil(toTick / ALIGN) * ALIGN);
    if (this.#busy >= this.slots) throw new AppError('replay_busy');
    this.#busy++;
    try {
      for (let again = false; ; again = true) {
        await this.#ensure(m, input);
        try { return await this.#play(m, input, from, to); } catch (e) {
          if (!(e instanceof BadCheckpoint) || again) throw e;
          await this.db.query('DELETE FROM matches.replay_cache WHERE match_id = $1', [m.id]); // cache estragado: refaz do registro
        }
      }
    } finally { this.#busy--; }
  }

  async #play(m: MatchRow, input: EngineInput, from: number, to: number): Promise<Frames> {
    const k = (await this.db.query<{ tick: number; hash: string; state: Buffer }>('SELECT tick, hash, state FROM matches.replay_keyframe WHERE match_id = $1 AND tick <= $2 ORDER BY tick DESC LIMIT 1', [m.id, from])).rows[0];
    const s = await openSession(m, input, k?.state.toString('hex'));
    try {
      if (k && (s.hash !== k.hash || s.tick !== k.tick)) throw new BadCheckpoint('stored hash differs');
      for (const c of input.commands) if (Number(c.receivedTick) >= s.tick - 5) s.send(c);
      if (from > s.tick) await s.advance(from);
      const r = await s.play(to);
      const bytes = r.frames.map((f) => Buffer.from(f, 'hex')), size = bytes[0]!.length;
      if (bytes.some((b) => b.length !== size)) throw new Error('frames of different sizes');
      return { fromTick: r.from, every: r.every, frameBytes: size, count: bytes.length, frames: Buffer.concat(bytes).toString('base64') };
    } finally { await s.close(); }
  }

  /** Na primeira vez, refaz a partida inteira, confere o hash oficial e guarda os quadros-chave. */
  async #ensure(m: MatchRow, input: EngineInput): Promise<void> {
    const used = await this.db.query('UPDATE matches.replay_cache SET last_used_on = current_date WHERE match_id = $1 AND last_used_on < current_date', [m.id]);
    if (used.rowCount || (await this.db.query('SELECT 1 FROM matches.replay_cache WHERE match_id = $1', [m.id])).rowCount) return;
    let p = this.#building.get(m.id);
    if (!p) { p = this.#build(m, input).finally(() => this.#building.delete(m.id)); this.#building.set(m.id, p); }
    await p;
  }
  async #build(m: MatchRow, input: EngineInput): Promise<void> {
    const s = await openSession(m, input), keys: { tick: number; hash: string; state: Buffer }[] = [];
    try {
      for (const c of input.commands) s.send(c);
      while (s.tick < s.totalTicks) {
        await s.advance(Math.min(s.tick + KEYFRAME_TICKS, s.totalTicks));
        if (s.tick < s.totalTicks) { const c = await s.checkpoint(); keys.push({ tick: c.tick, hash: c.hash, state: Buffer.from(c.checkpoint, 'hex') }); }
      }
      // Registro adulterado não vira replay: mostraria uma partida que não aconteceu.
      if (s.hash !== m.final_hash) throw new Error(`match ${m.id}: replay gives ${s.hash}, official result is ${m.final_hash}`);
    } finally { await s.close(); }
    await inTx(this.db, async (tx) => {
      if (!(await tx.query('INSERT INTO matches.replay_cache (match_id) VALUES ($1) ON CONFLICT DO NOTHING', [m.id])).rowCount) return; // outro processo chegou antes
      await tx.query('INSERT INTO matches.replay_keyframe SELECT $1, * FROM unnest($2::int[], $3::text[], $4::bytea[])', [m.id, keys.map((k) => k.tick), keys.map((k) => k.hash), keys.map((k) => k.state)]);
    });
  }
}

async function openSession(m: MatchRow, input: EngineInput, checkpoint?: string): Promise<EngineSession> {
  const s = await EngineSession.open(input, checkpoint, runnerFor(m.engine_rules_version, m.state_format));
  if (s.rulesVersion === m.engine_rules_version && s.stateFormat === m.state_format) return s;
  await s.close();
  throw new AppError('replay_unavailable');
}

/** Apaga quadros-chave sem uso há `days` dias. O próximo pedido os refaz. */
export async function purgeReplays(db: Db, days = 30): Promise<number> {
  return (await db.query('DELETE FROM matches.replay_cache WHERE last_used_on < current_date - $1::int', [days])).rowCount ?? 0;
}
