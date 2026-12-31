import { Link, useUi } from '../app/context.tsx';
import { useQuery } from '../app/data.ts';
import { WORLD_REFRESH } from '../app/me.tsx';
import { href } from '../app/paths.ts';
import type { Routes } from '../api/v1.gen.ts';
import { Empty, Loaded, Panel } from '../ui/kit.tsx';
import '../ui/summary.css';

type Summary = Routes['getSeasonSummary']['response'];
type Campaign = Summary['competitions'][number];

/** Onde o clube terminou. Sem resultado que o servidor conheça, não se inventa um. */
function Verdict({ c }: { c: Campaign }) {
  const { i18n: { t } } = useUi();
  const text = c.champion ? t('summary.champion') : c.position !== null ? t('summary.place', { n: c.position, total: c.teams }) : c.state !== 'finished' ? t('summary.running') : c.lastRound === 1 ? t('summary.outFirst') : c.lastRound !== null ? t('summary.out', { n: c.lastRound }) : t('summary.played');
  return <strong className="verdict" data-champion={c.champion || undefined}>{text}{c.outcome && `, ${t(`summary.${c.outcome}`)}`}</strong>;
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
      <dl className="summary-facts">
        {e && e.met !== null && <div data-met={e.met}><dt>{t('summary.goal')}</dt><dd>{t(e.met ? 'summary.met' : 'summary.missed')}<span className="hint">{t('summary.goalHint', { expected: e.expected, position: e.position! })}</span></dd></div>}
        {leader(s.topScorer, t('summary.topScorer'), 'summary.goals')}
        {leader(s.topAssist, t('summary.topAssist'), 'summary.assists')}
        {s.prizes && <div><dt>{t('summary.prizes')}</dt><dd>{i18n.money(s.prizes.totalCents)}{/* Com um prêmio só, o valor já está em cima: repeti-lo não diz nada. */s.prizes.items.map((p) => <span key={`${p.day}${p.description}`} className="hint">{p.description}{s.prizes!.items.length > 1 && `: ${i18n.money(p.cents)}`}</span>)}</dd></div>}
      </dl>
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
