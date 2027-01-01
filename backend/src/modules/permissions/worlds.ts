import { randomInt } from 'node:crypto';
import type { Db, Tx } from '../../platform/db.ts';
import { AppError } from '../../platform/errors.ts';
import { goUntil, haltPace, handOver, stopPace } from '../world/contract.ts';

/** Mundos de pessoas. solo: só quem criou. shared: quem criou e quem entrou com o código. */
export type WorldMode = 'solo' | 'shared';
export interface PrivateWorld { universeId: string; mode: WorldMode; hostUserId: string; maxMembers: number; inviteCode: string | null; inviteExpiresAt: Date | null; /** O código ainda vale. */ inviteOpen: boolean; /** Minutos que se espera por quem não responde. */ waitMinutes: number; /** Quando o mundo segue sem quem falta. */ movesAt: Date | null }
export interface WorldMember { userId: string; joinedAt: Date; readyUntil: string | null; /** Pediu mais tempo ("esperem por mim") e ainda não deu o pronto. */ waitAskedAt: string | null; /** Deixou o prazo vencer: não é esperado até responder. */ absent: boolean; /** O dia do mundo em que ele seguiu sem a pessoa. */ awayFrom: string | null; /** Com hora marcada: o último dia visto antes de um sumiço que ainda não foi lido. */ missedFrom: string | null }

const COLUMNS = `universe_id "universeId", mode, host_user_id "hostUserId", max_members "maxMembers", invite_code "inviteCode", invite_expires_at "inviteExpiresAt", coalesce(invite_expires_at > now(), false) "inviteOpen", wait_minutes "waitMinutes", moves_at "movesAt"`;
/** Sem 0, 1, I, L, O e U: ninguém troca um pelo outro ao ditar. */
const LETTERS = '23456789ABCDEFGHJKMNPQRSTVWXYZ', INVITE_DAYS = 7;
export const cleanCode = (typed: string): string => typed.toUpperCase().replace(/[^0-9A-Z]/g, '');

const one = async (db: Db | Tx, where: string, args: unknown[]): Promise<PrivateWorld | null> =>
  (await db.query<PrivateWorld>(`SELECT ${COLUMNS} FROM permissions.private_world WHERE closed_at IS NULL AND ${where}`, args)).rows[0] ?? null;
export const privateWorld = (db: Db | Tx, universeId: string): Promise<PrivateWorld | null> => one(db, 'universe_id = $1', [universeId]);
/** Quem muda os membros ou as regras do mundo passa por aqui, um de cada vez. */
export const lockWorld = (tx: Tx, universeId: string): Promise<PrivateWorld | null> => one(tx, 'universe_id = $1 FOR UPDATE', [universeId]);
export const worldByCode = (db: Db | Tx, typed: string): Promise<PrivateWorld | null> => one(db, 'invite_code = $1 AND invite_expires_at > now()', [cleanCode(typed)]);

export async function worldsOf(db: Db | Tx, userId: string): Promise<PrivateWorld[]> {
  return (await db.query<PrivateWorld>(`SELECT ${COLUMNS} FROM permissions.private_world WHERE closed_at IS NULL AND universe_id IN (SELECT universe_id FROM permissions.world_member WHERE user_id = $1) ORDER BY universe_id`, [userId])).rows;
}
export async function worldMembers(db: Db | Tx, universeId: string): Promise<WorldMember[]> {
  return (await db.query<WorldMember>('SELECT user_id "userId", joined_at "joinedAt", ready_until::text "readyUntil", wait_asked_at::text "waitAskedAt", absent, away_from::text "awayFrom", missed_from::text "missedFrom" FROM permissions.world_member WHERE universe_id = $1 ORDER BY joined_at, user_id', [universeId])).rows;
}
export async function isWorldMember(db: Db | Tx, userId: string, universeId: string): Promise<boolean> {
  return (await db.query('SELECT 1 FROM permissions.world_member m JOIN permissions.private_world w USING (universe_id) WHERE m.user_id = $1 AND m.universe_id = $2 AND w.closed_at IS NULL', [userId, universeId])).rowCount === 1;
}
/** Algum destes clubes é de outra pessoa? */
export async function otherOwner(db: Db | Tx, universeId: string, clubIds: readonly string[], userId: string): Promise<boolean> {
  return (await db.query(`SELECT 1 FROM permissions.club_role WHERE universe_id = $1 AND role = 'owner' AND club_id = ANY($2::bigint[]) AND user_id <> $3 LIMIT 1`, [universeId, clubIds, userId])).rowCount === 1;
}
export async function countWorlds(db: Db | Tx, hostUserId?: string): Promise<number> {
  return (await db.query<{ n: number }>('SELECT count(*)::int n FROM permissions.private_world WHERE closed_at IS NULL AND ($1::bigint IS NULL OR host_user_id = $1)', [hostUserId ?? null])).rows[0]!.n;
}

