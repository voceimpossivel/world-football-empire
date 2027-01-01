import { useCallback, useEffect, useRef, useState } from 'react';
import { Notice } from '../ui/kit.tsx';
import { Link, navigate, usePath, useUi } from './context.tsx';
import { useNow, useQuery } from './data.ts';
import { addDays, instant, upcoming } from './game.ts';
import { useMe, type MyClub } from './me.tsx';
import { useNarrow, useWaitingWorlds, useWorlds } from './worlds.tsx';
import type { Fixture } from '../pages/fixtures.tsx';
import { href, matchPath } from './paths.ts';
import { setMark } from './title.ts';

/** Bem abaixo dos 30 s sem sinal de vida em que o servidor passa o time para a inteligência artificial. */
const REFRESH = 10_000;
const OPEN_WITHIN = 90_000;
/** Mandante primeiro, como no placar. */
const sides = (club: MyClub, f: Fixture) => (f.venue === 'home' ? { home: club.name, away: f.opponent.name } : { home: f.opponent.name, away: club.name });

/** Quem tocou em "Jogar a partida" vai para ela assim que o servidor a marca, sem procurar o aviso. */
let wanted: string | null = null;
export const watchNext = (clubId: string | null): void => { wanted = clubId; };

function ClubLive({ club, onCount }: { club: MyClub; onCount: (clubId: string, n: number) => void }) {
  const { i18n, prefs } = useUi();
  const { t } = i18n;
  const path = usePath(), waiting = useWaitingWorlds();
  const narrow = useNarrow();
  const known = useRef(new Set<string>());
  // Um dia de folga para cada lado: o dia do mundo que esta tela conhece pode estar atrasado.
  // Relê também com a aba escondida: é quando o aviso faz mais falta.
  const { data } = useQuery('getClubFixtures', { params: { clubId: club.id }, query: { from: addDays(club.currentDay, -1), to: addDays(club.currentDay, 1), limit: '100' } }, REFRESH, true);
  const now = useNow(1000);
  // Entre amigos, à mão, partida que ninguém abre em 90 s depois do apito é resolvida sozinha (o mesmo prazo do servidor, em unwatched.ts).
  const world = useWorlds().data?.worlds.find((w) => w.universeId === club.universeId), byHand = world?.mode === 'shared' && world.dayMinutes === null;
  const left = (f: Fixture) => (byHand && f.match!.kickoffAt ? Math.ceil((Date.parse(f.match!.kickoffAt) + OPEN_WITHIN - now) / 1000) : 0);
  const open = data?.fixtures.filter((f) => f.match?.status === 'live' && !instant(f.match)) ?? [];
  // Com hora marcada, a partida existe antes do apito: até lá é um lembrete, não um aviso de jogo em andamento.
  const live = open.filter((f) => !upcoming(f.match!, now)), soon = open.filter((f) => upcoming(f.match!, now)), count = live.length;
  useEffect(() => { onCount(club.id, count); return () => onCount(club.id, 0); }, [club.id, count, onCount]);
  const mine = open.find((f) => f.category === 'men_first')?.match?.id;
  useEffect(() => {
    if (wanted !== club.id || !mine) return;
    wanted = null;
    navigate(href.match(mine));
  }, [mine, club.id]);
  useEffect(() => {
    for (const f of data?.fixtures ?? []) {
      if (f.match?.status !== 'live' || instant(f.match) || upcoming(f.match, now) || known.current.has(f.match.id)) continue;
      known.current.add(f.match.id);
      if (!document.hidden || !prefs.notify || !('Notification' in window) || Notification.permission !== 'granted') continue;
      // A mesma etiqueta em outra aba substitui o aviso em vez de repetir.
      try { const n = new Notification(t('live.now', sides(club, f)), { tag: `wfe-match-${f.match.id}`, icon: '/flag.svg' }); n.onclick = () => { window.focus(); n.close(); }; }
      catch { /* há celulares em que só um service worker pode avisar */ }
    }
  }, [data, now, prefs.notify, club.name, t]);
  // O início de quem ainda escolhe o clube num mundo de amigos fala só desse mundo.
  if (path === href.home() && waiting.length) return null;
  // Nas abas do clube, no celular, o aviso cabe em uma linha.
  const route = matchPath(path), short = narrow && route.page === 'club' && route.section !== 'overview';
  return [...live, ...soon].filter((f) => path !== href.match(f.match!.id)).map((f) => (
    <Notice key={f.id} kind="info"><p className={short ? 'oneline' : undefined}><span>{soon.includes(f) ? t('live.soon', { ...sides(club, f), at: i18n.at(f.match!.kickoffAt!, now) }) : t(short ? 'live.nowShort' : 'live.now', sides(club, f))}</span> <Link className="btn primary live-go" to={href.match(f.match!.id)}>{t(short ? 'live.goShort' : 'live.go')}</Link>{!short && !soon.includes(f) && left(f) > 0 && `. ${t('live.openWithin', { n: left(f) })}`}</p></Notice>
  ));
}

/** Avisa, em qualquer tela e no título da aba, quem pode comandar uma partida que já começou. */
export function LiveNow() {
  const { i18n: { t } } = useUi();
  const [counts, set] = useState<Record<string, number>>({});
  const onCount = useCallback((id: string, n: number) => set((c) => ((c[id] ?? 0) === n ? c : { ...c, [id]: n })), []);
  const any = Object.values(counts).some((n) => n > 0);
  useEffect(() => { setMark(any ? t('live.mark') : ''); return () => setMark(''); }, [any, t]);
  return useMe().clubs.filter((c) => c.permissions.includes('match.command')).map((c) => <ClubLive key={c.id} club={c} onCount={onCount} />);
}
