import { inTx, type Db, type Tx } from '../../platform/db.ts';
import { AppError } from '../../platform/errors.ts';
import { publish } from '../../platform/events.ts';
import { seesUniverse, userCan } from '../permissions/contract.ts';
import { saveStats } from './stats.ts';
import { firstTrackDifference, runMatch, runnerFor, simulate, summarize, SUMMARY_VERSION, type EngineInput, type EnginePlayer, type EngineResult } from '../engine/contract.ts';

export interface CommandInput {
  matchId: string; userId: string; side: 0 | 1;
  /** Gerado pelo cliente; reenviar a mesma chave não cria outro comando. */
  clientKey: string;
  type: number; a: number; b?: number;
}

export interface MatchRow {
  id: string; fixture_id: string; status: string; engine_rules_version: number; seed: string; half_seconds: number; max_substitutions: number;
  pitch_length_m: number; pitch_width_m: number; surface: string; final_hash: string | null; universe_id: string; edition_id: string | null;
  state_format: number | null; engine_version: string | null; crowd: number; var: boolean; extra_time: boolean; shootout: boolean; aggregate_home: number; aggregate_away: number; final_tick: string | null;
  home_score: number | null; away_score: number | null; home_regular_score: number | null; away_regular_score: number | null; home_penalties: number | null; away_penalties: number | null;
}

export async function lockMatch(tx: Tx, id: string): Promise<MatchRow> {
  const { rows } = await tx.query<MatchRow>(
    `SELECT m.*, f.universe_id, f.edition_id FROM matches.match m JOIN calendar.fixture f ON f.id = m.fixture_id WHERE m.id = $1 FOR UPDATE OF m`, [id]);
  if (!rows[0]) throw new AppError('match_not_found');
  return rows[0];
}

export async function requireCoach(tx: Tx, matchId: string, side: 0 | 1, userId: string): Promise<void> {
  const { rows } = await tx.query<{ club_id: string; universe_id: string }>(
    `SELECT t.club_id, t.universe_id FROM matches.match m JOIN calendar.fixture f ON f.id = m.fixture_id
     JOIN clubs.team t ON t.id = CASE WHEN $2 = 0 THEN f.home_team_id ELSE f.away_team_id END WHERE m.id = $1`, [matchId, side]);
  if (!rows[0]) throw new AppError('match_not_found');
  if (!(await userCan(tx, userId, rows[0].club_id, 'match.command'))) throw new AppError((await seesUniverse(tx, userId, rows[0].universe_id)) ? 'forbidden' : 'match_not_found');
}

/**
 * receivedTick vem do relógio do servidor de partida, nunca do cliente. owner: só grava se este
 * processo ainda for o dono da partida ao vivo; quem perdeu a partida não escreve mais no registro.
 */
/**
 * Antes do apito e no intervalo entre duas pessoas: com os dois lados prontos o relógio anda, e o prazo devolve o que sobrou.
 * Antes do apito o aviso pode chegar antes de o servidor assumir a partida; ele fica guardado.
 */
export async function readyForRestart(db: Db, matchId: string, side: 0 | 1, userId: string): Promise<{ resumed: boolean }> {
  return inTx(db, async (tx) => {
    await requireCoach(tx, matchId, side, userId);
    const r = (await tx.query<{ ready: number; waiting: boolean }>(
      `UPDATE matches.live SET ready = coalesce(ready, 0) | $2::int WHERE match_id = $1 AND (horizon = 0 OR (ready IS NOT NULL AND paused_until > clock_timestamp()))
       RETURNING ready, coalesce(paused_until > clock_timestamp(), false) waiting`, [matchId, 1 << side])).rows[0];
    if (r && (r.ready !== 3 || !r.waiting)) return { resumed: false };
    if (r) await tx.query(`UPDATE matches.live SET paused_seconds = paused_seconds - CASE WHEN horizon > 0 THEN floor(extract(epoch FROM paused_until - clock_timestamp()))::int ELSE 0 END, paused_until = NULL, ready = NULL WHERE match_id = $1`, [matchId]);
    return { resumed: true };
  });
}

/** Ordens por lado em uma partida: muito acima do uso humano, e o que mantém o custo de refazer a partida sob controle. */
export const MAX_ORDERS = 600;
const LAST = 5; // o último ponto seguro que ainda aplica ordens é o anterior ao apito

