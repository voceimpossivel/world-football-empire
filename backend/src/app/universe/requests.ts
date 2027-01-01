// Criação de mundo, pedida por um operador (oficial) ou por qualquer pessoa (dela, solo ou com amigos). O trabalho corre em outro processo, para não parar as partidas que este servidor simula.
// Não há tabela: o pedido e o desfecho são duas linhas da auditoria com o mesmo alvo, request:<uuid>.
import { spawn } from 'node:child_process';
import { randomInt, randomUUID } from 'node:crypto';
import { audit } from '../../platform/audit.ts';
import { connect, inTx, type Db, type Tx } from '../../platform/db.ts';
import { AppError } from '../../platform/errors.ts';
import { countWorlds, isOperator, registerWorld, type WorldMode } from '../../modules/permissions/contract.ts';
import { setPace } from '../../modules/world/contract.ts';
import { foundUniverse } from '../world/found.ts';
import { settings } from '../world/pace.ts';
import { DEFAULT_CLUBS, EXTRA_LEAGUES, EXTRA_OPTIONS } from './leagues.ts';

/** leagues: siglas de EXTRA_LEAGUES. dayMinutes nulo: o mundo oficial nasce parado e só anda por comando; o de pessoas anda quando elas mandam. owned ausente: oficial. */
export interface WorldRequest { name: string; leagues: string[]; dayMinutes: number | null; owned?: Owned | undefined }
export interface Owned { mode: WorldMode; maxMembers: number; summaryMatches?: boolean | undefined }
export interface RequestedWorld extends WorldRequest { status: 'creating' | 'created' | 'failed'; requestedAt: Date; universeId: string | null; error: string | null }
/** Criar o maior mundo leva por volta de quinze segundos. Passado isto sem desfecho, o processo morreu e pode-se pedir de novo. */
const LIMIT_MINUTES = 10;
/** Cada mundo aberto custa processador todo dia e guarda a própria história: os limites protegem o servidor de todos. */
export const WORLD_LIMITS = { person: 2, week: 5, server: Number(process.env['WFE_MAX_WORLDS'] ?? 10) };

async function operator(tx: Db | Tx, userId: string): Promise<void> { if (!(await isOperator(tx, userId))) throw new AppError('forbidden'); }

/** O último pedido de mundo oficial; com userId, o último de mundo próprio daquela pessoa; com 'any', o último de todos. */
async function latest(tx: Db | Tx, of: { userId: string } | 'official' | 'any'): Promise<RequestedWorld | null> {
  const r = (await tx.query<{ detail: WorldRequest; at: Date; late: boolean; action: string | null; outcome: { universeId?: string; error?: string } | null }>(
    `SELECT r.detail, r.at, r.at < now() - make_interval(mins => $1) late, o.action, o.detail outcome
     FROM (SELECT * FROM platform.audit WHERE action = 'operations.world_requested' AND CASE $2 WHEN 'any' THEN true WHEN 'official' THEN NOT detail ? 'owned' ELSE detail ? 'owned' AND actor_user_id = $3 END ORDER BY id DESC LIMIT 1) r
     LEFT JOIN LATERAL (SELECT action, detail FROM platform.audit WHERE target = r.target AND id > r.id AND action IN ('operations.world_created', 'operations.world_failed') ORDER BY id LIMIT 1) o ON true`, [LIMIT_MINUTES, typeof of === 'string' ? of : 'own', typeof of === 'string' ? null : of.userId])).rows[0];
  if (!r) return null;
  const status = r.action === 'operations.world_created' ? 'created' : r.action || r.late ? 'failed' : 'creating';
  return { name: r.detail.name, leagues: r.detail.leagues, dayMinutes: r.detail.dayMinutes, status, requestedAt: r.at, universeId: r.outcome?.universeId ?? null, error: r.outcome?.error ?? null };
}

/** Nulo: sem hora marcada. A duração do dia, que o banco exige, fica guardada e não é usada. */
export const paceFor = (dayMinutes: number | null) => ({ ...settings({ dayMinutes: String(dayMinutes ?? 30) }), byHand: dayMinutes === null });

/** O que dá para escolher e como foi o último pedido. */
export async function worldRequests(db: Db, userId: string): Promise<{ defaultClubs: number; options: typeof EXTRA_OPTIONS; latest: RequestedWorld | null }> {
  await operator(db, userId);
  return { defaultClubs: DEFAULT_CLUBS, options: EXTRA_OPTIONS, latest: await latest(db, 'official') };
}
export const ownRequest = (db: Db | Tx, userId: string): Promise<RequestedWorld | null> => latest(db, { userId });

