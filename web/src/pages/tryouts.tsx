import { useState } from 'react';
import type { Routes } from '../api/v1.gen.ts';
import { Link, useUi } from '../app/context.tsx';
import { useAction, useQuery } from '../app/data.ts';
import { WORLD_REFRESH } from '../app/me.tsx';
import { href } from '../app/paths.ts';
import { Jersey } from '../ui/athlete.tsx';
import { Position, useClubLook } from '../ui/club.tsx';
import { Button, Confirm, Loaded, Panel, Select } from '../ui/kit.tsx';
import { Reach } from '../ui/reach.tsx';
import '../ui/academy.css';

type Data = Routes['getTryouts']['response'];
type Tryout = Data['tryouts'][number];
type Candidate = Tryout['candidates'][number];
type Focus = Routes['holdTryout']['body']['focus'];
type Reaching = Data['reaches'][number]['reach'];
const FOCUS: readonly Focus[] = ['any', 'goalkeeper', 'defence', 'midfield', 'attack'];

/** A peneira custa dinheiro e só se repete depois de um prazo: por isso pede confirmação. */
function Hold({ clubId, d, reload }: { clubId: string; d: Data; reload: () => Promise<void> }) {
  const { i18n, say } = useUi();
  const { t } = i18n;
  const [focus, setFocus] = useState<Focus>('any'), [asking, ask] = useState(false), { busy, error, run, clear } = useAction();
  // O usual é a regional; o preço de cada alcance vem do servidor.
  const [chosen, pick] = useState<Reaching>('regional'), at = d.reaches.find((x) => x.reach === chosen) ?? d.reaches[0]!, picked = at.reach;
  const ready = d.nextOn <= d.currentDay, close = () => { ask(false); clear(); };
  const confirm = async () => {
    if (await run(async (call) => { try { await call('holdTryout', { params: { clubId }, body: { focus, reach: picked, costCents: at.costCents } }); } finally { await reload(); } })) { say(t('tryout.held')); close(); }
  };
  return (
    <Panel title={t('tryout.title')}>
      <p>{t('tryout.explain')}</p>
      <dl className="facts"><div><dt>{t('tryout.when')}</dt><dd>{ready ? t('tryout.today') : i18n.day(d.nextOn)}</dd></div></dl>
      {!d.canScout ? <p className="hint">{t('tryout.readOnly')}</p> : ready && (
        <>
          <Select label={t('tryout.focus')} value={focus} options={FOCUS.map((f) => [f, t(`tryout.focus.${f}`)] as const)} onChange={setFocus} />
          <fieldset className="hosts"><legend>{t('tryout.reach')}</legend>{d.reaches.map((x) => (
            <label key={x.reach}>
              <input type="radio" name="reach" value={x.reach} checked={picked === x.reach} onChange={() => { pick(x.reach); clear(); }} />
              <span><span>{t(`tryout.reach.${x.reach}`)}</span><strong>{i18n.money(x.costCents)}</strong><span className="hint">{t(`tryout.reach.${x.reach}.hint`, { n: x.group })}</span></span>
            </label>
          ))}</fieldset>
          <div className="actions"><Button kind="primary" onClick={() => ask(true)}>{t('tryout.hold')}</Button></div>
        </>
      )}
      {asking && <Confirm title={t('tryout.ask')} action={t('tryout.hold')} busy={busy} error={error} onConfirm={() => void confirm()} onClose={close}><p>{t('tryout.pay', { value: i18n.price(at.costCents), focus: t(`tryout.focus.${focus}`), reach: t(`tryout.reach.${picked}`).toLocaleLowerCase(i18n.locale) })}</p></Confirm>}
    </Panel>
  );
}

