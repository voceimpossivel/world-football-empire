import { useEffect, useState, type FormEvent } from 'react';
import type { Call } from '../api/client.ts';
import type { Routes } from '../api/v1.gen.ts';
import { Link, navigate, useUi } from '../app/context.tsx';
import { useAction, useQuery } from '../app/data.ts';
import { dropInvite, inviteIn } from '../app/invite.ts';
import { useMe } from '../app/me.tsx';
import { href } from '../app/paths.ts';
import { useWorlds, Departures, WorldControls, type MyWorlds, type World, waitLabel } from '../app/worlds.tsx';
import { Button, Check, Confirm, Empty, Failure, Field, Icon, Loaded, Notice, PageTitle, Panel, Select } from '../ui/kit.tsx';
import { validHandle } from './account.tsx';
import { LeaguePicker, LeagueTotal } from './leagues.tsx';

/** Minutos reais de um dia do mundo; vazio, ele anda quando as pessoas mandam. */
const DAYS = ['', '30', '60', '120', '1440'] as const;
const SIZES = Array.from({ length: 19 }, (_, i) => String(i + 2));

function PaceSelect({ value, onChange, solo }: { value: string; onChange: (v: string) => void; solo: boolean }) {
  const { i18n } = useUi();
  const { t } = i18n;
  const options = [...new Set([...DAYS, value])].map((d) => [d, d === '' ? t(solo ? 'worlds.byHandSolo' : 'worlds.byHand') : t('worlds.every', { time: (DAYS as readonly string[]).includes(d) ? i18n.code('ops.dayLength', d) : t('worlds.minutes', { n: d }) })] as const);
  return <Select label={t('worlds.pace')} hint={t(value === '' ? (solo ? 'worlds.byHandSoloHint' : 'worlds.byHandHint') : 'worlds.everyHint')} value={value} options={options} onChange={onChange} />;
}
function SizeSelect({ value, onChange, min = 2 }: { value: string; onChange: (v: string) => void; min?: number }) {
  const { i18n: { t } } = useUi();
  return <Select label={t('worlds.size')} hint={t('worlds.sizeHint')} value={value} options={SIZES.filter((n) => Number(n) >= min || n === value).map((n) => [n, t('worlds.people', { n })] as const)} onChange={onChange} />;
}

/** Horas de espera por quem não responde; vazio, sempre. */
const WAITS = [10, 30, 60, 180, 720, 1440, 4320] as const;

const autoHandle = (h: string): boolean => /^treinador-/i.test(h);

/** Quem ainda tem o apelido automático escolhe um antes de aparecer para os amigos. */
function useNickname() {
  const { i18n: { t } } = useUi();
  const { profile, reload } = useMe();
  const [handle, setHandle] = useState('');
  const needed = autoHandle(profile.handle);
  return {
    ready: !needed || validHandle(handle.trim()),
    field: needed ? <Field label={t('worlds.yourName')} hint={t('worlds.yourNameHint')} value={handle} maxLength={24} autoComplete="off" onChange={(e) => setHandle(e.target.value)} /> : null,
    save: async (call: Call): Promise<void> => { if (needed) { await call('updateMe', { body: { handle: handle.trim() } }); await reload(); } },
  };
}

