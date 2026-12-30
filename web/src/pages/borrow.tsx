import { useState } from 'react';
import { ApiError, type FailureCode } from '../api/client.ts';
import type { Routes } from '../api/v1.gen.ts';
import { Link, useUi } from '../app/context.tsx';
import { useAction, useQuery } from '../app/data.ts';
import { POSITIONS } from '../app/game.ts';
import { WORLD_REFRESH } from '../app/me.tsx';
import { href } from '../app/paths.ts';
import { Jersey } from '../ui/athlete.tsx';
import { ClubName, Position } from '../ui/club.tsx';
import { Button, Confirm, Empty, Loaded, Notice, Panel, Select, useErrorText } from '../ui/kit.tsx';
import '../ui/academy.css';

type Market = Routes['getLoanMarket']['response'];
type Guest = Market['athletes'][number];
const PAGE = 6;

function Terms({ x }: { x: Guest }) {
  const { i18n } = useUi();
  const { t } = i18n;
  return <>{t(x.wePayCentsMonth === '0' ? 'borrow.free' : 'borrow.wePay', { value: i18n.price(x.wePayCentsMonth) })}{x.theyPayCents !== '0' && ` ${t('borrow.theyPay', { value: i18n.price(x.theyPayCents) })}`}</>;
}

function Take({ clubId, x, d, reload, onDone, onClose }: { clubId: string; x: Guest; d: Market; reload: () => Promise<unknown>; onDone: () => Promise<unknown>; onClose: () => void }) {
  const { i18n, say } = useUi();
  const { t } = i18n;
  const { busy, error, run } = useAction(), who = { player: x.player.name, club: x.owner.name };
  const confirm = async () => {
    const ok = await run(async (call) => {
      // Oferta que mudou ou acabou: relê a lista por trás do diálogo, e o motivo fica à vista.
      try { await call('borrowPlayer', { params: { clubId, playerId: x.player.id }, body: { ownerClubId: x.owner.id, theyPayCents: x.theyPayCents } }); }
      catch (e) { if (e instanceof ApiError) await reload(); throw e; }
      await onDone();
    });
    if (ok) { say(t('borrow.done', { ...who, day: i18n.day(d.startsOn) })); onClose(); }
  };
  return (
    <Confirm title={t('borrow.takeTitle', who)} action={t('borrow.take')} busy={busy} error={error} onConfirm={() => void confirm()} onClose={onClose}>
      <p>{t('borrow.dates', { from: i18n.day(d.startsOn), to: i18n.day(d.endsOn) })}</p>
      <p><Terms x={x} /></p>
      <p>{t('borrow.recall')}</p>
    </Confirm>
  );
}

/** Atletas que clubes de reputação igual ou maior emprestariam a este. Quem oferece e em que condições é conta do servidor. */
export function LoanMarket({ clubId, onDone }: { clubId: string; onDone: () => Promise<unknown> }) {
  const { i18n } = useUi();
  const { t } = i18n;
  const query = useQuery('getLoanMarket', { params: { clubId } }, WORLD_REFRESH), text = useErrorText();
  const [position, setPosition] = useState(''), [many, setMany] = useState(PAGE), [taking, take] = useState<Guest | null>(null);
  const done = async () => { await Promise.all([query.reload(), onDone()]); };
  return (
    <Panel title={t('borrow.title')}>
      <Loaded query={query}>{(d) => {
        const has = POSITIONS.filter((p) => d.athletes.some((x) => x.player.position === p)), shown = d.athletes.filter((x) => !position || x.player.position === position);
        return (
          <>
            <p className="hint">{t('borrow.hint', { to: i18n.day(d.endsOn) })}</p>
            {d.blocked && <Notice kind="info"><p>{text(new ApiError(d.blocked.code as FailureCode, { fields: d.blocked.fields }))}</p></Notice>}
            {!d.athletes.length && !d.blocked && <Empty title={t('borrow.none')}><p>{t('borrow.noneHint')}</p></Empty>}
            {has.length > 1 && <Select label={t('free.position')} value={position} options={[['', t('transfers.any')], ...has.map((p) => [p as string, i18n.code('position', p)] as const)]} onChange={(p) => { setPosition(p); setMany(PAGE); }} />}
            {shown.length > 0 && <ul className="prospects">{shown.slice(0, many).map((x) => (
              <li key={x.player.id} className="prospect">
                <div className="prospect-who">
                  <Jersey id={x.player.id} name={x.player.name} club={x.owner} keeper={x.player.position === 'GK'} />
                  <div><h3><Link to={href.player(x.player.id)}>{x.player.name}</Link></h3><p><Position code={x.player.position} /> {t('transfers.years', { n: x.player.age })}</p></div>
                </div>
                <p className="loan-at"><ClubName club={x.owner} /></p>
                <dl className="prospect-facts">
                  <div><dt>{t('transfers.level')}</dt><dd>{t('player.between', { low: x.level.low, high: x.level.high })}</dd></div>
                  <div><dt>{t('borrow.role')}</dt><dd>{t(`loan.role.${x.role}`)}</dd></div>
                </dl>
                <p className="prospect-say"><Terms x={x} /></p>
                {d.canManage && !d.blocked && <div className="actions"><Button kind="primary" aria-label={`${t('borrow.take')}: ${x.player.name}, ${x.owner.name}`} onClick={() => take(x)}>{t('borrow.take')}</Button></div>}
              </li>
            ))}</ul>}
            {shown.length > many && <div className="actions"><Button onClick={() => setMany((n) => n + PAGE)}>{t('borrow.more', { n: shown.length - many })}</Button></div>}
            {taking && <Take clubId={clubId} x={taking} d={d} reload={query.reload} onDone={done} onClose={() => take(null)} />}
          </>
        );
      }}</Loaded>
    </Panel>
  );
}
