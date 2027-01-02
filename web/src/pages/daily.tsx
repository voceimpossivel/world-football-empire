import { useState } from 'react';
import type { Call } from '../api/client.ts';
import type { Routes } from '../api/v1.gen.ts';
import { LOADS, ROLES, TOPICS, alerts, planned, risky, urgency, type Alert, type Life, type Man } from '../app/daily.ts';
import { Link, useUi } from '../app/context.tsx';
import { useAction, useQuery } from '../app/data.ts';
import { POSITIONS } from '../app/game.ts';
import { WORLD_REFRESH } from '../app/me.tsx';
import { href } from '../app/paths.ts';
import { Jersey } from '../ui/athlete.tsx';
import { Position, useClubLook } from '../ui/club.tsx';
import { Button, Dialog, Empty, Failure, Loaded, Panel, Select } from '../ui/kit.tsx';
import { Morale } from '../ui/morale.tsx';
import '../ui/daily.css';
import { DressingRoom } from './dressing-room.tsx';

type Talk = Routes['talkToPlayer']['response'];
type Do = (fn: (call: Call) => Promise<unknown>, done: string) => Promise<boolean>;
const FOCUS = ['balanced', 'physical', 'technical', 'tactical'] as const;

/** O que pede atenção, em frases. */
export function Alerts({ p, but }: { p: Man; /** Aviso que a tela já mostra de outro jeito. */ but?: readonly Alert[] }) {
  const { i18n } = useUi();
  const { t } = i18n;
  const list = alerts(p).filter((a) => !but?.includes(a));
  if (!list.length) return null;
  const pct = (n: number | null) => i18n.percent(n ?? 0);
  return (
    <ul className="alerts">{list.map((a) => (
      <li key={a} data-alert={a}>{a === 'risk' ? `${t(`daily.risk.${p.risk!.level}`)}${p.risk!.reasons.length ? `: ${i18n.names(p.risk!.reasons.map((r) => t(`daily.riskWhy.${r}`)))}` : ''}.`
        : a === 'sad' ? t('daily.sad', { why: i18n.names(p.reasons.filter((r) => r.effect < 0).slice(0, 2).map((r) => t(`daily.mood.${r.code}`).toLocaleLowerCase(i18n.locale))) || t('daily.mood.none') })
        : a === 'bench' ? t('daily.bench', { played: pct(p.role.playedShare), expected: pct(p.role.expectedShare) })
        : a === 'contract' ? t('daily.contract', { day: i18n.day(p.contractEnding!) })
        : t(`daily.settling.${p.settling!.kind}`, { n: i18n.percent(p.settling!.percent / 100) })}</li>
    ))}</ul>
  );
}

type Drill = NonNullable<Man['drill']>['name'];
export function DrillProgress({ drill }: { drill: NonNullable<Man['drill']> }) {
  const { i18n } = useUi();
  const gain = drill.now - drill.before;
  return (
    <p className="drill-progress" data-gain={gain > 0 ? 'up' : gain < 0 ? 'down' : 'same'}>
      <strong>{i18n.t(`attribute.${drill.name}`)} {gain ? `${drill.before} → ${drill.now}` : drill.now}</strong>
      <span>{i18n.t(gain ? 'drill.since' : 'drill.unchanged', { day: i18n.day(drill.since) })}</span>
      <progress max={1} value={drill.toNext} aria-label={i18n.t('drill.toNext', { n: Math.floor(drill.toNext * 100) })} />
      <span className="drill-eta">{i18n.t('drill.toNext', { n: Math.floor(drill.toNext * 100) })} {drill.weeks === null ? i18n.t('drill.never') : i18n.t(drill.weeks === 1 ? 'drill.week' : 'drill.weeks', { n: drill.weeks })}</span>
    </p>
  );
}

