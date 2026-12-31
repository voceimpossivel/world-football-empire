import { useEffect, useRef, useState } from 'react';
import type { Call } from '../api/client.ts';
import type { Routes } from '../api/v1.gen.ts';
import { Link, useUi } from '../app/context.tsx';
import { useAction, useQuery } from '../app/data.ts';
import { WORLD_REFRESH } from '../app/me.tsx';
import { href } from '../app/paths.ts';
import { Button, Dialog, Failure, Loaded, Panel, Select } from '../ui/kit.tsx';

type Room = Routes['getDressingRoom']['response'];
type Upset = Room['players'][number];
type Quarrel = Room['quarrels'][number];
type Raise = Room['raises'][number];
type Ask = { title: string; text: string; yes: string; danger?: boolean; send: (call: Call) => Promise<unknown>; done: string | ((room: Room) => string) };
/** Um pedido por atleta, quando a pessoa ainda precisa dizer de quem se trata. */
type Choice = { label: string; of: readonly { id: string; name: string; ask: Ask }[] };

/** Quem reclama, quem quer sair, as brigas e o que dá para fazer. Não ocupa espaço quando o vestiário está em paz: só uma linha. */
export function DressingRoom({ clubId, talk, changed }: { clubId: string; /** Abre a conversa do dia a dia com o atleta. */ talk: (playerId: string) => void; /** A moral do elenco mudou. */ changed: () => Promise<void> }) {
  const { i18n, say } = useUi();
  const { t } = i18n, [open, setOpen] = useState<Ask | Choice | null>(null), [picked, pick] = useState(''), { busy, error, run, clear } = useAsk();
  const query = useQuery('getDressingRoom', { params: { clubId } }, WORLD_REFRESH);
  const ask = open && 'of' in open ? (open.of.find((x) => x.id === picked) ?? open.of[0]!).ask : open;
  const send = async () => {
    if (!ask) return;
    let after: unknown;
    const ok = await run(async (call) => { try { after = await ask.send(call); } finally { await query.reload(); await changed(); } });
    if (ok) { say(typeof ask.done === 'function' ? ask.done(after as Room) : ask.done); setOpen(null); }
  };
  const start = (a: Ask | Choice) => { clear(); pick(''); setOpen(a); };
  // Quem chega por um aviso cai no quadro pedido, depois que ele carrega.
  const here = useRef<HTMLDivElement>(null), loaded = !!query.data;
  useEffect(() => {
    if (!loaded || !here.current || (location.hash !== '#aumentos' && location.hash !== '#vestiario')) return;
    (here.current.querySelector(location.hash) ?? here.current).scrollIntoView();
  }, [loaded]);
  return (
    <div ref={here}><Panel title={t('room.title')}>
      <Loaded query={query}>{(room) => {
        const upset = room.players.filter((p) => p.stage !== 'calm' || p.sidelinedUntil || p.pledge);
        if (!upset.length && !room.quarrels.length && !room.outbursts.length && !room.raises.length && !room.leaders.length) return <p role="status">{t('room.calm')}</p>;
        return (
          <div className="stack">
            {upset.length > 0 && <ul className="room">{upset.map((p) => <Complaint key={p.player.id} p={p} room={room} ask={start} talk={talk} />)}</ul>}
            {room.leaders.length > 0 && <section className="stack"><h3>{t('room.leaders')}</h3><ul className="room">{room.leaders.map((x) => <li key={x.id} data-stage="calm"><p>{t('room.leader', { player: x.name })}</p></li>)}</ul></section>}
            {room.raises.some((r) => r.reason === 'loyal') && <section className="stack"><h3>{t('room.stay')}</h3><ul className="room">{room.raises.filter((r) => r.reason === 'loyal').map((r) => <Wage key={r.id} r={r} room={room} ask={start} />)}</ul></section>}
            {room.raises.some((r) => r.reason !== 'loyal') && <section id="aumentos" className="stack"><h3>{t('room.raises')}</h3><ul className="room">{room.raises.filter((r) => r.reason !== 'loyal').map((r) => <Wage key={r.id} r={r} room={room} ask={start} />)}</ul></section>}
            {room.outbursts.length > 0 && <section className="stack"><h3>{t('room.outbursts')}</h3><ul className="room">{room.outbursts.map((o) => <Burst key={`${o.player.id}/${o.on}`} o={o} room={room} ask={start} />)}</ul><p className="hint">{t('room.outburstHint')}</p></section>}
            {room.quarrels.length > 0 && <section className="stack"><h3>{t('room.quarrels')}</h3><ul className="room">{room.quarrels.map((q) => <Row key={q.id} q={q} room={room} ask={start} />)}</ul></section>}
          </div>
        );
      }}</Loaded>
      {ask && (
        <Dialog title={ask.title} onClose={() => setOpen(null)}>
          <Failure error={error} />
          {open && 'of' in open && open.of.length > 1 && <Select label={open.label} value={picked || open.of[0]!.id} options={open.of.map((x) => [x.id, x.name] as const)} onChange={(id) => { clear(); pick(id); }} />}
          <p>{ask.text}</p>
          <div className="actions"><Button kind={ask.danger ? 'danger' : 'primary'} busy={busy} onClick={() => void send()}>{ask.yes}</Button><Button onClick={() => setOpen(null)}>{t('room.cancel')}</Button></div>
        </Dialog>
      )}
    </Panel></div>
  );
}
function useAsk() {
  const [from, setFrom] = useState(0), { busy, error, run } = useAction(), [at, setAt] = useState(-1);
  return { busy, error: at === from ? error : null, clear: () => setFrom((n) => n + 1), run: (fn: (call: Call) => Promise<unknown>) => { setAt(from); return run(fn); } };
}

