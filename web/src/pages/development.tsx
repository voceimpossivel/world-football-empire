import type { Routes } from '../api/v1.gen.ts';
import { LADDER, YOUTH, ahead, chance, gains, known, nextStep, overall, room, type Notes } from '../app/academy.ts';
import { useUi } from '../app/context.tsx';
import { useQuery } from '../app/data.ts';
import { ATTRIBUTES, niceTicks } from '../app/game.ts';
import { useMe } from '../app/me.tsx';
import { Panel } from '../ui/kit.tsx';
import { Counsel, Reach } from '../ui/reach.tsx';
import '../ui/academy.css';

type Player = Routes['getPlayer']['response'];
type Desk = Routes['getAcademy']['response'];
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

/** O caminho até o profissional: o que ele já jogou em cada degrau, neste clube, e onde está. */
function Path({ p, desk }: { p: Player; desk: Desk | undefined }) {
  const { i18n } = useUi();
  const { t } = i18n, category = p.team!.category;
  const stats = useQuery('getPlayerStats', { params: { playerId: p.id } }).data;
  const lines = stats?.seasons.flatMap((s) => s.lines).filter((l) => l.team.clubId === p.club!.id), games = (c: string) => (lines ?? []).filter((l) => l.category === c).reduce((n, l) => n + l.matches, 0);
  // Enquanto a leitura não chega, só os degraus que todo clube tem.
  const steps = LADDER.filter((c) => c === category || (desk ? desk.teams.some((x) => x.category === c) : c !== 'men_u15')), at = steps.indexOf(category as (typeof LADDER)[number]);
  if (at < 0) return null;
  return (
    <ol className="path">{steps.map((c, i) => {
      const n = games(c);
      return <li key={c} data-past={i < at || undefined} aria-current={i === at ? 'step' : undefined}><strong>{i18n.code('academy.step', c)}</strong>{lines && (n > 0 || i === at) && <span>{t(c === 'men_first' ? 'path.gamesMain' : 'path.games', { n })}</span>}</li>;
    })}</ol>
  );
}

/** O que separa o garoto do degrau seguinte: nível, minutos e prazo da idade, com o conselho da comissão. */
function NextStep({ notes, desk }: { notes: Notes; desk: Desk }) {
  const { i18n } = useUi();
  const { t } = i18n;
  // O degrau seguinte é o próximo que este clube tem.
  let step = nextStep(notes.category);
  while (step && !desk.teams.some((x) => x.category === step)) step = nextStep(step);
  const team = desk.teams.find((x) => x.category === step);
  if (!step || !team) return null;
  const name = i18n.code('academy.step', step), short = Math.round(team.level) - Math.round(notes.level);
  return (
    <section className="next-step">
      <h3>{t('path.next', { team: name })}</h3>
      <dl className="counts">
        <div><dt>{t('path.levels', { team: name })}</dt><dd>{Math.round(notes.level)} / {Math.round(team.level)}</dd></div>
        <div><dt>{t('path.year')}</dt><dd>{t('path.played', { n: notes.season.matches, minutes: i18n.number(notes.season.minutes) })}</dd></div>
      </dl>
      <p>{short > 0 ? t('path.short', { n: short, team: name }) : t('path.enough', { team: name })}{notes.lastDayInCategory && ` ${t('path.until', { team: i18n.code('academy.step', notes.category), day: i18n.day(notes.lastDayInCategory) })}`}</p>
      <Counsel notes={notes} />
    </section>
  );
}

/** Até onde ele pode chegar, em palavras. Só usa a estimativa da comissão: o limite verdadeiro ninguém no jogo vê. */
function Horizon({ level, range, desk }: { level: number; range: { low: number; high: number }; desk: Desk | undefined }) {
  const { i18n: { t } } = useUi();
  const first = desk?.teams.find((x) => x.category === 'men_first')?.level, much = room(range, level), may = ahead(range, level);
  return (
    <section className="horizon" data-room={much}>
      <h3>{t(`room.${much}`)}</h3>
      <p>{t(`roomHint.${much}`)}{may && first !== undefined && ` ${t(`chance.${level >= first ? 'already' : chance(may, first)}`)}`}</p>
      <p className="hint">{t('room.unsure')}</p>
    </section>
  );
}

const TOP = 4;
/** Ficha de desenvolvimento: aparece para quem vê o elenco do clube dele, enquanto ele é da base ou ainda tem estimativa. */
export function Development({ p }: { p: Player }) {
  const mine = useMe().clubs.find((c) => c.id === p.club?.id);
  if (!mine || !p.club || !p.team || !p.attributeHistory?.length || p.retired || !(YOUTH.includes(p.team.category) || p.potentialEstimates.length)) return null;
  return <Sheet p={p} />;
}
function Sheet({ p }: { p: Player }) {
  const { i18n } = useUi();
  const { t } = i18n, history = p.attributeHistory!, now = history[0]!;
  const desk = useQuery('getAcademy', { params: { clubId: p.club!.id } }).data, notes = desk?.players.find((x) => x.player.id === p.id);
  const keeper = p.position === 'GK', level = [...history].reverse().map((h) => ({ day: h.effectiveOn, value: overall(h, keeper) })), first = history.at(-1)!, grew = first === now ? [] : gains(first, now, ATTRIBUTES.filter((a) => keeper || a !== 'goalkeeping'));
  const estimate = p.potentialEstimates.find((e) => e.clubId === p.club!.id), up = grew.filter((g) => g.by > 0).slice(0, TOP), down = grew.filter((g) => g.by < 0).slice(-TOP).reverse();
  const moved = level.at(-1)!.value - level[0]!.value;
  return (
    <Panel title={t('development.title')}>
      <Path p={p} desk={desk} />
      {YOUTH.includes(p.team!.category) && <p>{t('academy.minutesRule')}</p>}
      <Reach level={overall(now, keeper)} range={estimate ?? null} />
      {estimate ? <p className="hint">{t('development.estimate', { day: i18n.day(estimate.estimatedOn) })} {t(`known.${known(estimate.confidence)}`)}</p> : <p className="hint">{t('development.noEstimate')}</p>}
      {estimate && <Horizon level={overall(now, keeper)} range={estimate} desk={desk} />}
      {notes && desk && YOUTH.includes(p.team!.category) && <NextStep notes={notes} desk={desk} />}
      {grew.length === 0 ? <p>{t('development.firstMeasure', { day: i18n.day(first.effectiveOn) })}</p> : (
        <>
          <Curve level={level} estimates={p.potentialEstimates.filter((e) => e.clubId === p.club!.id)} today={p.currentDay} />
          <div className="grew">
            <h3>{t('development.since', { day: i18n.day(first.effectiveOn), by: i18n.signed(Math.round(moved * 10) / 10) })}</h3>
            <ul>{[...up, ...down].map((g) => <li key={g.attribute} data-way={g.by > 0 ? 'up' : 'down'}><strong>{i18n.signed(g.by)}</strong> {t(`attribute.${g.attribute}`)}</li>)}</ul>
          </div>
        </>
      )}
    </Panel>
  );
}
