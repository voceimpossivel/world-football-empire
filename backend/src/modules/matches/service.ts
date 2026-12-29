import { inTx, type Db, type Tx } from '../../platform/db.ts';
import { publish } from '../../platform/events.ts';
import { userCan } from '../permissions/contract.ts';
import { runMatch, type EngineInput, type EnginePlayer, type EngineResult } from '../engine/contract.ts';

export interface CommandInput {
  matchId: string; userId: string; side: 0 | 1;
  /** Gerado pelo cliente; reenviar a mesma chave não cria outro comando. */
  clientKey: string;
  type: number; a: number; b?: number;
}
export class CommandError extends Error {}

interface MatchRow {
  id: string; status: string; engine_rules_version: number; seed: string; half_seconds: number; max_substitutions: number;
  pitch_length_m: number; pitch_width_m: number; surface: string; final_hash: string | null; universe_id: string;
}

async function lockMatch(tx: Tx, id: string): Promise<MatchRow> {
  const { rows } = await tx.query<MatchRow>(
    `SELECT m.*, f.universe_id FROM matches.match m JOIN calendar.fixture f ON f.id = m.fixture_id WHERE m.id = $1 FOR UPDATE OF m`, [id]);
  if (!rows[0]) throw new CommandError('match_not_found');
  return rows[0];
}

/** receivedTick vem do relógio do servidor de partida, nunca do cliente. */
export function submitCommand(db: Db, c: CommandInput, receivedTick: number): Promise<{ seq: number; replayed: boolean }> {
  return inTx(db, async (tx) => {
    const m = await lockMatch(tx, c.matchId); // serializa a sequência por partida
    const { rows } = await tx.query<{ club_id: string }>(
      `SELECT t.club_id FROM matches.match m JOIN calendar.fixture f ON f.id = m.fixture_id
       JOIN clubs.team t ON t.id = CASE WHEN $2 = 0 THEN f.home_team_id ELSE f.away_team_id END WHERE m.id = $1`, [c.matchId, c.side]);
    if (!(await userCan(tx, c.userId, rows[0]!.club_id, 'match.command'))) throw new CommandError('forbidden');
    const old = await tx.query<{ seq: number }>(
      'SELECT seq FROM matches.command WHERE match_id = $1 AND user_id = $2 AND client_key = $3', [c.matchId, c.userId, c.clientKey]);
    if (old.rows[0]) return { seq: old.rows[0].seq, replayed: true };
    if (m.status !== 'live') throw new CommandError('match_not_live');
    if (receivedTick >= m.half_seconds * 2 * 50) throw new CommandError('match_over');
    const ins = await tx.query<{ seq: number }>(
      `INSERT INTO matches.command (match_id, side, seq, user_id, client_key, received_tick, type, a, b)
       SELECT $1, $2, coalesce(max(seq), 0) + 1, $3, $4, $5, $6, $7, $8 FROM matches.command WHERE match_id = $1 AND side = $2
       RETURNING seq`, [c.matchId, c.side, c.userId, c.clientKey, receivedTick, c.type, c.a, c.b ?? 0]);
    return { seq: ins.rows[0]!.seq, replayed: false };
  });
}

async function engineInput(tx: Tx, m: MatchRow): Promise<EngineInput> {
  const line = await tx.query<{ side: 0 | 1; max_speed: number; accel: number; stamina: number }>(
    'SELECT side, max_speed, accel, stamina FROM matches.lineup WHERE match_id = $1 ORDER BY side, roster_index', [m.id]);
  const rosters: [EnginePlayer[], EnginePlayer[]] = [[], []];
  for (const p of line.rows) rosters[p.side].push({ maxSpeed: p.max_speed, accel: p.accel, stamina: p.stamina });
  const cmd = await tx.query<EngineInput['commands'][number]>(
    `SELECT received_tick "receivedTick", side team, seq, type, a, b FROM matches.command WHERE match_id = $1 ORDER BY side, seq`, [m.id]);
  return {
    seed: m.seed, pitchLength: m.pitch_length_m, pitchWidth: m.pitch_width_m, halfSeconds: m.half_seconds,
    maxSubs: m.max_substitutions, surface: m.surface, rosters, commands: cmd.rows,
  };
}

/** Executa e grava tudo em uma transação. Chamar de novo devolve o resultado já gravado. */
export function completeMatch(db: Db, matchId: string): Promise<{ hash: string; replayed: boolean }> {
  return inTx(db, async (tx) => {
    const m = await lockMatch(tx, matchId);
    if (m.status === 'completed') return { hash: m.final_hash!, replayed: true };
    if (m.status !== 'live') throw new CommandError('match_not_live');
    const r = await runMatch(await engineInput(tx, m));
    if (r.rulesVersion !== m.engine_rules_version) throw new Error(`engine rules ${r.rulesVersion}, match expects ${m.engine_rules_version}`);
    for (const [i, e] of r.events.entries())
      await tx.query('INSERT INTO matches.match_event (match_id, ordinal, tick, type, side, command_seq, detail) VALUES ($1,$2,$3,$4,$5,$6,$7)',
        [matchId, i, e.tick, e.type, e.team < 0 ? null : e.team, e.team < 0 ? null : e.seq, e.detail]);
    await tx.query(`UPDATE matches.match SET status = 'completed', final_hash = $2, final_tick = $3, completed_at = now() WHERE id = $1`, [matchId, r.hash, r.ticks]);
    await publish(tx, {
      type: 'matches.match_completed', version: 1, source: 'matches', universeId: m.universe_id,
      data: { matchId, hash: r.hash }, dedupeKey: `match-completed:${matchId}`,
    });
    return { hash: r.hash, replayed: false };
  });
}

/** Auditoria: refaz a partida só com o que está no banco e compara com o resultado oficial. */
export function verifyReplay(db: Db, matchId: string): Promise<{ ok: boolean; expected: string; actual: string }> {
  return inTx(db, async (tx) => {
    const m = await lockMatch(tx, matchId);
    if (!m.final_hash) throw new CommandError('match_not_completed');
    const r: EngineResult = await runMatch(await engineInput(tx, m));
    return { ok: r.hash === m.final_hash, expected: m.final_hash, actual: r.hash };
  });
}
