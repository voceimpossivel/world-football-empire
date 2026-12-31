// Uso: WFE_DATABASE_URL=... node src/app/ops.ts [--json] [--days=7]
// Resumo operacional, só leitura, a partir do banco. Vale para todos os servidores juntos.
import { readdir } from 'node:fs/promises';
import { connect, inTx, type Db } from '../platform/db.ts';
import { pendingEvents } from '../platform/events.ts';
import { integrityState, type IntegrityState } from './integrity-watch.ts';

/** Quem consome o quê. Um teste confere esta lista com o que `runConsumers` realmente pede. */
export const CONSUMERS: [string, string[]][] = [['permissions', ['identity.user_deleted']], ['multiplayer', ['identity.user_deleted']], ['notifications', ['identity.user_deleted']], ['calendar', ['matches.match_completed']]];
const ROWS = 100;

export interface Summary {
  days: number;
  /** server é o último a assumir a partida; hasOwner diz se ele ainda a tem. overdueSeconds: há quanto tempo o prazo venceu. */
  live: { matchId: string; server: string | null; hasOwner: boolean; overdueSeconds: number; recoveries: number; tick: number; startedAt: Date }[];
  failures: { matchId: string; stillLive: boolean; count: number; lastHour: number; servers: string[]; lastAt: Date; lastPhase: string; lastTick: number | null; lastMessage: string }[];
  pending: { consumer: string; pending: number; oldestSeconds: number }[];
  /** Só de partidas concluídas: a recusa do motor entra no banco com a súmula. */
  refusedOrders: { matchId: string; side: 'home' | 'away'; reason: string; count: number }[];
  /** voided nulo: partida em andamento. O número denunciaria a um treinador quantas ordens o rival deu. */
  rollbacks: { matchId: string; fromTick: number; toTick: number; reason: string; note: string; actorUserId: string; voided: number | null; at: Date }[];
  /** ended: partidas concluídas com o lado ainda no automático. Indício para investigar, não prova de abuso. */
  autopilot: { clubId: string; club: string; matches: number; switches: number; ended: number }[];
  worlds: World[];
  /** Nulo: a conferência automática nunca rodou. */
  integrity: IntegrityState | null;
}
/** Universos com ritmo. lateSeconds: há quanto tempo o próximo passo passou da hora; esperar uma partida ao vivo dentro do prazo não conta. */
export interface World { universeId: string; name: string; day: string; paused: boolean; lateSeconds: number; failures: number; lastError: string | null }
const WORLDS = `SELECT u.id "universeId", u.name, u.current_day::text "day", p.paused OR (p.by_hand AND NOT coalesce(p.go_until > u.current_day, false)) paused, p.failures, p.last_error "lastError",
    CASE WHEN p.paused OR p.by_hand THEN 0 ELSE greatest(0, extract(epoch FROM clock_timestamp() - CASE WHEN p.opened_day = u.current_day THEN greatest(p.day_starts_at + p.day_seconds * interval '1 s',
      (SELECT max(k.deadline_at) FROM matches.kickoff k JOIN matches.match m ON m.id = k.match_id JOIN calendar.fixture f ON f.id = m.fixture_id WHERE f.universe_id = u.id AND f.world_day = u.current_day AND m.status = 'live'))
      ELSE p.day_starts_at + p.lineup_seconds * interval '1 s' END)) END::float8 "lateSeconds"
  FROM world.pace p JOIN world.universe u ON u.id = p.universe_id WHERE NOT p.halted ORDER BY "lateSeconds" DESC, u.id`;
export const worlds = async (db: Db): Promise<World[]> => (await db.query<World>(WORLDS)).rows;