export async function registerWorld(tx: Tx, w: { universeId: string; mode: WorldMode; hostUserId: string; maxMembers: number }): Promise<void> {
  await tx.query('INSERT INTO permissions.private_world (universe_id, mode, host_user_id, max_members) VALUES ($1,$2,$3,$4)', [w.universeId, w.mode, w.hostUserId, w.mode === 'solo' ? 1 : w.maxMembers]);
  await tx.query('INSERT INTO permissions.world_member (universe_id, user_id) VALUES ($1,$2)', [w.universeId, w.hostUserId]);
}

/** Entrar de novo não tem efeito. Devolve se a pessoa é nova no mundo. */
export async function enterWorld(tx: Tx, w: PrivateWorld, userId: string): Promise<boolean> {
  const members = await worldMembers(tx, w.universeId);
  if (members.some((m) => m.userId === userId)) return false;
  if (members.length >= w.maxMembers) throw new AppError('world_full');
  await tx.query('INSERT INTO permissions.world_member (universe_id, user_id) VALUES ($1,$2)', [w.universeId, userId]);
  return true;
}

/** Tira a pessoa, que já não pode ter cargo no universo. Sai o anfitrião: assume quem entrou antes. Sai o último: o mundo fecha. */
export async function dropMember(tx: Tx, w: PrivateWorld, userId: string, removed = false): Promise<{ closed: boolean; host: string | null }> {
  await tx.query('DELETE FROM permissions.world_member WHERE universe_id = $1 AND user_id = $2', [w.universeId, userId]);
  const next = (await worldMembers(tx, w.universeId))[0];
  if (!next) { await shutWorld(tx, w.universeId); return { closed: true, host: null }; }
  if (w.hostUserId === userId) await tx.query('UPDATE permissions.private_world SET host_user_id = $2 WHERE universe_id = $1', [w.universeId, next.userId]);
  const host = w.hostUserId === userId ? next.userId : null;
  await tx.query('INSERT INTO permissions.world_departure (universe_id, user_id, removed, new_host_id) VALUES ($1,$2,$3,$4)', [w.universeId, userId, removed, host]);
  // Sobrou uma pessoa: o relógio deixa de mandar.
  if ((await worldMembers(tx, w.universeId)).length < 2) await handOver(tx, w.universeId);
  await moveOn(tx, w.universeId);
  return { closed: false, host };
}

/** As saídas dos últimos três dias, no relógio de verdade, desde que a pessoa está no mundo. */
export async function departuresSince(db: Db | Tx, universeId: string, joinedAt: Date): Promise<{ userId: string; removed: boolean; newHostId: string | null }[]> {
  return (await db.query<{ userId: string; removed: boolean; newHostId: string | null }>(
    `SELECT user_id "userId", removed, new_host_id "newHostId" FROM permissions.world_departure WHERE universe_id = $1 AND left_at > greatest(now() - interval '3 days', $2::timestamptz) ORDER BY id`, [universeId, joinedAt])).rows;
}

/** O mundo para e some para todos. A história continua no banco: nada do que aconteceu é apagado. */
async function shutWorld(tx: Tx, universeId: string): Promise<void> {
  await tx.query('UPDATE permissions.private_world SET closed_at = now(), invite_code = NULL, invite_expires_at = NULL, moves_at = NULL WHERE universe_id = $1', [universeId]);
  await stopPace(tx, universeId);
}

/** Por quantos dias de verdade o anfitrião pode reabrir o que fechou. */
export const REOPEN_DAYS = 7;
export interface ClosedRole { userId: string; clubId: string; role: string }