/** Cumprida, ainda dá ou já não dá. */
export const pledgeSays = (x: { played: number; need: number; left: number }) => x.played >= x.need ? 'room.pledgeMet' as const : x.need - x.played > x.left ? 'room.pledgeLost' as const : 'room.pledgeGames' as const;

function Complaint({ p, room, ask, talk }: { p: Upset; room: Room; ask: (a: Ask) => void; talk: (playerId: string) => void }) {
  const { i18n } = useUi();
  const { t } = i18n, player = p.player.name, params = { clubId: room.clubId, playerId: p.player.id };
  const why = i18n.names(p.causes.map((c) => t(`room.cause.${c}`)));
  return (
    <li data-stage={p.stage}>
      <p><strong><Link to={href.player(p.player.id)}>{player}</Link></strong> <span className="hint">{i18n.code('position.short', p.player.position)}</span></p>
      {p.stage !== 'calm' && <p>{t(`room.stage.${p.stage}`)}{why && ` ${t('room.why', { why })}`}</p>}
      {p.stage === 'calm' && p.pledge && <p>{pledgeSays(p.pledge) === 'room.pledgeLost' ? t('room.pledgeCalmLost', { day: i18n.day(p.pledge.until) }) : t(pledgeSays(p.pledge) === 'room.pledgeMet' ? 'room.pledgeCalmMet' : 'room.pledgeCalm')}</p>}
      {p.exitPromisedUntil && <p className="hint">{t('room.exitUntil', { day: i18n.day(p.exitPromisedUntil) })}</p>}
      {p.sidelinedUntil && <p className="hint">{t('room.asideUntil', { day: i18n.day(p.sidelinedUntil) })}</p>}
      {p.promisedUntil && <p className="hint">{t('room.promisedUntil', { day: i18n.day(p.promisedUntil) })}</p>}
      {p.pledge && <p className="hint">{t(pledgeSays(p.pledge), { ...p.pledge, miss: p.pledge.need - p.pledge.played })}</p>}
      {p.brokeTrust && <p className="hint">{t('room.brokeTrust')}</p>}
      <div className="actions">
        {p.canPromise && <Button aria-label={t('room.promiseOne', { player })} onClick={() => ask({ title: t('room.promiseOne', { player }), text: t('room.promiseText', { n: room.promiseDays, ...p.promiseGoal! }), yes: t('room.promise'), done: t('room.promiseDone', { player }), send: (call) => call('promiseGames', { params }) })}>{t('room.promise')}</Button>}
        {room.canManage && p.causes.includes('wage') && <Link className="btn" to={href.club(room.clubId, 'contracts')}>{t('room.raiseNow')}</Link>}
        {room.canLead && p.stage !== 'calm' && <Button aria-label={`${t('room.mediate')}: ${player}`} onClick={() => talk(p.player.id)}>{t('room.mediate')}</Button>}
        {room.canManage && p.stage === 'wants_out' && !p.exitPromisedUntil && !p.causes.includes('exit') && <Button aria-label={t('room.letGoOne', { player })} onClick={() => ask({ title: t('room.letGoOne', { player }), text: t('room.letGoText', { n: room.exitDays }), yes: t('room.letGo'), done: t('room.letGoDone', { player }), send: (call) => call('promiseExit', { params }) })}>{t('room.letGo')}</Button>}
        {p.canSideline && <Aside player={p.player} room={room} ask={ask} />}
        {room.canLead && p.sidelinedUntil && <Button aria-label={t('room.backOne', { player })} onClick={() => ask({ title: t('room.backOne', { player }), text: t('room.backText'), yes: t('room.back'), done: t('room.backDone', { player }), send: (call) => call('setSidelined', { params, body: { sidelined: false } }) })}>{t('room.back')}</Button>}
      </div>
    </li>
  );
}
function Aside({ player: p, room, ask }: { player: Upset['player']; room: Room; ask: (a: Ask) => void }) {
  const { i18n: { t } } = useUi(), player = p.name;
  return <Button aria-label={t('room.asideOne', { player })} onClick={() => ask({ title: t('room.asideOne', { player }), text: t('room.asideText', { n: room.sidelineDays }), yes: t('room.aside'), danger: true, done: t('room.asideDone', { player }), send: (call) => call('setSidelined', { params: { clubId: room.clubId, playerId: p.id }, body: { sidelined: true } }) })}>{t('room.aside')}</Button>;
}

