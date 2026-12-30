import { useState, type ReactNode } from 'react';
import type { Routes } from '../api/v1.gen.ts';
import { Link, usePath, useUi } from '../app/context.tsx';
import { countryName } from '../app/country.ts';
import { useAction, useQuery } from '../app/data.ts';
import { duration, matchMinute } from '../app/game.ts';
import { href } from '../app/paths.ts';
import { Button, Check, Failure, Field, Loaded, PageTitle, Panel, Select, TableWrap } from '../ui/kit.tsx';

type Overview = Routes['getOperations']['response'];
type Entry = Routes['getOperationsAudit']['response']['entries'][number];
const REFRESH = 30_000;
/** Tamanho de página do servidor: menos que isso é a última. */
const PAGE = 100;

/** Tabela com título. `num` marca as colunas de número, a partir de zero; a primeira célula de cada linha a nomeia. */
function Grid({ title, note, head, num = [], rows, empty }: { title: string; note?: string; head: string[]; num?: number[]; rows: ReactNode[][]; empty: string }) {
  const at = (i: number) => (num.includes(i) ? 'num' : undefined);
  return (
    <Panel title={title}>
      {note && <p className="hint">{note}</p>}
      {!rows.length ? <p className="hint">{empty}</p> : (
        <TableWrap><table>
          <thead><tr>{head.map((h, i) => <th key={h} scope="col" className={at(i)}>{h}</th>)}</tr></thead>
          <tbody>{rows.map((r, k) => <tr key={k}>{r.map((c, i) => (i ? <td key={i} className={at(i)}>{c}</td> : <th key={i} scope="row">{c}</th>))}</tr>)}</tbody>
        </table></TableWrap>
      )}
    </Panel>
  );
}