/** Fecha guardando quem era o quê. Os cargos saem, e quem chama devolve os clubes à IA; nada mais deles muda. */
export async function parkWorld(tx: Tx, universeId: string): Promise<void> {
  await tx.query(`INSERT INTO permissions.world_closed_role (universe_id, user_id, club_id, role) SELECT universe_id, user_id, club_id, role FROM permissions.club_role WHERE universe_id = $1`, [universeId]);
  await tx.query('UPDATE permissions.private_world SET closed_at = now(), reopen_until = now() + make_interval(days => $2), invite_code = NULL, invite_expires_at = NULL, moves_at = NULL WHERE universe_id = $1', [universeId, REOPEN_DAYS]);
  await haltPace(tx, universeId, true);
}

/** Os mundos que a pessoa fechou e ainda pode reabrir. */
export async function reopenable(db: Db | Tx, hostUserId: string): Promise<{ universeId: string; until: Date }[]> {
  return (await db.query<{ universeId: string; until: Date }>('SELECT universe_id "universeId", reopen_until "until" FROM permissions.private_world WHERE host_user_id = $1 AND reopen_until > now() ORDER BY reopen_until DESC', [hostUserId])).rows;
}

/** Reabre e devolve os cargos a repor, os de dono primeiro. Contas apagadas nesse meio tempo ficam de fora. Nulo: não há o que reabrir. */
export async function unparkWorld(tx: Tx, universeId: string, hostUserId: string): Promise<ClosedRole[] | null> {
  const r = await tx.query('UPDATE permissions.private_world SET closed_at = NULL, reopen_until = NULL WHERE universe_id = $1 AND host_user_id = $2 AND reopen_until > now()', [universeId, hostUserId]);
  if (!r.rowCount) return null;
  await tx.query('DELETE FROM permissions.world_member m USING identity.app_user a WHERE m.universe_id = $1 AND a.id = m.user_id AND a.deleted_at IS NOT NULL', [universeId]);
  await tx.query('UPDATE permissions.world_member SET ready_until = NULL, answered_at = NULL, absent = false, away_from = NULL WHERE universe_id = $1', [universeId]);
  const { rows } = await tx.query<ClosedRole>(
    `WITH d AS (DELETE FROM permissions.world_closed_role WHERE universe_id = $1 RETURNING user_id, club_id, role)
     SELECT d.user_id "userId", d.club_id "clubId", d.role FROM d JOIN identity.app_user a ON a.id = d.user_id AND a.deleted_at IS NULL ORDER BY d.role <> 'owner', d.club_id, d.user_id`, [universeId]);
  await haltPace(tx, universeId, false);
  return rows;
}

export async function setMaxMembers(tx: Tx, w: PrivateWorld, max: number): Promise<void> {
  if (w.mode === 'solo' || max < (await worldMembers(tx, w.universeId)).length) throw new AppError('invalid_request', ['maxMembers']);
  await tx.query('UPDATE permissions.private_world SET max_members = $2 WHERE universe_id = $1', [w.universeId, max]);
}

export async function setWait(tx: Tx, universeId: string, minutes: number): Promise<void> {
  await tx.query('UPDATE permissions.private_world SET wait_minutes = $2 WHERE universe_id = $1', [universeId, minutes]);
}
/** Mundos cujo prazo de espera acabou e que ainda não seguiram. */
export async function overdueWorlds(db: Db): Promise<string[]> {
  return (await db.query<{ id: string }>('SELECT universe_id id FROM permissions.private_world WHERE moves_at <= clock_timestamp() ORDER BY moves_at')).rows.map((r) => r.id);
}

/** Código novo, ou nenhum. O anterior deixa de valer na hora. */
export async function setInvite(tx: Tx, universeId: string, open: boolean): Promise<void> {
  const code = open ? Array.from({ length: 8 }, () => LETTERS[randomInt(LETTERS.length)]).join('') : null;
  await tx.query(`UPDATE permissions.private_world SET invite_code = $2, invite_expires_at = CASE WHEN $2::text IS NOT NULL THEN now() + make_interval(days => $3) END WHERE universe_id = $1`, [universeId, code, INVITE_DAYS]);
}