function Burst({ o, room, ask }: { o: Room['outbursts'][number]; room: Room; ask: (a: Ask) => void }) {
  const { i18n } = useUi();
  const { t } = i18n, player = o.player.name;
  return (
    <li data-stage="complains">
      <p>{t(`room.outburst.${o.kind}`, { player, day: i18n.day(o.on) })}</p>
      {o.fined && <p className="hint">{t(o.fined.worked ? 'room.outburstWorked' : 'room.outburstBackfired', { value: i18n.money(o.fined.cents) })}</p>}
      {o.fineCents && <div className="actions"><Button aria-label={`${t('room.fine')}: ${player}`} onClick={() => ask({ title: t('room.fineOne', { player }), text: t('room.outburstFineText', { value: i18n.money(o.fineCents!) }), yes: t('room.fine'), danger: true, done: t('room.fineDone', { player }), send: (call) => call('fineOutburst', { params: { clubId: room.clubId, playerId: o.player.id }, body: { happenedOn: o.on, fineCents: o.fineCents! } }) })}>{t('room.fine')}</Button></div>}
    </li>
  );
}

function Wage({ r, room, ask }: { r: Raise; room: Room; ask: (a: Ask | Choice) => void }) {
  const { i18n } = useUi();
  const { t } = i18n, player = r.player.name, params = { clubId: room.clubId, raiseId: r.id }, wage = i18n.money(r.wageCentsMonth), now = i18n.money(r.currentCentsMonth);
  const stays = r.reason === 'loyal', answer = (accept: boolean) => ask({
    title: t(stays ? (accept ? 'room.stayAcceptOne' : 'room.stayRefuseOne') : accept ? 'room.raiseAcceptOne' : 'room.raiseRefuseOne', { player }), text: !accept ? t(stays ? 'room.stayRefuseText' : 'room.raiseRefuseText') : stays ? t('room.loyalAcceptText', { value: wage, n: r.seasons }) : t('room.raiseAcceptText', { value: wage }), yes: t(accept ? (stays ? 'room.stayAccept' : 'room.raiseAccept') : 'room.raiseRefuse'), danger: !accept && !stays,
    done: t(stays ? (accept ? 'room.stayAccepted' : 'room.stayRefused') : accept ? 'room.raiseAccepted' : 'room.raiseRefused', { player }), send: (call) => call('answerRaise', { params, body: { accept, wageCentsMonth: r.wageCentsMonth } }),
  });
  const counter = () => ask({ label: t('room.counterWhat'), of: r.counters.map((c) => ({ id: c.kind, name: t(`room.counter.${c.kind}`), ask: {
    title: t('room.counterOne', { player }), text: `${t('room.counterNow', { now, value: wage })} ${t(`room.counterText.${c.kind}`, { value: i18n.money(c.wageCentsMonth), bonus: i18n.money(c.bonusCents ?? '0') })}`, yes: t('room.counterSend'),
    done: (after: Room) => t(after.raises.find((x) => x.id === r.id)?.accepted ? 'room.counterAccepted' : 'room.counterRefused', { player }),
    send: (call: Call) => call('answerRaise', { params, body: { accept: true, wageCentsMonth: r.wageCentsMonth, counter: c.kind } }) } })) });
  const closed = r.offer && r.offer !== 'full' ? (r.accepted ? 'room.counterAccepted' : 'room.counterRefused') : stays ? (r.accepted ? 'room.stayAccepted' : 'room.stayRefused') : r.accepted ? 'room.raiseAccepted' : 'room.raiseRefused';
  return (
    <li data-stage={r.answerUntil && r.reason !== 'loyal' ? 'wants_out' : 'calm'}>
      {/* Respondido, o pedido já não vale: "hoje são" mostraria o salário novo como se fosse o antigo. */}
      {r.accepted === null && <p>{t(`room.raise.${r.reason}`, { player, value: wage, now, n: r.seasons })}</p>}
      <p className="hint">{r.accepted === null ? (r.answerUntil ? t(stays ? 'room.stayUntil' : 'room.answerBy', { day: i18n.day(r.answerUntil) }) : t(stays ? 'room.stayExpired' : 'room.ignored')) : t(closed, { player })}</p>
      {r.answerUntil && <p className="hint">{stays ? t('room.loyalIf', { value: wage, n: r.seasons }) : t('room.raiseIf', { value: wage })}</p>}
      {r.answerUntil && room.canManage && (
        <div className="actions">
          <Button kind="primary" aria-label={t(stays ? 'room.stayAcceptOne' : 'room.raiseAcceptOne', { player })} onClick={() => answer(true)}>{t(stays ? 'room.stayAccept' : 'room.raiseAccept')}</Button>
          {r.counters.length > 0 && <Button aria-label={t('room.counterOne', { player })} onClick={counter}>{t('room.counter')}</Button>}
          <Button aria-label={t(stays ? 'room.stayRefuseOne' : 'room.raiseRefuseOne', { player })} onClick={() => answer(false)}>{t('room.raiseRefuse')}</Button>
        </div>
      )}
    </li>
  );
}

