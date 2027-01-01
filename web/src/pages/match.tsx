import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { Routes } from '../api/v1.gen.ts';
import { ApiError } from '../api/client.ts';
import { Link, useUi } from '../app/context.tsx';
import { useAction, useNow, useQuery } from '../app/data.ts';
import { useShownName } from '../app/nickname.tsx';
import { KEY_EVENTS, SLOTS, TICKS_PER_SECOND, countEvents, instant, parseDetail, redReason, scorersOf, upcoming, varKey, varSide, clockAt, clockText, clocksOf, duration, shootoutOf, type Clock, orderOf, orderText } from '../app/game.ts';
import { WORLD_REFRESH, useMe } from '../app/me.tsx';
import { shirtName } from '../app/identity.ts';
import { href } from '../app/paths.ts';
import { Orders } from './orders.tsx';
import { CoachCall } from './coach.tsx';
import { KICKOFF_STOP, SPENT, callKey, coachCall, legs, scoreOf, type Live } from '../app/broadcast.ts';
import { useLive } from '../app/live.ts';
import { LivePitch, ReplayPitch } from '../match3d/panel.tsx';
import { Jersey } from '../ui/athlete.tsx';
import { Crest, Position, Shirt, duel } from '../ui/club.tsx';
import { BeforeTable, FullTime, TableMove } from './full-time.tsx';
import { LanceMark } from '../ui/lance.tsx';
import { Button, Check, Empty, Failure, Loaded, Notice, PageTitle, Panel, TableWrap } from '../ui/kit.tsx';
import { useWorlds } from '../app/worlds.tsx';

type Match = Routes['getMatch']['response'];
type Event = Omit<Match['events'][number], 'commandSeq'>;