function Training({ p, teamId, can, act, busy }: { p: Man; teamId: string; can: boolean; act: Do; busy: boolean }) {
  const { i18n: { t } } = useUi();
  const now = p.training.tomorrow, [touched, touch] = useState<Partial<Man['training']['tomorrow']>>({}), { load, focus } = { ...now, ...touched };
  // O atributo só vai no pedido quando muda: sem o campo, o servidor mantém o que está.
  const [picked, pick] = useState<Drill | 'none' | null>(null), drill = picked ?? p.drill?.name ?? 'none';
  const changed = load !== now.load || focus !== now.focus || drill !== (p.drill?.name ?? 'none');
  const save = async () => { if (await act((call) => call('putAthleteTraining', { params: { teamId, playerId: p.playerId }, body: { load, focus, ...(picked ? { drill: picked === 'none' ? null : picked } : {}) } }), t('daily.trainingSaved'))) { touch({}); pick(null); } };
  return (
    <section>
      <h3>{t('section.training')}</h3>
      <div className="stack">
        <Select label={t('daily.load')} value={load} disabled={!can} options={LOADS.map((x) => [x, t(`daily.load.${x}`)] as const)} onChange={(x) => touch({ ...touched, load: x })} />
        <Select label={t('training.focus')} value={focus ?? 'team'} disabled={!can} options={[['team', t('daily.focusTeam')], ...[...FOCUS, ...(p.position === 'GK' ? ['goalkeeping' as const] : [])].map((x) => [x, t(`training.focus.${x}`)] as const)]} onChange={(x) => touch({ ...touched, focus: x === 'team' ? null : x })} />
        <Select label={t('drill.label')} value={drill} disabled={!can} options={[['none', t('drill.none')], ...p.drillOptions.map((x) => [x, t(`attribute.${x}`)] as const)]} onChange={(x) => pick(x === (p.drill?.name ?? 'none') ? null : x)} />
      </div>
      {p.drill && !picked && <DrillProgress drill={p.drill} />}
      {drill !== 'none' && <p className="drill-cost">{t('drill.cost')}</p>}
      {(drill === 'freeKick' || drill === 'penalty') && <p className="hint">{t('drill.notInMatch')}</p>}
      <p className="hint">{t(`daily.loadHint.${load}`)} {t('daily.tomorrow')}</p>
      {can && changed && <div className="actions"><Button kind="primary" busy={busy} onClick={() => void save()}>{t('daily.saveTraining')}</Button></div>}
    </section>
  );
}

function Role({ p, teamId, can, act, busy }: { p: Man; teamId: string; can: boolean; act: Do; busy: boolean }) {
  const { i18n } = useUi();
  const { t } = i18n;
  const r = p.role, [picked, pick] = useState<(typeof ROLES)[number] | null>(null), value = picked ?? r.promised ?? 'none';
  const open = can && !r.nextChangeOn && r.sees !== null;
  const save = async () => { if (picked && await act((call) => call('putSquadRole', { params: { teamId, playerId: p.playerId }, body: { role: picked } }), t('daily.roleSaved', { player: p.name }))) pick(null); };
  return (
    <section>
      <h3>{t('daily.role')}</h3>
      {r.expectedShare !== null && (
        <div className="share">
          <p>{r.playedShare === null ? t('daily.shareNone', { expected: i18n.percent(r.expectedShare) }) : t('daily.share', { played: i18n.percent(r.playedShare), expected: i18n.percent(r.expectedShare), n: r.games })}</p>
          <div className="share-rule" aria-hidden="true"><i style={{ width: `${(r.playedShare ?? 0) * 100}%` }} /><b style={{ left: `${r.expectedShare * 100}%` }} /></div>
        </div>
      )}
      <Select label={t('daily.promised')} hint={r.sees ? t('daily.sees', { role: t(`daily.role.${r.sees}`).toLocaleLowerCase(i18n.locale) }) : t('daily.roleUnknown')} value={value} disabled={!open}
        options={[...(r.promised ? [] : [['none', t('daily.roleNone')] as const]), ...ROLES.map((x) => [x, t(`daily.role.${x}`)] as const)]} onChange={(x) => pick(x === 'none' || x === r.promised ? null : x)} />
      <p className="hint">{r.nextChangeOn ? t('daily.roleLocked', { day: i18n.day(r.nextChangeOn) }) : t('daily.roleHint')}</p>
      {picked && <div className="actions"><Button kind="primary" busy={busy} onClick={() => void save()}>{t('daily.saveRole')}</Button></div>}
    </section>
  );
}

