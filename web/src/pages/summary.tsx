import { Link, useUi } from '../app/context.tsx';
import { useQuery } from '../app/data.ts';
import { WORLD_REFRESH } from '../app/me.tsx';
import { href } from '../app/paths.ts';
import type { Routes } from '../api/v1.gen.ts';
import { Empty, Icon, Loaded, Panel } from '../ui/kit.tsx';
import '../ui/summary.css';

type Summary = Routes['getSeasonSummary']['response'];
type Campaign = Summary['competitions'][number];

/** Onde o clube terminou. Sem resultado que o servidor conheça, não se inventa um. */
function Verdict({ c }: { c: Campaign }) {
  const { i18n } = useUi();
  const { t } = i18n, out = c.eliminated;
  // Em que fase caiu: o nome da fase quando há, senão a rodada.
  const stage = out?.stage && out.stage !== 'liga' ? i18n.code('stage', out.stage) : null, round = out?.round ?? c.lastRound;
  const where = stage ?? (round === 1 ? t('summary.firstRound') : round !== null ? t('summary.round', { n: round }) : null);
  const text = c.champion ? t('summary.champion') : out?.stage === 'final' && c.position === null ? t('competitions.cup.runnerUp') : c.position !== null && !out ? t('summary.place', { n: c.position, total: c.teams })
    : c.state !== 'finished' && !out ? t('summary.running') : where === null ? t('summary.played') : out?.by ? t('summary.outBy', { club: out.by.name, where }) : t('summary.out', { where });
  return <strong className="verdict" data-champion={c.champion || undefined}>{text}{c.outcome && `, ${t(`summary.${c.outcome}`)}`}</strong>;
}

/** Quem deixou o clube no ano e quem veio, com o motivo de cada um. */
function Moves({ title, list }: { title: string; list: (Summary['left'] | Summary['arrived'])[number][] }) {
  const { i18n } = useUi();
  const { t } = i18n;
  if (!list.length) return null;
  return (
    <details>
      <summary>{title}</summary>
      <ul className="campaigns">{list.map((m) => (
        <li key={`${m.playerId}-${m.reason}-${m.day}`}>
          <Link to={href.player(m.playerId)}>{m.name}</Link>
          <span className="hint">{i18n.code('position', m.position)}{m.category !== 'men_first' && `, ${i18n.code('category', m.category)}`}. {t(`summary.reason.${m.reason}`)}{m.otherClub && `: ${m.otherClub.name}`}, {i18n.day(m.day)}</span>
        </li>
      ))}</ul>
    </details>
  );
}

/** "6 jogos: 2 vitórias, 0 empates…", com cada palavra no singular quando é um. */
function Record({ c }: { c: Campaign }) {
  const { i18n: { t } } = useUi();
  const count = (n: number, what: 'games' | 'wins' | 'draws' | 'losses') => t(n === 1 ? `summary.${what}.one` : `summary.${what}`, { n });
  return <span className="hint">{t('summary.record', { games: count(c.played, 'games'), wins: count(c.won, 'wins'), draws: count(c.drawn, 'draws'), losses: count(c.lost, 'losses'), for: c.goalsFor, against: c.goalsAgainst })}</span>;
}

