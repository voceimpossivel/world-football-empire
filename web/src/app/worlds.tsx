import { createContext, use, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import type { Routes } from '../api/v1.gen.ts';
import { Button, Confirm, Failure, Icon } from '../ui/kit.tsx';
import { mine } from '../pages/transfers.tsx';
import type { Call } from '../api/client.ts';
import { BeforeSkip } from '../pages/preseason.tsx';
import { Link, useUi, usePath } from './context.tsx';
import { refreshAll, useAction, useQuery, type Query } from './data.ts';
import { useShownName } from './nickname.tsx';
import { watchNext } from './live-now.tsx';
import { useMe, WORLD_REFRESH } from './me.tsx';
import { href } from './paths.ts';
import { addDays, scorersOf } from './game.ts';
import { shirtName } from './identity.ts';

export type MyWorlds = Routes['getMyWorlds']['response'];
export type World = MyWorlds['worlds'][number];

/** Que mundo é este, dito de cara: sozinho, com amigos ou aberto a todos. */
export function WorldKind({ kind, people }: { kind: 'solo' | 'friends' | 'online'; people?: number }) {
  const { i18n: { t } } = useUi();
  return (
    <>
      <span className="world-kind" data-kind={kind}><Icon name={kind === 'solo' ? 'account' : kind === 'friends' ? 'squad' : 'world'} />{t(`time.${kind}`)}</span>
      <span className="hint">{kind === 'friends' ? t(people === 1 ? 'time.withFriends.alone' : 'time.withFriends', { n: people ?? 0 }) : t(`time.${kind}Who`)}</span>
    </>
  );
}
const WorldsContext = createContext<Query<MyWorlds> | null>(null);
export function useWorlds(): Query<MyWorlds> { const c = use(WorldsContext); if (!c) throw new Error('fora do WorldsProvider'); return c; }

/** Mundos de amigos em que a pessoa entrou e ainda não tem clube. */
export function useWaitingWorlds(): World[] {
  const worlds = useWorlds().data?.worlds ?? [], { clubs } = useMe();
  return worlds.filter((w) => w.mode === 'shared' && !clubs.some((c) => c.universeId === w.universeId));
}

/** Parado, o que muda é um amigo ficar pronto; andando ou sendo criado, há o que mostrar a cada instante. */
const CALM = 10_000, MOVING = 2000, CLOSING = 1000;
/** "Mundo de treinador-a58c…": o nome que saía do apelido automático. */
const AUTO_NAMED = /treinador-[0-9a-f]{6,}/i;
const busy = (d: MyWorlds | undefined): boolean => d?.latest?.status === 'creating' || (d?.worlds.some((w) => w.goingTo !== null) ?? false);
// Esperando o meu placar, cada segundo conta. Com a partida no ar quem a acompanha é a tela dela.
const scoring = (d: MyWorlds | undefined): boolean => d?.worlds.some((w) => !w.closing?.mine && (w.closing?.locked || (w.goingTo !== null && w.matchToday && !w.liveMatchId))) ?? false;

export function WorldsProvider({ children }: { children: ReactNode }) {
  const [every, setEvery] = useState(CALM);
  const query = useQuery('getMyWorlds', {}, every);
  const { clubs, reloadClubs } = useMe(), { reload } = query;
  const moving = busy(query.data);
  const awaiting = scoring(query.data);
  useEffect(() => setEvery(awaiting ? CLOSING : moving ? MOVING : CALM), [moving, awaiting]);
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
  // Mundo solo criado antes de haver apelido guardou o código da conta no nome: na leitura, ganha o nome de agora.
  const { i18n: { t } } = useUi();
  const data = useMemo(() => query.data && { ...query.data, worlds: query.data.worlds.map((w) => (w.mode === 'solo' && AUTO_NAMED.test(w.name) ? { ...w, name: t('worlds.soloNameAuto') } : w)) }, [query.data, t]);
  return <WorldsContext value={{ ...query, data }}>{children}</WorldsContext>;
}

/** O nome com que um universo aparece nas listas de escolha. */
export function useUniverseName(): (u: { id: string; name: string }) => string {
  const mine = use(WorldsContext)?.data?.worlds;
  return (u) => mine?.find((w) => w.universeId === u.id)?.name ?? u.name;
}

const SECTION = { offer: 'transfers', counter: 'transfers', stake: 'transfers', loan: 'contracts', approach: 'contracts', raise: 'daily', wants_out: 'daily', quarrel: 'daily', injury: 'daily', contract: 'contracts', window: 'transfers', sold: 'transfers' } as const;
const ROOM: Partial<Record<Item['kind'], string>> = { raise: '#aumentos', wants_out: '#vestiario', quarrel: '#vestiario' };
/** O que ainda pede resposta; o resto já aconteceu e só se lê. */
const WAITING: ReadonlySet<string> = new Set(['offer', 'counter', 'stake', 'loan', 'approach', 'raise', 'wants_out', 'quarrel', 'contract', 'window']);
type Item = NonNullable<World['arrived']>['items'][number];

/** Com hora marcada: registra que a pessoa viu o mundo hoje e, se ela sumiu por dias, conta o que passou até ela dizer que leu. */
export function Missed({ w, clubId }: { w: World; clubId: string }) {
  const { run, error } = useAction();
  const { reload } = useWorlds();
  const see = (dismiss: boolean) => void run(async (call) => { await call('putWorldSeen', { params: { universeId: w.universeId }, body: { dismiss } }); await reload(); });
  const told = useRef('');
  useEffect(() => {
    const day = `${w.universeId} ${w.currentDay}`;
    if (told.current !== day) { told.current = day; see(false); }
  });
  return <><Departures w={w} />{w.arrived && <section className="time-clock"><Arrived clubId={clubId} news={w.arrived} onRead={() => see(true)} /></section>}<Failure error={error} /></>;
}

/** O que surgiu nos dias que passaram: é por isso que o avanço para. Cada linha leva aonde se decide. */
function Arrived({ clubId, news, onRead }: { clubId: string; news: NonNullable<World['arrived']>; onRead?: () => void }) {
  const { i18n: { t, day, money } } = useUi();
  // Aberta só no Início: nas outras telas ocupava o celular inteiro antes do que a pessoa foi ver.
  const path = usePath(), front = path === href.home() || path === href.club(clubId);
  // O que é do vestiário fica no fim do "Dia a dia": o endereço diz à tela para rolar até lá.
  const to = (x: Item) => (x.match || x.kind === 'result' ? href.match(x.match?.id ?? '') : href.club(clubId, SECTION[x.kind]) + (ROOM[x.kind] ?? ''));
  // Proposta e contraproposta vencem sozinhas: o prazo vai na própria linha, no alto da tela.
  const talks = useQuery('getTransfers', { params: { clubId }, query: { state: 'open', limit: '100' } }, WORLD_REFRESH).data?.negotiations;
  const due = (x: Item) => x.kind === 'loan' ? x.expiresOn : (x.kind === 'offer' || x.kind === 'counter') && talks?.filter((n) => n.player.id === x.player?.id).map((n) => n.expiresOn).sort()[0];
  const say = (x: Item) => x.match ? <><strong>{t(`worlds.arrived.${x.match.outcome}`)}</strong> {x.match.home} {x.match.homeScore} × {x.match.awayScore} {x.match.away} <small>{x.match.competition ?? t('worlds.arrived.friendly')}</small></>
    : x.kind === 'sold' ? t('worlds.arrived.sold', { player: x.player?.name ?? '', value: money(x.feeCents ?? '0') })
    : x.kind !== 'result' && t(`worlds.arrived.${x.kind}`, { player: x.player?.name ?? '' });
  const waiting = news.items.filter((x) => WAITING.has(x.kind)), happened = news.items.filter((x) => !WAITING.has(x.kind));
  const row = (x: Item, i: number) => <li key={i} data-out={x.out || undefined}><Link to={to(x)}>{say(x)}{due(x) && <small>{t('worlds.arrived.due', { day: day(due(x) as string) })}</small>}{x.out && <small>{x.back ? t('injury.expected', { from: day(x.back.from), to: day(x.back.to) }) : t('worlds.arrived.stillOut')}</small>}</Link><span className="hint">{day(x.day)}</span></li>;
  // Lesões viram uma linha só, com quem ainda está fora primeiro.
  const hurt = happened.filter((x) => x.kind === 'injury').sort((a, b) => Number(b.out) - Number(a.out)), grouped = hurt.length > 1;
  const { won, drew, lost } = news.record, games = won + drew + lost;
  const count = (k: 'games' | 'wins' | 'draws' | 'losses', n: number) => t(n === 1 ? `worlds.arrived.${k}.one` : `worlds.arrived.${k}.other`, { n });
  return (
    <details className="arrived" open={!!onRead || (front && news.items.length <= 6)}>
      <summary>{t(news.items.length === 1 ? 'worlds.arrivedOne' : 'worlds.arrived', { day: day(news.since), n: news.items.length })}</summary>
      {/* Quem ficou fora lê o que passou, nesta ordem, e o que espera resposta no fim. Num avanço que parou, o que espera vem primeiro. */}
      {(news.away ? ['happened', 'waiting'] as const : ['waiting', 'happened'] as const).map((group) => {
        const items = group === 'waiting' ? waiting : happened, away = group === 'happened' ? news.away : null;
        if (!items.length && !(away && (away.position || away.cash || away.returned.length))) return null;
        const tally = group === 'happened' && games > 1 && <p className="record">{count('games', games)}: {[won > 0 && count('wins', won), drew > 0 && count('draws', drew), lost > 0 && count('losses', lost)].filter(Boolean).join(', ')}</p>;
        const injured = grouped && <details className="hurt"><summary>{t('worlds.arrived.injuries', { n: hurt.length, out: hurt.filter((x) => x.out).length })}</summary><ul>{hurt.map(row)}</ul></details>;
        const rest = items.filter((x) => x.kind !== 'result' && x.kind !== 'injury');
        return <div key={group}>
          {/* Quem não sumiu só pediu para avançar: não "estava fora". */}
          <h3>{t(group === 'happened' && !news.away ? 'worlds.arrived.meanwhile' : `worlds.arrived.${group}`)}</h3>
          {tally}
          {group === 'waiting' ? <ul>{items.map(row)}</ul> : <>
            {items.some((x) => x.kind === 'result') ? <ul>{items.filter((x) => x.kind === 'result').map(row)}</ul> : away && <p className="hint">{t('worlds.arrived.noGames')}</p>}
            {away?.position && <p>{away.position.before === null || away.position.before === away.position.now
              ? t(away.position.before === null ? 'worlds.arrived.position' : 'worlds.arrived.positionSame', { now: away.position.now, competition: away.position.competition })
              : t('worlds.arrived.positionMoved', { before: away.position.before, now: away.position.now, competition: away.position.competition })}</p>}
            {injured || <ul>{items.filter((x) => x.kind === 'injury').map(row)}</ul>}
            {!!away?.returned.length && <p>{t('worlds.arrived.returned', { names: away.returned.map((x) => x.name).join(', ') })}</p>}
            {away?.cash && <p>{t(away.cash.netCents.startsWith('-') ? 'worlds.arrived.cashDown' : 'worlds.arrived.cashUp', { value: money(away.cash.netCents.replace('-', '')) })}{away.cash.top && ` ${t('worlds.arrived.cashTop', { what: t(`worlds.arrived.out.${away.cash.top.account}`), value: money(away.cash.top.cents) })}`}{away.cash.inTop && ` ${t('worlds.arrived.cashInTop', { what: t(`worlds.arrived.in.${away.cash.inTop.account}`), value: money(away.cash.inTop.cents) })}`}</p>}
            <ul>{rest.map(row)}</ul>
          </>}
        </div>;
      })}
      {onRead && <Button onClick={onRead}>{t('worlds.arrivedRead')}</Button>}
    </details>
  );
}

/** Quem saiu do mundo: senão o nome só some da lista, e quem herda o posto de anfitrião não fica sabendo. */
export function Departures({ w }: { w: World }) {
  const { i18n: { t } } = useUi();
  return <>{w.departures.map((d, i) => <p key={i} className="world-say" role="status">
    {t(d.removed ? 'worlds.wasRemoved' : 'worlds.hasLeft', { name: d.name })}{d.youHost ? ` ${t('worlds.youHost')}` : d.newHost && ` ${t('worlds.newHost', { name: d.newHost })}`}
  </p>)}</>;
}

const NARROW = '(max-width: 640px)';
/** Tela de celular: nas abas do clube, o que é do mundo e da partida cabe em uma linha. */
export const useNarrow = (): boolean => useSyncExternalStore((changed) => {
  const m = matchMedia(NARROW);
  m.addEventListener('change', changed);
  return () => m.removeEventListener('change', changed);
}, () => matchMedia(NARROW).matches);

/** O tempo limite do dia, em horas quando dá número redondo. */
export const waitLabel = (t: ReturnType<typeof useUi>['i18n']['t'], m: number): string => (m === 60 ? t('worlds.waitHour') : m % 60 ? t('worlds.waitMins', { n: m }) : t('worlds.waitHours', { n: m / 60 }));

/** O meu jogo assim que acaba: placar, quem marcou e o caminho para a súmula. */
function DayScore({ mine }: { mine: NonNullable<NonNullable<World['closing']>['mine']> }) {
  const { i18n: { t } } = useUi();
  const match = useQuery('getMatch', { params: { matchId: mine.id } }).data;
  const scorers = (side: 'home' | 'away') => match ? scorersOf(match.events, side, match.halfSeconds).flatMap((r) => {
    const name = r.type === 'goal' && r.player !== null ? match[r.from].lineup.find((p) => p.rosterIndex === r.player)?.name : undefined;
    return name ? [`${shirtName(name, 18)}${r.at.length > 1 ? ` (${r.at.length})` : ''}${r.own ? ` (${t('match.own')})` : ''}`] : [];
  }) : [];
  return (
    <Link className="day-score" data-is={mine.outcome} to={href.match(mine.id)}>
      <span><strong>{t(`worlds.arrived.${mine.outcome}`)}</strong>{mine.competition && <small>{mine.competition}</small>}</span>
      <b>{mine.home} {mine.homeScore} × {mine.awayScore} {mine.away}</b>
      {(['home', 'away'] as const).map((side) => { const names = scorers(side); return names.length > 0 && <small key={side} className="day-scorers">{mine[side]}: {names.join(', ')}</small>; })}
      <span className="day-more">{t('worlds.daySummary')}</span>
    </Link>
  );
}

/** Num mundo que anda à mão, o que a pessoa pode fazer agora: jogar, ir até o próximo jogo, esperar os outros ou parar. */
export function WorldControls({ w, reload, compact = false }: { w: World; reload: () => Promise<void>; compact?: boolean }) {
  const { i18n } = useUi();
  const { t } = i18n;
  const { busy, error, run } = useAction();
  const shown = useShownName();
  const [skipping, setSkipping] = useState(false);
  // Aberta pelo toque na linha; ao trocar de aba, volta a ser uma linha.
  const path = usePath(), [openAt, setOpenAt] = useState<string | null>(null), short = compact && openAt !== path;
  const me = w.members.find((m) => m.you)!, owners = w.members.filter((m) => m.club?.owner);
  type To = 'day' | 'match' | 'preseason' | null;
  const send = async (call: Call, to: To, live?: boolean) => { await call('putWorldReady', { params: { universeId: w.universeId }, body: { to, ...(live === false && { live }) } }); await reload(); };
  // Proposta à espera de resposta vence sozinha com os dias: antes de avançar, pergunta uma vez por proposta.
  const [asking, setAsking] = useState<{ n: number; day: string; keys: string[]; go: () => void } | null>(null);
  const say = (to: To, live?: boolean) => {
    const watch = () => { if (to === 'day' && live !== false && w.matchToday) watchNext(me.club!.id); };
    const go = () => { watch(); void run((call) => send(call, to, live)); };
    if (to === null || to === 'preseason') return go();
    void run(async (call) => {
      // Sem permissão de ver o mercado não há o que perguntar.
      const open = await call('getTransfers', { params: { clubId: me.club!.id }, query: { state: 'open', limit: '100' } }).then((d) => d.negotiations.filter(mine), () => []);
      const asked = new Set<string>(JSON.parse(localStorage.getItem(`wfe.asked.${w.universeId}`) ?? '[]') as string[]);
      const keys = open.map((n) => `${n.id}:${n.expiresOn}:${n.feeCents}`);
      if (keys.every((k) => asked.has(k))) { watch(); await send(call, to, live); return; }
      setAsking({ n: open.length, day: open.map((n) => n.expiresOn).sort()[0]!, keys, go });
    });
  };
  const late = owners.filter((m) => !m.readyUntil && !m.absent && !m.you).map((m) => shown(m.handle)), early = owners.filter((m) => m.readyUntil && !m.you).map((m) => shown(m.handle));
  const going = w.goingTo !== null, owns = me.club?.owner ?? false, closing = w.closing;
  // Fechando o dia, o servidor recusa o que mudaria o dia: os botões saem, e só "Parar" fica.
  const locked = closing?.locked ?? false, stop = going || me.readyUntil !== null;
  const closingLast = locked && going && w.goingTo! <= addDays(w.currentDay, 1);
  // Meu jogo acabou e o do amigo não: quem se espera vem antes do "avançando".
  const still = w.members.find((m) => !m.you && m.match?.live);
  const waiting = still && (still.match!.minutesLeft === null ? t('worlds.awaiting', { name: shown(still.handle) }) : t('worlds.awaitingFor', { name: shown(still.handle), n: still.match!.minutesLeft }));
  const text = closing && (locked || closing.mine) ? t('worlds.closing', { played: closing.played, total: closing.total })
    : going ? (w.matchToday ? t('worlds.playing') : waiting ?? t('worlds.going', { day: i18n.day(w.goingTo!) }))
    : !owns ? t('worlds.ownersDecide')
    : me.absent ? t('worlds.wentOn')
    : me.readyUntil ? t('worlds.waitingFor', { names: i18n.names(late) })
    : early.length ? t('worlds.waitingYou', { names: i18n.names(early) })
    : w.resumesOn ? t('worlds.seasonOver', { day: i18n.day(w.resumesOn) })
    : w.matchToday ? t('worlds.matchToday') : w.nextMatchOn ? t('worlds.nextMatch', { day: i18n.day(w.nextMatchOn) }) : t('worlds.noMatch');
  // O tempo que resta anda sozinho na tela, sem esperar a próxima releitura do mundo.
  const [, tick] = useState(0);
  useEffect(() => {
    if (!w.movesAt) return;
    const timer = setInterval(() => tick((n) => n + 1), 10_000);
    return () => clearInterval(timer);
  }, [w.movesAt]);
  // A data do mundo é de 2027 e o prazo é no relógio de verdade: dito como quanto falta, um não se confunde com o outro.
  const until = !going && w.movesAt ? t('worlds.movesAt', { when: i18n.left(w.movesAt) }) : null;
  // Entre amigos, quantos já disseram que o dia pode andar; com todos, ele anda na hora.
  const waited = owners.filter((m) => !m.absent);
  const shared = w.mode === 'shared' && waited.length > 1;
  const count = shared ? t('worlds.readyCount', { r: waited.filter((m) => m.readyUntil).length, n: waited.length }) : null;
  // Antes de alguém ficar pronto não há relógio correndo: diz-se de quanto ele é.
  const askers = waited.filter((m) => m.askedWait).map((m) => m.handle);
  const limit = shared && !going && !w.movesAt ? t('worlds.limit', { time: waitLabel(t, w.waitMinutes) })
    : shared && !going && askers.length ? t('worlds.askedWait', { names: askers.join(', ') }) : null;
  const ask = asking && me.club && <Confirm title={t('worlds.openTalks')} action={t('worlds.goAnyway')} busy={busy} error={error} onClose={() => setAsking(null)}
        onConfirm={() => { localStorage.setItem(`wfe.asked.${w.universeId}`, JSON.stringify(asking.keys)); setAsking(null); asking.go(); }}>
        <p>{t(asking.n === 1 ? 'worlds.openTalksOne' : 'worlds.openTalksMany', { n: asking.n, day: i18n.day(asking.day) })}</p>
        <Link to={href.club(me.club.id, 'transfers')}>{t('transfers.see')}</Link>
      </Confirm>;
  const skip = skipping && w.resumesOn && me.club && <BeforeSkip clubId={me.club.id} until={w.resumesOn} onGo={() => say('preseason')} onClose={() => setSkipping(false)} />;
  if (short) {
    const status = going ? t('worlds.short.going') : !owns ? '' : me.absent ? t('worlds.isAway') : me.readyUntil ? t('worlds.short.waiting') : early.length ? t('worlds.short.yourTurn')
      : w.matchToday ? t('worlds.short.matchToday') : w.nextMatchOn ? t('worlds.short.next', { day: i18n.day(w.nextMatchOn) }) : '';
    // O mesmo botão principal da faixa aberta.
    const main = !owns || (going && w.matchToday) ? null
      : me.absent && !going ? <Button busy={busy} onClick={() => say(null)}>{t('worlds.waitForMe')}</Button>
      : going || me.readyUntil ? <Button busy={busy} onClick={() => say(null)}>{t(going ? 'worlds.stop' : 'worlds.notReady')}</Button>
      : w.matchToday ? <Button kind="primary" busy={busy} onClick={() => say('day')}>{t('worlds.play')}</Button>
      : <Button kind="primary" busy={busy} onClick={() => (w.resumesOn ? setSkipping(true) : say('match'))}>{t(w.resumesOn ? 'worlds.toPreseason' : w.nextMatchOn ? 'worlds.short.toMatch' : 'worlds.ahead')}</Button>;
    return (
      <section className={`world-bar compact${going ? ' going' : ''}`} aria-label={t('worlds.bar', { name: w.name })}>
        <button type="button" className="world-line" aria-expanded="false" onClick={() => setOpenAt(path)}><strong>{i18n.day(w.currentDay)}</strong><span>{[count?.replace(/\.$/, ''), status || w.name, !going && w.movesAt && i18n.left(w.movesAt)].filter(Boolean).join(' · ')} ▾</span></button>
        {main}
        {w.trouble && <p className="notice" role="alert">{w.trouble === 'stalled' ? t('worlds.stalled', { what: t(`worlds.part.${w.stalledOn ?? 'other'}`) }) : t('worlds.skipped')}</p>}
        {skip}
        {ask}
        <Failure error={error} />
      </section>
    );
  }
  return (
    <section className={`world-bar${going ? ' going' : ''}`} aria-label={t('worlds.bar', { name: w.name })}>
      <p className="world-now"><WorldKind kind={w.mode === 'solo' ? 'solo' : 'friends'} people={w.members.length} /><Link to={href.worlds()}>{w.name}</Link><strong>{i18n.day(w.currentDay)}</strong></p>
      {closing?.mine && <DayScore mine={closing.mine} />}
      <p className="world-say" role="status">{count && <><strong>{count}</strong> </>}{text}{until && ` ${until}`}{limit && ` ${limit}`}</p>
      {w.trouble && <p className="notice" role="alert">{w.trouble === 'stalled' ? t('worlds.stalled', { what: t(`worlds.part.${w.stalledOn ?? 'other'}`) }) : t('worlds.skipped')}</p>}
      {/* A regra dita antes do apito, onde se escolhe jogar ou não. */}
      {owns && !going && w.matchToday && w.mode === 'shared' && w.dayMinutes === null && <p className="hint">{t('worlds.openInTime')}</p>}
      {w.liveMatchId && <div className="actions"><Link className="btn primary" to={href.match(w.liveMatchId)}>{t('worlds.myMatch')}</Link></div>}
      {owns && !closingLast && (stop || !locked) && <div className="actions">
        {me.absent && !going && !locked && <Button busy={busy} onClick={() => say(null)}>{t('worlds.waitForMe')}</Button>}
        {/* Com a partida do dia em campo, não há o que parar: ela vai até o fim. */}
        {(going && w.matchToday && !closing?.mine) || closingLast ? null : stop ? <Button busy={busy} onClick={() => say(null)}>{t(going ? 'worlds.stop' : 'worlds.notReady')}</Button>
          : locked ? null : w.matchToday ? <><Button kind="primary" busy={busy} onClick={() => say('day')}>{t('worlds.play')}</Button><Button busy={busy} onClick={() => say('day', false)}>{t('worlds.resultOnly')}</Button>{w.nextMatchOn && <Button busy={busy} onClick={() => say('match', false)}>{t('worlds.resultAndOn')}</Button>}</>
          : <><Button kind="primary" busy={busy} onClick={() => (w.resumesOn ? setSkipping(true) : say('match'))}>{t(w.resumesOn ? 'worlds.toPreseason' : w.nextMatchOn ? 'worlds.toMatch' : 'worlds.ahead')}</Button><Button busy={busy} onClick={() => say('day')}>{t('worlds.oneDay')}</Button></>}
      </div>}
      {/* Quem sumiu não pediu o avanço: vê o que perdeu mesmo com o mundo andando. */}
      {ask}
      {skip}
      {compact && <button type="button" className="world-fold" aria-expanded="true" onClick={() => setOpenAt(null)}>{t('worlds.short.fold')} ▴</button>}
      <Departures w={w} />
      {/* Todos ficam sabendo de quem o mundo não espera. */}
      {w.members.some((m) => m.absent && !m.you) && <p className="hint">{t('worlds.awayNow', { names: w.members.filter((m) => m.absent && !m.you).map((m) => shown(m.handle)).join(', ') })}</p>}
      {!going && w.stoppedFor.length > 0 && <p className="hint">{t('worlds.stoppedFor', { names: w.stoppedFor.join(', ') })}</p>}
      {(!going || me.absent || w.arrived?.unread) && !locked && w.arrived && me.club && <Arrived clubId={me.club.id} news={w.arrived} {...(w.arrived.unread && { onRead: () => void run(async (call) => { await call('putWorldSeen', { params: { universeId: w.universeId }, body: { dismiss: true } }); await reload(); }) })} />}
      <Failure error={error} />
    </section>
  );
}