/** O anfitrião diz que a pessoa sumiu, e o mundo deixa de esperar por ela; ou volta a esperar. Ela mesma desfaz ao responder. */
export async function setAway(tx: Tx, universeId: string, userId: string, away: boolean): Promise<void> {
  await tx.query(away
    ? 'UPDATE permissions.world_member m SET absent = true, away_from = coalesce(m.away_from, u.current_day), ready_until = NULL, results_only = NULL FROM world.universe u WHERE u.id = m.universe_id AND m.universe_id = $1 AND m.user_id = $2'
    : 'UPDATE permissions.world_member SET absent = false, missed_from = coalesce(missed_from, away_from), away_from = NULL, answered_at = clock_timestamp() WHERE universe_id = $1 AND user_id = $2', [universeId, userId]);
}

/** O dono do clube quer só o resultado dos jogos de `day`; nulo, volta a querer assistir. */
export async function setResultsOnly(tx: Tx, universeId: string, userId: string, day: string | null): Promise<void> {
  await tx.query('UPDATE permissions.world_member SET results_only = $3 WHERE universe_id = $1 AND user_id = $2', [universeId, userId, day]);
}
/** Clubes cujo dono pediu só o resultado dos jogos deste dia, ou não respondeu no prazo: partida ao vivo de quem não está seguraria os outros. */
export async function resultOnlyClubs(tx: Tx, universeId: string, day: string): Promise<Set<string>> {
  const { rows } = await tx.query<{ id: string }>(
    `SELECT r.club_id id FROM permissions.club_role r JOIN permissions.world_member m ON m.universe_id = r.universe_id AND m.user_id = r.user_id
     WHERE r.universe_id = $1 AND r.role = 'owner' AND (m.results_only = $2 OR m.absent)`, [universeId, day]);
  return new Set(rows.map((r) => r.id));
}

/** Nulo: a pessoa está aqui, mas não está pronta. Quem já estava pronto e só mudou a data não recomeça o prazo dos outros. */
/** `asked`: a pessoa mesma pediu mais tempo ("esperem por mim" ou "não estou pronto"). Entrar ou pegar um clube não pede. */
export async function setReady(tx: Tx, universeId: string, userId: string, until: string | null, asked = false): Promise<void> {
  await tx.query(
    `UPDATE permissions.world_member m SET ready_until = $3, absent = false, missed_from = coalesce(m.missed_from, m.away_from), away_from = NULL, answered_at = CASE WHEN $3::date IS NOT NULL AND m.ready_until > u.current_day THEN m.answered_at ELSE clock_timestamp() END, wait_asked_at = CASE WHEN $3::date IS NOT NULL THEN NULL WHEN $4::boolean THEN clock_timestamp() ELSE m.wait_asked_at END
     FROM world.universe u WHERE u.id = m.universe_id AND m.universe_id = $1 AND m.user_id = $2`, [universeId, userId, until, asked]);
}

/**
 * Deixa o mundo andar até onde os donos de clube já concordaram. Espera por todos; quem não responde no prazo do mundo, contado do primeiro que
 * ficou pronto ou da última resposta da própria pessoa, deixa de segurar os outros, agora e nos próximos avanços, até responder de novo. Chamado sempre que muda quem precisa concordar: alguém fica
 * pronto, desiste, assume ou larga um clube, ou o prazo acaba. Em mundo com hora marcada, não faz nada.
 */