function Body({ s }: { s: Summary }) {
  const { i18n } = useUi();
  const { t } = i18n;
  const leader = (x: Summary['topScorer'], label: string, unit: 'summary.goals' | 'summary.assists') => x && <div><dt>{label}</dt><dd><Link to={href.player(x.playerId)}>{x.name}</Link><span className="hint">{t(unit, { n: x.total })}</span></dd></div>;
  const e = s.expectation;
  return (
    <>
      <ul className="campaigns">{s.competitions.map((c) => (
        <li key={c.editionId}>
          <Link to={href.edition(c.editionId)}>{c.name}</Link>
          <Verdict c={c} />
          <Record c={c} />
        </li>
      ))}</ul>
      {s.qualified && <p><strong>{s.qualified.length ? t('summary.qualified', { list: s.qualified.join(', ') }) : t('summary.notQualified')}</strong></p>}
      <dl className="summary-facts">
        {e && e.met !== null && <div data-met={e.met}><dt>{t('summary.goal')}</dt><dd>{t(e.met ? 'summary.met' : 'summary.missed')}<span className="hint">{t('summary.goalHint', { expected: e.expected, position: e.position! })}</span></dd></div>}
        {leader(s.topScorer, t('summary.topScorer'), 'summary.goals')}
        {leader(s.topAssist, t('summary.topAssist'), 'summary.assists')}
        {s.prizes && <div><dt>{t('summary.prizes')}</dt><dd>{i18n.money(s.prizes.totalCents)}{/* Com um prêmio só, o valor já está em cima: repeti-lo não diz nada. */s.prizes.items.map((p) => <span key={`${p.day}${p.description}`} className="hint">{p.description}{s.prizes!.items.length > 1 && `: ${i18n.money(p.cents)}`}</span>)}</dd></div>}
      </dl>
      {(s.left.length > 0 || s.arrived.length > 0) && (
        <section className="career-part">
          <h3>{t('summary.moves')}</h3>
          <Moves title={t('summary.left', { n: s.left.length })} list={s.left} />
          <Moves title={t('summary.arrived', { n: s.arrived.length })} list={s.arrived} />
        </section>
      )}
      {s.next && (
        <section className="career-part">
          <h3>{t('summary.next', { season: s.next.season })}</h3>
          {s.next.competitions.length ? <ul className="campaigns">{s.next.competitions.map((c) => <li key={c.name}><span>{c.name}</span>{c.firstGameOn && <span className="hint">{t('summary.firstGame', { day: i18n.day(c.firstGameOn) })}</span>}</li>)}</ul>
            : <p className="hint">{s.next.startsOn ? t('summary.nextFrom', { day: i18n.day(s.next.startsOn) }) : t('summary.nextUnknown')}</p>}
        </section>
      )}
    </>
  );
}

/** A página do ano: a última temporada que o servidor resume. */
export function SummarySection({ clubId }: { clubId: string }) {
  const { i18n: { t } } = useUi();
  const query = useQuery('getSeasonSummary', { params: { clubId } }, WORLD_REFRESH);
  return (
    <Loaded query={query}>{(s) => (s.season === null || !s.competitions.length
      ? <Empty title={t('summary.empty')}><p>{t('summary.emptyHint')}</p></Empty>
      : <Panel title={t('summary.title', { season: s.season })}>{!s.over && <p className="hint">{t('summary.soFar')}</p>}<Body s={s} /></Panel>)}</Loaded>
  );
}

/** No Início, só quando a temporada acabou: é o momento de olhar para o ano. */
export function SeasonCard({ clubId, club }: { clubId: string; /** Com mais de um clube, o título diz de qual é. */ club?: string }) {
  const { i18n: { t } } = useUi();
  const s = useQuery('getSeasonSummary', { params: { clubId } }, WORLD_REFRESH).data;
  if (!s?.over || s.season === null || !s.competitions.length) return null;
  const title = t('summary.title', { season: s.season });
  return <Panel title={club ? `${title}: ${club}` : title}><Body s={s} /><p><Link className="btn plain" to={href.club(clubId, 'summary')}>{t('summary.open')}</Link></p></Panel>;
}

/** Na primeira semana do ano, quem saiu e chegou na virada: os contratos acabam sem ninguém na frente da tela. */
export function TurnTask({ clubId, today }: { clubId: string; today: string }) {
  const { i18n: { t } } = useUi();
  const s = useQuery('getSeasonSummary', { params: { clubId } }, WORLD_REFRESH).data;
  if (!s || today.slice(5) > '01-07') return null;
  const since = `${Number(today.slice(0, 4)) - 1}-12-31`, left = s.left.filter((m) => m.day >= since).length, arrived = s.arrived.filter((m) => m.day >= since).length;
  if (!left && !arrived) return null;
  return <li data-urgent={left > 0 || undefined}><Link to={href.club(clubId, 'summary')}><Icon name="squad" /><span><strong>{t('today.turn', { left, arrived })}</strong><span className="hint">{t('today.turnHint')}</span></span></Link></li>;
}
