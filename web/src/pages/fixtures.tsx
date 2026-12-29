import { useState } from 'react';
import type { Routes } from '../api/v1.gen.ts';
import { Link, useUi } from '../app/context.tsx';
import { useNow, usePages, useQuery } from '../app/data.ts';
import type { ClubLook } from '../app/identity.ts';
import { addDays, instant, monthStart, upcoming } from '../app/game.ts';
import { WORLD_REFRESH } from '../app/me.tsx';
import { href } from '../app/paths.ts';
import { ClubName, Crest } from '../ui/club.tsx';
import { Button, Empty, Loaded, More, Select, TableWrap } from '../ui/kit.tsx';

export type Fixture = Routes['getClubFixtures']['response']['fixtures'][number];

/** Já não está por jogar nem em andamento: encerrada ou anulada. */
export const ended = (f: Fixture): boolean => f.match !== null && f.match.status !== 'live';

/** Placar de verdade ou a razão de não haver um. Nunca 0 a 0 no lugar de "não se sabe". */
export function Score({ match }: { match: Fixture['match'] }) {
  const { i18n } = useUi();
  const { t } = i18n;
  const now = useNow(), at = match && upcoming(match, now);
  if (!match) return <span className="hint">{t('match.notPlayed')}</span>;
  return <Link to={href.match(match.id)} className="score">{at ? t('match.at', { at: i18n.at(at, now) }) : instant(match) ? t('match.playing') : match.status !== 'completed' ? t(`match.status.${match.status}`) : match.score ? `${match.score.home}–${match.score.away}` : t('match.noScore')}</Link>;
}

/** O placar é sempre mandante primeiro; isto diz o que ele significou para a equipe desta lista. */
const outcome = (s: { home: number; away: number }, venue: 'home' | 'away') => (s.home === s.away ? 'draw' : (s.home > s.away) === (venue === 'home') ? 'win' : 'loss');

export function FixtureTable({ fixtures }: { fixtures: Fixture[] }) {
  const { i18n } = useUi();
  const { t } = i18n;
  return (
    <TableWrap><table>
      <thead><tr><th scope="col">{t('fixtures.day')}</th><th scope="col">{t('fixtures.opponent')}</th><th scope="col">{t('fixtures.score')}</th><th scope="col">{t('club.team')}</th><th scope="col">{t('fixtures.competition')}</th></tr></thead>
      <tbody>{fixtures.map((f) => (
        <tr key={f.id}>
          <td className="day">{i18n.weekday(f.day)}</td>
          <th scope="row"><Link to={href.club(f.opponent.clubId)}><ClubName club={f.opponent} /></Link> <span className="hint">({t(`fixtures.${f.venue}`)})</span></th>
          <td className="day"><Score match={f.match} />{f.match?.score && <> <span className="outcome" data-is={outcome(f.match.score, f.venue)}>{t(`fixtures.${outcome(f.match.score, f.venue)}`)}</span></>}</td><td>{i18n.code('category', f.category)}</td><td>{f.competition ? <Link to={href.edition(f.competition.editionId)}>{f.competition.name}</Link> : t('fixtures.friendly')}{f.competition?.format === 'cup' && <span className="hint"> {t('competitions.round', { n: f.competition.round })}{f.competition.replay && `, ${t('fixtures.replay')}`}</span>}</td>
        </tr>
      ))}</tbody>
    </table></TableWrap>
  );
}

/** O próximo compromisso em destaque, na ordem mandante e visitante. */
export function NextUp({ club, f }: { club: ClubLook; f: Fixture }) {
  const { i18n } = useUi();
  const { t } = i18n;
  const us = <p key="us"><Crest club={club} size="xl" /><strong>{club.name}</strong></p>, them = <p key="them"><Crest club={f.opponent} size="xl" /><strong><Link to={href.club(f.opponent.clubId)}>{f.opponent.name}</Link></strong></p>;
  return (
    <section className="next-up" aria-label={`${t('club.nextOne')}: ${club.name}`}>
      {f.venue === 'home' ? us : them}
      <div className="middle"><h2>{t('club.nextOne')}</h2><p className="versus" aria-hidden="true">{t('match.versus')}</p><p>{i18n.weekday(f.day)}</p><p>{f.competition?.name ?? t('fixtures.friendly')}</p><p>{i18n.code('category', f.category)}</p>{f.match && <Score match={f.match} />}</div>
      {f.venue === 'home' ? them : us}
    </section>
  );
}

/** Na tela inicial, um por clube. Os jogos já encerrados de hoje não são o próximo; cada equipe joga no máximo um por dia. */
export function NextOf({ club }: { club: ClubLook & { id: string; currentDay: string } }) {
  const f = useQuery('getClubFixtures', { params: { clubId: club.id }, query: { from: club.currentDay, limit: '10' } }, WORLD_REFRESH).data?.fixtures.find((x) => !ended(x));
  return f ? <NextUp club={club} f={f} /> : null;
}

/** Mês sem jogo, como janeiro antes da estreia: leva direto ao mês do próximo. */
function NoFixtures({ clubId, today, team, from, onGo }: { clubId: string; today: string; team: string; from: string; onGo: (month: string) => void }) {
  const { i18n: { t } } = useUi();
  const next = useQuery('getClubFixtures', { params: { clubId }, query: { from: today, limit: '10', ...(team && { teamId: team }) } }).data?.fixtures.find((f) => !ended(f));
  const month = next && monthStart(next.day);
  return <Empty title={t('fixtures.empty')}><p>{t('fixtures.emptyHint')}</p>{month && month !== from && <div className="actions"><Button onClick={() => onGo(month)}>{t('fixtures.goNext')}</Button></div>}</Empty>;
}

export function FixturesSection({ clubId, today, teams }: { clubId: string; today: string; teams: { id: string; category: string }[] }) {
  const { i18n } = useUi();
  const { t } = i18n;
  const [from, setFrom] = useState(() => monthStart(today));
  const [team, setTeam] = useState('');
  const list = usePages('getClubFixtures', { params: { clubId }, query: { from, to: addDays(monthStart(from, 1), -1), limit: '100', ...(team && { teamId: team }) } }, WORLD_REFRESH);
  const shown = list.pages.flatMap((p) => p.fixtures);
  return (
    <>
      <div className="filters">
        <div className="month"><Button onClick={() => setFrom(monthStart(from, -1))} aria-label={t('fixtures.previous')}>←</Button><h2 aria-live="polite">{i18n.month(from)}</h2><Button onClick={() => setFrom(monthStart(from, 1))} aria-label={t('fixtures.next')}>→</Button></div>
        {from !== monthStart(today) && <Button kind="quiet" onClick={() => setFrom(monthStart(today))}>{t('fixtures.thisMonth')}</Button>}
        <Select label={t('club.team')} value={team} options={[['', t('fixtures.allTeams')], ...teams.map((x) => [x.id, i18n.code('category', x.category)] as const)]} onChange={setTeam} />
      </div>
      <Loaded query={list.first}>{() => (shown.length ? <FixtureTable fixtures={shown} /> : <NoFixtures clubId={clubId} today={today} team={team} from={from} onGo={setFrom} />)}</Loaded>
      <More list={list} />
    </>
  );
}
