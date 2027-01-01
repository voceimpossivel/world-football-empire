import { useState } from 'react';
import { ApiError, type FailureCode } from '../api/client.ts';
import type { Routes } from '../api/v1.gen.ts';
import { Link, useUi } from '../app/context.tsx';
import { useAction, useQuery } from '../app/data.ts';
import { POSITIONS } from '../app/game.ts';
import { WORLD_REFRESH } from '../app/me.tsx';
import { ClubName, Position } from '../ui/club.tsx';
import { Button, Confirm, Empty, Loaded, Notice, Panel, Select, useErrorText } from '../ui/kit.tsx';
import '../ui/academy.css';
import '../ui/stats.css';
import { href } from '../app/paths.ts';
import { Jersey } from '../ui/athlete.tsx';
import { MarketCard } from './market-card.tsx';
import { PayrollWarning } from './transfers.tsx';

type Market = Routes['getLoanMarket']['response'];
type Guest = Market['athletes'][number];
type Asked = Market['asked'][number];
const PAGE = 6;

/** Do caixa sai o salário inteiro, todo mês; a parte do dono entra de uma vez, no dia do acordo. Sem centavos, como no resto do jogo. */
function useTerms(): (x: Guest) => string | null {
  const { i18n } = useUi();
  return (x) => (x.theyPayCents === '0' ? null : i18n.t('borrow.theyPay', { value: i18n.money(x.theyPayCents), net: i18n.money(x.wePayCentsMonth) }));
}

/** O dono é outra pessoa: aqui só sai o pedido, e nada muda até ela aceitar. */
function Ask({ clubId, x, reload, onClose }: { clubId: string; x: Guest; reload: () => Promise<unknown>; onClose: () => void }) {
  const { i18n, say } = useUi();
  const { t } = i18n;
  const terms = useTerms()(x), { busy, error, run } = useAction(), who = { player: x.player.name, club: x.owner.name };
  const confirm = async () => {
    let until = '';
    const ok = await run(async (call) => {
      try { until = (await call('askLoan', { params: { clubId, playerId: x.player.id }, body: { ownerClubId: x.owner.id } })).answerUntil; }
      catch (e) { if (e instanceof ApiError) await reload(); throw e; }
      await reload();
    });
    if (ok) { say(t('ask.sent', { ...who, day: i18n.day(until) })); onClose(); }
  };
  return (
    <Confirm title={t('ask.title', who)} action={t('ask.action')} busy={busy} error={error} onConfirm={() => void confirm()} onClose={onClose}>
      <p>{t('ask.explain', who)}</p>
      <p>{t('borrow.wage', { value: i18n.money(x.wageCentsMonth) })}{terms && ` ${terms}`}</p>
    </Confirm>
  );
}

/** O que já pedi a outras pessoas, e a resposta que veio. */
function Sent({ asked, today, untitled }: { asked: Asked[]; today: string; untitled?: boolean }) {
  const { i18n } = useUi();
  const { t } = i18n;
  return (
    <section className="career-part">{!untitled && <h3>{t('ask.sentTitle')}</h3>}
      <ul className="prospects">{asked.map((x) => (
        <li key={x.requestId} className="prospect">
          <div className="prospect-who">
            <Jersey id={x.player.id} name={x.player.name} club={x.owner} keeper={x.player.position === 'GK'} />
            <div><h3><Link to={href.player(x.player.id)}>{x.player.name}</Link></h3><p><Position code={x.player.position} /> {t('transfers.years', { n: x.player.age })}</p></div>
          </div>
          <p className="loan-at"><ClubName club={x.owner} /></p>
          <p className={x.declined || x.answerUntil < today ? 'hint out' : 'hint'}>{x.declined ? t('ask.declined') : x.answerUntil < today ? t('ask.expired', { day: i18n.day(x.answerUntil) }) : t('ask.waiting', { day: i18n.day(x.answerUntil) })}{!x.declined && x.holdUntil && ` ${t('transfers.hold', { when: i18n.dateTime(x.holdUntil) })}`}</p>
        </li>
      ))}</ul>
    </section>
  );
}