function Talks({ p, life, act, busy }: { p: Man; life: Life; act: Do; busy: boolean }) {
  const { i18n } = useUi();
  const { t } = i18n;
  const last = p.talk.last, shut = p.talk.nextOn ? t('daily.talkAgain', { day: i18n.day(p.talk.nextOn) }) : life.talks.left === 0 ? t('daily.talksOver', { day: i18n.day(life.talks.renewOn) }) : null;
  const talk = (topic: Talk['topic']) => act((call) => call('talkToPlayer', { params: { teamId: life.teamId, playerId: p.playerId }, body: { topic } }), t('daily.talked', { player: p.name }));
  return (
    <section>
      <h3>{t('daily.talk')}</h3>
      {last && <p className="answer" data-reaction={last.reaction}><strong>{t(`daily.reaction.${last.reaction}`)}</strong> {t(`daily.reactionWhy.${last.reason}`)} <span className="hint">{t('daily.lastTalk', { topic: t(`daily.topic.${last.topic}`), day: i18n.day(last.on) })}</span></p>}
      {p.talk.prefers && <p className="hint">{t('daily.prefers', { topic: t(`daily.topic.${p.talk.prefers}`).toLocaleLowerCase(i18n.locale) })}</p>}
      {life.canLead && <>
        <div className="topics">{TOPICS.map((x) => <button key={x} type="button" disabled={shut !== null || busy} onClick={() => void talk(x)}><strong>{t(`daily.topic.${x}`)}</strong><span>{t(`daily.topicHint.${x}`)}</span></button>)}</div>
        <p className="hint">{shut ?? t('daily.talkHint', { n: life.talks.left })}</p>
      </>}
    </section>
  );
}

function Captaincy({ p, life, act, busy }: { p: Man; life: Life; act: Do; busy: boolean }) {
  const { i18n } = useUi();
  const { t } = i18n;
  const is = life.captain?.playerId === p.playerId, lock = life.captain?.nextChangeOn;
  return (
    <section>
      <h3>{t('daily.captain')}</h3>
      <p>{t(is ? (life.captain!.chosen ? 'daily.isCaptain' : 'daily.isNatural') : 'daily.notCaptain', { player: p.name })}{p.leadership !== null && ` ${t('daily.leadership', { n: Math.round(p.leadership * 100) })}`}</p>
      {life.canLead && (!is || !life.captain!.chosen) && (lock ? <p className="hint">{t('daily.captainLocked', { day: i18n.day(lock) })}</p>
        : <><p className="hint">{t('daily.captainHint')}</p><div className="actions"><Button busy={busy} onClick={() => void act((call) => call('putCaptain', { params: { teamId: life.teamId }, body: { playerId: p.playerId } }), t('daily.captainSaved', { player: p.name }))}>{t('daily.makeCaptain')}</Button></div></>)}
    </section>
  );
}

const PAIRS = 3;
/** Um veterano que cuida de um garoto. A mesma seção serve aos dois lados da dupla. */
function Mentor({ p, life, act, busy }: { p: Man; life: Life; act: Do; busy: boolean }) {
  const { i18n } = useUi();
  const { t } = i18n, [picked, pick] = useState('none');
  const pupil = life.players.find((x) => x.mentor?.playerId === p.playerId), now = p.mentor;
  if (pupil) return <section><h3>{t('daily.mentor')}</h3><p>{t('daily.mentorOf', { player: pupil.name, day: i18n.day(pupil.mentor!.since) })}</p></section>;
  if (!p.canHaveMentor) return null;
  const free = life.players.filter((x) => x.canBeMentor && x.playerId !== p.playerId).sort((a, b) => (b.leadership ?? 0) - (a.leadership ?? 0));
  const shut = p.mentorChangeOn ? t(now ? 'daily.mentorLocked' : 'daily.mentorWait', { day: i18n.day(p.mentorChangeOn) }) : !now && life.players.filter((x) => x.mentor).length >= PAIRS ? t('daily.mentorFull', { n: PAIRS }) : !free.length ? t('daily.mentorNobody') : null;
  const save = async (mentorId: string | null, done: string) => { if (await act((call) => call('putMentor', { params: { teamId: life.teamId, playerId: p.playerId }, body: { mentorId } }), done)) pick('none'); };
  const chosen = free.find((x) => x.playerId === picked);
  return (
    <section>
      <h3>{t('daily.mentor')}</h3>
      <p>{now ? t('daily.mentorNow', { mentor: now.name, day: i18n.day(now.since) }) : t('daily.mentorNone')}</p>
      <p className="hint">{t('daily.mentorHint')}</p>
      {life.canLead && <>
        {shut ? <p className="hint">{shut}</p> : <Select label={t(now ? 'daily.mentorSwap' : 'daily.mentorPick')} value={chosen ? picked : 'none'} options={[['none', t('daily.mentorChoose')], ...free.map((x) => [x.playerId, t('daily.mentorOption', { player: x.name, age: x.age, n: Math.round((x.leadership ?? 0) * 100) })] as [string, string])]} onChange={pick} />}
        {(chosen || now) && <div className="actions">
          {chosen && <Button kind="primary" busy={busy} onClick={() => void save(chosen.playerId, t('daily.mentorSaved', { mentor: chosen.name, player: p.name }))}>{t('daily.mentorSave')}</Button>}
          {now && <Button busy={busy} onClick={() => void save(null, t('daily.mentorEnded', { player: p.name }))}>{t('daily.mentorEnd')}</Button>}
        </div>}
      </>}
    </section>
  );
}

