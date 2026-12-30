import { inTx, type Db } from '../platform/db.ts';
import { SERVER_NAME } from '../platform/metrics.ts';
import type { Alert } from './alerts.ts';

const LOCK = 7207;
/** Alertas por envio, e há quantas horas no máximo um alerta que nunca saiu ainda interessa: ligar o envio não despeja o passado inteiro. */
const BATCH = 50, FRESH_HOURS = 24;

/** Guarda o que surgiu e o que passou. Vários servidores avaliam as mesmas regras; no banco cada assunto em aberto é uma linha só. */
export async function recordAlerts(db: Db, alerts: Alert[]): Promise<void> {
  await inTx(db, async (tx) => {
    await tx.query('SELECT pg_advisory_xact_lock($1)', [LOCK]);
    const open = new Map((await tx.query<{ id: string; k: string }>(`SELECT id, rule || ' ' || subject k FROM platform.alert WHERE resolved_at IS NULL`)).rows.map((r) => [r.k, r.id]));
    const now = new Map(alerts.map((a) => [`${a.rule} ${a.subject}`, a]));
    for (const [k, a] of now) if (!open.has(k)) await tx.query(
      'INSERT INTO platform.alert (rule, subject, severity, value, threshold, detail, server) VALUES ($1,$2,$3,$4,$5,$6,$7)', [a.rule, a.subject, a.severity, a.value, a.threshold, a.detail.slice(0, 1000), SERVER_NAME]);
    const gone = [...open].filter(([k]) => !now.has(k)).map(([, id]) => id);
    if (gone.length) await tx.query('UPDATE platform.alert SET resolved_at = now() WHERE id = ANY($1)', [gone]);
  });
}

interface Row { id: string; rule: string; subject: string; severity: 'critical' | 'warning'; value: number; threshold: number; detail: string; firedAt: Date; resolvedAt: Date | null; fresh: boolean }
/** O endereço costuma ser um segredo por si só: quem o tem publica no canal. Por isso só por HTTPS, sem seguir desvio, e nunca em mensagem de erro. */
export function webhook(address: string): URL {
  let url: URL;
  try { url = new URL(address); } catch { throw new Error('WFE_ALERT_WEBHOOK não é um endereço'); }
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname))) throw new Error('WFE_ALERT_WEBHOOK precisa ser https');
  return url;
}

/**
 * Envia o que ainda não saiu, em um POST só, e marca o que saiu. Sem resposta 2xx nada é marcado e a próxima volta tenta de novo: um alerta pode chegar
 * duas vezes, nunca sumir. `text` e `content` levam o mesmo resumo, o primeiro para Slack e parecidos, o segundo para Discord.
 */
export async function deliverAlerts(db: Db, to: URL, timeoutMs = 10_000): Promise<number> {
  const { rows } = await db.query<Row>(
    `SELECT id, rule, subject, severity, value, threshold, detail, fired_at "firedAt", resolved_at "resolvedAt", fired_sent_at IS NULL fresh FROM platform.alert
     WHERE (fired_sent_at IS NULL AND fired_at > now() - $1 * interval '1 hour') OR (fired_sent_at IS NOT NULL AND resolved_at IS NOT NULL AND resolved_sent_at IS NULL) ORDER BY id LIMIT $2`, [FRESH_HOURS, BATCH]);
  if (!rows.length) return 0;
  const say = (r: Row): string => `${r.resolvedAt ? 'RESOLVIDO' : r.severity === 'critical' ? 'CRÍTICO' : 'AVISO'} ${r.rule} em ${r.subject}: ${r.detail || r.value}`;
  const text = rows.map(say).join('\n').slice(0, 1900); // o Discord recusa acima de 2.000
  let status: number;
  try {
    const answer = await fetch(to, {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(timeoutMs), headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ text, content: text, alerts: rows.map(({ fresh: _, ...r }) => ({ ...r, state: r.resolvedAt ? 'resolved' : 'firing' })) }),
    });
    status = answer.status;
    await answer.body?.cancel();
  } catch (e) { throw new Error(`envio de alertas falhou: ${(e as Error).name}`); }
  if (status < 200 || status > 299) throw new Error(`envio de alertas recusado: ${status}`);
  await db.query('UPDATE platform.alert SET fired_sent_at = coalesce(fired_sent_at, now()), resolved_sent_at = CASE WHEN id = ANY($2) THEN now() END WHERE id = ANY($1)',
    [rows.map((r) => r.id), rows.filter((r) => r.resolvedAt).map((r) => r.id)]);
  return rows.length;
}