export function submitCommand(db: Db, c: CommandInput, receivedTick: number, owner?: string, total?: number): Promise<{ seq: number; replayed: boolean }> {
  return inTx(db, async (tx) => {
    const m = await lockMatch(tx, c.matchId); // serializa a sequência por partida
    if (owner && !(await tx.query('SELECT 1 FROM matches.live WHERE match_id = $1 AND owner = $2', [c.matchId, owner])).rowCount) throw new AppError('match_server_unavailable');
    await requireCoach(tx, c.matchId, c.side, c.userId);
    const old = (await tx.query<{ seq: number; same: boolean; undone: boolean }>(
      `SELECT seq, (side, type, a, b) = ($4::int, $5::int, $6::int, $7::int) same, EXISTS (SELECT 1 FROM matches.command_void v WHERE (v.match_id, v.side, v.seq) = (c.match_id, c.side, c.seq)) undone
       FROM matches.command c WHERE match_id = $1 AND user_id = $2 AND client_key = $3`, [c.matchId, c.userId, c.clientKey, c.side, c.type, c.a, c.b ?? 0])).rows[0];
    if (old && !old.same) throw new AppError('invalid_request', ['clientKey']); // mesma chave para outra ordem
    if (old?.undone) throw new AppError('order_undone');
    if (old) return { seq: old.seq, replayed: true };
    if (m.status !== 'live') throw new AppError('match_not_live');
    if (receivedTick >= (total ?? m.half_seconds * 2 * 50) - LAST) throw new AppError('match_over');
    if ((await tx.query<{ n: number }>('SELECT count(*)::int n FROM matches.command WHERE match_id = $1 AND side = $2', [c.matchId, c.side])).rows[0]!.n >= MAX_ORDERS) throw new AppError('order_limit');
    const ins = await tx.query<{ seq: number }>(
      `INSERT INTO matches.command (match_id, side, seq, user_id, client_key, received_tick, type, a, b)
       SELECT $1, $2, coalesce(max(seq), 0) + 1, $3, $4, $5, $6, $7, $8 FROM matches.command WHERE match_id = $1 AND side = $2
       RETURNING seq`, [c.matchId, c.side, c.userId, c.clientKey, receivedTick, c.type, c.a, c.b ?? 0]);
    // A pessoa assumiu o banco: a comissão não troca mais por cima dela nem gasta as substituições que sobram.
    await tx.query(`INSERT INTO matches.command_void (match_id, side, seq) SELECT match_id, side, seq FROM matches.command
       WHERE match_id = $1 AND side = $2 AND helper AND received_tick >= $3 ON CONFLICT DO NOTHING`, [c.matchId, c.side, receivedTick]);
    return { seq: ins.rows[0]!.seq, replayed: false };
  });
}

export async function engineInput(tx: Tx, m: MatchRow): Promise<EngineInput> {
  const line = await tx.query<{ side: 0 | 1; max_speed: number; accel: number; stamina: number; morale: number | null; condition: number | null; foot: -1 | 1 | null; skills: EnginePlayer['skills'] | null }>(
    `SELECT side, max_speed, accel, stamina, morale, condition, foot, CASE WHEN strength IS NOT NULL THEN json_build_object('strength', strength, 'passing', passing, 'dribbling', dribbling, 'finishing', finishing, 'tackling', tackling, 'positioning', positioning, 'goalkeeping', goalkeeping, 'composure', composure, 'height', height_m) END skills FROM matches.lineup WHERE match_id = $1 ORDER BY side, roster_index`, [m.id]);
  const rosters: [EnginePlayer[], EnginePlayer[]] = [[], []];
  for (const p of line.rows) rosters[p.side].push({ maxSpeed: p.max_speed, accel: p.accel, stamina: p.stamina, ...(m.engine_rules_version >= 2 && p.skills ? { skills: p.skills } : {}),
    ...(m.engine_rules_version >= 3 && p.morale !== null ? { morale: p.morale } : {}), ...(m.engine_rules_version >= 3 && p.condition !== null ? { condition: p.condition } : {}), ...(p.foot !== null ? { foot: p.foot } : {}) });
  const cmd = await tx.query<EngineInput['commands'][number]>(
    `SELECT received_tick "receivedTick", side team, seq, type, a, b, only_when "when" FROM matches.command c WHERE match_id = $1
       AND NOT EXISTS (SELECT 1 FROM matches.command_void v WHERE (v.match_id, v.side, v.seq) = (c.match_id, c.side, c.seq)) ORDER BY side, seq`, [m.id]);
  return {
    rules: m.engine_rules_version, seed: m.seed, pitchLength: m.pitch_length_m, pitchWidth: m.pitch_width_m, halfSeconds: m.half_seconds,
    maxSubs: m.max_substitutions, surface: m.surface, ...(m.engine_rules_version >= 3 ? { crowd: m.crowd } : {}), ...(m.engine_rules_version >= 3 && m.var ? { var: true } : {}),
    ...(m.engine_rules_version >= 4 && (m.extra_time || m.shootout) ? { extraTime: m.extra_time, shootout: m.shootout, aggregate: [m.aggregate_home, m.aggregate_away] as [number, number] } : {}), rosters, commands: cmd.rows,
  };
}

