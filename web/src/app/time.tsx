import { ended, Score } from '../pages/fixtures.tsx';
import { useNow, useQuery } from './data.ts';
import { addDays, formOf } from './game.ts';
import { Link, useUi } from './context.tsx';
import { useMe, WORLD_REFRESH, type MyClub } from './me.tsx';
import { href } from './paths.ts';
import { Missed, useWaitingWorlds, useNarrow, useWorlds, WorldControls, WorldKind, type World } from './worlds.tsx';

/**
 * O tempo do mundo e quem está nele. No início, um bloco para cada mundo em que a pessoa tem clube, os que ela manda primeiro;
 * na visão geral, o do clube em cena. Nas outras telas fica só o que a pessoa pode fazer, para não empurrar o trabalho para baixo.
 */
export function TimeBar({ open, home, overview }: { open: MyClub; home: boolean; overview: boolean }) {
  const { clubs } = useMe(), worlds = useWorlds().data?.worlds, waiting = useWaitingWorlds();
  if (!worlds) return null;
  // No início de quem ainda escolhe o clube num mundo de amigos, o tempo de outro mundo só confundiria.
  if (home && waiting.length) return null;
  const byHand = (c: MyClub) => worlds.find((w) => w.universeId === c.universeId)?.dayMinutes === null;
  const shown = home ? [...new Map(clubs.map((c) => [c.universeId, c])).values()].sort((a, b) => Number(byHand(b)) - Number(byHand(a))) : [open];
  return <>{(home || overview || byHand(open) ? shown : []).map((c) => <WorldTime key={c.universeId} club={c} full={home || overview} />)}</>;
}

function WorldTime({ club, full }: { club: MyClub; full: boolean }) {
  const query = useWorlds(), w = query.data?.worlds.find((x) => x.universeId === club.universeId), narrow = useNarrow();
  return (
    <div className="time-block">
      {w && w.dayMinutes === null ? <WorldControls w={w} reload={query.reload} compact={narrow && !full} /> : <Clock club={club} world={w} />}
      {w && w.dayMinutes !== null && <Missed w={w} clubId={club.id} />}
      {full && <LastResult club={club} />}
      {full && w?.mode === 'shared' && <Who w={w} />}
    </div>
  );
}

/** O placar de ontem do time principal: quem pediu só o resultado, ou não assistiu, vê sem procurar. */
function LastResult({ club }: { club: MyClub }) {
  const { i18n: { t } } = useUi();
  const yesterday = addDays(club.currentDay, -1);
  const f = useQuery('getClubFixtures', { params: { clubId: club.id }, query: { from: yesterday, to: yesterday, limit: '10' } }, WORLD_REFRESH).data?.fixtures.find((x) => x.category === 'men_first' && ended(x));
  if (!f) return null;
  const sides = f.venue === 'home' ? [club.name, f.opponent.name] : [f.opponent.name, club.name];
  return (
    <p className="last-result" data-is={formOf(f) ?? undefined}>
      <span>{t('time.lastGame')}</span> <strong>{sides[0]}</strong> <Score match={f.match} /> <strong>{sides[1]}</strong>
    </p>
  );
}

/** Mundo com hora marcada: ninguém adianta. Diz quando o dia vira e onde se joga no próprio tempo. */
function Clock({ club, world }: { club: MyClub; world: World | undefined }) {
  const { i18n } = useUi();
  const { t } = i18n;
  const now = useNow(), pace = useQuery('getClub', { params: { clubId: club.id } }, WORLD_REFRESH).data?.pace;
  const { clubs } = useMe(), worlds = useWorlds().data?.worlds ?? [];
  const solo = clubs.find((c) => worlds.some((w) => w.universeId === c.universeId && w.mode === 'solo' && w.dayMinutes === null));
  if (pace === undefined) return null;
  const next = pace && !pace.paused && !pace.byHand ? pace.nextCloseAt : null;
  const say = !pace || pace.byHand ? t('time.operator') : pace.paused ? t('pace.paused')
    : next && Date.parse(next) > now ? t('time.turns', { at: i18n.at(next, now), left: i18n.left(next, now) }) : t('time.turning');
  return (
    <section className="time-clock" aria-label={t('time.clock', { club: club.name })}>
      <p className="world-now"><WorldKind kind={world ? (world.mode === 'solo' ? 'solo' : 'friends') : 'online'} {...(world && { people: world.members.length })} /><strong>{i18n.day(club.currentDay)}</strong></p>
      <p className="world-say">{say} {t('time.alone')}</p>
      {!world && (solo ? <Link className="btn primary" to={href.club(solo.id)}>{t('time.toSolo')}</Link> : <Link className="btn primary" to={href.newWorld('solo')}>{t('time.newSolo')}</Link>)}
    </section>
  );
}

