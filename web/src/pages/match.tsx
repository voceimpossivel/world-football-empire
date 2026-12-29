import { useState } from 'react';
import type { Routes } from '../api/v1.gen.ts';
import { Link, useUi } from '../app/context.tsx';
import { useQuery } from '../app/data.ts';
import { KEY_EVENTS, countEvents, matchMinute, parseDetail, redReason } from '../app/game.ts';
import { WORLD_REFRESH } from '../app/me.tsx';
import { href } from '../app/paths.ts';
import { Check, Empty, Loaded, PageTitle, Panel } from '../ui/kit.tsx';

type Match = Routes['getMatch']['response'];

const other = (s: 'home' | 'away') => (s === 'home' ? 'away' : 'home');
/** Quem participou, em texto. Lance ou detalhe desconhecido fica só com o nome da equipe. */
function useWho(match: Match): (e: Match['events'][number]) => string {
  const { i18n } = useUi();
  const { t } = i18n;
  const name = (side: 'home' | 'away', i: number) => match[side].lineup.find((p) => p.rosterIndex === i)?.name ?? String(i);
  return ({ type, side, detail }) => {
    if (!side) return '';
    const d = parseDetail(detail), player = d('player'), own = d('own') === 1;
    if (type === 'substitution' && d('out') !== null && d('in') !== null) return t('match.swap', { in: name(side, d('in')!), out: name(side, d('out')!) });
    if (player === null) return '';
    // side é de quem o gol conta; no gol contra, o autor está do outro lado.
    const parts = [name(own ? other(side) : side, player)];
    if (own) parts.push(t('match.own'));
    if (d('assist') !== null) parts.push(t('match.assist', { name: name(side, d('assist')!) }));
    if (d('shooter') !== null) parts.push(t('match.shotBy', { name: name(other(side), d('shooter')!) }));
    if (d('victim') !== null) parts.push(t('match.on', { name: name(other(side), d('victim')!) }));
    const reason = type === 'red_card' ? redReason(detail) : null;
    if (reason) parts.push(i18n.code('red', reason));
    return parts.join(', ');
  };
}

function Report({ match }: { match: Match }) {
  const { i18n } = useUi();
  const { t } = i18n;
  const who = useWho(match);
  const [all, setAll] = useState(false);
  const key = match.events.filter((e) => KEY_EVENTS.has(e.type)), numbers = countEvents(match.events);
  if (!match.events.length) return <Panel title={t('match.events')}><Empty title={t('match.noEvents')}><p>{t('match.noEventsHint')}</p></Empty></Panel>;
  return (
    <>
      <Panel title={t('match.events')}>
        {key.length < match.events.length && <Check label={t('match.allEvents', { n: match.events.length })} checked={all} onChange={setAll} />}
        <ol className="events">{(all ? match.events : key).map((e, i) => (
          <li key={i} className={e.type === 'goal' ? 'goal' : undefined}>
            <span className="num">{t('match.minute', { n: matchMinute(e.tick) })}</span>
            <span><strong>{i18n.code('event', e.type)}</strong>{e.side && ` (${match[e.side].name})`}{who(e) && `: ${who(e)}`}</span>
          </li>
        ))}</ol>
      </Panel>
      {numbers.length > 0 && (
        <Panel title={t('match.numbers')}>
          <div className="table-wrap"><table>
            <thead><tr><th scope="col">{t('match.number')}</th><th scope="col" className="num">{match.home.name}</th><th scope="col" className="num">{match.away.name}</th></tr></thead>
            <tbody>{numbers.map((r) => <tr key={r.type}><th scope="row">{t(`match.count.${r.type}`)}</th><td className="num">{r.home}</td><td className="num">{r.away}</td></tr>)}</tbody>
          </table></div>
        </Panel>
      )}
    </>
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
        <Report match={m} />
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