/** O que impede esta pessoa de criar mais um mundo agora; nulo, nada. */
export async function worldLimit(tx: Db | Tx, userId: string): Promise<'person' | 'week' | 'server' | null> {
  if ((await countWorlds(tx, userId)) >= WORLD_LIMITS.person) return 'person';
  // Fechar e criar de novo não devolve o espaço em disco. Pedido que falhou não conta.
  const { n } = (await tx.query<{ n: number }>(`SELECT count(*)::int n FROM platform.audit r WHERE action = 'operations.world_requested' AND actor_user_id = $1 AND detail ? 'owned' AND at > now() - interval '7 days'
    AND NOT EXISTS (SELECT 1 FROM platform.audit f WHERE f.target = r.target AND f.action = 'operations.world_failed')`, [userId])).rows[0]!;
  if (n >= WORLD_LIMITS.week) return 'week';
  return (await countWorlds(tx)) >= WORLD_LIMITS.server ? 'server' : null;
}

const failed = (tx: Tx, userId: string, target: string, e: string): Promise<void> => audit(tx, userId, 'operations.world_failed', target, { error: e.slice(0, 300) });

/** Um mundo de cada vez, em todos os servidores: criar dois juntos encheria a máquina. Responde assim que o pedido está gravado. */
export async function requestWorld(db: Db, userId: string, w: WorldRequest): Promise<RequestedWorld> {
  const leagues = [...new Set(w.leagues)].sort(), unknown = leagues.filter((c) => !EXTRA_LEAGUES.includes(c));
  if (unknown.length) throw new AppError('invalid_request', ['leagues']);
  const target = `request:${randomUUID()}`, order = { name: w.name, leagues, dayMinutes: w.dayMinutes, ...(w.owned ? { owned: w.owned } : {}) };
  const saved = await inTx(db, async (tx) => {
    if (!w.owned) await operator(tx, userId);
    await tx.query(`SELECT pg_advisory_xact_lock(hashtext('operations.world_requested'))`);
    if ((await latest(tx, 'any'))?.status === 'creating') throw new AppError('world_being_created');
    const limit = w.owned ? await worldLimit(tx, userId) : null;
    if (limit) throw new AppError('world_limit', [limit]);
    await audit(tx, userId, 'operations.world_requested', target, order);
    return (await latest(tx, 'any'))!;
  });
  const url = (db.options as { connectionString?: string }).connectionString!;
  const p = spawn(process.execPath, [import.meta.filename, JSON.stringify({ ...order, userId, target })], { stdio: ['ignore', 'ignore', 'inherit'], timeout: LIMIT_MINUTES * 60_000, env: { ...process.env, WFE_DATABASE_URL: url } });
  // O processo grava o próprio desfecho; daqui só sai o que ele não pôde gravar por ter caído.
  let over = false;
  const lost = (why: string): void => {
    if (over) return;
    over = true;
    inTx(db, async (tx) => { if ((await tx.query(`SELECT 1 FROM platform.audit WHERE target = $1 AND action <> 'operations.world_requested'`, [target])).rowCount === 0) await failed(tx, userId, target, why); }).catch((e: unknown) => console.error('criação de mundo', e));
  };
  p.on('error', (e) => lost(e.message));
  p.on('exit', (code, signal) => { if (code) lost(`o processo saiu com ${code}`); else if (signal) lost(`o processo foi parado por ${signal}`); });
  return saved;
}

if (import.meta.main) {
  const { name, leagues, dayMinutes, owned, userId, target } = JSON.parse(process.argv[2]!) as WorldRequest & { userId: string; target: string };
  const db = connect(process.env['WFE_DATABASE_URL']!);
  try {
    const { universeId } = await foundUniverse(db, 'real', randomInt(2 ** 47), { name, kind: owned ? 'custom' : 'official', leagues });
    await inTx(db, async (tx) => {
      if (owned) await registerWorld(tx, { universeId, mode: owned.mode, maxMembers: owned.maxMembers, hostUserId: userId });
      if (owned?.summaryMatches) await tx.query('UPDATE world.universe SET summary_matches = true WHERE id = $1', [universeId]);
      if (owned || dayMinutes !== null) await setPace(tx, universeId, paceFor(owned ? null : dayMinutes)); // mundo de pessoas nasce à mão: relógio, só depois que houver amigos
      await audit(tx, userId, 'operations.world_created', target, { universeId });
    });
  } catch (e) {
    console.error('criação de mundo', e);
    process.exitCode = 1;
    await inTx(db, (tx) => failed(tx, userId, target, (e as Error).message));
  } finally { await db.end(); }
}