/** Tudo o que se decide sobre um atleta no dia a dia, num lugar só. */
export function Care({ p, life, reload, onClose }: { p: Man; life: Life; reload: () => Promise<void>; onClose: () => void }) {
  const { i18n, say } = useUi();
  const { t } = i18n, look = useClubLook();
  const { busy, error, run } = useAction();
  const act: Do = async (fn, done) => {
    const ok = await run(async (call) => { try { await fn(call); } finally { await reload(); } });
    if (ok) say(done);
    return ok;
  };
  return (
    <Dialog title={p.name} onClose={onClose} className="care">
      <Failure error={error} />
      <div className="care-who"><Jersey id={p.playerId} name={p.name} club={look} keeper={p.position === 'GK'} /><div><p><Position code={p.position} /> {t('transfers.years', { n: p.age })}</p><p>{t('daily.load7', { n: p.load.minutes7, games: p.load.matches14 })}</p>{p.condition !== null && <p>{t('daily.condition', { n: i18n.percent(p.condition) })}</p>}</div></div>
      <Alerts p={p} but={['sad', 'bench']} />
      <section>
        <h3>{t('squad.morale')}</h3>
        {p.morale === null ? <p className="hint">{t('daily.noMorale')}</p> : <Morale value={p.morale} />}
        {p.reasons.length > 0 && <ul className="moods">{p.reasons.map((r) => <li key={r.code} data-way={r.effect < 0 ? 'down' : 'up'}><span>{t(`daily.mood.${r.code}`)}</span><strong>{t(r.effect < 0 ? (r.effect <= -.15 ? 'daily.pull.downMuch' : 'daily.pull.down') : r.effect >= .15 ? 'daily.pull.upMuch' : 'daily.pull.up')}</strong></li>)}</ul>}
      </section>
      <Talks p={p} life={life} act={act} busy={busy} />
      <Training p={p} teamId={life.teamId} can={life.canTrain} act={act} busy={busy} />
      <Role p={p} teamId={life.teamId} can={life.canLead} act={act} busy={busy} />
      <Mentor p={p} life={life} act={act} busy={busy} />
      <Captaincy p={p} life={life} act={act} busy={busy} />
    </Dialog>
  );
}

const weighs = (p: Man) => p.reasons.filter((r) => r.effect < 0).slice(0, 2).map((r) => r.code);
/** Quando o abatimento é da maioria, ele é dito uma vez no alto, com o que mais pesa em quase todos. */
function groupMood(players: readonly Man[]) {
  const sad = players.filter((p) => alerts(p).includes('sad'));
  if (sad.length < 4 || sad.length * 2 < players.length) return null;
  const codes = sad.flatMap(weighs), count = (c: string) => codes.filter((x) => x === c).length;
  return { n: sad.length, total: players.length, why: [...new Set(codes)].sort((a, b) => count(b) - count(a)).slice(0, 2) };
}

