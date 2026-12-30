// Uso: WFE_DATABASE_URL=... node src/app/alerts.ts
// Escreve uma linha JSON por alerta ativo. Sai com 0 se nenhum, 1 se algum, 2 se não pôde avaliar. O processo principal
// avalia as mesmas regras a cada minuto, guarda em platform.alert e, com WFE_ALERT_WEBHOOK, envia (alert-delivery.ts).
import { connect } from '../platform/db.ts';
import { SERVER_NAME } from '../platform/metrics.ts';
import { summary, type Summary } from './ops.ts';

/** PROVISÓRIOS: escolhidos sem dados de uso real. Rever depois do laboratório de carga e do teste fechado. */
export const THRESHOLDS = {
  /** O prazo é de 5 s e a busca por partidas é a cada 1 s: passado disso, ninguém está assumindo. */
  ownerlessSeconds: 30,
  failuresPerHour: 3,
  pendingEventSeconds: 60,
  refusedOrdersPerSide: 30,
  rollbacksPerMatch: 2,
  /** Partidas do clube em que o treinador sumiu, no período do resumo. */
  autopilotMatches: 5,
  /** A primeira nova tentativa vem em 5 s e a terceira em 20 s. */
  worldFailures: 3,
  worldLateSeconds: 300,
  /** A conferência é diária: três seguidas não aconteceram. */
  integrityLateHours: 72,
} as const;

export interface Alert { rule: string; severity: 'critical' | 'warning'; subject: string; value: number; threshold: number; detail: string }

export function evaluate(s: Summary, t: Record<keyof typeof THRESHOLDS, number> = THRESHOLDS): Alert[] {
  const out: Alert[] = [];
  const check = (rule: string, severity: Alert['severity'], subject: string, value: number, threshold: number, detail: string): void => {
    if (value >= threshold) out.push({ rule, severity, subject, value, threshold, detail });
  };
  for (const r of s.live) check('match_without_owner', 'critical', `match:${r.matchId}`, Math.floor(r.overdueSeconds), t.ownerlessSeconds, `último servidor: ${r.server ?? 'nenhum'}`);
  for (const r of s.failures) if (r.stillLive) check('match_failing', 'critical', `match:${r.matchId}`, r.lastHour, t.failuresPerHour, `${r.servers.join(', ')}: ${r.lastMessage}`);
  for (const r of s.pending) if (r.pending) check('events_stuck', 'critical', `consumer:${r.consumer}`, Math.floor(r.oldestSeconds), t.pendingEventSeconds, `${r.pending} pendentes`);
  const sum = (rows: { key: string; n: number }[]): [string, number][] => [...rows.reduce((m, r) => m.set(r.key, (m.get(r.key) ?? 0) + r.n), new Map<string, number>())];
  for (const [key, n] of sum(s.refusedOrders.map((r) => ({ key: `match:${r.matchId}:${r.side}`, n: r.count })))) check('orders_refused', 'warning', key, n, t.refusedOrdersPerSide, 'ordens recusadas pelo motor');
  for (const [key, n] of sum(s.rollbacks.map((r) => ({ key: `match:${r.matchId}`, n: 1 })))) check('repeated_rollback', 'warning', key, n, t.rollbacksPerMatch, 'rollbacks na mesma partida');
  for (const r of s.autopilot) check('coach_absent_often', 'warning', `club:${r.clubId}`, r.matches, t.autopilotMatches, `${r.switches} trocas em ${s.days} dias; indício, não prova`);
  for (const r of s.worlds) {
    check('world_failing', 'critical', `universe:${r.universeId}`, r.failures, t.worldFailures, `parado em ${r.day}: ${r.lastError}`);
    check('world_late', 'critical', `universe:${r.universeId}`, Math.floor(r.lateSeconds), t.worldLateSeconds, `parado em ${r.day}`);
  }
  if (s.integrity) {
    for (const p of s.integrity.problems) check('integrity_problem', 'critical', `check:${p.check}`, p.count, 1, p.first);
    if (s.integrity.error) check('integrity_failing', 'warning', 'integrity', 1, 1, s.integrity.error);
    if (s.integrity.ageHours !== null) check('integrity_late', 'warning', 'integrity', Math.floor(s.integrity.ageHours), t.integrityLateHours, 'horas desde a última conferência completa');
  }
  return out;
}

const line = (state: 'firing' | 'resolved', a: Alert): string => JSON.stringify({ at: new Date().toISOString(), kind: 'alert', state, server: SERVER_NAME, ...a });

/** Escreve só o que mudou: uma linha quando o alerta surge e outra quando passa. */
export class AlertLog {
  #active = new Map<string, Alert>();
  readonly #write: (l: string) => void;
  constructor(write: (l: string) => void) { this.#write = write; }
  update(alerts: Alert[]): void {
    const now = new Map(alerts.map((a) => [`${a.rule} ${a.subject}`, a]));
    for (const [k, a] of now) if (!this.#active.has(k)) this.#write(line('firing', a));
    for (const [k, a] of this.#active) if (!now.has(k)) this.#write(line('resolved', a));
    this.#active = now;
  }
}

if (import.meta.main) {
  const url = process.env['WFE_DATABASE_URL'];
  if (!url) { console.error('uso: WFE_DATABASE_URL=... node src/app/alerts.ts'); process.exit(2); }
  const db = connect(url);
  try {
    const active = evaluate(await summary(db));
    for (const a of active) console.log(line('firing', a));
    process.exitCode = active.length ? 1 : 0;
  } catch (e) { console.error((e as Error).message); process.exitCode = 2; } finally { await db.end(); }
}
