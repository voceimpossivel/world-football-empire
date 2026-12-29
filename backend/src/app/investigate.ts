import { inTx, type Db, type Tx } from '../platform/db.ts';
import { AppError } from '../platform/errors.ts';
import { audit } from '../platform/audit.ts';
import { isOperator } from '../modules/permissions/contract.ts';
import { evaluate, type Alert } from './alerts.ts';
import { summary, type Summary } from './ops.ts';

const ROWS = 1000;
async function operator(tx: Db | Tx, userId: string): Promise<void> { if (!(await isOperator(tx, userId))) throw new AppError('forbidden'); }

/** O que o painel mostra: o mesmo resumo e os mesmos alertas que o servidor avalia a cada minuto. */
export async function overview(db: Db, userId: string): Promise<Summary & { alerts: Alert[] }> {
  await operator(db, userId);
  const s = await summary(db);
  return { ...s, alerts: evaluate(s) };
}

export interface Investigation {
  match: { matchId: string; status: string; competitive: boolean; engineVersion: string | null; rules: number; hash: string | null; completedAt: Date | null };
  /** result: o que o motor fez da ordem; nulo enquanto a partida não termina. */
  orders: { side: 'home' | 'away'; seq: number; /** Nulo: treinador da IA. */ userId: string | null; tick: number; type: number; a: number; b: number; at: Date; undone: boolean; result: string | null }[];
  failures: { server: string; phase: string; tick: number | null; message: string; at: Date }[];
  rollbacks: { fromTick: number; toTick: number; reason: string; note: string; actorUserId: string; at: Date }[];
  control: { side: 'home' | 'away'; tick: number; control: string; at: Date }[];
}
const SIDE = `CASE side WHEN 0 THEN 'home' ELSE 'away' END side`;
/** Tudo que se sabe de uma partida, inclusive a prancheta dos dois lados. Cada consulta fica na auditoria. */
export function investigate(db: Db, userId: string, matchId: string): Promise<Investigation> {
  return inTx(db, async (tx) => {
    await operator(tx, userId);
    const all = async <K extends 'orders' | 'failures' | 'rollbacks' | 'control'>(_: K, sql: string) => (await tx.query(`${sql} LIMIT ${2 * ROWS}`, [matchId])).rows as Investigation[K];
    const match = (await tx.query<Investigation['match']>(
      `SELECT m.id "matchId", m.status, f.edition_id IS NOT NULL competitive, m.engine_version "engineVersion", m.engine_rules_version rules, m.final_hash hash, m.completed_at "completedAt"
       FROM matches.match m JOIN calendar.fixture f ON f.id = m.fixture_id WHERE m.id = $1`, [matchId])).rows[0];
    if (!match) throw new AppError('match_not_found');
    // Quem tem cargo em um dos clubes não pode ler a prancheta do rival com a bola rolando.
    if (match.status === 'live' && (await tx.query(
      `SELECT 1 FROM matches.match m JOIN calendar.fixture f ON f.id = m.fixture_id JOIN clubs.team t ON t.id IN (f.home_team_id, f.away_team_id)
       JOIN permissions.club_role r ON r.club_id = t.club_id WHERE m.id = $1 AND r.user_id = $2 LIMIT 1`, [matchId, userId])).rowCount) throw new AppError('forbidden');
    await audit(tx, userId, 'operations.match_viewed', `match:${matchId}`);
    return {
      match,
      orders: await all('orders', `SELECT CASE c.side WHEN 0 THEN 'home' ELSE 'away' END side, c.seq, c.user_id "userId", c.received_tick::int tick, c.type, c.a, c.b, c.received_at at,
          EXISTS (SELECT 1 FROM matches.command_void v WHERE (v.match_id, v.side, v.seq) = (c.match_id, c.side, c.seq)) undone,
          (SELECT CASE e.type WHEN 'command_applied' THEN 'applied' WHEN 'command_skipped' THEN 'skipped' ELSE e.detail END FROM matches.match_event e WHERE e.match_id = c.match_id AND e.side = c.side AND e.command_seq = c.seq AND e.type LIKE 'command\\_%' LIMIT 1) result
          FROM matches.command c WHERE c.match_id = $1 ORDER BY c.received_tick, c.side, c.seq`),
      failures: await all('failures', 'SELECT server, phase, tick::int, message, at FROM matches.failure WHERE match_id = $1 ORDER BY id DESC'),
      rollbacks: await all('rollbacks', 'SELECT from_tick::int "fromTick", to_tick::int "toTick", reason, note, actor_user_id "actorUserId", at FROM matches.rollback WHERE match_id = $1 ORDER BY id'),
      control: await all('control', `SELECT ${SIDE}, tick::int, control, at FROM matches.control_change WHERE match_id = $1 ORDER BY id`),
    };
  });
}

export interface AuditEntry { id: string; actorUserId: string | null; action: string; target: string; detail: Record<string, unknown>; at: Date }
/**
 * 100 ações registradas, da mais nova para a mais antiga, a partir de `before`. Consultas a esta lista ficam gravadas mas não
 * aparecem nela, senão recarregar a página empurraria o resto para fora. Partida em andamento não mostra quantas ordens um rollback anulou.
 */
export function auditLog(db: Db, userId: string, before?: string): Promise<AuditEntry[]> {
  return inTx(db, async (tx) => {
    await operator(tx, userId);
    const { rows } = await tx.query<AuditEntry>(`SELECT id, actor_user_id "actorUserId", action, target, at,
        CASE WHEN action = 'match.rollback' AND EXISTS (SELECT 1 FROM matches.match m WHERE 'match:' || m.id = target AND m.status = 'live') THEN detail - 'voided' ELSE detail END detail
       FROM platform.audit WHERE action <> 'operations.audit_viewed' AND ($1::bigint IS NULL OR id < $1) ORDER BY id DESC LIMIT 100`, [before ?? null]);
    await audit(tx, userId, 'operations.audit_viewed', 'audit');
    return rows;
  });
}