/** Grava o resultado oficial. Um só lugar, para partida em lote e ao vivo. */
export async function saveResult(tx: Tx, m: MatchRow, r: EngineResult): Promise<void> {
  if (r.rulesVersion !== m.engine_rules_version) throw new Error(`engine rules ${r.rulesVersion}, match expects ${m.engine_rules_version}`);
  const team = r.events.map((e) => (e.team < 0 ? null : e.team));
  await tx.query(`INSERT INTO matches.match_event (match_id, ordinal, tick, type, side, command_seq, detail)
    SELECT $1, n - 1, tick, type, side, seq, detail FROM unnest($2::bigint[], $3::text[], $4::smallint[], $5::int[], $6::text[]) WITH ORDINALITY x(tick, type, side, seq, detail, n)`,
  [m.id, r.events.map((e) => e.tick), r.events.map((e) => e.type), team, r.events.map((e, i) => (team[i] === null ? null : e.seq)), r.events.map((e) => e.detail)]);
  await tx.query(`UPDATE matches.match SET status = 'completed', final_hash = $2, final_tick = $3, completed_at = now(),
    state_format = $4, engine_version = $5, engine_build = $6, home_score = $7, away_score = $8, home_regular_score = $9, away_regular_score = $10, home_penalties = $11, away_penalties = $12 WHERE id = $1`,
    [m.id, r.hash, r.ticks, r.stateFormat, r.engineVersion, r.engineBuild, r.score?.[0] ?? null, r.score?.[1] ?? null,
      r.regularScore?.[0] ?? null, r.regularScore?.[1] ?? null, r.penalties?.[0] ?? null, r.penalties?.[1] ?? null]);
  await saveStats(tx, m.id, r);
  await tx.query('INSERT INTO matches.state_track (match_id, period, hashes) VALUES ($1,$2,$3)', [m.id, r.trackPeriod, Buffer.from(r.track, 'hex')]);
  await publish(tx, {
    type: 'matches.match_completed', version: 1, source: 'matches', universeId: m.universe_id,
    data: { matchId: m.id, fixtureId: m.fixture_id, hash: r.hash, score: r.score ?? null, ...(r.regularScore ? { regularScore: r.regularScore } : {}), ...(r.penalties ? { penalties: r.penalties } : {}) }, dedupeKey: `match-completed:${m.id}`,
  });
}

/** Executa e grava tudo em uma transação. Chamar de novo devolve o resultado já gravado. */
export function completeMatch(db: Db, matchId: string): Promise<{ hash: string; replayed: boolean }> {
  return inTx(db, async (tx) => {
    const m = await lockMatch(tx, matchId);
    if (m.status === 'completed') return { hash: m.final_hash!, replayed: true };
    if (m.status !== 'live') throw new AppError('match_not_live');
    if ((await tx.query('SELECT 1 FROM matches.live WHERE match_id = $1', [m.id])).rowCount) throw new AppError('conflict'); // o servidor ao vivo a encerra
    const input = await engineInput(tx, m);
    const r = (await summarized(tx, m)) ? summarize(input) : await runMatch(input);
    await saveResult(tx, m, r);
    return { hash: r.hash, replayed: false };
  });
}

/** O mundo pede partida resumida e nenhum dos dois clubes tem gente. */
const summarized = async (tx: Tx, m: MatchRow): Promise<boolean> => !!(await tx.query(
  `SELECT 1 FROM calendar.fixture f JOIN world.universe u ON u.id = f.universe_id AND u.summary_matches
    WHERE f.id = $1 AND NOT EXISTS (SELECT 1 FROM clubs.team t JOIN clubs.club c ON c.id = t.club_id WHERE t.id IN (f.home_team_id, f.away_team_id) AND c.control = 'human')`, [m.fixture_id])).rowCount;

/**
 * Partida ao vivo que passou do prazo, tenha servidor ou não: o mesmo motor a joga até o fim com as ordens já registradas.
 * Quem ainda a simulava perde a posse, e nada do que gravou fica pela metade.
 */
