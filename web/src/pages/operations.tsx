import type { ReactNode } from 'react';
import type { Routes } from '../api/v1.gen.ts';
import { Link, usePath, useUi } from '../app/context.tsx';
import { useQuery } from '../app/data.ts';
import { duration, matchMinute } from '../app/game.ts';
import { href } from '../app/paths.ts';
import { Button, Loaded, PageTitle, Panel } from '../ui/kit.tsx';

type Overview = Routes['getOperations']['response'];
const REFRESH = 30_000;

/** Tabela com título. `num` marca as colunas de número, a partir de zero; a primeira célula de cada linha a nomeia. */
function Grid({ title, note, head, num = [], rows, empty }: { title: string; note?: string; head: string[]; num?: number[]; rows: ReactNode[][]; empty: string }) {
  const at = (i: number) => (num.includes(i) ? 'num' : undefined);
  return (
    <Panel title={title}>
      {note && <p className="hint">{note}</p>}
      {!rows.length ? <p className="hint">{empty}</p> : (
        <div className="table-wrap" role="group" aria-label={title} tabIndex={0}><table>
          <thead><tr>{head.map((h, i) => <th key={h} scope="col" className={at(i)}>{h}</th>)}</tr></thead>
          <tbody>{rows.map((r, k) => <tr key={k}>{r.map((c, i) => (i ? <td key={i} className={at(i)}>{c}</td> : <th key={i} scope="row">{c}</th>))}</tr>)}</tbody>
        </table></div>
      )}
    </Panel>
  );
}

function Tabs() {
  const { i18n: { t } } = useUi();
  const path = usePath();
  return <nav className="tabs" aria-label={t('ops.title')}><ul>{([[href.operations(), 'ops.now'], [href.operationsAudit(), 'ops.audit']] as const).map(([to, k]) => <li key={to}><Link to={to} aria-current={path === to ? 'page' : undefined}>{t(k)}</Link></li>)}</ul></nav>;
}