function Card({ p, captain, common, open }: { p: Man; captain: boolean; common: readonly string[] | null; open: () => void }) {
  const { i18n } = useUi();
  const { t } = i18n;
  const look = useClubLook();
  const own = common && alerts(p).includes('sad') ? p.reasons.filter((r) => r.effect < 0 && !common.includes(r.code)).slice(0, 2).map((r) => r.code) : [];
  return (
    <li className="man">
      <div className="man-who">
        <Jersey id={p.playerId} name={p.name} club={look} keeper={p.position === 'GK'} />
        <div><h3><Link to={href.player(p.playerId)}>{p.name}</Link></h3><p><Position code={p.position} /> {t('transfers.years', { n: p.age })}{captain && `, ${t('daily.captain').toLocaleLowerCase(i18n.locale)}`}</p></div>
      </div>
      <Button aria-label={`${t('daily.care')}: ${p.name}`} onClick={open}>{t('daily.care')}</Button>
      {p.injured && <p className="hint out">{t('daily.injured')}</p>}
      <Alerts p={p} but={common ? ['sad'] : []} />
      {/* O abatimento é do grupo: aqui fica só o que é deste atleta. */}
      {own.length > 0 && <p className="hint">{t('daily.ownWhy', { why: i18n.names(own.map((c) => t(`daily.mood.${c}`).toLocaleLowerCase(i18n.locale))) })}</p>}
      <dl className="man-facts">
        <div><dt className="sr">{t('squad.morale')}</dt><dd>{p.morale === null ? '–' : common && p.morale < -.15 ? null : <Morale value={p.morale} />}</dd></div>
        <div><dt className="sr">{t('daily.minutes7')}</dt><dd>{t('daily.week', { n: i18n.number(p.load.minutes7) })}</dd></div>
        <div><dt className="sr">{t('squad.condition')}</dt><dd>{p.condition === null ? '–' : t('daily.condition', { n: i18n.percent(p.condition) })}</dd></div>
      </dl>
      {p.mentor && <p className="hint">{t('daily.mentorCard', { mentor: p.mentor.name })}</p>}
      {planned(p) && <p className="hint">{t('daily.ownPlan', { plan: i18n.names([...(p.training.tomorrow.load === 'auto' ? [] : [t(`daily.load.${p.training.tomorrow.load}`)]), ...(p.training.tomorrow.focus ? [t(`training.focus.${p.training.tomorrow.focus}`)] : [])]).toLocaleLowerCase(i18n.locale) })}</p>}
    </li>
  );
}

type Order = 'urgent' | 'morale' | 'minutes' | 'position';
const ORDERS: readonly Order[] = ['urgent', 'morale', 'minutes', 'position'];
const compare: Record<Order, (a: Man, b: Man) => number> = {
  urgent: (a, b) => urgency(b) - urgency(a),
  morale: (a, b) => (a.morale ?? 2) - (b.morale ?? 2),
  minutes: (a, b) => b.load.minutes7 - a.load.minutes7,
  position: (a, b) => POSITIONS.indexOf(a.position) - POSITIONS.indexOf(b.position),
};

/** Um toque para o que mais se repete no dia: poupar no treino de amanhã quem está com risco alto. */
export function RestRisky({ life, reload }: { life: Life; reload: () => Promise<void> }) {
  const { i18n: { t }, say } = useUi();
  const { busy, error, run } = useAction();
  const due = life.players.filter((p) => risky(p) && !p.injured && p.training.tomorrow.load !== 'rest');
  // Quem descansa não treina; o servidor devolve ao treino com 95% de condição ou em 7 dias, e daqui dá para devolver antes.
  const resting = life.players.filter((p) => !p.injured && p.training.tomorrow.load === 'rest');
  if (!life.canTrain || (!due.length && !resting.length)) return null;
  const set = async (who: typeof due, load: 'rest' | 'auto', done: string) => {
    const ok = await run(async (call) => {
      try {
        for (const p of who) await call('putAthleteTraining', { params: { teamId: life.teamId, playerId: p.playerId }, body: { load, focus: p.training.tomorrow.focus } });
      } finally { await reload(); }
    });
    if (ok) say(done);
  };
  return (
    <div className="stack">
      <Failure error={error} />
      {due.length > 0 && <><div className="actions"><Button kind="primary" busy={busy} onClick={() => void set(due, 'rest', t('daily.rested', { n: due.length }))}>{t('daily.restRisky', { n: due.length })}</Button></div><p className="hint">{t('daily.restRiskyHint')}</p></>}
      {resting.length > 0 && <><p>{t('daily.restingNow', { n: resting.length, names: resting.map((p) => p.name).join(', ') })}</p><div className="actions"><Button busy={busy} onClick={() => void set(resting, 'auto', t('daily.backDone', { n: resting.length }))}>{t('daily.back', { n: resting.length })}</Button></div></>}
    </div>
  );
}

