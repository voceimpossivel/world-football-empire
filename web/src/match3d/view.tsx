/** Tela da partida em 3D: o campo, o placar por cima dele e os controles. */
import { useCallback, useEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { YOUTH } from '../app/academy.ts';
import type { Routes } from '../api/v1.gen.ts';
import type { Live } from '../app/broadcast.ts';
import { useSession, useUi } from '../app/context.tsx';
import { useAction, type Query } from '../app/data.ts';
import { clockAt, clocksOf, clockText, orderOf, orderText, parseDetail, type Clock, varKey, varSide } from '../app/game.ts';
import { Crest } from '../ui/club.tsx';
import { Button, Failure, Loaded, Notice, Select } from '../ui/kit.tsx';
import type { PlayEvent } from './actions.ts';
import { callAt, clipAt, highlights, kicksAt, Reel, type LiveFeed, type PitchSize } from './feed.ts';
import { darkAt } from './daylight.ts';
import { TICKS, type Track } from './frames.ts';
import { CAMERAS, Viewer, type CameraMode, type Status } from './viewer.ts';

type Match = Routes['getMatch']['response'];
type Replay = Routes['getReplay']['response'];
const START: Status = { tick: 0, score: null, waiting: true, still: false, again: false };

const LIGHTS = ['auto', 'day', 'night'] as const;

/** Cria a cena uma vez, com o canvas que está na tela, e a desfaz ao sair. */
function useViewer(o: { match: Match; pitch: PitchSize; track: Track; ready: (v: Viewer) => void }): { canvas: RefObject<HTMLCanvasElement | null>; label: RefObject<HTMLSpanElement | null>; viewer: Viewer | null; failed: boolean; status: Status } {
  const canvas = useRef<HTMLCanvasElement>(null), label = useRef<HTMLSpanElement>(null), first = useRef(o);
  const [viewer, set] = useState<Viewer | null>(null), [failed, fail] = useState(false), [status, tell] = useState(START);
  useEffect(() => {
    const { match, pitch, track, ready } = first.current, el = canvas.current!;
    let gone = false, mine: Viewer | null = null;
    // Placa de vídeo reiniciada ou memória tomada pelo sistema: avisa, em vez de deixar o campo congelado.
    const lost = (e: Event) => { e.preventDefault(); fail(true); };
    el.addEventListener('webglcontextlost', lost);
    // O estádio em que a partida acontece, que nem sempre é o do mandante. Sem público contado ainda, vale o de costume.
    // Jogo da base não tem bilheteria: só parentes e curiosos na arquibancada.
    const at = match.venue, full = at && match.attendance !== null ? match.attendance / Math.max(1, at.capacity) : YOUTH.includes(match.home.category) ? 0.02 : undefined;
    void Viewer.open(el, label.current!, { pitch, home: match.home, away: match.away, track, venue: at, ...(full === undefined ? {} : { full }), wanted: () => !gone }).then((v) => {
      if (!v) return;
      mine = v; v.onStatus = tell; ready(v); set(v);
    }).catch(() => { if (!gone) fail(true); });
    return () => { gone = true; el.removeEventListener('webglcontextlost', lost); mine?.dispose(); };
  }, []);
  return { canvas, label, viewer, failed, status };
}

/** O quadro da imagem com o placar. O que está escrito aqui também está em texto na página, então o leitor de tela ouve só o nome da cena. */
function Stage({ match, view, events, speed, badge, unstarted, corner, controls }: { match: Match; view: ReturnType<typeof useViewer>; events: readonly PlayEvent[]; speed: number; badge?: ReactNode; /** Antes do apito: o relógio do placar fica em zero. */ unstarted?: boolean; corner?: ReactNode; controls: ReactNode }) {
  const { i18n, prefs, setPrefs } = useUi();
  const { t } = i18n;
  const box = useRef<HTMLDivElement>(null);
  const [camera, setCamera] = useState<CameraMode>('tv'), [light, setLight] = useState<(typeof LIGHTS)[number]>('auto'), [full, setFull] = useState(false), [more, setMore] = useState(false);
  const { viewer, status: { tick, score, waiting, still, again } } = view;
  useEffect(() => { if (viewer) { viewer.camera = camera; viewer.cut(); } }, [viewer, camera]);
  useEffect(() => { if (viewer) viewer.night = light === 'auto' ? darkAt(match.kickoffAt) : light === 'night'; }, [viewer, light, match.kickoffAt]);
  useEffect(() => { if (viewer) viewer.sound = prefs.sound; }, [viewer, prefs.sound]);
  useEffect(() => { if (viewer) viewer.events = events; }, [viewer, events]);
  useEffect(() => {
    const on = () => setFull(document.fullscreenElement === box.current);
    document.addEventListener('fullscreenchange', on);
    return () => document.removeEventListener('fullscreenchange', on);
  }, []);
  if (view.failed) return <Notice kind="error"><p>{t('pitch.failed')}</p></Notice>;
  const call = callAt(events, tick, speed), side = call?.side, d = parseDetail(call?.detail ?? '');
  // No gol contra, o autor está do outro lado.
  const team = call && side ? (call.type.startsWith('var_') ? varSide(call.detail, side) : d('own') === 1 ? (side === 'home' ? 'away' : 'home') : side) : null;
  const by = team && match[team].lineup.find((p) => p.rosterIndex === d('player'))?.name;
  const kicks = kicksAt(events, tick), minute = (c: Clock | null) => (c ? t('match.minute', { n: clockText(c) }) : t('match.kicks'));
  // Minutos inteiros, como na placa do quarto árbitro.
  const added = call?.type === 'stoppage_time' ? `+${Math.max(1, Math.round((d('seconds') ?? 0) / 60))}` : null;
  const ruling = call && varKey(call.type, call.detail);
  return (
    <div className="pitch3d" ref={box}>
      <div className="scene">
        <canvas ref={view.canvas} role="img" aria-label={t('pitch.scene', { home: match.home.name, away: match.away.name })} />
        <div className="overlay" aria-hidden="true">
          <span className="who" ref={view.label} hidden />
          {score && <p className="board"><Crest club={match.home} size="s" /><span className="team">{match.home.name}</span><b>{score[0]}–{score[1]}</b><span className="team">{match.away.name}</span><Crest club={match.away} size="s" /><span className="time">{unstarted ? t('match.minute', { n: '0' }) : minute(clockAt(tick, events.filter((e) => e.tick <= tick), match.halfSeconds))}</span></p>}
          {kicks && <p className="kicks">{(['home', 'away'] as const).map((s) => <span key={s}><Crest club={match[s]} size="s" />{Array.from({ length: Math.max(5, kicks.home.length, kicks.away.length) }, (_, i) => <i key={i} data-in={kicks[s][i]} />)}<b>{kicks[s].filter(Boolean).length}</b></span>)}</p>}
          {(badge || again) && <p className="badge">{again ? t('pitch.slow') : badge}</p>}
          {call && !(again && call.type === 'goal') && <p className="call" data-type={call.type} key={`${call.type}${call.tick}`}>{call.type.startsWith('var_') ? <em>{t('var.mark')}</em> : call.type.endsWith('_card') ? <i /> : null}{side && !call.type.startsWith('var_') && !call.type.endsWith('_card') && <Crest club={match[side]} size="m" />}{added && <em>{added}</em>}<span><strong>{ruling ? t(ruling) : i18n.code('event', call.type)}</strong>{by ?? (side && match[side].name)}{d('own') === 1 && ` (${t('match.own')})`}</span></p>}
          {camera === 'tactical' && view.viewer?.orders && <p className="tags">{(['home', 'away'] as const).map((s) => { const o = view.viewer?.orders?.[s]; return o ? <span key={s} data-side={s}>{match[s].name}: {lineWord(o.line)}{o.width !== undefined && ` · ${widthWord(o.width)}`}</span> : null; })}</p>}
          {still && <p className="legend"><span><i data-line="last" />{t('pitch.line.last')}</span><span><i data-line="ahead" />{t('pitch.line.ahead')}</span></p>}
          {viewer && camera === 'air' && match.venue && <p className="place"><b>{match.venue.name}</b>{match.venue.city && <span>{match.venue.city}</span>}<span>{match.attendance !== null ? t('match.attendance', { n: i18n.number(match.attendance) }) : t('pitch.capacity', { n: i18n.number(match.venue.capacity) })}</span></p>}
          {(!viewer || waiting) && <p className="wait">{t('pitch.loading')}</p>}
        </div>
        {corner}
      </div>
      <div className="controls">
        {controls}
        <Button className="more" aria-expanded={more} onClick={() => setMore(!more)}>{t('pitch.more')}</Button>
        <div className="extra" data-open={more}>
        <Select label={t('pitch.camera')} value={camera} options={CAMERAS.map((c) => [c, t(`pitch.camera.${c}`)])} onChange={setCamera} />
        <Select label={t('pitch.light')} value={light} options={LIGHTS.map((c) => [c, t(`pitch.light.${c}`)])} onChange={setLight} />
        <Button onClick={() => setPrefs({ sound: !prefs.sound })}>{t(prefs.sound ? 'pitch.mute' : 'pitch.sound')}</Button>
        {document.fullscreenEnabled && <Button onClick={() => void (full ? document.exitFullscreen() : box.current!.requestFullscreen()).catch(() => {})}>{t(full ? 'pitch.exitFull' : 'pitch.full')}</Button>}
        </div>
      </div>
    </div>
  );
}

const BEFORE = 7 * TICKS, AFTER = 4 * TICKS;
const PACES = [1, 2, 4] as const;
/** 1x, 2x, 4x sobre o campo. O marcado é o que a transmissão diz, em qualquer aparelho. */
function Pace({ matchId, times }: { matchId: string; times: number }) {
  const { i18n: { t } } = useUi();
  const action = useAction();
  const choose = (n: (typeof PACES)[number]) => void action.run((call) => call('setMatchSpeed', { params: { matchId }, body: { times: n } }));
  return (
    <div className="pace">
      {action.error ? <Failure error={action.error} /> : null}
      <div role="group" aria-label={t('pitch.speed')}>{PACES.map((n) => <button key={n} type="button" aria-pressed={times === n} disabled={action.busy} onClick={() => choose(n)}>{t('pitch.times', { n })}</button>)}</div>
    </div>
  );
}
/** Diz sobre o campo que a ordem pegou. Só as que chegam com a tela aberta: as antigas ficam na súmula. */
function OrderNote({ match, events, tick }: { match: Match; events: readonly PlayEvent[]; tick: number }) {
  const { i18n: { t } } = useUi();
  const last = events.findLast((e) => orderOf(e) !== null);
  const [shown, setShown] = useState<PlayEvent | null>(null);
  const seen = useRef(last);
  useEffect(() => {
    if (!last || last === seen.current) return;
    seen.current = last;
    if (last.tick < tick - 30 * TICKS) return;
    setShown(last);
    const id = setTimeout(() => setShown(null), 8000);
    return () => clearTimeout(id);
    // `tick` anda a cada quadro e não pode reiniciar o prazo do aviso.
  }, [last]);
  const order = shown && orderOf(shown), clock = shown && clockAt(shown.tick, events.filter((e) => e.tick <= shown.tick), match.halfSeconds);
  return <p className="order-note" role="status">{order && clock ? t('order.note', { what: orderText(order, t), n: clockText(clock) }) : ''}</p>;
}
/** O replay que abre sozinho depois do gol é mais curto, e espera a comemoração. */
const HIGHLIGHT = new Set(['goal']), AUTO_BEFORE = 4 * TICKS, AUTO_AFTER = TICKS, CHEERED = 4000;
/** Lances que vale a pena rever durante a partida. */
const MOMENTS = new Set(['goal', 'save', 'woodwork', 'yellow_card', 'red_card']);
/** Rótulo da ordem de linha e largura, em palavras de treinador. */
const lineWord = (n: number) => (n <= 1 ? 'linha baixa' : n === 2 ? 'linha média' : 'linha alta');
const widthWord = (n: number) => (n <= 1 ? 'time estreito' : n === 2 ? 'largura média' : 'time aberto');

export function LiveView({ match, live, feed, pace, drawn }: { match: Match; live: Live; feed: LiveFeed; pace: boolean; /** O estádio acabou de ficar pronto na tela. */ drawn?: () => void }) {
  const { i18n } = useUi();
  const { t } = i18n;
  const view = useViewer({ match, pitch: feed.pitch!, track: feed.track, ready: (v) => { v.live = true; v.speed = feed.speed; } });
  const { viewer, status } = view;
  const [until, setUntil] = useState<number | null>(null);
  const told = useRef(drawn);
  told.current = drawn;
  useEffect(() => {
    if (!viewer) return;
    const timer = setInterval(() => { if (viewer.filled) { clearInterval(timer); told.current?.(); } }, 250);
    return () => clearInterval(timer);
  }, [viewer]);
  // No celular a torcida detalhada entra só com o jogo parado: no intervalo ou num tempo pedido.
  const half = live.events.findLast((e) => e.type === 'half_time')?.tick;
  const interval = half !== undefined && live.tick - half < 10 * TICKS;
  const stopped = interval || !!live.hold || !!live.timeOuts?.by;
  useEffect(() => { if (viewer) viewer.holdCrowd(); }, [viewer]);
  useEffect(() => { if (viewer && stopped) viewer.rest(); }, [viewer, stopped]);
  const moment = live.events.findLast((e) => MOMENTS.has(e.type));
  const back = useCallback(() => { if (viewer) { viewer.live = true; viewer.speed = feed.speed; viewer.cut(); } setUntil(null); }, [viewer, feed]);
  useEffect(() => { if (viewer && until === null) viewer.speed = live.speed; }, [viewer, live.speed, until]);
  useEffect(() => { if (viewer) viewer.orders = live.orders; }, [viewer, live.orders]);
  // Visto o gol, volta sozinho para o que está acontecendo. Também se o servidor desfez esse trecho.
  // Logo depois do salto, `status` ainda mostra o tique ao vivo, já passado do fim: só vale depois que a cena chega ao trecho revisto.
  const arrived = useRef(false);
  useEffect(() => {
    if (until === null) return;
    if (status.tick < until) arrived.current = true;
    if (arrived.current && (status.tick >= until || feed.track.reach(status.tick) === null)) back();
  }, [until, status, feed, back]);
  const seen = moment !== undefined && feed.track.first <= moment.tick - BEFORE / 2 && status.tick >= moment.tick;
  const play = useCallback((tick: number, before: number, after: number) => {
    if (!viewer) return;
    arrived.current = false;
    viewer.live = false; viewer.playing = true; viewer.speed = 1; viewer.seek(Math.max(feed.track.first, tick - before));
    setUntil(tick + after);
  }, [viewer, feed]);
  // Gol ao vivo: quando a tela chega nele, a repetição abre sozinha depois da comemoração. Quem entra depois não vê gols velhos.
  const highlight = live.events.findLast((e) => HIGHLIGHT.has(e.type))?.tick;
  const played = useRef<number | null>(null);
  const [due, setDue] = useState<number | null>(null);
  useEffect(() => {
    if (highlight === undefined || played.current === highlight || until !== null || live.phase !== 'live') return;
    if (status.tick < highlight - TICKS || status.tick > highlight + 2 * TICKS || feed.track.first > highlight - AUTO_BEFORE / 2) return;
    played.current = highlight;
    setDue(highlight);
  }, [highlight, status, until, live.phase, feed]);
  useEffect(() => {
    if (due === null) return;
    const id = setTimeout(() => { setDue(null); if (viewer?.live) play(due, AUTO_BEFORE, AUTO_AFTER); }, CHEERED);
    return () => clearTimeout(id);
  }, [due, viewer, play]);
  return <Stage match={match} view={view} events={live.events} speed={until === null ? live.speed : 1} badge={until !== null ? t('pitch.replay') : live.kickoff ? t('live.kickoff.clock') : interval ? t('coach.clock') : live.timeOuts?.by || live.hold ? t('live.stopped') : t('live.mark')} unstarted={until === null && live.kickoff !== undefined} corner={<><OrderNote match={match} events={live.events} tick={status.tick} />{pace && until === null && <Pace matchId={match.id} times={live.times} />}</>} controls={
    until !== null ? <Button kind="primary" onClick={back}>{t('pitch.back')}</Button> : seen && live.phase === 'live' && <Button onClick={() => play(moment.tick, BEFORE, AFTER)}>{t('pitch.again', { lance: i18n.code('event', moment.type) })}</Button>
  } />;
}

export function ReplayView({ match, query }: { match: Match; query: Query<Replay> }) {
  return <Loaded query={query}>{(replay) => <Replayed match={match} replay={replay} />}</Loaded>;
}

const SPEEDS = ['1', '2', '4', '8'] as const;
type Mode = 'best' | 'goals' | 'whole';
function Replayed({ match, replay }: { match: Match; replay: Replay }) {
  const { i18n: { t } } = useUi();
  const { call } = useSession();
  const [error, setError] = useState<unknown>(null);
  const [moments] = useState(() => highlights(replay.events)), [scored] = useState(() => highlights(replay.events.filter((e) => e.type === 'goal'))), [reel] = useState(() => new Reel(replay.totalTicks, (from, to) => call('getReplayFrames', { params: { matchId: replay.matchId, fromTick: String(from), toTick: String(to) } })));
  const [mode, setMode] = useState<Mode>(moments.length ? 'best' : 'whole'), [playing, setPlaying] = useState(true), [speed, setSpeed] = useState<(typeof SPEEDS)[number]>('1');
  const clips = mode === 'goals' ? scored : moments, begin = clips[0]?.fromTick ?? 0;
  // O efeito dos melhores momentos pode rodar depois do toque e antes do desenho novo: ele olha aqui, e não o modo do desenho antigo, para não desfazer o salto.
  const best = useRef(mode !== 'whole'), pick = (m: Mode) => { best.current = m !== 'whole'; setMode(m); };
  const view = useViewer({ match, pitch: replay.pitch, track: reel.track, ready: (v) => v.seek(begin) });
  const { viewer, status } = view, at = viewer ? viewer.clock.tick : begin, over = at >= replay.totalTicks - 2 || (mode !== 'whole' && clipAt(clips, at) === null);
  useEffect(() => { reel.onError = setError; }, [reel]);
  useEffect(() => { if (viewer) viewer.playing = playing && !over; }, [viewer, playing, over]);
  useEffect(() => { if (viewer) viewer.speed = Number(speed); }, [viewer, speed]);
  // A cada aviso da cena: pede o que falta e, nos melhores momentos, pula para o próximo.
  useEffect(() => {
    if (error) return;
    const tick = viewer ? viewer.clock.tick : begin, clip = mode !== 'whole' && best.current ? clipAt(clips, tick) : null;
    if (viewer && clip && tick < clip.fromTick - 1) viewer.seek(clip.fromTick);
    reel.need(clip ? Math.max(tick, clip.fromTick) : tick, clip ? (clipAt(clips, clip.toTick)?.fromTick ?? null) : null);
  }, [viewer, status, mode, clips, reel, begin, error]);
  // A tela lê a hora na cena. Sem redesenhar já, a barra voltaria ao lugar antigo e o navegador avisaria essa volta como outra mudança.
  const [, redraw] = useState(0);
  const jump = (tick: number) => { viewer?.seek(tick); redraw((n) => n + 1); };
  const go = (tick: number) => { jump(tick); setPlaying(true); };
  // No celular os seletores ficam abaixo do campo: escolhido o que ver, o campo volta à vista.
  const choose = (m: Mode) => { view.canvas.current?.scrollIntoView({ block: 'center' }); pick(m); go(m === 'whole' ? 0 : (m === 'goals' ? scored : moments)[0]?.fromTick ?? 0); };
  const seek = (tick: number) => { pick('whole'); jump(tick); };
  const minute = (c: Clock | null) => (c ? t('match.minute', { n: clockText(c) }) : t('match.kicks'));
  const [clocks] = useState(() => clocksOf(replay.events, match.halfSeconds)), goals = replay.events.map((e, i) => ({ ...e, clock: clocks[i]! })).filter((e) => e.type === 'goal' && e.side);
  if (error) return <Failure error={error} />;
  return (
    <>
      <Stage match={match} view={view} events={replay.events} speed={Number(speed)} badge={t('pitch.replay')} controls={
        <>
          <Button kind="primary" onClick={() => (over ? go(mode === 'whole' ? 0 : begin) : setPlaying(!playing))}>{t(over ? 'pitch.restart' : playing ? 'pitch.pause' : 'pitch.play')}</Button>
          <div className="field seek">
            <label htmlFor="pitch-seek">{t('pitch.moment')}</label>
            <input id="pitch-seek" type="range" min={0} max={replay.totalTicks - 1} step={TICKS} value={Math.round(at)} aria-valuetext={minute(clockAt(at, replay.events.filter((e) => e.tick <= at), match.halfSeconds))} onChange={(e) => seek(Number(e.target.value))} />
          </div>
          {moments.length > 0 && <Select label={t('pitch.mode')} value={mode} options={[['best', t('pitch.mode.best')], ...(scored.length ? [['goals', t('pitch.mode.goals')] as const] : []), ['whole', t('pitch.mode.whole')]]} onChange={choose} />}
          <Select label={t('pitch.speed')} value={speed} options={SPEEDS.map((s) => [s, t('pitch.times', { n: Number(s) })])} onChange={setSpeed} />
        </>
      } />
      {goals.length > 0 && <div className="actions">{goals.map((e, i) => <Button key={i} onClick={() => { pick('whole'); go(e.clip.fromTick); }}>{t('pitch.goalAt', { n: e.clock ? clockText(e.clock) : '–', club: match[e.side!].name })}</Button>)}</div>}
    </>
  );
}