export const concludeOverdue = (db: Db, matchId: string): Promise<{ hash: string; replayed: boolean }> => conclude(db, matchId, true);
/** O mesmo, sem esperar o prazo: quem chama já conferiu que só quem pediu depende desta partida. */
export const concludeNow = (db: Db, matchId: string): Promise<{ hash: string; replayed: boolean }> => conclude(db, matchId, false);
function conclude(db: Db, matchId: string, overdueOnly: boolean): Promise<{ hash: string; replayed: boolean }> {
  return inTx(db, async (tx) => {
    const m = await lockMatch(tx, matchId);
    if (m.status === 'completed') return { hash: m.final_hash!, replayed: true };
    if (m.status !== 'live') throw new AppError('match_not_live');
    if (overdueOnly && !(await tx.query(`SELECT 1 FROM matches.kickoff k LEFT JOIN matches.live l ON l.match_id = k.match_id
      WHERE k.match_id = $1 AND k.deadline_at + coalesce(l.paused_seconds, 0) * interval '1 s' <= clock_timestamp()`, [m.id])).rowCount) throw new AppError('conflict');
    for (const t of ['checkpoint', 'live_event', 'live']) await tx.query(`DELETE FROM matches.${t} WHERE match_id = $1`, [m.id]);
    const r = await runMatch(await engineInput(tx, m));
    await saveResult(tx, m, r);
    return { hash: r.hash, replayed: false };
  });
}

/** Quanto uma parada dura, no máximo: depois disso a partida segue sozinha. */
export const PAUSE_SECONDS = 120;

/**
 * Vezes a velocidade marcada para o jogo. Nunca mais devagar que ela: o prazo da partida foi contado com ela.
 * 0 para o relógio por até PAUSE_SECONDS, e o prazo anda junto. Pedir de novo com o jogo parado não estende a parada.
 */
export async function setLiveSpeed(db: Db, matchId: string, times: 0 | 1 | 2 | 4): Promise<number> {
  return inTx(db, async (tx) => {
    const row = (await tx.query<{ speed: number; paused: boolean }>(
      `SELECT coalesce(l.speed, k.speed) speed, coalesce(l.paused_until > clock_timestamp(), false) paused
       FROM matches.live l JOIN matches.kickoff k ON k.match_id = l.match_id WHERE l.match_id = $1 FOR UPDATE OF l`, [matchId])).rows[0];
    if (!row) throw new AppError('match_not_live');
    if (times === 0) {
      if (row.paused) return row.speed;
      await tx.query(`UPDATE matches.live SET paused_until = clock_timestamp() + $2 * interval '1 s', paused_seconds = paused_seconds + $2 WHERE match_id = $1`, [matchId, PAUSE_SECONDS]);
      return row.speed;
    }
    return (await tx.query<{ speed: number }>(
      'UPDATE matches.live l SET speed = k.speed * $2::int, paused_until = NULL FROM matches.kickoff k WHERE k.match_id = l.match_id AND l.match_id = $1 RETURNING l.speed', [matchId, times])).rows[0]!.speed;
  });
}

/** Pausas que cada técnico pode pedir num jogo entre duas pessoas, e quanto cada uma dura no máximo. */
export const TIME_OUTS = 3;
export const TIME_OUT_SECONDS = 30;

/**
 * Para o relógio para os dois mexerem no time (on), ou devolve a bola antes do tempo, o que só quem pediu faz.
 * Só com a bola rolando e com uma pessoa em cada banco; o prazo da partida anda junto.
 */
