import { useState } from 'react';
import { ApiError, type FailureCode } from '../api/client.ts';
import type { Routes } from '../api/v1.gen.ts';
import { useUi } from '../app/context.tsx';
import { useAction, useQuery } from '../app/data.ts';
import { POSITIONS } from '../app/game.ts';
import { WORLD_REFRESH } from '../app/me.tsx';
import { ClubName } from '../ui/club.tsx';
import { Button, Confirm, Empty, Loaded, Notice, Panel, Select, useErrorText } from '../ui/kit.tsx';
import { MarketCard } from './market-card.tsx';

type Market = Routes['getLoanMarket']['response'];
type Guest = Market['athletes'][number];
const PAGE = 6;

/** Do caixa sai o salário inteiro, todo mês; a parte do dono entra de uma vez, no dia do acordo. */
function useTerms(): (x: Guest) => string | null {
  const { i18n } = useUi();
  return (x) => (x.theyPayCents === '0' ? null : i18n.t('borrow.theyPay', { value: i18n.price(x.theyPayCents), net: i18n.price(x.wePayCentsMonth) }));
}

function Take({ clubId, x, d, reload, onDone, onClose }: { clubId: string; x: Guest; d: Market; reload: () => Promise<unknown>; onDone: () => Promise<unknown>; onClose: () => void }) {
  const { i18n, say } = useUi();
  const { t } = i18n;
  const terms = useTerms()(x), { busy, error, run } = useAction(), who = { player: x.player.name, club: x.owner.name };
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
      <p>{t('borrow.wage', { value: i18n.price(x.wageCentsMonth) })}{terms && ` ${terms}`}</p>
      <p>{t('borrow.recall')}</p>
    </Confirm>
  );
}

/** Atletas que clubes de reputação igual ou maior emprestariam a este. Quem oferece e em que condições é conta do servidor. */
export function LoanMarket({ clubId, onDone }: { clubId: string; onDone: () => Promise<unknown> }) {
  const { i18n } = useUi();
  const { t } = i18n;
  const query = useQuery('getLoanMarket', { params: { clubId } }, WORLD_REFRESH), text = useErrorText(), terms = useTerms();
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
            {has.length > 1 && <Select label={t('borrow.position')} value={position} options={[['', t('transfers.any')], ...has.map((p) => [p as string, i18n.code('position', p)] as const)]} onChange={(p) => { setPosition(p); setMany(PAGE); }} />}
            {shown.length > 0 && <ul className="market">{shown.slice(0, many).map((x) => {
              const say = terms(x);
              return <MarketCard key={x.player.id} player={{ ...x.player, level: x.level, year: x.year, secondaryPositions: x.secondaryPositions, preferredFoot: x.preferredFoot, heightCm: x.heightCm }} club={x.owner} from={<ClubName club={x.owner} />} price={[t('borrow.price'), i18n.price(x.wageCentsMonth)]} note={say ? { good: true, text: say } : undefined}
                action={d.canManage && !d.blocked && <Button kind="primary" aria-label={`${t('borrow.take')}: ${x.player.name}, ${x.owner.name}`} onClick={() => take(x)}>{t('borrow.take')}</Button>} />;
            })}</ul>}
            {shown.length > many && <div className="actions"><Button onClick={() => setMany((n) => n + PAGE)}>{t('borrow.more', { n: shown.length - many })}</Button></div>}
            {taking && <Take clubId={clubId} x={d.athletes.find((x) => x.player.id === taking.player.id) ?? taking} d={d} reload={query.reload} onDone={done} onClose={() => take(null)} />}
          </>
        );
      }}</Loaded>
    </Panel>
  );
}
