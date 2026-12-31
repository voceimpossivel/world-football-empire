import { createContext, use, useEffect, useRef, useState, type ReactNode } from 'react';
import type { Routes } from '../api/v1.gen.ts';
import { Button, Failure } from '../ui/kit.tsx';
import { Link, useUi } from './context.tsx';
import { refreshAll, useAction, useQuery, type Query } from './data.ts';
import { useMe, type MyClub } from './me.tsx';
import { href } from './paths.ts';

export type MyWorlds = Routes['getMyWorlds']['response'];
export type World = MyWorlds['worlds'][number];
const WorldsContext = createContext<Query<MyWorlds> | null>(null);
export function useWorlds(): Query<MyWorlds> { const c = use(WorldsContext); if (!c) throw new Error('fora do WorldsProvider'); return c; }

/** Parado, o que muda é um amigo ficar pronto; andando ou sendo criado, há o que mostrar a cada instante. */
const CALM = 10_000, MOVING = 2000;
const busy = (d: MyWorlds | undefined): boolean => d?.latest?.status === 'creating' || (d?.worlds.some((w) => w.goingTo !== null) ?? false);

export function WorldsProvider({ children }: { children: ReactNode }) {
  const [every, setEvery] = useState(CALM);
  const query = useQuery('getMyWorlds', {}, every);
  const { clubs, reloadClubs } = useMe(), { reload } = query;
  const moving = busy(query.data);
  useEffect(() => setEvery(moving ? MOVING : CALM), [moving]);
  // Assumir ou deixar um clube muda quem precisa estar pronto.
  const held = clubs.map((c) => c.id).join();
  const before = useRef(held);
  useEffect(() => { if (before.current !== held) { before.current = held; void reload(); } }, [held, reload]);
  // O dia virou, alguém entrou ou assumiu um clube: as telas abertas releem na hora, sem esperar a volta delas.
  const now = query.data && JSON.stringify(query.data.worlds.map((w) => [w.universeId, w.currentDay, w.goingTo !== null && w.matchToday, w.members.map((m) => m.club?.id)]));
  const seen = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (now === undefined) return;
    if (seen.current !== undefined && seen.current !== now) { void reloadClubs(); refreshAll(); }
    seen.current = now;
  }, [now, reloadClubs]);
  return <WorldsContext value={query}>{children}</WorldsContext>;
}

/** Num mundo que anda à mão, o que a pessoa pode fazer agora: jogar, ir até o próximo jogo, esperar os outros ou parar. */
export function WorldBar({ club }: { club: MyClub }) {
  const query = useWorlds();
  const w = query.data?.worlds.find((x) => x.universeId === club.universeId);
  if (!w) return null;
  return <>{w.dayMinutes === null && <WorldControls w={w} reload={query.reload} />}{w.mode === 'shared' && <WorldFriends w={w} />}</>;
}

/** Quem mais joga neste mundo, em qualquer tela do clube: o clube de cada um, se está conectado e se o mundo espera por ele. */
function WorldFriends({ w }: { w: World }) {
  const { i18n: { t } } = useUi();
  const others = w.members.filter((m) => !m.you), online = others.filter((m) => m.status !== 'offline').length;
  if (!others.length) return <p className="world-alone">{t('worlds.alone')} <Link to={href.worlds()}>{t('worlds.invite')}</Link></p>;
  return (
    <details className="world-friends">
      <summary><span className={`presence ${online ? 'online' : 'offline'}`}><i aria-hidden="true" />{t('worlds.friendsOnline', { n: online, max: others.length })}</span></summary>
      <ul>{others.map((m) => (
        <li key={m.userId}>
          <span className={`presence ${m.status}`}><i aria-hidden="true" /><strong>{m.handle}</strong></span>
          {m.club ? <Link to={href.club(m.club.id)}>{m.club.name}</Link> : <span>{t('worlds.noClub')}</span>}
          <span className="hint">{[t(`presence.${m.status}`), w.dayMinutes === null && m.club?.owner && (m.absent ? t('worlds.isAway') : m.readyUntil ? t('worlds.isReady') : t('worlds.notYet'))].filter(Boolean).join(' · ')}</span>
        </li>
      ))}</ul>
    </details>
  );
}

export function WorldControls({ w, reload }: { w: World; reload: () => Promise<void> }) {
  const { i18n } = useUi();
  const { t } = i18n;
  const { busy, error, run } = useAction();
  const me = w.members.find((m) => m.you)!, owners = w.members.filter((m) => m.club?.owner);
  const say = (to: 'day' | 'match' | null) => void run(async (call) => { await call('putWorldReady', { params: { universeId: w.universeId }, body: { to } }); await reload(); });
  const late = owners.filter((m) => !m.readyUntil && !m.absent && !m.you).map((m) => m.handle), early = owners.filter((m) => m.readyUntil && !m.you).map((m) => m.handle);
  const going = w.goingTo !== null, mine = me.club?.owner ?? false;
  const text = going ? (w.matchToday ? t('worlds.playing') : t('worlds.going', { day: i18n.day(w.goingTo!) }))
    : !mine ? t('worlds.ownersDecide')
    : me.absent ? t('worlds.wentOn')
    : me.readyUntil ? t('worlds.waitingFor', { names: i18n.names(late) })
    : early.length ? t('worlds.waitingYou', { names: i18n.names(early) })
    : w.matchToday ? t('worlds.matchToday') : w.nextMatchOn ? t('worlds.nextMatch', { day: i18n.day(w.nextMatchOn) }) : t('worlds.noMatch');
  // A data do mundo é de 2027 e o prazo é no relógio de verdade: dito como quanto falta, um não se confunde com o outro.
  const until = !going && w.movesAt ? t('worlds.movesAt', { when: i18n.left(w.movesAt) }) : null;
  return (
    <section className={`world-bar${going ? ' going' : ''}`} aria-label={t('worlds.bar', { name: w.name })}>
      <p className="world-now"><Link to={href.worlds()}>{w.name}</Link><strong>{i18n.day(w.currentDay)}</strong></p>
      <p className="world-say" role="status">{text}{until && ` ${until}`}</p>
      {mine && <div className="actions">
        {me.absent && !going && <Button busy={busy} onClick={() => say(null)}>{t('worlds.waitForMe')}</Button>}
        {going || me.readyUntil ? <Button busy={busy} onClick={() => say(null)}>{t(going ? 'worlds.stop' : 'worlds.notReady')}</Button>
          : w.matchToday ? <Button kind="primary" busy={busy} onClick={() => say('day')}>{t('worlds.play')}</Button>
          : <><Button kind="primary" busy={busy} onClick={() => say('match')}>{t(w.nextMatchOn ? 'worlds.toMatch' : 'worlds.ahead')}</Button><Button busy={busy} onClick={() => say('day')}>{t('worlds.oneDay')}</Button></>}
      </div>}
      <Failure error={error} />
    </section>
  );
}
