import { useState } from 'react';
import type { Call } from '../api/client.ts';
import type { Routes } from '../api/v1.gen.ts';
import { Link, useUi } from '../app/context.tsx';
import { useAction, useQuery } from '../app/data.ts';
import { WORLD_REFRESH } from '../app/me.tsx';
import { href } from '../app/paths.ts';
import { Button, Dialog, Failure, Loaded, Panel } from '../ui/kit.tsx';

type Room = Routes['getDressingRoom']['response'];
type Upset = Room['players'][number];
type Quarrel = Room['quarrels'][number];
type Ask = { title: string; text: string; yes: string; danger?: boolean; send: (call: Call) => Promise<unknown>; done: string };

/** Quem reclama, quem quer sair, as brigas e o que dá para fazer. Não ocupa espaço quando o vestiário está em paz: só uma linha. */
export function DressingRoom({ clubId, changed }: { clubId: string; /** A moral do elenco mudou. */ changed: () => Promise<void> }) {
  const { i18n, say } = useUi();
  const { t } = i18n, [ask, setAsk] = useState<Ask | null>(null), { busy, error, run, clear } = useAsk();
  const query = useQuery('getDressingRoom', { params: { clubId } }, WORLD_REFRESH);
  const send = async () => {
    if (!ask) return;
    const ok = await run(async (call) => { try { await ask.send(call); } finally { await query.reload(); await changed(); } });
    if (ok) { say(ask.done); setAsk(null); }
  };
  const start = (a: Ask) => { clear(); setAsk(a); };
  return (
    <Panel title={t('room.title')}>
      <Loaded query={query}>{(room) => {
        const upset = room.players.filter((p) => p.stage !== 'calm' || p.sidelinedUntil);
        if (!upset.length && !room.quarrels.length) return <p role="status">{t('room.calm')}</p>;
        return (
          <div className="stack">
            {upset.length > 0 && <ul className="room">{upset.map((p) => <Complaint key={p.player.id} p={p} room={room} ask={start} />)}</ul>}
            {room.quarrels.length > 0 && <section className="stack"><h3>{t('room.quarrels')}</h3><ul className="room">{room.quarrels.map((q) => <Row key={q.id} q={q} room={room} ask={start} />)}</ul></section>}
          </div>
        );
      }}</Loaded>
      {ask && (
        <Dialog title={ask.title} onClose={() => setAsk(null)}>
          <Failure error={error} />
          <p>{ask.text}</p>
          <div className="actions"><Button kind={ask.danger ? 'danger' : 'primary'} busy={busy} onClick={() => void send()}>{ask.yes}</Button><Button onClick={() => setAsk(null)}>{t('room.cancel')}</Button></div>
        </Dialog>
      )}
    </Panel>
  );
}
function useAsk() {
  const [from, setFrom] = useState(0), { busy, error, run } = useAction(), [at, setAt] = useState(-1);
  return { busy, error: at === from ? error : null, clear: () => setFrom((n) => n + 1), run: (fn: (call: Call) => Promise<unknown>) => { setAt(from); return run(fn); } };
}

function Complaint({ p, room, ask }: { p: Upset; room: Room; ask: (a: Ask) => void }) {
  const { i18n } = useUi();
  const { t } = i18n, player = p.player.name, params = { clubId: room.clubId, playerId: p.player.id };
  const why = i18n.names(p.causes.map((c) => t(`room.cause.${c}`)));
  return (
    <li data-stage={p.stage}>
      <p><strong><Link to={href.player(p.player.id)}>{player}</Link></strong> <span className="hint">{i18n.code('position.short', p.player.position)}</span></p>
      {p.stage !== 'calm' && <p>{t(`room.stage.${p.stage}`)}{why && ` ${t('room.why', { why })}`}</p>}
      {p.exitPromisedUntil && <p className="hint">{t('room.exitUntil', { day: i18n.day(p.exitPromisedUntil) })}</p>}
      {p.sidelinedUntil && <p className="hint">{t('room.asideUntil', { day: i18n.day(p.sidelinedUntil) })}</p>}
      <div className="actions tight">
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

function Row({ q, room, ask }: { q: Quarrel; room: Room; ask: (a: Ask) => void }) {
  const { i18n } = useUi();
  const { t } = i18n, [a, b] = q.players, params = { clubId: room.clubId, quarrelId: q.id }, r = q.ruling;
  const names = q.players.map((p) => p.name), blamed = q.players.find((p) => p.id === r?.blamedId)?.name;
  return (
    <li data-stage={r ? 'calm' : 'wants_out'}>
      <p>{b ? t('room.between', { one: a!.name, two: b.name, day: i18n.day(q.on) }) : t('room.withCoach', { player: a!.name, day: i18n.day(q.on) })}</p>
      <p className="hint">{r ? (r.kind === 'fine' ? t('room.fined', { player: blamed ?? '–', value: i18n.money(r.fineCents!) }) : t(r.worked ? 'room.worked' : 'room.failed')) : q.answerUntil ? t('room.answerBy', { day: i18n.day(q.answerUntil) }) : t('room.ignored')}</p>
      {q.answerUntil && (
        <div className="actions tight">
          {room.canLead && <Button kind="primary" aria-label={`${t('room.mediate')}: ${i18n.names(names)}`} onClick={() => ask({ title: t('room.mediate'), text: t(b ? 'room.mediateText' : 'room.mediateCoach'), yes: t('room.mediate'), done: t('room.mediated'), send: (call) => call('answerQuarrel', { params, body: { kind: 'mediate' } }) })}>{t('room.mediate')}</Button>}
          {room.canManage && q.players.filter((p) => p.fineCents).map((p) => <Button key={p.id} onClick={() => ask({ title: t('room.fineOne', { player: p.name }), text: t(b ? 'room.fineText' : 'room.fineCoach', { value: i18n.money(p.fineCents!), player: p.name }), yes: t('room.fine'), danger: true, done: t('room.fineDone', { player: p.name }), send: (call) => call('answerQuarrel', { params, body: { kind: 'fine', blamedId: p.id, fineCents: p.fineCents! } }) })}>{t('room.fineOne', { player: p.name })}</Button>)}
        </div>
      )}
    </li>
  );
}
