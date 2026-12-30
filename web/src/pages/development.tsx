import { useState } from 'react';
import type { Routes } from '../api/v1.gen.ts';
import { LADDER, YOUTH, gains, overall } from '../app/academy.ts';
import { Link, useUi } from '../app/context.tsx';
import { useQuery } from '../app/data.ts';
import { ATTRIBUTES, niceTicks } from '../app/game.ts';
import { useMe, type MyClub } from '../app/me.tsx';
import { href } from '../app/paths.ts';
import { Button, Panel } from '../ui/kit.tsx';
import { Reach } from '../ui/reach.tsx';
import { Release } from './contracts.tsx';
import { MoveButton, targets } from './move.tsx';
import '../ui/academy.css';

type Player = Routes['getPlayer']['response'];
interface At { day: string; value: number }

/** Nível ao longo do tempo e, em volta, a faixa que a comissão estimou em cada mês. */
function Curve({ level, estimates, today }: { level: readonly At[]; estimates: Player['potentialEstimates']; today: string }) {
  const { i18n } = useUi();
  const { t } = i18n;
  const seen = [...estimates].reverse(), last = level.at(-1)!;
  const start = Date.parse([level[0]!.day, seen[0]?.estimatedOn ?? level[0]!.day].sort()[0]!), span = Math.max(1, Date.parse(today) - start);
  const values = [...level.map((p) => p.value), ...seen.flatMap((e) => [e.low, e.high])], ticks = niceTicks(Math.min(...values), Math.max(...values), 20), low = ticks[0]!, high = ticks.at(-1)!;
  const x = (day: string) => ((Date.parse(day) - start) / span) * 100, y = (v: number) => 100 - ((v - low) / (high - low)) * 100;
  const line = level.map((p, i) => (i ? `L${x(p.day)} ${y(p.value)}` : `M${x(p.day)} ${y(p.value)}`)).join('') + 'H100';
  // Cada estimativa vale até a seguinte; a última, até hoje.
  const ends = seen.map((_, i) => (i + 1 < seen.length ? x(seen[i + 1]!.estimatedOn) : 100));
  return (
    <figure className="timeline curve">
      <figcaption className="curve-key"><span data-key="level">{t('development.level')}</span>{seen.length > 0 && <span data-key="range">{t('development.range')}</span>}</figcaption>
      <div className="timeline-y" aria-hidden="true">{ticks.map((n) => <span key={n} style={{ top: `${y(n)}%` }}>{n}</span>)}</div>
      <div className="timeline-plot" role="img" aria-label={t('timeline.summary', { label: t('development.level'), from: i18n.day(level[0]!.day), first: String(Math.round(level[0]!.value)), last: String(Math.round(last.value)) })}>
        {ticks.map((n) => <hr key={n} style={{ top: `${y(n)}%` }} />)}
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
          {seen.map((e, i) => <rect key={e.estimatedOn} x={x(e.estimatedOn)} width={Math.max(.6, ends[i]! - x(e.estimatedOn))} y={y(e.high)} height={y(e.low) - y(e.high)} />)}
          <path d={line} />
        </svg>
        <i className="dot" style={{ left: '100%', top: `${y(last.value)}%` }} />
      </div>
      <div className="timeline-x" aria-hidden="true"><span>{i18n.day(new Date(start).toISOString().slice(0, 10))}</span><span>{i18n.day(today)}</span></div>
    </figure>
  );
}

/** Onde ele está no caminho até o profissional. */
function Path({ category }: { category: string }) {
  const { i18n } = useUi();
  const at = LADDER.indexOf(category as (typeof LADDER)[number]);
  if (at < 0) return null;
  return <ol className="path">{LADDER.map((c, i) => <li key={c} data-past={i < at || undefined} aria-current={i === at ? 'step' : undefined}>{i18n.code('academy.step', c)}</li>)}</ol>;
}