export function summary(db: Db, days = 7): Promise<Summary> {
  return inTx(db, async (tx) => {
    await tx.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY');
    const all = async <K extends keyof Summary>(_: K, sql: string): Promise<Summary[K]> => (await tx.query(`${sql} LIMIT ${ROWS}`, sql.includes('$1') ? [days] : [])).rows as unknown as Summary[K];
    const recent = `> now() - $1 * interval '1 day'`;
    return {
      days,
      live: await all('live', `SELECT match_id "matchId", server, owner IS NOT NULL "hasOwner", greatest(recoveries, 0) recoveries, horizon::int tick, started_at "startedAt",
          greatest(0, extract(epoch FROM clock_timestamp() - lease_until))::float8 "overdueSeconds" FROM matches.live ORDER BY "overdueSeconds" DESC, match_id`),
      failures: await all('failures', `SELECT match_id "matchId", EXISTS (SELECT 1 FROM matches.live l WHERE l.match_id = f.match_id) "stillLive", count(*)::int count,
          count(*) FILTER (WHERE at > now() - interval '1 hour')::int "lastHour", array_agg(DISTINCT server) servers, max(at) "lastAt",
          (array_agg(phase ORDER BY id DESC))[1] "lastPhase", (array_agg(tick ORDER BY id DESC))[1]::int "lastTick", (array_agg(message ORDER BY id DESC))[1] "lastMessage"
          FROM matches.failure f WHERE at ${recent} GROUP BY match_id ORDER BY "stillLive" DESC, "lastHour" DESC, count DESC, match_id`), // os alertas leem o começo da lista
      pending: await pendingEvents(tx, CONSUMERS),
      refusedOrders: await all('refusedOrders', `SELECT e.match_id "matchId", CASE e.side WHEN 0 THEN 'home' ELSE 'away' END side, e.detail reason, count(*)::int count
          FROM matches.match_event e JOIN matches.match m ON m.id = e.match_id WHERE e.type = 'command_rejected' AND m.completed_at ${recent}
          GROUP BY e.match_id, e.side, e.detail ORDER BY count DESC, e.match_id, e.side, e.detail`),
      rollbacks: await all('rollbacks', `SELECT match_id "matchId", from_tick::int "fromTick", to_tick::int "toTick", reason, note, actor_user_id "actorUserId", at,
          CASE WHEN EXISTS (SELECT 1 FROM matches.match m WHERE m.id = r.match_id AND m.status = 'live') THEN NULL ELSE (SELECT count(*)::int FROM matches.command_void v WHERE v.rollback_id = r.id) END voided FROM matches.rollback r WHERE at ${recent} ORDER BY id DESC`),
      autopilot: await all('autopilot', `WITH c AS (SELECT x.id, x.match_id, x.side, x.control, x.id = max(x.id) OVER (PARTITION BY x.match_id, x.side) last FROM matches.control_change x WHERE at ${recent})
          SELECT b.id "clubId", b.name club, count(DISTINCT c.match_id)::int matches, count(*)::int switches, count(*) FILTER (WHERE c.last AND m.status = 'completed')::int ended
          FROM c JOIN matches.match m ON m.id = c.match_id JOIN calendar.fixture f ON f.id = m.fixture_id
          JOIN clubs.team t ON t.id = CASE c.side WHEN 0 THEN f.home_team_id ELSE f.away_team_id END JOIN clubs.club b ON b.id = t.club_id
          WHERE c.control = 'autopilot' GROUP BY b.id, b.name ORDER BY matches DESC, switches DESC, b.id`),
      worlds: await all('worlds', WORLDS),
      integrity: await integrityState(tx),
    };
  });
}

/** O que falta para atender: null, ou as migrações não aplicadas. Banco fora do ar lança erro. */
export async function notReady(db: Db): Promise<string | null> {
  const files = (await readdir(new URL('../../migrations/', import.meta.url))).filter((f) => f.endsWith('.sql'));
  if (!(await db.query<{ t: string | null }>(`SELECT to_regclass('public.schema_migration') t`)).rows[0]!.t) return 'banco sem migrações';
  const done = new Set((await db.query<{ name: string }>('SELECT name FROM public.schema_migration')).rows.map((r) => r.name));
  const missing = files.filter((f) => !done.has(f));
  return missing.length ? `migrações pendentes: ${missing.sort().join(', ')}` : null;
}