/** O jogo não para no intervalo: o alto do placar diz "Intervalo" só na saída de bola, e depois volta ao minuto. */
const KICK_AGAIN = 30 * TICKS_PER_SECOND;
const other = (s: 'home' | 'away') => (s === 'home' ? 'away' : 'home');
/** Quem participou, em texto. Lance ou detalhe desconhecido fica só com o nome da equipe. */
function useWho(match: Match): (e: Event) => string {
  const { i18n } = useUi();
  const { t } = i18n;
  const name = (side: 'home' | 'away', i: number) => match[side].lineup.find((p) => p.rosterIndex === i)?.name ?? String(i);
  return ({ type, side, detail }) => {
    const board = type === 'stoppage_time' ? parseDetail(detail)('seconds') : null, kicks = type === 'full_time' ? /(?:^| )penalties=(\d+)-(\d+)(?= |$)/.exec(detail) : null;
    if (board !== null) return duration(board, i18n.locale);
    if (kicks) return t('match.shootout', { home: kicks[1]!, away: kicks[2]! });
    if (!side) return '';
    if (type === 'command_rejected') return i18n.code('refused', detail);
    const d = parseDetail(detail), player = d('player'), own = d('own') === 1;
    if (type === 'substitution' && d('out') !== null && d('in') !== null) return t('match.swap', { in: name(side, d('in')!), out: name(side, d('out')!) });
    const ruling = varKey(type, detail);
    if (ruling) { const of = varSide(detail, side); return [t(ruling), ...(player === null || !of ? [] : [name(of, player)])].join(', '); }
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

/** Tick em que o campo alagado para o jogo. O minuto do segundo tempo conta do apito do intervalo, depois dos acréscimos do primeiro. */
function floodTickOf(match: Match, events: readonly Event[]): number {
  const stop = match.venue?.weather.stop;
  if (!stop) return Infinity;
  const after = stop.at * 60 - match.halfSeconds, half = events.find((e) => e.type === 'half_time')?.tick;
  if (after > 0) return half === undefined ? Infinity : half + after * TICKS_PER_SECOND;
  return Math.max(KICKOFF_STOP, stop.at * 60 * TICKS_PER_SECOND);
}

/** Lances e números de uma partida, encerrada ou não. Ao vivo, o mais novo vem primeiro, e a ordem cumprida aparece; depois ela só enche a súmula. */
function Report({ match, events, live = false, reached = Infinity }: { match: Match; events: readonly Event[]; live?: boolean; /** Até onde o jogo já foi: ao vivo, a parada só entra na súmula quando acontece. */ reached?: number }) {
  const { i18n } = useUi();
  const { t } = i18n;
  const who = useWho(match);
  const [all, setAll] = useState(false);
  const clocks = clocksOf(events, match.halfSeconds), at = (c: Clock | null) => (c ? t('match.minute', { n: clockText(c) }) : t('match.kicks'));
  const timed = events.map((e, i) => [e, i] as const), key = timed.filter(([e]) => KEY_EVENTS.has(e.type) && (live || e.type !== 'command_applied')), numbers = countEvents(events);
  if (!events.length) return <Panel title={t('match.events')}><Empty title={t('match.noEvents')}><p>{t(live ? 'live.noEvents' : 'match.noEventsHint')}</p></Empty></Panel>;
  const order = (e: Event) => { const o = orderOf(e); return o && `: ${orderText(o, t)}`; };
  const line = (e: Event) => `${i18n.code('event', e.type)}${e.side ? ` (${match[e.side].name})` : ''}`;
  const shown = [...(all ? timed : key)];
  const last = key.at(-1);
  const stop = match.venue?.weather.stop, stoppedAt = floodTickOf(match, events), rows: ((typeof timed)[number] | 'flood')[] = shown;
  if (stop && stoppedAt <= reached) { const after = rows.findIndex((r) => r !== 'flood' && r[0].tick > stoppedAt); rows.splice(after < 0 ? rows.length : after, 0, 'flood'); }
  if (live) rows.reverse();
  // Partida encerrada: "Fim de jogo" no topo da súmula, antes dos lances.
  const fin = rows.findIndex((r) => r !== 'flood' && r[0].type === 'full_time');
  if (!live && fin > 0) rows.unshift(...rows.splice(fin, 1));
  return (
    <>
      <Panel title={t('match.events')}>
        {key.length < events.length && <Check label={t('match.allEvents', { n: events.length })} checked={all} onChange={setAll} />}
        <ol className="events">{rows.map((row) => (row === 'flood' ? (
          <li key="flood" data-type="flood">
            <span className="num">{stop!.at === 0 ? t('match.flood.before') : t('match.minute', { n: String(stop!.at) })}</span><LanceMark type="flood" />
            <span><strong>{stop!.at === 0 ? t('match.flood.late', { n: stop!.minutes }) : t('match.flood.stopped', { at: stop!.at, n: stop!.minutes })}</strong> {t('match.flood.why')} <Link to={`/club/${match.home.clubId}/stadium`}>{t('match.flood.stadium')}</Link></span>
          </li>
        ) : (
          <li key={row[1]} className={row[0].type === 'goal' ? 'goal' : undefined} data-type={row[0].type} data-side={row[0].side ?? undefined}>
            <span className="num">{at(clocks[row[1]]!)}</span><LanceMark type={row[0].type} />
            <span><strong>{i18n.code('event', row[0].type)}</strong>{row[0].side && <span className="of"> ({match[row[0].side].name})</span>}{who(row[0]) && `: ${who(row[0])}`}{order(row[0])}</span>
          </li>
        )))}</ol>
        {live && <p className="sr" role="status">{last && `${at(clocks[last[1]]!)} ${line(last[0])} ${who(last[0])}`}</p>}
      </Panel>
      {numbers.length > 0 && (
        <Panel title={t('match.numbers')}>
          <TableWrap><table>
            <thead><tr><th scope="col">{t('match.number')}</th><th scope="col" className="num">{match.home.name}</th><th scope="col" className="num">{match.away.name}</th></tr></thead>
            <tbody>{numbers.map((r) => <tr key={r.type}><th scope="row">{t(`match.count.${r.type}`)}{r.home + r.away > 0 && <span className="duel" aria-hidden="true"><i style={{ flexGrow: r.home }} /><i style={{ flexGrow: r.away }} /></span>}</th><td className="num">{r.home}</td><td className="num">{r.away}</td></tr>)}</tbody>
          </table></TableWrap>
        </Panel>
      )}
    </>
  );
}

/** Quem marcou e quem foi expulso, embaixo do nome do time, como no placar da televisão. */
function Scorers({ match, events, side }: { match: Match; events: readonly Event[]; side: 'home' | 'away' }) {
  const { i18n: { t } } = useUi();
  const rows = scorersOf(events, side, match.halfSeconds).filter((r) => r.player !== null);
  if (!rows.length) return null;
  const name = (r: (typeof rows)[number]) => match[r.from].lineup.find((p) => p.rosterIndex === r.player)?.name ?? String(r.player);
  return <ul className="scorers" data-side={side} aria-label={match[side].name}>{rows.map((r) => <li key={`${r.type}${r.from}${r.player}`}><LanceMark type={r.type} /><span>{r.type === 'red_card' && <span className="sr">{t('match.sentOff')} </span>}{shirtName(name(r), 18)}{r.own && ` (${t('match.own')})`} <span className="num">{r.at.map((c) => (c ? t('match.minute', { n: clockText(c) }) : t('match.kicks'))).join(', ')}</span></span></li>)}</ul>;
}

/** Num mundo com amigos, diz quando o outro lado é uma pessoa. */
function Rivals({ match }: { match: Match }) {
  const { i18n: { t } } = useUi();
  const shown = useShownName();
  const members = useWorlds().data?.worlds.flatMap((w) => w.members) ?? [];
  const rivals = [match.home, match.away].flatMap((side) => members.filter((x) => !x.you && x.club?.id === side.clubId).map((x) => ({ name: shown(x.handle), status: x.status, club: side.name })));
  return <>{rivals.map((r) => <p key={r.name} className="rival"><span className={`presence ${r.status}`}><i aria-hidden="true" />{t('match.rival', { name: r.name, club: r.club, status: t(`presence.${r.status}`) })}</span></p>)}</>;
}

function Result({ match: m, score, events = m.events, children }: { match: Match; score: Match['score']; events?: readonly Event[]; children?: ReactNode }) {
  const { i18n: { t } } = useUi();
  const kicks = m.penalties ?? shootoutOf(events);
  return (
    <>
    <div className="result duelling" style={duel(m.home, m.away)}>
      <p><Crest club={m.home} size="xl" /><Link to={href.club(m.home.clubId)}>{m.home.name}</Link></p>
      <div className="middle">
        <p className="big">{score ? <><span className="sr">{t('match.scoreSpoken', { home: score.home, away: score.away })}</span><span aria-hidden="true">{score.home}–{score.away}</span></> : <span className="no-score">{t('match.noScore')}</span>}</p>
        {score && kicks && <p className="kicks">{t('match.shootout', { home: kicks.home, away: kicks.away })}</p>}
        {children}
      </div>
      <p><Crest club={m.away} size="xl" /><Link to={href.club(m.away.clubId)}>{m.away.name}</Link></p>
      <Scorers match={m} events={events} side="home" /><Scorers match={m} events={events} side="away" />
    </div>
    <Rivals match={m} />
    </>
  );
}

/** Enquanto o apito espera o campo carregar: quem joga, com quais onze, e quem já está pronto. */
function KickoffCard({ match, wait }: { match: Match; wait: NonNullable<Live['kickoff']> }) {
  const { i18n: { t } } = useUi();
  const [rest, setRest] = useState(wait.seconds);
  useEffect(() => {
    const until = Date.now() + wait.seconds * 1000, count = () => setRest(Math.max(0, Math.ceil((until - Date.now()) / 1000)));
    count();
    const timer = setInterval(count, 500);
    return () => clearInterval(timer);
  }, [wait]);
  return (
    <section className="kickoff-wait" role="status">
      <p className="soon">{t('live.kickoff.soon', { seconds: rest })}</p>
      {(['home', 'away'] as const).map((s, i) => (
        <div key={s}>
          <p className="club"><Crest club={match[s]} size="m" />{match[s].name}</p>
          <p className={wait.ready[i] ? 'ready' : 'hint'}>{t(wait.ready[i] ? 'live.kickoff.ready' : 'live.kickoff.loading')}</p>
          <ol>{match[s].lineup.filter((p) => p.rosterIndex < 11).map((p) => <li key={p.playerId}>{shirtName(p.name, 11)}</li>)}</ol>
        </div>
      ))}
    </section>
  );
}

/** Antes do apito: horário e escalações já fechadas. Nenhum placar. */
function Scheduled({ match, at, now }: { match: Match; at: string; now: number }) {
  const { i18n } = useUi();
  const { t } = i18n;
  return <><Result match={match} score={null} /><p className="starts">{t('match.starts', { at: i18n.at(at, now), left: i18n.left(at, now) })}</p></>;
}

/** Jogada de uma vez, sem transmissão: relê até sair o resultado. */
function Playing({ match, reload }: { match: Match; reload: () => void }) {
  const { i18n: { t } } = useUi();
  const again = useRef(reload);
  again.current = reload;
  useEffect(() => { const timer = setInterval(() => again.current(), 5000); return () => clearInterval(timer); }, []);
  return <><Result match={match} score={null} /><p className="starts">{t('match.playingHint')}</p></>;
}

/** Tudo aqui vem da transmissão do servidor, a mesma partida que será oficializada. */
function LiveMatch({ match, reload }: { match: Match; reload: () => void }) {
  const { i18n } = useUi();
  const { t } = i18n;
  const { live, resume, beats, feed } = useLive(match.id, reload);
  const { clubs } = useMe();
  const mine = (['home', 'away'] as const).filter((s) => clubs.some((c) => c.id === match[s].clubId && c.permissions.includes('match.command')));
  const started = live.control !== null, clock = clockAt(live.tick, live.events, match.halfSeconds);
  const pilots = started ? (['home', 'away'] as const).filter((s) => live.control![s] === 'autopilot') : [];
  // No celular, as ordens ficam guardadas e sobem numa gaveta, com o campo ainda à vista.
  const [sheet, open] = useState<'swap' | 'tactics' | null>(null);
  const ordering = started && live.phase !== 'ended' && live.phase !== 'replaced' && mine.length > 0;
  // O cartão do treinador vale até a pessoa seguir; no intervalo, o alto do placar diz o mesmo que ele.
  const [done, setDone] = useState<ReadonlySet<string>>(new Set());
  const call = ordering && !sheet ? coachCall(live.events, live.tick, mine, done) : null;
  // Sem lance que peça atenção, o fôlego avisa: uma vez por partida, para não insistir a cada um que cansa.
  const spent = ordering && !sheet && !call && !done.has('tired') && (legs(live.stats, live.events, mine, (s) => match[s].lineup.map((p) => p.rosterIndex))[0]?.energy ?? 100) < SPENT;
  const who = useWho(match);
  const lance = live.events.findLast((e) => KEY_EVENTS.has(e.type) && e.type !== 'command_applied');
  // Acelerar e terminar agora: só o dono, num mundo que anda à mão, sem outra pessoa no comando do outro lado. O servidor confere a mesma coisa.
  const worlds = useWorlds().data?.worlds ?? [];
  const finishable = started && live.phase !== 'ended' && live.phase !== 'replaced' && clubs.some((c) => (c.id === match.home.clubId || c.id === match.away.clubId) && c.roles.includes('owner')
    && worlds.some((w) => w.universeId === c.universeId && w.dayMinutes === null && !w.members.some((m) => !m.you && m.club?.owner && (m.club.id === match.home.clubId || m.club.id === match.away.clubId))));
  const solo = worlds.some((w) => w.mode === 'solo' && clubs.some((c) => c.universeId === w.universeId && (c.id === match.home.clubId || c.id === match.away.clubId)));
  const stop = match.venue?.weather.stop, floodTick = floodTickOf(match, live.events);
  // Não dá para desfazer: o primeiro toque só pergunta.
  const [sure, setSure] = useState(false);
  const finish = useAction();
  // No mundo solo o intervalo para o relógio até a pessoa seguir; o servidor o solta sozinho em dois minutos.
  const halt = finishable && solo && call?.side === null ? callKey(call) : null, halted = useRef<string | null>(null), clockwork = useAction();
  const pace = (times: number) => void clockwork.run((send) => send('setMatchSpeed', { params: { matchId: match.id }, body: { times: times as 0 | 1 | 2 | 4 } }));
  useEffect(() => {
    if (!halt || halted.current === halt) return;
    halted.current = halt;
    pace(0);
  }, [halt]);
  // Entre duas pessoas o servidor segura o intervalo; a contagem anda aqui, e quem segue avisa que está pronto.
  const [left, setLeft] = useState(0), [ready, setReady] = useState(false), restart = useAction();
  useEffect(() => {
    const until = Date.now() + (live.hold ?? 0) * 1000, count = () => setLeft(Math.max(0, Math.ceil((until - Date.now()) / 1000)));
    count();
    const timer = setInterval(count, 500);
    return () => clearInterval(timer);
  }, [live.hold]);
  const sayReady = () => {
    if (!left || ready) return;
    setReady(true);
    void restart.run(async (send) => { for (const s of mine) await send('readyMatch', { params: { matchId: match.id }, body: { side: s } }); });
  };
  // Antes do apito o servidor espera quem joga avisar que o estádio está pronto; fora dessa espera o aviso não muda nada.
  const whistle = () => { void restart.run(async (send) => { for (const s of mine) await send('readyMatch', { params: { matchId: match.id }, body: { side: s } }).catch(() => {}); }); };
  // Entre duas pessoas cada uma para o jogo três vezes, por meio minuto; a outra vê quem parou e também mexe no time.
  const outs = ordering ? live.timeOuts : undefined, side = mine[0], paused = outs?.by ?? null;
  const [rest, setRest] = useState(0), asking = useAction();
  useEffect(() => {
    const until = Date.now() + (live.timeOuts?.by ? live.timeOuts.seconds : 0) * 1000, count = () => setRest(Math.max(0, Math.ceil((until - Date.now()) / 1000)));
    count();
    const timer = setInterval(count, 500);
    return () => clearInterval(timer);
  }, [live.timeOuts]);
  const timeOut = (on: boolean) => { if (side) void asking.run((send) => send('setTimeOut', { params: { matchId: match.id }, body: { side, on } })); };
  const remaining = outs && side ? outs.left[side === 'home' ? 0 : 1]! : 0;
  const caller = (place: string) => outs && side && <Button className={place} busy={asking.busy} disabled={!remaining || paused !== null || left > 0} onClick={() => timeOut(true)}>{t('live.bar.timeOut', { n: remaining })}</Button>;
  const go = (key: string) => {
    setDone(new Set([...done, key]));
    if (halted.current !== key) return;
    halted.current = null;
    pace(live.times);
  };
  const end = () => { if (!sure) { setSure(true); return; } void finish.run(async (call) => { await call('finishMatch', { params: { matchId: match.id } }); reload(); window.scrollTo(0, 0); }); };
  const finisher = (place: string, label: 'live.finish' | 'live.bar.finish') => finishable && <><Button className={place} kind={sure ? 'primary' : 'plain'} busy={finish.busy} onClick={end} onBlur={() => setSure(false)}>{t(sure ? 'live.finishSure' : label)}</Button>{sure && <p className={`${place}-hint`} role="note">{t('live.finishHint')}</p>}</>;
  return (
    <div className="live-match">
      <Result match={match} score={started ? scoreOf(live.events) : null} events={live.events}>{started && <p className="clock">{live.kickoff ? t('live.kickoff.clock') : paused ? t('live.timeOut.clock') : left > 0 || (call && call.side === null && live.tick - call.tick < KICK_AGAIN) ? t('coach.clock') : clock ? t('live.minute', { n: clockText(clock) }) : t('live.shootout')}</p>}{started && live.speed > 1 && <p className="hint">{t('live.speed', { n: live.speed })}</p>}</Result>
      <Phase live={live} resume={resume} />
      {live.kickoff && live.phase === 'live' && <KickoffCard match={match} wait={live.kickoff} />}
      {stop && live.phase === 'live' && live.raw === floodTick && <Notice kind="info">{stop.at === 0 ? t('live.flood.late', { n: stop.minutes }) : t('live.flood.stopped', { n: stop.minutes })}</Notice>}
      {paused && (
        <p className="coach-wait time-out" role="status">{mine.includes(paused) ? t('live.timeOut.mine', { seconds: rest }) : t('live.timeOut.theirs', { team: match[paused].name, seconds: rest })}
          {mine.includes(paused) && <Button kind="primary" busy={asking.busy} onClick={() => timeOut(false)}>{t('live.timeOut.end')}</Button>}</p>
      )}
      {asking.error ? <Failure error={asking.error} /> : null}
      {match.editionId && <BeforeTable match={{ ...match, editionId: match.editionId }} />}
      {started && live.phase !== 'replaced' && <LivePitch match={match} live={live} feed={feed} pace={finishable} drawn={whistle} />}
      {caller('finish-wide')}
      {finisher('finish-wide', 'live.finish')}
      {finish.error ? <Failure error={finish.error} /> : null}
      {/* Texto pelo CSS: é só para os olhos; quem ouve a tela já recebe o lance pelos lances, abaixo. */}
      {started && lance && <p className="last-lance" aria-hidden="true" data-type={lance.type}><LanceMark type={lance.type} /><span data-text={`${i18n.code('event', lance.type)}${lance.side ? ` (${match[lance.side].name})` : ''}${who(lance) && `: ${who(lance)}`}`} /></p>}
      {pilots.length > 0 && <p className="hint">{t('live.autopilot', { teams: pilots.map((s) => match[s].name).join(', ') })}</p>}
      {(call || spent) && <CoachCall match={match} events={live.events} stats={live.stats} event={call} mine={mine} hold={call?.type === 'half_time' ? left : 0} go={() => { if (call) { go(callKey(call)); if (call.type === 'half_time') sayReady(); } else setDone(new Set([...done, 'tired'])); }} close={() => (call ? go(callKey(call)) : setDone(new Set([...done, 'tired'])))} stopped={halt !== null && !clockwork.error} open={open} />}
      {ordering && left > 0 && !call && (
        <p className="coach-wait" role="status">{t(ready ? 'coach.waiting' : 'coach.held', { seconds: left })}{!ready && <Button kind="primary" onClick={sayReady}>{t('coach.ready')}</Button>}</p>
      )}
      {ordering && (
        <div className="live-orders" data-open={sheet ?? undefined}>
          <Button kind="quiet" className="close" onClick={() => open(null)}>{t('live.close')}</Button>
          {mine.map((s) => <Orders key={s} match={match} side={s} live={live} beats={beats} />)}
        </div>
      )}
      {started && <Report match={match} events={live.events} live reached={live.tick} />}
      <Lineups match={match} events={live.events} />
      {(ordering || finishable) && (
        <div className="live-bar">
          {ordering && (['swap', 'tactics'] as const).map((k) => <Button key={k} kind={sheet === k ? 'primary' : 'plain'} aria-expanded={sheet === k} onClick={() => open(sheet === k ? null : k)}>{t(`live.bar.${k}`)}</Button>)}
          {caller('finish-bar')}
          {finisher('finish-bar', 'live.bar.finish')}
        </div>
      )}
    </div>
  );
}
function Phase({ live, resume }: { live: Live; resume: () => void }) {
  const { i18n } = useUi();
  const { t } = i18n;
  if (live.phase === 'live') return null;
  const why = live.error && live.error.code !== 'match_server_unavailable' && live.phase !== 'ended' ? ` ${i18n.code('error', live.error.code)}` : '';
  return <Notice kind={live.phase === 'lost' ? 'error' : 'info'}><p>{t(`live.${live.phase}`)}{why}</p>{(live.phase === 'replaced' || (live.phase === 'ended' && live.error)) && <Button onClick={resume}>{t('live.resume')}</Button>}</Notice>;
}

/** Quem está em campo agora: quem entrou fica na vaga de quem saiu, e quem saiu desce para o banco. */
function Lineups({ match, events }: { match: Match; events: readonly Event[] }) {
  const { i18n: { t } } = useUi();
  return (
    <div className="columns">{(['home', 'away'] as const).map((s) => {
      const all = match[s].lineup, field = SLOTS.map((_, i) => i), off = new Set<number>();
      for (const e of events) {
        if (e.type !== 'substitution' || e.side !== s) continue;
        const d = parseDetail(e.detail), out = d('out'), slot = out === null ? -1 : field.indexOf(out), into = d('in');
        if (slot < 0 || into === null) continue;
        field[slot] = into;
        off.add(out!);
      }
      const on = field.flatMap((i, slot) => { const p = all.find((x) => x.rosterIndex === i); return p ? [{ p, slot }] : []; });
      const bench = all.filter((p) => !field.includes(p.rosterIndex));
      return (
        <Panel key={s} title={match[s].name}>
          {all.length ? (
            <>
              <ol className="roster eleven">{on.map(({ p, slot }) => <li key={p.playerId}><Jersey id={p.playerId} name={p.name} club={match[s]} keeper={slot === 0} /><Link to={href.player(p.playerId)} title={p.name}>{shirtName(p.name, 11)}</Link><Position code={SLOTS[slot]!} /></li>)}</ol>
              {bench.length > 0 && <><h3>{t('lineup.bench')}</h3><ul className="subs">{bench.map((p) => <li key={p.playerId} className="with-shirt"><Shirt club={match[s]} /><Link to={href.player(p.playerId)}>{off.has(p.rosterIndex) ? t('match.off', { name: p.name }) : p.name}</Link></li>)}</ul></>}
            </>
          ) : <p className="hint">{t('match.noLineup')}</p>}
        </Panel>
      );
    })}</div>
  );
}

/** O borderô: só chega para quem cuida das finanças ou do estádio do mandante. */
function Gate({ match }: { match: Match }) {
  const { i18n } = useUi(), { t } = i18n, g = match.gate, crowd = match.attendance;
  if (!g || crowd === null) return null;
  const change = BigInt(g.revenueCents) - BigInt(g.usualRevenueCents);
  return (
    <Panel title={t('gate.title')}>
      <p><strong>{t('gate.crowd', { n: i18n.number(crowd), of: i18n.number(g.capacity), share: i18n.percent(crowd / g.capacity) })}</strong></p>
      <p>{t('gate.revenue', { value: i18n.money(g.revenueCents), price: i18n.money(String(crowd ? BigInt(g.revenueCents) / BigInt(crowd) : 0n)) })}</p>
      {g.rentCents !== '0' && <p>{t('gate.rent', { value: i18n.money(g.rentCents) })}</p>}
      {g.pricePercent === 100 ? <p>{t('gate.usualPrice')}</p>
        : <p>{t('gate.price', { percent: i18n.percent(g.pricePercent / 100), n: i18n.number(g.usualSpectators), value: i18n.money(g.usualRevenueCents) })} {t(change < 0n ? 'gate.lost' : 'gate.won', { value: i18n.money(String(change < 0n ? -change : change)) })}</p>}
      {g.sectors ? (
        <table>
          <thead><tr><th scope="col">{t('gate.sector')}</th><th scope="col" className="num">{t('gate.paying')}</th><th scope="col" className="num">{t('gate.seats')}</th><th scope="col" className="num">{t('gate.filled')}</th></tr></thead>
          <tbody>{(['popular', 'standard', 'premium', 'box'] as const).map((k) => { const s = g.sectors![k]; return <tr key={k}><th scope="row">{t(`stadium.sector.${k}`)}</th><td className="num">{i18n.number(s.sold)}</td><td className="num">{i18n.number(s.seats)}</td><td className="num">{s.seats ? i18n.percent(s.sold / s.seats) : '-'}</td></tr>; })}</tbody>
        </table>
      ) : <p className="hint">{t('gate.moved')}</p>}
      <p><strong>{t('gate.net', { value: i18n.money(String(BigInt(g.revenueCents) - BigInt(g.rentCents))) })}</strong></p>
      <p><Link to={`/club/${match.home.clubId}/stadium`}>{t('gate.change')}</Link></p>
    </Panel>
  );
}

export function MatchPage({ matchId }: { matchId: string }) {
  const { i18n } = useUi();
  const { t } = i18n;
  const query = useQuery('getMatch', { params: { matchId } }, WORLD_REFRESH), now = useNow(1000);
  // O servidor só entrega a súmula a quem trabalha em um dos dois clubes.
  if (!query.data && query.error instanceof ApiError && query.error.code === 'forbidden') return <><PageTitle>{t('match.title')}</PageTitle><Empty title={t('match.notYours')}><p>{t('match.notYoursHint')}</p></Empty></>;
  return (
    <Loaded query={query}>{(m) => (
      <>
        <PageTitle sub={<p className="lede">{i18n.day(m.day)}, {i18n.code('category', m.home.category)}, {upcoming(m, now) ? t('match.scheduled') : instant(m) ? t('match.playing') : t(`match.status.${m.status}`)}</p>}>{`${m.home.name} ${t('match.versus')} ${m.away.name}`}</PageTitle>
        {m.venue && <p className="venue">{m.venue.name}{m.venue.city && `, ${m.venue.city}`}. {m.attendance !== null && t('match.attendance', { n: i18n.number(m.attendance) })} {m.venue.reason !== 'home' && t(`match.venue.${m.venue.reason}`)} {m.venue.weather.rain !== 'none' && t(`match.rain.${m.venue.weather.rain}`)}</p>}
        {upcoming(m, now) ? <Scheduled match={m} at={m.kickoffAt!} now={now} /> : instant(m) ? <Playing match={m} reload={() => void query.reload()} /> : m.status === 'live' ? <LiveMatch match={m} reload={() => void query.reload()} /> : (
          <>
            {/* No celular, o placar já diz quem jogou: o título sai da vista e o resultado sobe. */}
            <span className="match-over" hidden />
            <Result match={m} score={m.score} />
            <Gate match={m} />
            {m.status === 'completed' && !m.score && <p className="hint">{t('match.noScoreHint')}</p>}
            {m.status === 'completed' && <TableMove match={m} />}
            {m.status === 'completed' && <FullTime match={m} />}
            {m.status === 'completed' && <ReplayPitch match={m} />}
            <Report match={m} events={m.events} />
          </>
        )}
        {!(m.status === 'live' && !upcoming(m, now) && !instant(m)) && <Lineups match={m} events={m.events} />}
      </>
    )}</Loaded>
  );
}