function Boys({ clubId, x, canScout, today, reload }: { clubId: string; x: Tryout; canScout: boolean; today: string; reload: () => Promise<unknown> }) {
  const { i18n, say } = useUi();
  const { t } = i18n;
  const club = useClubLook(), [who, pick] = useState<Candidate | null>(null), { busy, error, run, clear } = useAction();
  const open = canScout && x.signsLeft > 0 && today <= x.closesOn, close = () => { pick(null); clear(); };
  const sign = async () => {
    if (await run(async (call) => { await call('signCandidate', { params: { clubId, tryoutId: x.id, number: String(who!.number) } }); await reload(); })) { say(t('tryout.signed', { player: who!.name })); close(); }
  };
  const list = [...x.candidates].sort((a, b) => b.potential.low + b.potential.high - a.potential.low - a.potential.high || a.number - b.number);
  return (
    <>
      <ul className="prospects">{list.map((c) => (
        <li key={c.number} className="prospect">
          <div className="prospect-who"><Jersey id={`${x.id}-${c.number}`} name={c.name} club={club} keeper={c.position === 'GK'} /><div><h3>{c.playerId ? <Link to={href.player(c.playerId)}>{c.name}</Link> : c.name}</h3><p><Position code={c.position} /> {t('tryout.who', { age: c.age, cm: c.heightCm, foot: t(`tryout.foot.${c.preferredFoot}`) })}</p></div></div>
          <Reach level={null} seen={c.level} range={c.potential} />
          <div className="prospect-end"><p className="hint">{t('tryout.wage', { value: i18n.money(c.wageCentsMonth) })}</p>{c.playerId && <strong>{t('tryout.taken')}</strong>}{open && !c.playerId && <Button aria-label={`${t('tryout.sign')}: ${c.name}`} onClick={() => pick(c)}>{t('tryout.sign')}</Button>}</div>
        </li>
      ))}</ul>
      {who && <Confirm title={t('tryout.signTitle', { player: who.name })} action={t('tryout.sign')} busy={busy} error={error} onConfirm={() => void sign()} onClose={close}><p>{t('tryout.signText', { value: i18n.price(who.wageCentsMonth) })}</p></Confirm>}
    </>
  );
}

export function TryoutsPanel({ clubId, onSigned }: { clubId: string; onSigned: () => Promise<unknown> }) {
  const { i18n } = useUi();
  const { t } = i18n;
  const query = useQuery('getTryouts', { params: { clubId } }, WORLD_REFRESH), reload = () => Promise.all([query.reload(), onSigned()]);
  return (
    <Loaded query={query}>{(d) => {
      const [last, ...older] = d.tryouts;
      return (
        <div className="stack">
          <Hold clubId={clubId} d={d} reload={query.reload} />
          {last && (
            <Panel title={t('tryout.of', { day: i18n.day(last.heldOn) })} aside={<p className="hint">{t(`tryout.focus.${last.focus}`)}, {t(`tryout.reach.${last.reach}`).toLocaleLowerCase(i18n.locale)}</p>}>
              <p className="hint">{t('tryout.guess')}</p>
              <p role="status">{d.currentDay > last.closesOn ? t('tryout.closed') : last.signsLeft === 0 ? t('tryout.full') : t('tryout.left', { n: last.signsLeft, day: i18n.day(last.closesOn) })}</p>
              <Boys clubId={clubId} x={last} canScout={d.canScout} today={d.currentDay} reload={reload} />
            </Panel>
          )}
          {older.length > 0 && <Panel title={t('tryout.older')}>{older.map((x) => <details key={x.id}><summary>{t('tryout.olderOne', { day: i18n.day(x.heldOn), focus: `${t(`tryout.focus.${x.focus}`)}, ${t(`tryout.reach.${x.reach}`).toLocaleLowerCase(i18n.locale)}`, n: x.candidates.filter((c) => c.playerId).length })}</summary><Boys clubId={clubId} x={x} canScout={false} today={d.currentDay} reload={reload} /></details>)}</Panel>}
        </div>
      );
    }}</Loaded>
  );
}