function Tabs() {
  const { i18n: { t } } = useUi();
  const path = usePath();
  return <nav className="tabs" aria-label={t('ops.title')}><ul>{([[href.operations(), 'ops.now'], [href.operationsWorlds(), 'ops.newWorld'], [href.operationsAudit(), 'ops.audit']] as const).map(([to, k]) => <li key={to}><Link to={to} aria-current={path === to ? 'page' : undefined}>{t(k)}</Link></li>)}</ul></nav>;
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
      <Grid title={t('ops.worlds')} head={[t('ops.world'), t('ops.day'), t('ops.status'), t('ops.late'), t('ops.failures'), t('ops.message')]} num={[3, 4]} empty={t('ops.noWorlds')}
        rows={o.worlds.map((w) => [w.name, i18n.day(w.day), t(w.paused ? 'ops.paused' : 'ops.running'), w.lateSeconds > 0 ? long(w.lateSeconds) : '–', w.failures, w.lastError ?? '–'])} />
      <Panel title={t('ops.integrity')}>
        <p>{!o.integrity ? t('ops.integrityNever') : o.integrity.checkedAt ? t('ops.integrityAt', { when: i18n.dateTime(o.integrity.checkedAt) }) : t('ops.integrityUnfinished')}</p>
        {o.integrity?.error && <p role="alert">{t('ops.integrityError', { message: o.integrity.error })}</p>}
        {o.integrity && o.integrity.checkedAt && (o.integrity.problems.length ? <ul>{o.integrity.problems.map((p) => <li key={p.check}>{t('ops.integrityProblem', { check: i18n.code('ops.check', p.check), n: p.count, first: p.first })}</li>)}</ul> : <p className="hint">{t('ops.integrityClean')}</p>)}
      </Panel>
      <Grid title={t('ops.live')} head={[t('ops.matchHead'), t('ops.server'), t('ops.minute'), t('ops.recoveries'), t('ops.overdue'), t('ops.started')]} num={[2, 3, 4]} empty={none}
        rows={o.live.map((m) => [match(m.matchId), m.hasOwner ? m.server ?? '–' : <strong key="o">{t('ops.noOwner')}</strong>, matchMinute(m.tick), Math.max(0, m.recoveries), m.overdueSeconds > 0 ? long(m.overdueSeconds) : '–', i18n.dateTime(m.startedAt)])} />
      <Grid title={t('ops.failures')} note={t('ops.period', { n: o.days })} head={[t('ops.matchHead'), t('ops.count'), t('ops.lastHour'), t('ops.when'), t('ops.phase'), t('ops.message')]} num={[1, 2]} empty={none}
        rows={o.failures.map((f) => [match(f.matchId), f.count, f.lastHour, i18n.dateTime(f.lastAt), i18n.code('ops.phase', f.lastPhase), f.lastMessage])} />
      <Grid title={t('ops.pending')} head={[t('ops.consumer'), t('ops.waiting'), t('ops.oldest')]} num={[1, 2]} empty={none}
        rows={o.pending.map((p) => [p.consumer, p.pending, p.pending ? long(p.oldestSeconds) : '–'])} />
      <Grid title={t('ops.refused')} note={t('ops.period', { n: o.days })} head={[t('ops.matchHead'), t('ops.side'), t('ops.reason'), t('ops.count')]} num={[3]} empty={none}
        rows={o.refusedOrders.map((r) => [match(r.matchId), i18n.code('side', r.side), i18n.code('refused', r.reason), r.count])} />
      <Grid title={t('ops.rollbacks')} note={t('ops.period', { n: o.days })} head={[t('ops.matchHead'), t('ops.fromTo'), t('ops.reason'), t('ops.note'), t('ops.voided'), t('ops.when')]} num={[4]} empty={none}
        rows={o.rollbacks.map((r) => [match(r.matchId), t('ops.ticks', { from: r.fromTick, to: r.toTick }), i18n.code('ops.rollback', r.reason), r.note, r.voided ?? t('ops.afterMatch'), i18n.dateTime(r.at)])} />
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

type Worlds = Routes['getWorldRequests']['response'];
const GROUPS = ['continental', 'league', 'more'] as const;
/** Minutos reais de um dia do mundo; vazio, o mundo nasce parado. */
const DAYS = ['30', '60', '120', '1440', ''] as const;

function NewWorld({ w, reload }: { w: Worlds; reload: () => Promise<unknown> }) {
  const { i18n } = useUi();
  const { t } = i18n;
  const [name, setName] = useState('');
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const [day, setDay] = useState<(typeof DAYS)[number]>('60');
  const { busy, error, run } = useAction();
  const creating = w.latest?.status === 'creating', ready = name.trim().length >= 3;
  const label = (code: string, adds: Worlds['options'][number]['adds']) => (adds[0] === 'continental' ? i18n.code('ops.continental', code) : countryName(code, i18n.locale));
  const groups = GROUPS.map((g) => ({ g, options: w.options.filter((o) => (o.adds.some((a) => a === 'continental') ? 'continental' : o.adds.some((a) => a === 'league') ? 'league' : 'more') === g).map((o) => ({ ...o, label: label(o.code, o.adds) })).sort((a, b) => a.label.localeCompare(b.label, i18n.locale)) }));
  const set = (codes: string[], on: boolean) => setPicked((old) => { const s = new Set(old); for (const c of codes) if (on) s.add(c); else s.delete(c); return s; });
  const more = w.options.filter((o) => picked.has(o.code)).reduce((n, o) => n + o.clubs, 0);
  const create = () => run(async (call) => {
    await call('requestWorld', { body: { name: name.trim(), leagues: [...picked], dayMinutes: day === '' ? null : Number(day) } });
    setName('');
    await reload();
  });
  return (
    <>
      {w.latest && (
        <Panel title={t('ops.lastWorld')}>
          <p role="status">{t(`ops.world.${w.latest.status}`, { name: w.latest.name, when: i18n.dateTime(w.latest.requestedAt) })}</p>
          {w.latest.error && <p className="hint">{w.latest.error}</p>}
          {w.latest.status === 'created' && <p><Link to={href.universes()}>{t('ops.seeWorlds')}</Link></p>}
        </Panel>
      )}
      <Panel title={t('ops.newWorld')}>
        <form className="new-world" onSubmit={(e) => { e.preventDefault(); if (ready && !busy && !creating) void create(); }}>
          <Field label={t('ops.worldName')} hint={t('ops.worldNameHint')} value={name} maxLength={40} required onChange={(e) => setName(e.target.value)} />
          <Select label={t('ops.dayLength')} hint={t('ops.dayLengthHint')} value={day} options={DAYS.map((d) => [d, d === '' ? t('ops.dayStopped') : i18n.code('ops.dayLength', d)] as const)} onChange={setDay} />
          <p>{t('ops.defaultWorld', { n: i18n.number(w.defaultClubs) })}</p>
          {groups.map(({ g, options }) => {
            const codes = options.map((o) => o.code), all = codes.every((c) => picked.has(c));
            return (
              <fieldset key={g} className="choices">
                <legend>{i18n.code('ops.group', g)}</legend>
                <Button kind="quiet" aria-label={`${t(all ? 'ops.pickNone' : 'ops.pickAll')}: ${i18n.code('ops.group', g)}`} onClick={() => set(codes, !all)}>{t(all ? 'ops.pickNone' : 'ops.pickAll')}</Button>
                <div className="choice-list">{options.map((o) => (
                  <Check key={o.code} label={o.label} checked={picked.has(o.code)} onChange={(on) => set([o.code], on)}
                    hint={[...(g === 'continental' ? [] : [o.adds.map((a) => i18n.code('ops.adds', a)).join(', ')]), ...(o.clubs ? [t('ops.moreClubs', { n: o.clubs })] : [])].join(' · ')} />
                ))}</div>
              </fieldset>
            );
          })}
          <p role="status">{t(more ? 'ops.upTo' : 'ops.exactly', { n: i18n.number(w.defaultClubs + more) })}</p>
          <p className="hint">{t('ops.heavier')}</p>
          <Failure error={error} />
          <div className="actions"><Button type="submit" kind="primary" busy={busy || creating} disabled={!ready}>{t(creating ? 'ops.creating' : 'ops.create')}</Button></div>
        </form>
      </Panel>
    </>
  );
}

export function OperationsWorldsPage() {
  const { i18n: { t } } = useUi();
  const query = useQuery('getWorldRequests', {}, 5000);
  return <><PageTitle>{t('ops.title')}</PageTitle><Tabs /><Loaded query={query}>{(w) => <NewWorld w={w} reload={query.reload} />}</Loaded></>;
}

// Cada leitura das duas telas abaixo fica registrada na auditoria: só releem a pedido.
export function OperationsAuditPage() {
  const { i18n } = useUi();
  const { t } = i18n;
  const query = useQuery('getOperationsAudit', {});
  const [older, setOlder] = useState<{ from: unknown; entries: Entry[]; end: boolean }>({ from: null, entries: [], end: false });
  const { busy, error, run } = useAction();
  // Recarregar recomeça da primeira página.
  const more = older.from === query.data ? older : { entries: [], end: (query.data?.entries.length ?? 0) < PAGE };
  const next = (auditId: string) => run(async (call) => {
    const page = await call('getOperationsAuditBefore', { params: { auditId } });
    setOlder({ from: query.data, entries: [...more.entries, ...page.entries], end: page.entries.length < PAGE });
  });
  return (
    <>
      <PageTitle>{t('ops.title')}</PageTitle><Tabs />
      <Loaded query={query}>{({ entries: first }) => { const entries = [...first, ...more.entries]; return (
        <>
          <div className="actions"><Button onClick={() => void query.reload()}>{t('ops.reload')}</Button><p className="hint">{t('ops.traced')}</p></div>
          <Grid title={t('ops.audit')} head={[t('ops.when'), t('ops.action'), t('ops.target'), t('ops.actor'), t('ops.detail')]} empty={t('ops.none')}
            rows={entries.map((e) => [i18n.dateTime(e.at), i18n.code('ops.action', e.action), <code key="t">{e.target}</code>, e.actorUserId ? t('ops.account', { id: e.actorUserId }) : t('ops.system'), Object.keys(e.detail).length ? <code key="d" className="long">{JSON.stringify(e.detail)}</code> : '–'])} />
          {!more.end && <div className="actions"><Button disabled={busy} onClick={() => void next(entries.at(-1)!.id)}>{t('ops.older')}</Button></div>}
          <Failure error={error} />
        </>
      ); }}</Loaded>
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
              rows={d.orders.map((o) => [minute(o.tick), i18n.code('side', o.side), `${i18n.code('ops.order', o.type)} (${o.type === 'substitute' ? `${o.a} → ${o.b}` : o.a})`, o.userId === null ? t('ops.aiCoach') : t('ops.account', { id: o.userId }), o.undone ? t('ops.undone') : o.result === null ? t('ops.unknown') : o.result === 'applied' ? t('event.command_applied') : i18n.code('refused', o.result), i18n.dateTime(o.at)])} />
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
