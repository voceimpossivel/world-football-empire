import { useState } from 'react';
import type { Routes } from '../api/v1.gen.ts';
import { Link, useUi } from '../app/context.tsx';
import { useNow, usePages, useQuery } from '../app/data.ts';
import type { ClubLook } from '../app/identity.ts';
import { addDays, formOf, instant, monthStart, upcoming, weeksOf } from '../app/game.ts';
import { WORLD_REFRESH } from '../app/me.tsx';
import { href } from '../app/paths.ts';
import { Crest, duel } from '../ui/club.tsx';
import { Button, Empty, Loaded, More, Select } from '../ui/kit.tsx';

export type Fixture = Routes['getClubFixtures']['response']['fixtures'][number];

/** Já não está por jogar nem em andamento: encerrada ou anulada. */
export const ended = (f: Fixture): boolean => f.match !== null && f.match.status !== 'live';

/** Placar de verdade ou a razão de não haver um. Nunca 0 a 0 no lugar de "não se sabe". */
export function Score({ match }: { match: Fixture['match'] }) {
  const { i18n } = useUi();
  const { t } = i18n;
  const now = useNow(), at = match && upcoming(match, now);
  if (!match) return <span className="hint">{t('match.notPlayed')}</span>;
  return <Link to={href.match(match.id)} className="score">{at ? t('match.at', { at: i18n.at(at, now) }) : instant(match) ? t('match.playing') : match.status !== 'completed' ? t(`match.status.${match.status}`) : match.score ? <>{`${match.score.home}–${match.score.away}`}{match.penalties && <>{' '}<small>{t('match.inKicks', { home: match.penalties.home, away: match.penalties.away })}</small></>}</> : t('match.noScore')}</Link>;
}

/** O placar é sempre mandante primeiro; a etiqueta diz o que ele significou para a equipe desta lista. */
/** us: o nome do clube da lista. O placar é mandante primeiro, e sem os dois nomes não se sabe de quem é cada número. */
export function FixtureList({ fixtures, us }: { fixtures: Fixture[]; us: string }) {
  const { i18n } = useUi();
  const { t } = i18n;
  return (
    <ul className="games">{fixtures.map((f) => { const is = formOf(f), [week, day, month] = i18n.dayParts(f.day);
      // Acabado, o placar vai uma vez só, na linha que diz de quem é cada número.
      const done = f.match?.status === 'completed' ? f.match.score : null, kicks = done ? f.match!.penalties : null; return (
      <li key={f.id} data-is={is ?? undefined}>
        <time dateTime={f.day}><span>{week}</span> <strong>{day}</strong> <span>{month}</span></time>
        <Crest club={f.opponent} size="m" />
        <div className="game-who">
          <p><Link to={href.club(f.opponent.clubId)}>{f.opponent.name}</Link> <span className="hint">({t(`fixtures.${f.venue}`)})</span></p>
          <p className="hint">{f.competition ? <Link to={href.edition(f.competition.editionId)}>{f.competition.name}</Link> : t('fixtures.friendly')}{f.competition?.stage && f.competition.stage !== 'liga' ? `, ${i18n.code('stage', f.competition.stage)}` : f.competition?.format === 'cup' && `, ${t('competitions.round', { n: f.competition.round })}`}{f.competition?.replay && `, ${t('fixtures.replay')}`}<br />{i18n.code('category', f.category)}</p>
          {done && <p className="game-line"><Link to={href.match(f.match!.id)} className="score">{f.venue === 'home' ? <strong>{us}</strong> : f.opponent.name} {done.home}–{done.away}{kicks && <>{' '}<small>{t('match.inKicks', { home: kicks.home, away: kicks.away })}</small></>} {f.venue === 'home' ? f.opponent.name : <strong>{us}</strong>}</Link></p>}
        </div>
        <p className="game-score">{!done && <Score match={f.match} />}{is && <span className="outcome" data-is={is}>{t(`fixtures.${is}`)}</span>}</p>
      </li>
    ); })}</ul>
  );
}

/** O próximo compromisso em destaque, na ordem mandante e visitante. */
export function NextUp({ club, f }: { club: ClubLook; f: Fixture }) {
  const { i18n } = useUi();
  const { t } = i18n;
  const us = <p key="us"><Crest club={club} size="xl" /><strong>{club.name}</strong></p>, them = <p key="them"><Crest club={f.opponent} size="xl" /><strong><Link to={href.club(f.opponent.clubId)}>{f.opponent.name}</Link></strong></p>;
  return (
    <section className="next-up duelling" style={duel(...(f.venue === 'home' ? [club, f.opponent] : [f.opponent, club]) as [ClubLook, ClubLook])} aria-label={`${t('club.nextOne')}: ${club.name}`}>
      {f.venue === 'home' ? us : them}
      <div className="middle"><h2>{t('club.nextOne')}</h2><p className="versus" aria-hidden="true">{t('match.versus')}</p><p>{i18n.weekday(f.day)}</p><p>{f.competition?.name ?? t('fixtures.friendly')}</p><p>{i18n.code('category', f.category)}</p>{f.match && <Score match={f.match} />}</div>
      {f.venue === 'home' ? them : us}
    </section>
  );
}

/** O próximo compromisso do time principal; a base só entra em destaque quando o principal não tem jogo à vista. Encerrados de hoje não contam. */
export const nextGame = (list: readonly Fixture[] | undefined): Fixture | undefined => { const open = list?.filter((x) => !ended(x)); return open?.find((x) => x.category === 'men_first') ?? open?.[0]; };
/** Jogos pedidos para achar o do principal: a base tem três equipes e pode encher vários dias antes dele. */
export const NEXT_SEARCH = '30';