export async function moveOn(tx: Tx, universeId: string): Promise<void> {
  const { rows } = await tx.query<{ until: string | null; at: Date | null; go: boolean; everyone: boolean }>(
    `WITH owner AS (
       SELECT m.user_id, m.ready_until, m.answered_at, m.wait_asked_at, coalesce(m.ready_until > u.current_day, false) ready
       FROM permissions.club_role r JOIN permissions.world_member m ON m.universe_id = r.universe_id AND m.user_id = r.user_id JOIN world.universe u ON u.id = r.universe_id
       WHERE r.universe_id = $1 AND r.role = 'owner' AND NOT m.absent
     ), t AS (
       SELECT min(ready_until) FILTER (WHERE ready)::text until, coalesce(bool_and(ready), false) everyone, min(answered_at) FILTER (WHERE ready) first_ready, greatest(min(answered_at) FILTER (WHERE ready), max(wait_asked_at) FILTER (WHERE NOT ready)) since FROM owner
     )
     SELECT until, everyone, CASE WHEN until IS NOT NULL AND NOT everyone THEN LEAST(since + make_interval(mins => w.wait_minutes), first_ready + make_interval(mins => 2 * w.wait_minutes)) END at,
       everyone OR coalesce(until IS NOT NULL AND LEAST(since + make_interval(mins => w.wait_minutes), first_ready + make_interval(mins => 2 * w.wait_minutes)) <= clock_timestamp(), false) go
     FROM t LEFT JOIN permissions.private_world w ON w.universe_id = $1`, [universeId]);
  const r = rows[0]!;
  const byHand = (await tx.query('SELECT 1 FROM world.pace WHERE universe_id = $1 AND by_hand', [universeId])).rowCount === 1;
  const waiting = !r.go && r.at !== null && byHand;
  // O prazo venceu: quem faltou deixa de ser esperado. Com hora marcada ninguém segura o mundo, então ninguém fica ausente.
  if (byHand && r.go && !r.everyone) {
    await tx.query(`UPDATE permissions.world_member m SET absent = true, away_from = coalesce(m.away_from, u.current_day) FROM world.universe u, permissions.club_role r
      WHERE m.universe_id = $1 AND u.id = m.universe_id AND r.universe_id = m.universe_id AND r.user_id = m.user_id AND r.role = 'owner' AND NOT coalesce(m.ready_until > u.current_day, false)`, [universeId]);
  }
  await tx.query('UPDATE permissions.private_world SET moves_at = $2 WHERE universe_id = $1 AND moves_at IS DISTINCT FROM $2::timestamptz', [universeId, waiting ? r.at : null]);
  await goUntil(tx, universeId, r.go ? r.until : null);
}

/** De onde o avanço em curso, ou o último, saiu, e o que já pedia decisão então. Nulo: não há o que comparar. */
export async function watchOf(db: Db | Tx, universeId: string): Promise<{ wentFrom: string | null; seen: string[]; stoppedFor: string[] } | undefined> {
  return (await db.query<{ wentFrom: string | null; seen: string[]; stoppedFor: string[] }>('SELECT went_from::text "wentFrom", seen, stopped_for::text[] "stoppedFor" FROM permissions.private_world WHERE universe_id = $1 AND closed_at IS NULL', [universeId])).rows[0];
}
/** Nulo esquece o avanço anterior. */
export async function setWatch(tx: Tx, universeId: string, wentFrom: string | null, seen: string[]): Promise<void> {
  await tx.query(`UPDATE permissions.private_world SET went_from = $2, seen = $3, stopped_for = '{}' WHERE universe_id = $1`, [universeId, wentFrom, seen]);
}
/**
 * Para o mundo por causa de `because`: só o "pode avançar" deles é desfeito, e o prazo de quem não responde conta daqui.
 * Quem não tem nada a decidir continua pronto, e o mundo segue quando os outros pedirem de novo.
 */
export async function haltWorld(tx: Tx, universeId: string, because: string[]): Promise<void> {
  await tx.query('UPDATE permissions.world_member SET ready_until = NULL, results_only = NULL, answered_at = clock_timestamp() WHERE universe_id = $1 AND user_id = ANY($2::bigint[])', [universeId, because]);
  await tx.query('UPDATE permissions.private_world SET stopped_for = $2::bigint[] WHERE universe_id = $1', [universeId, because]);
  await moveOn(tx, universeId);
  await goUntil(tx, universeId, null);
}

/**
 * A pessoa está vendo o mundo hoje. Se passou mais de um dia desde a última vez, guarda de onde contar o que ela perdeu, até que diga que leu.
 */
export async function markSeen(tx: Tx, universeId: string, userId: string, dismiss: boolean): Promise<void> {
  await tx.query(
    `UPDATE permissions.world_member m SET seen_day = u.current_day,
       missed_from = CASE WHEN $3 THEN NULL WHEN u.current_day - m.seen_day >= 2 THEN coalesce(m.missed_from, m.seen_day) ELSE m.missed_from END
     FROM world.universe u WHERE u.id = m.universe_id AND m.universe_id = $1 AND m.user_id = $2`, [universeId, userId, dismiss]);
}