/** Quem está no mundo, uma linha por pessoa: o clube, se está conectado e de quem se espera o próximo avanço. Com muita gente, começa fechado. */
export function Who({ w }: { w: World }) {
  const { i18n: { t } } = useUi();
  const state = (m: World['members'][number]) => w.dayMinutes !== null || !m.club?.owner || w.goingTo !== null ? null
    : m.absent ? t('worlds.isAway') : t(m.readyUntil ? 'time.ready' : 'time.missing');
  const others = w.members.filter((m) => !m.you), me = w.members.find((m) => m.you);
  // A própria pessoa aparece primeiro: o que se espera dela fica ao lado do que se espera dos outros.
  const mine = me && state(me) !== null ? t(me.absent ? 'worlds.isAway' : me.readyUntil ? 'time.youReady' : 'time.youMissing') : null;
  return (
    <details className="who" open={others.length <= 4}>
      <summary>{t('time.people', { on: w.members.filter((m) => m.you || m.status !== 'offline').length, all: w.members.length })}</summary>
      <ul>
        {me && (
          <li data-you data-wait={mine !== null && !me.readyUntil && !me.absent ? true : undefined}>
            <span className="presence online"><span className="avatar" aria-hidden="true">{me.handle.slice(0, 1)}</span><i aria-hidden="true" /><strong>{t('time.you')}</strong></span>
            {me.club ? <Link to={href.club(me.club.id)}>{me.club.name}</Link> : <span className="hint">{t('worlds.noClub')}</span>}
            <span className="hint">{mine ?? t('presence.online')}</span>
          </li>
        )}
        {others.map((m) => (
        <li key={m.userId} data-wait={state(m) === t('time.missing') || undefined}>
          <span className={`presence ${m.status}`}><span className="avatar" aria-hidden="true">{m.handle.slice(0, 1)}</span><i aria-hidden="true" /><strong>{m.handle}</strong></span>
          {m.club ? <Link to={href.club(m.club.id)}>{m.club.name}</Link> : <span className="hint">{t('worlds.noClub')}</span>}
          {/* Desconectado ao lado de "jogando agora" parecia contradição: quem está em campo é o time. */}
          <span className="hint">{m.match?.live && m.status === 'offline' ? t('time.teamPlaying') : [t(`presence.${m.status}`), state(m)].filter(Boolean).join(' · ')}</span>
          {m.match && (m.match.live
            ? <span className="game"><span>{t('time.watch', { home: m.match.home, away: m.match.away })}{w.dayMinutes === null && m.match.minutesLeft !== null && ` ${t('time.dayWaits', { n: m.match.minutesLeft })}`}</span><Link className="btn" to={href.match(m.match.id)}>{t(m.match.id === w.members.find((o) => o.you)?.match?.id ? 'worlds.myMatch' : 'time.watchGo')}</Link></span>
            : <Link className="game" to={href.match(m.match.id)}>{t('time.played', { score: `${m.match.home} ${m.match.homeScore} × ${m.match.awayScore} ${m.match.away}` })}</Link>)}
        </li>
      ))}
      </ul>
      <Link to={href.worlds()}>{t(w.members.length < 2 ? 'time.invite' : 'time.seeWorld')}</Link>
    </details>
  );
}