/** Uma seção por assunto. Lista cortada é avisada, para ninguém ler "100" como total. */
function print(s: Summary): string {
  const at = (d: Date): string => d.toISOString().slice(0, 19).replace('T', ' ');
  const part = <T>(title: string, rows: T[], line: (r: T) => string): string =>
    `${title}: ${rows.length || 'nenhuma ocorrência'}${rows.length === ROWS ? ` (lista cortada em ${ROWS})` : ''}\n${rows.map((r) => `  ${line(r)}\n`).join('')}`;
  return [
    part('Partidas ao vivo', s.live, (r) => `partida ${r.matchId}: ${r.hasOwner ? `em ${r.server}` : `sem dono${r.server ? `, última em ${r.server}` : ''}`}, tick ${r.tick}, ${r.recoveries < 1 ? 'nenhuma retomada' : `${r.recoveries} retomadas`}${r.overdueSeconds ? `, PRAZO VENCIDO há ${r.overdueSeconds.toFixed(0)} s` : ''}`),
    part(`Partidas com falha em ${s.days} dias`, s.failures, (r) => `partida ${r.matchId}${r.stillLive ? ' (ainda ao vivo)' : ''}: ${r.count} falhas, ${r.lastHour} na última hora, em ${r.servers.join(', ')}; a última às ${at(r.lastAt)} ${r.lastPhase === 'open' ? 'ao abrir' : `no tick ${r.lastTick}`}: ${r.lastMessage}`),
    part('Eventos por consumidor', s.pending, (r) => `${r.consumer}: ${r.pending} pendentes${r.pending ? `, o mais antigo há ${r.oldestSeconds.toFixed(0)} s` : ''}`),
    part(`Ordens recusadas pelo motor em ${s.days} dias, só partidas concluídas`, s.refusedOrders, (r) => `partida ${r.matchId}, ${r.side === 'home' ? 'mandante' : 'visitante'}: ${r.count} × ${r.reason}`),
    part(`Rollbacks em ${s.days} dias`, s.rollbacks, (r) => `partida ${r.matchId}: tick ${r.fromTick} → ${r.toTick}, ${r.voided === null ? 'partida em andamento' : `${r.voided} ordens anuladas`}, ${r.reason}, usuário ${r.actorUserId}, ${at(r.at)}: ${r.note}`),
    part(`Trocas para o automático em ${s.days} dias`, s.autopilot, (r) => `${r.club} (${r.clubId}): ${r.switches} trocas em ${r.matches} partidas, ${r.ended} concluídas sem o treinador`),
    part('Universos com ritmo', s.worlds, (r) => `${r.name} (${r.universeId}), em ${r.day}${r.paused ? ', pausado' : ''}${r.lateSeconds >= 1 ? `, ATRASADO ${r.lateSeconds.toFixed(0)} s` : ''}${r.failures ? `, ${r.failures} falhas seguidas: ${r.lastError}` : ''}`),
    `Integridade: ${!s.integrity ? 'nunca conferida' : `${s.integrity.checkedAt ? `conferida às ${at(s.integrity.checkedAt)}` : 'nunca terminou'}${s.integrity.error ? `, a última tentativa falhou: ${s.integrity.error}` : ''}`}\n${(s.integrity?.problems ?? []).map((p) => `  PROBLEMA ${p.check}: ${p.count}, o primeiro ${p.first}\n`).join('')}`,
  ].join('\n');
}

if (import.meta.main) {
  const args = process.argv.slice(2), url = process.env['WFE_DATABASE_URL'];
  const days = Number(args.find((a) => a.startsWith('--days='))?.slice(7) ?? 7);
  if (!url || !(days > 0 && days <= 3650) || args.some((a) => a !== '--json' && !a.startsWith('--days='))) {
    console.error('uso: WFE_DATABASE_URL=... node src/app/ops.ts [--json] [--days=7]');
    process.exit(2);
  }
  const db = connect(url);
  try {
    const s = await summary(db, days);
    process.stdout.write(args.includes('--json') ? `${JSON.stringify(s, null, 2)}\n` : print(s));
  } catch (e) { console.error((e as Error).message); process.exitCode = 1; } finally { await db.end(); }
}