/** Na tela inicial, um por clube; cada equipe joga no máximo um por dia. */
export function NextOf({ club }: { club: ClubLook & { id: string; currentDay: string } }) {
  const next = nextGame(useQuery('getClubFixtures', { params: { clubId: club.id }, query: { from: club.currentDay, limit: NEXT_SEARCH } }, WORLD_REFRESH).data?.fixtures);
  return next ? <NextUp club={club} f={next} /> : null;
}

const PER_DAY = 2;
/** O mês de relance. A lista logo abaixo diz o mesmo por extenso, por isso o leitor de tela pula o desenho. */
function Month({ month, today, fixtures }: { month: string; today: string; fixtures: Fixture[] }) {
  const { i18n } = useUi();
  const weeks = weeksOf(month, i18n.locale === 'es' ? 1 : 0), names = weeks[1]!.map((d) => i18n.dayParts(d!)[0]);
  const next = fixtures.find((f) => f.day >= today && !ended(f))?.day, { t } = i18n;
  return (
    <div className="calendar" aria-hidden="true">
      {names.map((n) => <span key={n} className="week">{n}</span>)}
      {weeks.flat().map((d, i) => { const games = fixtures.filter((f) => f.day === d); return (
        <div key={i} className="date" data-off={d ? undefined : ''} data-today={d === today ? '' : undefined} data-next={d && d === next ? '' : undefined} data-is={games.length === 1 ? formOf(games[0]!) ?? 'next' : games.length ? 'next' : undefined}>
          {d && <span className="num">{Number(d.slice(8))}</span>}
          {games.slice(0, PER_DAY).map((f) => { const s = f.match?.status === 'completed' ? f.match.score : null; return <span key={f.id} className="date-game" data-venue={f.venue}><Crest club={f.opponent} size="s" /><b>{f.opponent.name}</b>{s && <i data-is={formOf(f) ?? undefined}>{`${t(`fixtures.${formOf(f) ?? 'draw'}`).charAt(0).toLocaleUpperCase(i18n.locale)} ${f.venue === 'home' ? `${s.home}–${s.away}` : `${s.away}–${s.home}`}`}</i>}</span>; })}
          {d && d === next && <span className="date-next">{t('fixtures.nextMark')}</span>}
          {games.length > PER_DAY && <span className="hint">{`+${games.length - PER_DAY}`}</span>}
        </div>
      ); })}
    </div>
  );
}

/** Mês sem jogo, como janeiro antes da estreia: leva direto ao mês do próximo. */
function NoFixtures({ clubId, today, team, from, onGo }: { clubId: string; today: string; team: string; from: string; onGo: (month: string) => void }) {
  const { i18n: { t } } = useUi();
  const next = useQuery('getClubFixtures', { params: { clubId }, query: { from: today, limit: '10', ...(team && { teamId: team }) } }).data?.fixtures.find((f) => !ended(f));
  const month = next && monthStart(next.day);
  return <Empty title={t('fixtures.empty')}><p>{t('fixtures.emptyHint')}</p>{month && month !== from && <div className="actions"><Button onClick={() => onGo(month)}>{t('fixtures.goNext')}</Button></div>}</Empty>;
}

export function FixturesSection({ club }: { club: ClubLook & { id: string; currentDay: string; teams: { id: string; category: string }[] } }) {
  const { id: clubId, currentDay: today, teams } = club;
  const { i18n } = useUi();
  const { t } = i18n;
  const [from, setFrom] = useState(() => monthStart(today));
  // O calendário abre no time principal: com a base junto, o mês vira um amontoado. "Todas" continua a um toque.
  const [team, setTeam] = useState(() => teams.find((x) => x.category === 'men_first')?.id ?? '');
  const [wide] = useState(() => matchMedia('(min-width: 48rem)').matches);
  const list = usePages('getClubFixtures', { params: { clubId }, query: { from, to: addDays(monthStart(from, 1), -1), limit: '100', ...(team && { teamId: team }) } }, WORLD_REFRESH);
  const shown = list.pages.flatMap((p) => p.fixtures);
  return (
    <>
      <NextOf club={club} />
      <div className="filters">
        <div className="month"><Button onClick={() => setFrom(monthStart(from, -1))} aria-label={t('fixtures.previous')}>←</Button><h2 aria-live="polite">{i18n.month(from)}</h2><Button onClick={() => setFrom(monthStart(from, 1))} aria-label={t('fixtures.next')}>→</Button></div>
        {from !== monthStart(today) && <Button kind="quiet" onClick={() => setFrom(monthStart(today))}>{t('fixtures.thisMonth')}</Button>}
        <Select label={t('club.team')} value={team} options={[['', t('fixtures.allTeams')], ...teams.map((x) => [x.id, i18n.code('category', x.category)] as const)]} onChange={setTeam} />
      </div>
      <Loaded query={list.first}>{() => (shown.length ? (wide ? <><Month month={from} today={today} fixtures={shown} /><FixtureList fixtures={shown} us={club.name} /></>
        // No celular a lista vem primeiro; o desenho do mês fica a um toque.
        : <><FixtureList fixtures={shown} us={club.name} /><details className="more"><summary>{t('fixtures.calendar')}</summary><Month month={from} today={today} fixtures={shown} /></details></>) : <NoFixtures clubId={clubId} today={today} team={team} from={from} onGo={setFrom} />)}</Loaded>
      <More list={list} />
    </>
  );
}