/** Sem capitão escolhido, a escolha fica aqui mesmo, com os de maior liderança primeiro. */
function PickCaptain({ life, reload }: { life: Life; reload: () => Promise<void> }) {
  const { i18n, say } = useUi();
  const { t } = i18n;
  const [picked, pick] = useState('none'), { busy, error, run } = useAction();
  if (!life.canLead || life.captain?.chosen || life.captain?.nextChangeOn) return null;
  const list = [...life.players].sort((a, b) => (b.leadership ?? 0) - (a.leadership ?? 0)), chosen = list.find((p) => p.playerId === picked);
  const save = async () => {
    if (chosen && await run(async (call) => { try { await call('putCaptain', { params: { teamId: life.teamId }, body: { playerId: chosen.playerId } }); } finally { await reload(); } })) say(t('daily.captainSaved', { player: chosen.name }));
  };
  return (
    <details className="more"><summary>{t('daily.pickCaptain')}</summary>
      <div className="stack">
        <Select label={t('daily.captain')} value={picked} options={[['none', t('daily.captainChoose')], ...list.map((p) => [p.playerId, p.leadership === null ? p.name : t('daily.captainOption', { player: p.name, n: Math.round(p.leadership * 100) })] as [string, string])]} onChange={pick} />
        <Failure error={error} />
        {chosen && <div className="actions"><Button kind="primary" busy={busy} onClick={() => void save()}>{t('daily.makeCaptain')}</Button></div>}
      </div>
    </details>
  );
}

const PAGE = 12;
function Squad({ life, reload }: { life: Life; reload: () => Promise<void> }) {
  const { i18n } = useUi();
  const { t } = i18n;
  const look = useClubLook(), [order, setOrder] = useState<Order>('urgent'), [open, setOpen] = useState<string | null>(null), [many, setMany] = useState(PAGE);
  const captain = life.players.find((p) => p.playerId === life.captain?.playerId), at = life.players.find((p) => p.playerId === open), risk = life.players.filter(risky).length;
  const mood = groupMood(life.players);
  const list = [...life.players].sort((a, b) => compare[order](a, b) || a.name.localeCompare(b.name, i18n.locale));
  return (
    <div className="stack">
      <Panel title={t('daily.today')}>
        <div className="day-top">
          {captain && <div><Jersey id={captain.playerId} name={captain.name} club={look} keeper={captain.position === 'GK'} /><div><strong>{captain.name}</strong><p>{t(life.captain!.chosen ? 'daily.captain' : 'daily.captainNatural')}</p></div></div>}
          <div><span className="day-n">{life.talks.left}</span><div><strong>{t('daily.talksLeft')}</strong><p>{t('daily.talksRenew', { day: i18n.day(life.talks.renewOn) })}</p></div></div>
          <div><span className="day-n">{risk}</span><div><strong>{t('daily.atRisk')}</strong><p>{t('daily.atRiskHint')}</p></div></div>
        </div>
        {mood && <p className="group-mood"><strong>{t('daily.groupSad', { n: mood.n, total: mood.total })}</strong> {t('daily.groupWhy', { why: i18n.names(mood.why.map((c) => t(`daily.mood.${c}`).toLocaleLowerCase(i18n.locale))) || t('daily.mood.none') })} {t('daily.groupDo')}</p>}
        {risk > 0 && <details className="more"><summary>{t('daily.who', { n: risk })}</summary><ul className="who-risk">{life.players.filter(risky).map((p) => <li key={p.playerId}><button type="button" className="btn plain" onClick={() => setOpen(p.playerId)}>{p.name}</button></li>)}</ul></details>}
        <RestRisky life={life} reload={reload} />
        <PickCaptain life={life} reload={reload} />
      </Panel>
      {life.category === 'men_first' && <DressingRoom clubId={life.clubId} talk={setOpen} changed={reload} />}
      <Panel title={t('daily.squad')}>
        <div className="filters"><Select label={t('academy.order')} value={order} options={ORDERS.map((o) => [o, t(`daily.order.${o}`)] as const)} onChange={setOrder} /></div>
        {!list.length ? <Empty title={t('squad.empty')}><p>{t('squad.emptyHint')}</p></Empty> : <ul className="men">{list.slice(0, many).map((p) => <Card key={p.playerId} p={p} captain={p === captain} common={mood?.why ?? null} open={() => setOpen(p.playerId)} />)}</ul>}
        {list.length > many && <div className="actions"><button type="button" className="btn plain" onClick={() => setMany(many + PAGE)}>{t('app.more')}</button></div>}
      </Panel>
      {at && <Care key={at.playerId} p={at} life={life} reload={reload} onClose={() => setOpen(null)} />}
    </div>
  );
}

export function DailySection({ teamId }: { teamId: string }) {
  const query = useQuery('getSquadLife', { params: { teamId } }, WORLD_REFRESH);
  return <Loaded query={query}>{(life) => <Squad life={life} reload={query.reload} />}</Loaded>;
}
