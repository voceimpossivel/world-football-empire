import type { Routes } from '../api/v1.gen.ts';
import { Link, useUi } from '../app/context.tsx';
import { useQuery } from '../app/data.ts';
import { matchMinute, parseGoal } from '../app/game.ts';
import { WORLD_REFRESH } from '../app/me.tsx';
import { href } from '../app/paths.ts';
import { Empty, Loaded, PageTitle, Panel } from '../ui/kit.tsx';

type Match = Routes['getMatch']['response'];

function Event({ e, match }: { e: Match['events'][number]; match: Match }) {
  const { i18n } = useUi();
  const { t } = i18n;
  const goal = e.type === 'goal' ? parseGoal(e.detail) : null;
  // side é de quem o gol conta; no gol contra, o autor está do outro lado.
  const scorer = goal && e.side && (goal.own ? (e.side === 'home' ? 'away' : 'home') : e.side);
  const name = (side: 'home' | 'away', i: number) => match[side].lineup.find((p) => p.rosterIndex === i)?.name ?? String(i);
  return (
    <li>
      <span className="num">{t('match.minute', { n: matchMinute(e.tick) })}</span>
      <span>
        <strong>{i18n.code('event', e.type)}</strong>{e.side && `, ${match[e.side].name}`}
        {goal && scorer && <>: {name(scorer, goal.player)}{goal.own && ` (${t('match.own')})`}{goal.assist !== null && e.side && `, ${t('match.assist', { name: name(e.side, goal.assist) })}`}</>}
      </span>
    </li>
  );
}

export function MatchPage({ matchId }: { matchId: string }) {
  const { i18n } = useUi();
  const { t } = i18n;
  const query = useQuery('getMatch', { params: { matchId } }, WORLD_REFRESH);
  return (
    <Loaded query={query}>{(m) => (
      <>
        <PageTitle sub={<p className="lede">{i18n.day(m.day)}, {i18n.code('category', m.home.category)}, {t(`match.status.${m.status}`)}</p>}>{`${m.home.name} ${t('match.versus')} ${m.away.name}`}</PageTitle>
        <div className="result">
          <p><Link to={href.club(m.home.clubId)}>{m.home.name}</Link></p>
          <p className="big">{m.score ? <><span className="sr">{t('match.scoreSpoken', { home: m.score.home, away: m.score.away })}</span><span aria-hidden="true">{m.score.home}–{m.score.away}</span></> : <span className="no-score">{t('match.noScore')}</span>}</p>
          <p><Link to={href.club(m.away.clubId)}>{m.away.name}</Link></p>
        </div>
        {m.status === 'completed' && !m.score && <p className="hint">{t('match.noScoreHint')}</p>}
        <Panel title={t('match.events')}>{m.events.length ? <ol className="events">{m.events.map((e, i) => <Event key={i} e={e} match={m} />)}</ol> : <Empty title={t('match.noEvents')}><p>{t('match.noEventsHint')}</p></Empty>}</Panel>
        <div className="columns">{(['home', 'away'] as const).map((s) => (
          <Panel key={s} title={m[s].name}>
            {m[s].lineup.length ? <ol className="roster">{m[s].lineup.map((p) => <li key={p.playerId} className={p.rosterIndex === 11 ? 'bench-start' : undefined}><Link to={href.player(p.playerId)}>{p.name}</Link>{p.rosterIndex > 10 && <span className="hint">{t('match.reserve')}</span>}</li>)}</ol> : <p className="hint">{t('match.noLineup')}</p>}
          </Panel>
        ))}</div>
        <p className="hint">{t('match.noVideo')}</p>
      </>
    )}</Loaded>
  );
}