function Row({ q, room, ask }: { q: Quarrel; room: Room; ask: (a: Ask | Choice) => void }) {
  const { i18n } = useUi();
  const { t } = i18n, [a, b] = q.players, params = { clubId: room.clubId, quarrelId: q.id }, r = q.ruling;
  const names = q.players.map((p) => p.name), fined = q.players.filter((p) => p.fineCents), blamed = q.players.find((p) => p.id === r?.blamedId)?.name;
  return (
    <li data-stage={r ? 'calm' : 'wants_out'}>
      <p>{b ? t('room.between', { one: a!.name, two: b.name, day: i18n.day(q.on) }) : t('room.withCoach', { player: a!.name, day: i18n.day(q.on) })}</p>
      <p className="hint">{r ? (r.kind === 'fine' ? t('room.fined', { player: blamed ?? '–', value: i18n.money(r.fineCents!) }) : t(r.worked ? 'room.worked' : 'room.failed')) : q.answerUntil ? t('room.answerBy', { day: i18n.day(q.answerUntil) }) : t('room.ignored')}</p>
      {q.answerUntil && (
        <details className="more">
          <summary>{t('room.outcomes')}</summary>
          <ul className="hint">
            {room.canLead && <li>{t(b ? 'room.mediateText' : 'room.mediateCoach')}</li>}
            {room.canManage && fined.length > 0 && <li>{t('room.fineAbout')}</li>}
            <li>{t('room.ignoreAbout')}</li>
          </ul>
        </details>
      )}
      {q.answerUntil && (
        <div className="actions">
          {room.canLead && <Button kind="primary" aria-label={`${t('room.mediate')}: ${i18n.names(names)}`} onClick={() => ask({ title: t('room.mediate'), text: t(b ? 'room.mediateText' : 'room.mediateCoach'), yes: t('room.mediate'), done: t('room.mediated'), send: (call) => call('answerQuarrel', { params, body: { kind: 'mediate' } }) })}>{t('room.mediate')}</Button>}
          {room.canManage && fined.length > 0 && <Button aria-label={`${t('room.fine')}: ${i18n.names(fined.map((p) => p.name))}`} onClick={() => ask({ label: t('room.fineWho'), of: fined.map((p) => ({ id: p.id, name: p.name, ask: {
            title: t('room.fineOne', { player: p.name }), text: t(b ? 'room.fineText' : 'room.fineCoach', { value: i18n.money(p.fineCents!), player: p.name }), yes: t('room.fine'), danger: true, done: t('room.fineDone', { player: p.name }),
            send: (call) => call('answerQuarrel', { params, body: { kind: 'fine', blamedId: p.id, fineCents: p.fineCents! } }) } })) })}>{t('room.fine')}</Button>}
        </div>
      )}
    </li>
  );
}