/** Os meus pedidos de empréstimo, também junto das propostas. Sem pedido, não ocupa a tela. */
export function LoanAsks({ clubId }: { clubId: string }) {
  const { i18n: { t } } = useUi();
  const d = useQuery('getLoanMarket', { params: { clubId } }, WORLD_REFRESH).data;
  return d?.asked.length ? <Panel title={t('ask.sentTitle')}><Sent untitled asked={d.asked} today={d.currentDay} /></Panel> : null;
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
    if (ok) { say(t('borrow.done', { ...who, day: i18n.day(d.startsOn), wage: i18n.money(x.wePayCentsMonth) })); onClose(); }
  };
  return (
    <Confirm title={t('borrow.takeTitle', who)} action={t('borrow.take')} busy={busy} error={error} onConfirm={() => void confirm()} onClose={onClose}>
      <p>{t('borrow.dates', { from: i18n.day(d.startsOn), to: i18n.day(d.endsOn) })}</p>
      <p>{t('borrow.wage', { value: i18n.money(x.wageCentsMonth) })}{terms && ` ${terms}`}</p>
      <p>{t('borrow.recall')}</p>
      <PayrollWarning clubId={clubId} wage={x.wePayCentsMonth} />
    </Confirm>
  );
}

/** Atletas que outros clubes emprestariam a este. Quem oferece e em que condições é conta do servidor. */
export function LoanMarket({ clubId, onDone }: { clubId: string; onDone: () => Promise<unknown> }) {
  const { i18n } = useUi();
  const { t } = i18n;
  const query = useQuery('getLoanMarket', { params: { clubId } }, WORLD_REFRESH), text = useErrorText(), terms = useTerms();
  const [position, setPosition] = useState(''), [many, setMany] = useState(PAGE), [theirs, setTheirs] = useState(PAGE), [taking, take] = useState<Guest | null>(null), [asking, ask] = useState<Guest | null>(null);
  const done = async () => { await Promise.all([query.reload(), onDone()]); };
  return (
    <Panel title={t('borrow.title')}>
      <Loaded query={query}>{(d) => {
        const all = [...d.askable, ...d.athletes], has = POSITIONS.filter((p) => all.some((x) => x.player.position === p)), match = (x: Guest) => !position || x.player.position === position, shown = d.athletes.filter(match), people = d.askable.filter(match);
        const card = (x: Guest, label: string, act: (x: Guest) => void) => {
          const say = terms(x);
          return <MarketCard key={x.player.id} player={{ ...x.player, level: x.level, year: x.year, secondaryPositions: x.secondaryPositions, preferredFoot: x.preferredFoot, heightCm: x.heightCm }} club={x.owner} from={<ClubName club={x.owner} />} price={[t('borrow.price'), i18n.money(x.wageCentsMonth)]} note={{ good: true, text: say ? `${t(`borrow.role.${x.role}`)}. ${say}` : t(`borrow.role.${x.role}`) }}
            action={d.canManage && !d.blocked && <Button kind="primary" aria-label={`${label}: ${x.player.name}, ${x.owner.name}`} onClick={() => act(x)}>{label}</Button>} />;
        };
        return (
          <>
            <p className="hint">{t('borrow.hint', { to: i18n.day(d.endsOn) })}</p>
            {d.blocked && <Notice kind="info"><p>{text(new ApiError(d.blocked.code as FailureCode, { fields: d.blocked.fields }))}</p></Notice>}
            {!d.athletes.length && !d.askable.length && !d.asked.length && !d.blocked && <Empty title={t('borrow.none')}><p>{t('borrow.noneHint')}</p></Empty>}
            {has.length > 1 && <Select label={t('borrow.position')} value={position} options={[['', t('transfers.any')], ...has.map((p) => [p as string, i18n.code('position', p)] as const)]} onChange={(p) => { setPosition(p); setMany(PAGE); setTheirs(PAGE); }} />}
            {d.asked.length > 0 && <Sent asked={d.asked} today={d.currentDay} />}
            {people.length > 0 && <section className="career-part"><h3>{t('ask.people')}</h3><p className="hint">{t('ask.peopleHint')}</p><ul className="market">{people.slice(0, theirs).map((x) => card(x, t('ask.action'), ask))}</ul>{people.length > theirs && <div className="actions"><Button onClick={() => setTheirs((n) => n + PAGE)}>{t('borrow.more', { n: people.length - theirs })}</Button></div>}</section>}
            {shown.length > 0 && <ul className="market">{shown.slice(0, many).map((x) => card(x, t('borrow.take'), take))}</ul>}
            {shown.length > many && <div className="actions"><Button onClick={() => setMany((n) => n + PAGE)}>{t('borrow.more', { n: shown.length - many })}</Button></div>}
            {asking && <Ask clubId={clubId} x={d.askable.find((x) => x.player.id === asking.player.id) ?? asking} reload={query.reload} onClose={() => ask(null)} />}
            {taking && <Take clubId={clubId} x={d.athletes.find((x) => x.player.id === taking.player.id) ?? taking} d={d} reload={query.reload} onDone={done} onClose={() => take(null)} />}
          </>
        );
      }}</Loaded>
    </Panel>
  );
}