/** O que dá para decidir sobre ele hoje. Cada botão só aparece a quem pode e quando o servidor tem como cumprir. */
function Decisions({ p, club, mine, reload }: { p: Player; club: { id: string }; mine: MyClub; reload: () => Promise<void> }) {
  const { i18n } = useUi();
  const { t } = i18n;
  const teams = useQuery('getClub', { params: { clubId: club.id } }).data?.teams, reads = mine.permissions.includes('contracts.view');
  if (!teams || !p.team) return null;
  const to = targets(mine, teams, p.team.category);
  return (
    <div className="decide">
      <div className="actions">
        <MoveButton primary clubId={club.id} who={{ id: p.id, name: p.name, teamId: p.team.id, category: p.team.category }} to={to} onDone={reload} />
        {reads && <Dismiss p={p} clubId={club.id} reload={reload} />}
        <Link className="btn" to={href.team(club.id, 'training', p.team.id)}>{t('development.training')}</Link>
        {reads && <Link className="btn" to={href.club(club.id, 'contracts')}>{t('section.contracts')}</Link>}
      </div>
      {to.length > 0 && <p className="hint">{t('contracts.moveText')}</p>}
    </div>
  );
}
function Dismiss({ p, clubId, reload }: { p: Player; clubId: string; reload: () => Promise<void> }) {
  const { i18n: { t } } = useUi();
  const query = useQuery('getClubContracts', { params: { clubId } }), [open, set] = useState(false);
  const c = query.data?.canManage ? query.data.contracts.find((x) => x.player.id === p.id && x.severanceCents !== null) : undefined;
  if (!c) return null;
  return <><Button kind="danger" onClick={() => set(true)}>{t('contracts.release')}</Button>{open && <Release clubId={clubId} c={c} reload={async () => { await Promise.all([query.reload(), reload()]); }} onClose={() => set(false)} />}</>;
}

const TOP = 4;
/** Ficha de desenvolvimento: aparece para quem vê o elenco do clube dele, enquanto ele é da base ou ainda tem estimativa. */
export function Development({ p, reload }: { p: Player; reload: () => Promise<void> }) {
  const { i18n } = useUi();
  const { t } = i18n;
  const mine = useMe().clubs.find((c) => c.id === p.club?.id), history = p.attributeHistory, now = history?.[0];
  if (!mine || !p.club || !p.team || !history || !now || p.retired || !(YOUTH.includes(p.team.category) || p.potentialEstimates.length)) return null;
  const keeper = p.position === 'GK', level = [...history].reverse().map((h) => ({ day: h.effectiveOn, value: overall(h, keeper) })), first = history.at(-1)!, grew = first === now ? [] : gains(first, now, ATTRIBUTES.filter((a) => keeper || a !== 'goalkeeping'));
  const estimate = p.potentialEstimates.find((e) => e.clubId === p.club!.id), up = grew.filter((g) => g.by > 0).slice(0, TOP), down = grew.filter((g) => g.by < 0).slice(-TOP).reverse();
  const moved = level.at(-1)!.value - level[0]!.value;
  return (
    <Panel title={t('development.title')}>
      <Path category={p.team.category} />
      <Reach level={overall(now, keeper)} range={estimate ?? null} />
      {estimate ? <p className="hint">{t('development.estimate', { day: i18n.day(estimate.estimatedOn), confidence: i18n.percent(estimate.confidence) })}</p> : <p className="hint">{t('development.noEstimate')}</p>}
      {grew.length === 0 ? <p>{t('development.firstMeasure', { day: i18n.day(first.effectiveOn) })}</p> : (
        <>
          <Curve level={level} estimates={p.potentialEstimates.filter((e) => e.clubId === p.club!.id)} today={p.currentDay} />
          <div className="grew">
            <h3>{t('development.since', { day: i18n.day(first.effectiveOn), by: i18n.signed(Math.round(moved * 10) / 10) })}</h3>
            <ul>{[...up, ...down].map((g) => <li key={g.attribute} data-way={g.by > 0 ? 'up' : 'down'}><strong>{i18n.signed(g.by)}</strong> {t(`attribute.${g.attribute}`)}</li>)}</ul>
          </div>
        </>
      )}
      <Decisions p={p} club={p.club} mine={mine} reload={reload} />
    </Panel>
  );
}