/** Aceita o código sozinho ou o link inteiro colado. */
const codeFrom = (text: string): string => (/\/join\/[^/?#\s]+/.exec(text) ? inviteIn(/\/join\/[^/?#\s]+/.exec(text)![0]) : null) ?? text.replace(/\s/g, '');

function EnterCode() {
  const { i18n: { t } } = useUi();
  const [code, setCode] = useState('');
  const go = (e: FormEvent) => { e.preventDefault(); const c = codeFrom(code); if (c) navigate(href.join(c)); };
  return (
    <form className="door-card" onSubmit={go}>
      <h2><Icon name="search" />{t('worlds.haveCode')}</h2>
      <Field label={t('worlds.code')} hint={t('worlds.codeHint')} value={code} autoComplete="off" autoCapitalize="characters" spellCheck={false} onChange={(e) => setCode(e.target.value)} />
      <Button type="submit" disabled={!code.trim()}>{t('worlds.seeInvite')}</Button>
    </form>
  );
}

/** As três formas de começar. */
export function WaysIn({ d }: { d: MyWorlds }) {
  const { i18n: { t } } = useUi();
  const off = d.limits.reached ?? (d.latest?.status === 'creating' ? 'creating' : null);
  const door = (mode: 'solo' | 'shared', icon: 'account' | 'squad') => (
    <div className="door-card">
      <h2><Icon name={icon} />{t(`worlds.${mode}`)}</h2>
      <p>{t(`worlds.${mode}About`)}</p>
      {!off && <Link className={`btn ${mode === 'solo' ? 'primary' : 'plain'}`} to={href.newWorld(mode)}>{t(`worlds.${mode}Start`)}</Link>}
    </div>
  );
  return (
    <>
      {off && off !== 'creating' && <Notice kind="info"><p>{t(`worlds.limit.${off}`, { n: d.limits.person })}</p></Notice>}
      <section className="door-cards" aria-label={t('worlds.ways')}>{door('solo', 'account')}{door('shared', 'squad')}<EnterCode /></section>
    </>
  );
}

function Creating({ d }: { d: MyWorlds }) {
  const { i18n: { t } } = useUi();
  if (d.latest?.status === 'creating') return <Notice kind="info"><p>{t('worlds.creating', { name: d.latest.name })}</p></Notice>;
  if (d.latest?.status === 'failed') return <Notice kind="error"><p>{t('worlds.failed', { name: d.latest.name })}</p></Notice>;
  return null;
}

function Invite({ w, reload }: { w: World; reload: () => Promise<void> }) {
  const { i18n, say } = useUi();
  const { t } = i18n;
  const { busy, error, run } = useAction();
  const params = { params: { universeId: w.universeId } };
  const open = () => void run(async (call) => { await call('openWorldInvite', params); await reload(); });
  const shut = () => void run(async (call) => { await call('closeWorldInvite', params); await reload(); });
  if (w.members.length >= w.maxMembers) return <p className="hint">{t('worlds.full')}</p>;
  if (!w.invite) return <div className="stack"><p>{t('worlds.inviteClosed')}</p><Failure error={error} /><div className="actions"><Button kind="primary" busy={busy} onClick={open}>{t('worlds.invite')}</Button></div></div>;
  const link = `${location.origin}${href.join(w.invite.code)}`, text = t('worlds.shareText', { name: w.name, code: w.invite.code });
  const copy = () => void navigator.clipboard.writeText(link).then(() => say(t('worlds.copied')), () => say(t('worlds.copyByHand')));
  return (
    <div className="stack">
      <p>{t('worlds.sendThis')}</p>
      <p className="invite-code"><span className="sr">{t('worlds.code')}: </span><strong>{w.invite.code.slice(0, 4)}-{w.invite.code.slice(4)}</strong></p>
      <p className="invite-link"><code>{link}</code></p>
      <div className="actions">
        {'share' in navigator && <Button kind="primary" onClick={() => void navigator.share({ title: w.name, text, url: link }).catch(() => { /* a pessoa desistiu */ })}>{t('worlds.share')}</Button>}
        <Button kind={'share' in navigator ? 'plain' : 'primary'} onClick={copy}>{t('worlds.copy')}</Button>
        <Button kind="quiet" busy={busy} onClick={open}>{t('worlds.newCode')}</Button><Button kind="quiet" busy={busy} onClick={shut}>{t('worlds.closeInvite')}</Button>
      </div>
      <p className="hint">{t('worlds.validUntil', { when: i18n.left(w.invite.expiresAt) })}</p>
      <Failure error={error} />
    </div>
  );
}

function Settings({ w, reload }: { w: World; reload: () => Promise<void> }) {
  const { i18n: { t }, say } = useUi();
  const { busy, error, run } = useAction();
  const change = (body: Routes['updateWorld']['body']) => void run(async (call) => { await call('updateWorld', { params: { universeId: w.universeId }, body }); await reload(); }).then((ok) => { if (ok) say(t('worlds.saved')); });
  return (
    <div className="stack">
      {w.mode === 'shared' && w.members.length > 1
        ? <PaceSelect solo={false} value={w.dayMinutes === null ? '' : String(w.dayMinutes)} onChange={(v) => change({ dayMinutes: v === '' ? null : Number(v) })} />
        : <p className="hint">{t(w.mode === 'solo' ? 'worlds.byHandSoloHint' : 'worlds.clockNeedsFriends')}</p>}
      {w.mode === 'shared' && <SizeSelect value={String(w.maxMembers)} min={w.members.length} onChange={(v) => change({ maxMembers: Number(v) })} />}
      {w.mode === 'shared' && w.dayMinutes === null && <Select label={t('worlds.wait')} hint={t('worlds.waitHint')} value={String(w.waitMinutes)} onChange={(v) => change({ waitMinutes: Number(v) })}
        options={[...new Set<number>([...WAITS, w.waitMinutes])].sort((a, b) => a - b).map((m) => [String(m), waitLabel(t, m)] as const)} />}
      {w.dayMinutes !== null && <div className="actions"><Button busy={busy} onClick={() => change({ paused: !w.paused })}>{t(w.paused ? 'worlds.resume' : 'worlds.pause')}</Button></div>}
      <Check label={t('worlds.summary')} hint={t('worlds.summaryHint')} checked={w.summaryMatches} onChange={(v) => change({ summaryMatches: v })} />
      <Failure error={error} />
    </div>
  );
}

type Asking = { what: 'remove'; member: World['members'][number] } | { what: 'leave' | 'close' } | null;
function WorldCard({ w, reload }: { w: World; reload: () => Promise<void> }) {
  const { i18n, say } = useUi();
  const { t } = i18n;
  const { reloadClubs } = useMe();
  const { busy, error, run, clear } = useAction();
  const [asking, ask] = useState<Asking>(null);
  const me = w.members.find((m) => m.you)!, alone = w.members.length === 1, params = { universeId: w.universeId };
  const [typed, setTyped] = useState('');
  const close = () => { ask(null); setTyped(''); clear(); };
  const setAway = (m: World['members'][number], away: boolean) => void run(async (call) => { await call('putWorldMemberAway', { params: { ...params, userId: m.userId }, body: { away } }); await reload(); }).then((ok) => { if (ok) say(t(away ? 'worlds.markedAway' : 'worlds.markedBack', { name: m.handle })); });
  const confirm = () => void run(async (call) => {
    if (asking?.what === 'close') await call('closeWorld', { params });
    else await call('removeWorldMember', { params: { ...params, userId: asking?.what === 'remove' ? asking.member.userId : me.userId } });
    await Promise.all([reload(), reloadClubs()]);
  }).then((ok) => { if (ok) { close(); say(t('worlds.done')); } });
  const pace = w.dayMinutes === null ? t(w.mode === 'solo' ? 'worlds.byHandSolo' : 'worlds.byHand') : w.paused ? t('worlds.pausedNow') : t('worlds.every', { time: i18n.code('ops.dayLength', String(w.dayMinutes)) === String(w.dayMinutes) ? t('worlds.minutes', { n: w.dayMinutes }) : i18n.code('ops.dayLength', String(w.dayMinutes)) });
  return (
    <Panel title={w.name} aside={<span className="hint">{t(w.mode === 'solo' ? 'worlds.solo' : 'worlds.shared')}</span>}>
      <dl className="facts"><div><dt>{t('ops.day')}</dt><dd>{i18n.day(w.currentDay)}</dd></div><div><dt>{t('worlds.pace')}</dt><dd>{pace}</dd></div>{w.summaryMatches && <div><dt>{t('worlds.others')}</dt><dd>{t('worlds.summarised')}</dd></div>}</dl>
      {me.club && w.dayMinutes === null ? <WorldControls w={w} reload={reload} /> : <Departures w={w} />}
      <div className="actions">{me.club ? <Link className="btn primary" to={href.club(me.club.id)}>{t('worlds.openClub', { club: me.club.name })}</Link> : <Link className="btn primary" to={href.universe(w.universeId)}>{t('worlds.pickClub')}</Link>}</div>
      {w.mode === 'shared' && <>
        <h3>{t('worlds.members', { n: w.members.length, max: w.maxMembers })}</h3>
        <ul className="world-members">{w.members.map((m) => (
          <li key={m.userId}>
            <span className={`presence ${m.status}`}><i aria-hidden="true" /><strong>{m.handle}</strong><span className="sr">{t(`presence.${m.status}`)}</span></span>
            <span className="hint">{[m.you && t('worlds.you'), m.host && t('worlds.host'), m.readyUntil && w.dayMinutes === null && t('worlds.isReady'), m.absent && t('worlds.isAway')].filter(Boolean).join(' · ')}</span>
            <span>{m.club ? <Link to={href.club(m.club.id)}>{m.club.name}</Link> : t('worlds.noClub')}</span>
            {m.lastSeenAt && m.status === 'offline' && <span className="hint">{t('worlds.lastSeen', { when: i18n.ago(m.lastSeenAt) })}</span>}
            {w.host && !m.you && m.club?.owner && w.dayMinutes === null && <Button kind="quiet" busy={busy} onClick={() => setAway(m, !m.absent)}>{t(m.absent ? 'worlds.waitAgain' : 'worlds.markAway', { name: m.handle })}</Button>}
            {w.host && !m.you && <Button kind="quiet" aria-label={t('worlds.removeOne', { name: m.handle })} onClick={() => ask({ what: 'remove', member: m })}>{t('worlds.remove')}</Button>}
          </li>
        ))}</ul>
        <Failure error={asking ? null : error} />
        {w.host && <><h3>{t('worlds.inviteTitle')}</h3><Invite w={w} reload={reload} /></>}
      </>}
      {w.host && <details className="more"><summary>{t('worlds.settings')}</summary><Settings w={w} reload={reload} /></details>}
      <div className="actions">
        {!alone && <Button kind="quiet" onClick={() => ask({ what: 'leave' })}>{t('worlds.leave')}</Button>}
        {w.host && <Button kind="quiet" onClick={() => ask({ what: 'close' })}>{t('worlds.close')}</Button>}
      </div>
      {asking && (
        <Confirm danger busy={busy} error={error} onClose={close} onConfirm={confirm} off={asking.what === 'close' && typed.trim().toUpperCase() !== t('worlds.closeWord')}
          title={asking.what === 'remove' ? t('worlds.removeOne', { name: asking.member.handle }) : t(asking.what === 'leave' ? 'worlds.leaveAsk' : 'worlds.closeAsk', { name: w.name })}
          action={t(asking.what === 'remove' ? 'worlds.remove' : asking.what === 'leave' ? 'worlds.leave' : 'worlds.close')}>
          <p>{t(asking.what === 'remove' ? 'worlds.removeHint' : asking.what === 'close' ? 'worlds.closeHint' : w.host ? 'worlds.leaveHostHint' : 'worlds.leaveHint')}</p>
          {asking.what === 'close' && <>
            <ul>{w.members.map((m) => <li key={m.userId}><strong>{m.you ? `${m.handle} (${t('worlds.you')})` : m.handle}</strong>: {m.club ? t('worlds.closeClub', { club: m.club.name }) : t('worlds.noClub')}</li>)}</ul>
            <Field label={t('worlds.closeType', { word: t('worlds.closeWord') })} value={typed} autoCapitalize="characters" autoComplete="off" onChange={(e) => setTyped(e.target.value)} />
          </>}
          {asking.what === 'leave' && w.openDeals > 0 && <p>{t(w.openDeals === 1 ? 'worlds.leaveDeals.one' : 'worlds.leaveDeals.other', { n: w.openDeals })}</p>}
        </Confirm>
      )}
    </Panel>
  );
}

/** O que o anfitrião fechou e ainda dá para trazer de volta. */
function ClosedWorld({ c, reload }: { c: MyWorlds['closed'][number]; reload: () => Promise<void> }) {
  const { i18n, say } = useUi();
  const { t } = i18n;
  const { reloadClubs } = useMe();
  const { busy, error, run } = useAction();
  const reopen = () => void run(async (call) => { await call('reopenWorld', { params: { universeId: c.universeId } }); await Promise.all([reload(), reloadClubs()]); }).then((ok) => { if (ok) say(t('worlds.reopened')); });
  return (
    <Panel title={c.name} aside={<span className="hint">{t('worlds.closed')}</span>}>
      <p>{t('worlds.reopenUntil', { when: i18n.dateTime(c.until) })}</p>
      <div className="actions"><Button busy={busy} onClick={reopen}>{t('worlds.reopen')}</Button></div>
      <Failure error={error} />
    </Panel>
  );
}

export function WorldsPage() {
  const { i18n: { t } } = useUi();
  const query = useWorlds();
  return (
    <>
      <PageTitle scene sub={<p className="lede">{t('worlds.intro')}</p>}>{t('worlds.title')}</PageTitle>
      <Loaded query={query}>{(d) => (
        <>
          <Creating d={d} />
          {d.worlds.map((w) => <WorldCard key={w.universeId} w={w} reload={query.reload} />)}
          {d.closed.map((c) => <ClosedWorld key={c.universeId} c={c} reload={query.reload} />)}
          <WaysIn d={d} />
        </>
      )}</Loaded>
    </>
  );
}

function NewWorldForm({ mode, d, reload }: { mode: 'solo' | 'shared'; d: MyWorlds; reload: () => Promise<void> }) {
  const { i18n } = useUi();
  const { t } = i18n;
  const { profile } = useMe();
  const [name, setName] = useState(() => (autoHandle(profile.handle) ? t(mode === 'solo' ? 'worlds.soloNameAuto' : 'worlds.nameAuto') : t('worlds.nameOf', { name: profile.handle }).slice(0, 40)));
  const nick = useNickname();
  const [size, setSize] = useState('8');
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const [summary, setSummary] = useState(false);
  const { busy, error, run } = useAction();
  const ready = name.trim().length >= 3 && (mode === 'solo' || nick.ready);
  const create = (e: FormEvent) => {
    e.preventDefault();
    if (!ready || busy) return;
    void run(async (call) => {
      if (mode === 'shared') await nick.save(call);
      await call('createWorld', { body: { name: name.trim(), mode, maxMembers: mode === 'solo' ? 1 : Number(size), leagues: [...picked], dayMinutes: null, ...(summary && { summaryMatches: true }) } });
      await reload();
    }).then((ok) => { if (ok) navigate(href.worlds()); });
  };
  return (
    <form className="new-world panel" onSubmit={create}>
      <Field label={t('ops.worldName')} hint={t('ops.worldNameHint')} value={name} maxLength={40} required onChange={(e) => setName(e.target.value)} />
      {mode === 'shared' && nick.field}
      {mode === 'shared' && <SizeSelect value={size} onChange={setSize} />}
      <p className="hint">{t(mode === 'solo' ? 'worlds.byHandSoloHint' : 'worlds.bornByHand')}</p>
      <Check label={t('worlds.summary')} hint={t('worlds.summaryHint')} checked={summary} onChange={setSummary} />
      <p>{t('worlds.default', { n: i18n.number(d.defaultClubs) })}</p>
      <details className="more"><summary>{t('worlds.leagues')}</summary><div className="new-world"><LeaguePicker w={d} picked={picked} onPick={setPicked} /></div></details>
      <LeagueTotal w={d} picked={picked} />
      <Failure error={error} />
      <div className="actions"><Button type="submit" kind="primary" busy={busy} disabled={!ready}>{t(mode === 'solo' ? 'worlds.createSolo' : 'worlds.createShared')}</Button><Link to={href.worlds()}>{t('app.cancel')}</Link></div>
    </form>
  );
}

export function NewWorldPage({ mode }: { mode: 'solo' | 'shared' }) {
  const { i18n: { t } } = useUi();
  const query = useWorlds();
  return (
    <>
      <PageTitle sub={<p className="lede">{t(`worlds.${mode}About`)}</p>}>{t(`worlds.${mode}Start`)}</PageTitle>
      <Loaded query={query}>{(d) => (d.limits.reached || d.latest?.status === 'creating' ? <><Creating d={d} /><WaysIn d={d} /></> : <NewWorldForm mode={mode} d={d} reload={query.reload} />)}</Loaded>
    </>
  );
}

/** O que a pessoa vê ao abrir o link de um amigo. */
export function JoinPage({ code }: { code: string }) {
  const { i18n } = useUi();
  const { t } = i18n;
  const { say } = useUi();
  const query = useQuery('getWorldInvite', { params: { code } }), worlds = useWorlds();
  const { busy, error, run } = useAction();
  useEffect(dropInvite, []);
  const nick = useNickname();
  const join = (universeId: string) => void run(async (call) => { await nick.save(call); await call('joinWorld', { params: { code } }); await worlds.reload(); }).then((ok) => { if (ok) { say(t('worlds.joined')); navigate(href.universe(universeId)); } });
  return (
    <>
      <PageTitle scene>{t('worlds.inviteTo')}</PageTitle>
      {query.error?.code === 'world_invite_not_found'
        ? <Empty title={t('error.world_invite_not_found')}><p>{t('worlds.badInvite')}</p><p><Link to={href.worlds()}>{t('worlds.title')}</Link></p></Empty>
        : <Loaded query={query}>{(w) => (
          <Panel title={w.name}>
            <p>{t('worlds.invitedBy', { host: w.host })}</p>
            <dl className="facts">
              <div><dt>{t('worlds.membersHead')}</dt><dd>{t('worlds.of', { n: w.members, max: w.maxMembers })}</dd></div>
              <div><dt>{t('ops.day')}</dt><dd>{i18n.day(w.currentDay)}</dd></div>
              <div><dt>{t('worlds.pace')}</dt><dd>{w.dayMinutes === null ? t('worlds.byHand') : t('worlds.every', { time: t('worlds.minutes', { n: w.dayMinutes }) })}</dd></div>
            </dl>
            <Failure error={error} />
            {w.joined ? <><p>{t('worlds.already')}</p><p><Link className="btn primary" to={href.worlds()}>{t('worlds.title')}</Link></p></>
              : w.members >= w.maxMembers ? <p>{t('error.world_full')}</p>
              : <form className="stack" onSubmit={(e) => { e.preventDefault(); if (nick.ready) join(w.universeId); }}>{nick.field}<div className="actions"><Button type="submit" kind="primary" busy={busy} disabled={!nick.ready}>{t('worlds.join')}</Button></div></form>}
          </Panel>
        )}</Loaded>}
    </>
  );
}