function Now({ o }: { o: Overview }) {
  const { i18n } = useUi();
  const { t } = i18n;
  const match = (id: string) => <Link to={href.operationsMatch(id)}>{t('ops.match', { id })}</Link>;
  // match:12, match:12:home, consumer:nome, club:3
  const subject = (s: string) => { const [kind, id, side] = s.split(':'); return kind === 'match' ? <>{match(id!)}{side && `, ${i18n.code('side', side)}`}</> : kind === 'club' ? <Link to={href.club(id!)}>{t('ops.club', { id: id! })}</Link> : id ?? s; };
  const long = (s: number) => duration(s, i18n.locale), none = t('ops.none'), s = o.server;
  const facts: [string, string][] = [
    [t('ops.server'), s.name], [t('ops.uptime'), long(s.uptimeSeconds)], [t('ops.memory'), t('ops.mb', { n: s.memoryMb })],
    [t('ops.liveMatches'), String(s.liveMatches)], [t('ops.watchers'), String(s.watchers)], [t('ops.lag'), long(s.lagSeconds)],
  ];
  return (
    <>
      <Grid title={t('ops.alerts')} head={[t('ops.rule'), t('ops.severity'), t('ops.subject'), t('ops.value'), t('ops.detail')]} num={[3]} empty={t('ops.noAlerts')}
        rows={o.alerts.map((a) => [i18n.code('ops.rule', a.rule), i18n.code('ops.severity', a.severity), subject(a.subject), t('ops.valueOf', { n: a.value, max: a.threshold }), a.detail])} />
      <Panel title={t('ops.serverTitle')}><p className="hint">{t('ops.serverHint')}</p><dl className="facts">{facts.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl></Panel>
      <Grid title={t('ops.live')} head={[t('ops.matchHead'), t('ops.server'), t('ops.minute'), t('ops.recoveries'), t('ops.overdue'), t('ops.started')]} num={[2, 3, 4]} empty={none}
        rows={o.live.map((m) => [match(m.matchId), m.hasOwner ? m.server ?? '–' : <strong key="o">{t('ops.noOwner')}</strong>, matchMinute(m.tick), Math.max(0, m.recoveries), m.overdueSeconds > 0 ? long(m.overdueSeconds) : '–', i18n.dateTime(m.startedAt)])} />
      <Grid title={t('ops.failures')} note={t('ops.period', { n: o.days })} head={[t('ops.matchHead'), t('ops.count'), t('ops.lastHour'), t('ops.when'), t('ops.phase'), t('ops.message')]} num={[1, 2]} empty={none}
        rows={o.failures.map((f) => [match(f.matchId), f.count, f.lastHour, i18n.dateTime(f.lastAt), i18n.code('ops.phase', f.lastPhase), f.lastMessage])} />
      <Grid title={t('ops.pending')} head={[t('ops.consumer'), t('ops.waiting'), t('ops.oldest')]} num={[1, 2]} empty={none}
        rows={o.pending.map((p) => [p.consumer, p.pending, p.pending ? long(p.oldestSeconds) : '–'])} />
      <Grid title={t('ops.refused')} note={t('ops.period', { n: o.days })} head={[t('ops.matchHead'), t('ops.side'), t('ops.reason'), t('ops.count')]} num={[3]} empty={none}
        rows={o.refusedOrders.map((r) => [match(r.matchId), i18n.code('side', r.side), i18n.code('refused', r.reason), r.count])} />
      <Grid title={t('ops.rollbacks')} note={t('ops.period', { n: o.days })} head={[t('ops.matchHead'), t('ops.fromTo'), t('ops.reason'), t('ops.note'), t('ops.voided'), t('ops.when')]} num={[4]} empty={none}
        rows={o.rollbacks.map((r) => [match(r.matchId), t('ops.ticks', { from: r.fromTick, to: r.toTick }), i18n.code('ops.rollback', r.reason), r.note, r.voided, i18n.dateTime(r.at)])} />
      <Grid title={t('ops.absent')} note={t('ops.absentHint', { n: o.days })} head={[t('ops.clubHead'), t('ops.matches'), t('ops.switches'), t('ops.endedAway')]} num={[1, 2, 3]} empty={none}
        rows={o.autopilot.map((a) => [<Link key="c" to={href.club(a.clubId)}>{a.club}</Link>, a.matches, a.switches, a.ended])} />
    </>
  );
}

export function OperationsPage() {
  const { i18n: { t } } = useUi();
  const query = useQuery('getOperations', {}, REFRESH);
  return <><PageTitle>{t('ops.title')}</PageTitle><Tabs /><Loaded query={query}>{(o) => <Now o={o} />}</Loaded></>;
}

// Cada leitura das duas telas abaixo fica registrada na auditoria: só releem a pedido.
export function OperationsAuditPage() {
  const { i18n } = useUi();
  const { t } = i18n;
  const query = useQuery('getOperationsAudit', {});
  return (
    <>
      <PageTitle>{t('ops.title')}</PageTitle><Tabs />
      <Loaded query={query}>{({ entries }) => (
        <>
          <div className="actions"><Button onClick={() => void query.reload()}>{t('ops.reload')}</Button><p className="hint">{t('ops.traced')}</p></div>
          <Grid title={t('ops.audit')} note={t('ops.auditHint')} head={[t('ops.when'), t('ops.action'), t('ops.target'), t('ops.actor'), t('ops.detail')]} empty={t('ops.none')}
            rows={entries.map((e) => [i18n.dateTime(e.at), i18n.code('ops.action', e.action), <code key="t">{e.target}</code>, e.actorUserId ? t('ops.account', { id: e.actorUserId }) : t('ops.system'), Object.keys(e.detail).length ? <code key="d" className="long">{JSON.stringify(e.detail)}</code> : '–'])} />
        </>
      )}</Loaded>
    </>
  );
}

export function OperationsMatchPage({ matchId }: { matchId: string }) {
  const { i18n } = useUi();
  const { t } = i18n;
  const query = useQuery('getOperationsMatch', { params: { matchId } });
  const minute = (tick: number | null) => (tick === null ? '–' : t('match.minute', { n: matchMinute(tick) }));
  return (
    <>
      <PageTitle sub={<p className="lede"><Link to={href.match(matchId)}>{t('ops.openReport')}</Link></p>}>{t('ops.match', { id: matchId })}</PageTitle>
      <Loaded query={query}>{(d) => {
        const m = d.match, none = t('ops.none');
        const facts: [string, string][] = [[t('ops.status'), i18n.code('match.status', m.status)], [t('ops.kind'), t(m.competitive ? 'ops.competitive' : 'ops.friendly')], [t('ops.engine'), m.engineVersion ?? '–'], [t('ops.rules'), String(m.rules)], [t('ops.completed'), m.completedAt ? i18n.dateTime(m.completedAt) : '–'], [t('ops.hash'), m.hash ?? '–']];
        return (
          <>
            <div className="actions"><Button onClick={() => void query.reload()}>{t('ops.reload')}</Button><p className="hint">{t('ops.traced')}</p></div>
            <Panel title={t('player.facts')}><dl className="facts">{facts.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl></Panel>
            <Grid title={t('ops.orders')} head={[t('ops.minute'), t('ops.side'), t('ops.order'), t('ops.actor'), t('ops.result'), t('ops.when')]} empty={none}
              rows={d.orders.map((o) => [minute(o.tick), i18n.code('side', o.side), `${i18n.code('ops.order', o.type)} (${o.type === 'substitute' ? `${o.a} → ${o.b}` : o.a})`, t('ops.account', { id: o.userId }), o.undone ? t('ops.undone') : o.result === null ? t('ops.unknown') : o.result === 'applied' ? t('event.command_applied') : i18n.code('refused', o.result), i18n.dateTime(o.at)])} />
            <Grid title={t('ops.failures')} head={[t('ops.when'), t('ops.server'), t('ops.phase'), t('ops.minute'), t('ops.message')]} empty={none}
              rows={d.failures.map((f) => [i18n.dateTime(f.at), f.server, i18n.code('ops.phase', f.phase), minute(f.tick), f.message])} />
            <Grid title={t('ops.rollbacks')} head={[t('ops.when'), t('ops.fromTo'), t('ops.reason'), t('ops.note'), t('ops.actor')]} empty={none}
              rows={d.rollbacks.map((r) => [i18n.dateTime(r.at), t('ops.ticks', { from: r.fromTick, to: r.toTick }), i18n.code('ops.rollback', r.reason), r.note, t('ops.account', { id: r.actorUserId })])} />
            <Grid title={t('ops.control')} head={[t('ops.minute'), t('ops.side'), t('ops.controlledBy'), t('ops.when')]} empty={none}
              rows={d.control.map((c) => [minute(c.tick), i18n.code('side', c.side), i18n.code('ops.control', c.control), i18n.dateTime(c.at)])} />
          </>
        );
      }}</Loaded>
    </>
  );
}