export async function timeOut(db: Db, matchId: string, side: 0 | 1, userId: string, on: boolean): Promise<{ left: number; seconds: number }> {
  return inTx(db, async (tx) => {
    await requireCoach(tx, matchId, side, userId);
    const row = (await tx.query<{ used: number; by: number | null; horizon: number; rest: number; humans: number }>(
      `SELECT CASE WHEN $2 = 0 THEN l.home_time_outs ELSE l.away_time_outs END used, l.time_out_side by, l.horizon::int,
         greatest(0, coalesce(ceil(extract(epoch FROM l.paused_until - clock_timestamp())), 0))::int rest,
         (SELECT count(*)::int FROM matches.match m JOIN calendar.fixture f ON f.id = m.fixture_id JOIN clubs.team t ON t.id IN (f.home_team_id, f.away_team_id)
            JOIN clubs.club c ON c.id = t.club_id WHERE m.id = l.match_id AND c.control = 'human') humans
       FROM matches.live l WHERE l.match_id = $1 FOR UPDATE OF l`, [matchId, side])).rows[0];
    if (!row) throw new AppError('match_not_live');
    const mine = row.by === side && row.rest > 0;
    if (!on) {
      if (mine) await tx.query(`UPDATE matches.live SET paused_seconds = paused_seconds - floor(extract(epoch FROM paused_until - clock_timestamp()))::int, paused_until = NULL, time_out_side = NULL WHERE match_id = $1`, [matchId]);
      return { left: TIME_OUTS - row.used, seconds: 0 };
    }
    if (mine) return { left: TIME_OUTS - row.used, seconds: row.rest };
    if (row.humans < 2 || row.horizon === 0 || row.rest > 0) throw new AppError('conflict');
    if (row.used >= TIME_OUTS) throw new AppError('order_limit');
    await tx.query(`UPDATE matches.live SET home_time_outs = home_time_outs + ($2 = 0)::int, away_time_outs = away_time_outs + ($2 = 1)::int, time_out_side = $2,
      paused_until = clock_timestamp() + make_interval(secs => $3::int), paused_seconds = paused_seconds + $3::int WHERE match_id = $1`, [matchId, side, TIME_OUT_SECONDS]);
    return { left: TIME_OUTS - row.used - 1, seconds: TIME_OUT_SECONDS };
  });
}

export type ReplayCheck = { ok: true; hash: string } | {
  ok: false; expected: string; actual: string;
  /** wrong_engine: este motor não serve para conferir a partida; nada se conclui sobre ela. */
  reason: 'wrong_engine' | 'state_diverged' | 'score_altered' | 'events_altered';
  /** O estado ainda era igual em afterTick e já não era em byTick. */
  window?: { afterTick: number; byTick: number };
};

/** Auditoria: refaz a partida só com o que está no banco e compara com o resultado oficial. */
export function verifyReplay(db: Db, matchId: string): Promise<ReplayCheck> {
  return inTx(db, async (tx) => {
    const m = await lockMatch(tx, matchId);
    if (!m.final_hash) throw new AppError('match_not_completed');
    const runner = runnerFor(m.engine_rules_version, m.state_format);
    const input = await engineInput(tx, m);
    const r: EngineResult = m.engine_version === SUMMARY_VERSION ? summarize(input) : await simulate(input, runner ? { runner } : {});
    if (r.rulesVersion !== m.engine_rules_version || r.stateFormat !== m.state_format)
      return {
        ok: false, reason: 'wrong_engine',
        expected: `rules ${m.engine_rules_version}, state ${m.state_format}, engine ${m.engine_version}`,
        actual: `rules ${r.rulesVersion}, state ${r.stateFormat}, engine ${r.engineVersion}`,
      };
    const track = (await tx.query<{ hashes: Buffer }>('SELECT hashes FROM matches.state_track WHERE match_id = $1', [m.id])).rows[0]?.hashes.toString('hex') ?? '';
    if (r.hash !== m.final_hash || r.track !== track) {
      const i = firstTrackDifference(track, r.track);
      const at = i < 0 ? track.length / 16 : i;
      return {
        ok: false, reason: 'state_diverged', expected: m.final_hash, actual: r.hash,
        window: { afterTick: Math.max(0, at - 1) * r.trackPeriod, byTick: Math.min(at * r.trackPeriod, r.ticks) },
      };
    }
    // O placar das colunas é o que a tabela e a premiação usam; o hash é do estado da partida e não o cobre.
    const [kept, played] = [[m.home_score, m.away_score, m.home_regular_score, m.away_regular_score, m.home_penalties, m.away_penalties],
      [r.score, r.regularScore, r.penalties].flatMap((x) => x ?? [null, null])].map((x) => JSON.stringify(x)) as [string, string];
    if (kept !== played) return { ok: false, reason: 'score_altered', expected: kept, actual: played };
    // A súmula gravada também precisa ser a que o motor produz.
    const stored = await tx.query(
      `SELECT tick::int, type, coalesce(side, -1)::int team, coalesce(command_seq, 0) seq, detail FROM matches.match_event WHERE match_id = $1 ORDER BY ordinal`, [m.id]);
    const [expected, actual] = [stored.rows, r.events].map((l) => JSON.stringify(l.map((e) => [e.tick, e.type, e.team, e.seq, e.detail]))) as [string, string];
    return expected === actual ? { ok: true, hash: r.hash } : { ok: false, reason: 'events_altered', expected, actual };
  });
}
