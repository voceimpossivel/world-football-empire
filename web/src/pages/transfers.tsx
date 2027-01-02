import { useEffect, useState, type FormEvent } from 'react';
import { levelOf } from '../app/academy.ts';
import type { Routes } from '../api/v1.gen.ts';
import { ApiError } from '../api/client.ts';
import { Link, useUi } from '../app/context.tsx';
import { useAction, usePages, useQuery } from '../app/data.ts';
import { SCOPES, capsOf, centsOf, type Scope, payrollOver } from '../app/game.ts';
import { WORLD_REFRESH, useMe } from '../app/me.tsx';
import { href } from '../app/paths.ts';
import { useWorlds } from '../app/worlds.tsx';
import { Jersey } from '../ui/athlete.tsx';
import { ClubName, Position, useClubLook } from '../ui/club.tsx';
import { LoanAsks, LoanMarket } from './borrow.tsx';
import { LoanRequests } from './loans.tsx';
import { PreContractDeals, PreContractTargets, PreOffer } from './pre-contracts.tsx';
import { FreeAgents } from './free-agents.tsx';
import { StakeOffers, StakesButton } from './stakes.tsx';
import { MarketCard, SortBy, SORTS, type Sort } from './market-card.tsx';
import { MarketTabs, PositionChips, Steps, type MarketTab } from './market-tabs.tsx';
import { Button, Check, Confirm, Dialog, Empty, Failure, Field, Filters, Loaded, More, Notice, Panel, Select, useErrorText } from '../ui/kit.tsx';

type Negotiation = Routes['getTransfers']['response']['negotiations'][number];
type Market = Routes['getTransfers']['response'];
type Proposal = Routes['proposeTransfer']['body'];
type Answer = Routes['answerTransfer']['body'];
/** O que a tela da proposta precisa saber do atleta. */
export interface Target { id: string; name: string; club: string; guide?: string; /** Salário que basta para ele aceitar hoje. */ wage?: string; /** Ele não vem por salário nenhum: a proposta nem sai. */ refuses?: 'ambition' | 'money'; position?: string; level?: { low: number; high: number }; /** Multa rescisória; nula em clube de pessoa. */ clause?: string | null }

export const SEASONS = ['1', '2', '3', '4', '5'] as const;
const CATEGORIES = ['men_first', 'men_u20', 'men_u17'] as const;
export const mine = (n: Negotiation) => n.state === 'open' && n.awaiting === n.role;

const SHARES = [0, 10, 20, 30, 40, 50] as const;
/** Quanto da próxima venda fica com quem vende agora. */
function ShareField({ value, selling, profit, onChange, onProfit }: { value: string; selling: boolean; profit: boolean; onChange: (v: string) => void; onProfit: (v: boolean) => void }) {
  const { i18n: { t } } = useUi();
  const options = [...new Set([...SHARES.map(String), value])].sort((a, b) => Number(a) - Number(b));
  return (
    <>
      <Select label={t(selling ? 'transfers.sellOn.keep' : 'transfers.sellOn.give')} hint={t(selling ? 'transfers.sellOn.keepHint' : 'transfers.sellOn.giveHint')} value={value} options={options.map((n) => [n, n === '0' ? t('transfers.sellOn.none') : `${n}%`] as const)} onChange={onChange} />
      {value !== '0' && <Select label={t('transfers.sellOn.basis')} value={profit ? 'profit' : 'total'} options={(['total', 'profit'] as const).map((b) => [b, t(`transfers.sellOn.${b}`)] as const)} onChange={(v) => onProfit(v === 'profit')} />}
    </>
  );
}
/** " e 20% da próxima venda", ou nada. */
function useShare() {
  const { i18n: { t } } = useUi();
  return (pct: number, profit = false) => (pct ? ` ${t(profit ? 'transfers.sellOn.plusProfit' : 'transfers.sellOn.plus', { pct })}` : '');
}

/** O que mudaria a resposta do clube, por motivo de recusa. */
const CHANGES: Record<string, string> = { fee_too_low: 'transfers.change.fee_too_low', fee_too_high: 'transfers.change.fee_too_high', key_player: 'transfers.change.key_player', wage: 'transfers.change.wage', window_closed: 'transfers.change.window_closed' };

export function MoneyField({ label, hint, value, onChange }: { label: string; hint?: string; value: string; onChange: (v: string) => void }) {
  const { i18n } = useUi();
  const cents = centsOf(value);
  return <Field label={label} inputMode="numeric" autoComplete="off" value={value} onChange={(e) => onChange(e.target.value)} hint={[hint, cents ? i18n.t('transfers.reads', { value: i18n.price(cents) }) : i18n.t('transfers.whole')].filter(Boolean).join(' ')} error={value && !cents ? i18n.t('transfers.badValue') : undefined} />;
}
export const whole = (cents: string) => cents.slice(0, -2);

/** O que o outro lado acabou de dizer, em uma ou duas frases. Nulo: ainda não respondeu (clube de pessoa). */
function useOutcome() {
  const { i18n } = useUi();
  const { t } = i18n;
  const share = useShare();
  return (n: Negotiation): string | null => {
    const club = n.counterpart.name, parts: string[] = [];
    if (n.state === 'open' && n.awaiting !== n.role) return null;
    if (talking(n)) parts.push(n.talk!.round > 1 ? t('transfers.talk.again', { player: n.player.name, wage: i18n.price(n.talk!.ask!.wageCentsMonth), n: n.talk!.ask!.seasons, signing: i18n.price(n.talk!.ask!.signingCents) }) : t('transfers.talk.agreed', { player: n.player.name, value: i18n.price(n.feeCents) }));
    else if (n.state === 'open') parts.push(t('transfers.reply.counter', { club, value: `${i18n.price(n.feeCents)}${share(n.sellOnPct, n.sellOnProfit)}` }));
    else if (n.state === 'completed') parts.push(t(n.role === 'buyer' ? 'transfers.reply.done' : 'transfers.reply.sold', { player: n.player.name }));
    else {
      const last = n.history.at(-1);
      parts.push(t('transfers.ended', { state: i18n.code('transfers.state', n.state), reason: n.closeReason ? i18n.code('transfers.reason', n.closeReason) : '–' }));
      // Na recusa do atleta, o histórico diz quanto o convenceria.
      if (last?.side === 'player' && last.kind === 'reject' && last.wageCentsMonth && n.closeReason === 'wage') parts.push(t('transfers.talk.wanted', { value: i18n.price(last.wageCentsMonth) }));
    }
    if (n.blockedUntil && n.role === 'buyer') parts.push(t('transfers.blocked', { club, day: i18n.day(n.blockedUntil) }));
    return parts.join(' ');
  };
}

/** Os clubes acertaram e falta o contrato: o que o empresário pede e o que o comprador oferece. */
export const talking = (n: Negotiation) => mine(n) && !!n.talk?.ask;
function Talk({ clubId, n, send, busy, error, onClose }: { clubId: string; n: Negotiation; send: (a: Answer) => void; busy: boolean; error: unknown; onClose: () => void }) {
  const { i18n } = useUi();
  const { t } = i18n;
  const { wages: room, ready } = useMeans(clubId), now = n.talk!.currentWageCentsMonth;
  const ask = n.talk!.ask!;
  const [wage, setWage] = useState(whole(ask.wageCentsMonth)), [seasons, setSeasons] = useState(String(ask.seasons)), [signing, setSigning] = useState(whole(ask.signingCents) || '0');
  // Campo não mexido vale o pedido inteiro, inclusive a parte menor que uma unidade; luvas podem ser zero.
  const keep = (text: string, now: string) => (text === (whole(now) || '0') ? now : text.trim() === '0' ? '0' : centsOf(text));
  const wageCentsMonth = keep(wage, ask.wageCentsMonth), signingCents = keep(signing, ask.signingCents);
  const agent = wageCentsMonth ? String((BigInt(wageCentsMonth) * BigInt(12 * Number(seasons) * n.talk!.agentPct)) / 100n) : null;
  // Parcelado, hoje sai só a primeira parte.
  const times = BigInt(n.plan?.installments ?? 1), first = times === 1n ? BigInt(n.feeCents) : (BigInt(n.feeCents) / times / 100n) * 100n;
  const total = agent && signingCents ? String(first + BigInt(signingCents) + BigInt(agent)) : null;
  return (
    <Dialog title={t('transfers.talk.title', { player: n.player.name })} onClose={onClose}>
      <form className="stack" onSubmit={(e) => { e.preventDefault(); if (wageCentsMonth && wageCentsMonth !== '0' && signingCents) send({ version: n.version, action: 'terms', wageCentsMonth, seasons: Number(seasons), signingCents }); }}>
        <p>{t(String(ask.wageCentsMonth) === String(n.wageCentsMonth) ? 'transfers.talk.accepts' : 'transfers.talk.asks', { wage: i18n.price(ask.wageCentsMonth), n: ask.seasons, signing: i18n.price(ask.signingCents) })} {t('transfers.talk.round', { n: n.talk!.round })}</p>
        {/* O que se olha antes de oferecer: quanto ele ganha hoje e o que ainda cabe na folha. */}
        {!!n.talk!.rivals && <p className="hint">{t('transfers.talk.rivals', { n: n.talk!.rivals })}</p>}
        {n.talk!.previousAsk && n.talk!.previousAsk.wageCentsMonth !== String(n.talk!.ask!.wageCentsMonth) && <p className="hint">{t(Number(n.talk!.previousAsk.wageCentsMonth) > Number(n.talk!.ask!.wageCentsMonth) ? 'transfers.talk.lowered' : 'transfers.talk.raised', { from: i18n.price(n.talk!.previousAsk.wageCentsMonth), to: i18n.price(n.talk!.ask!.wageCentsMonth) })}</p>}
        {n.talk!.previousAsk && n.talk!.previousAsk.contractUntil.slice(0, 4) !== n.talk!.previousAsk.contractUntilNow.slice(0, 4) && <p className="hint">{t('transfers.talk.untilMoved', { from: n.talk!.previousAsk.contractUntil.slice(0, 4), to: n.talk!.previousAsk.contractUntilNow.slice(0, 4) })}</p>}
        <dl className="money-now">{now && <div><dt>{t('transfers.talk.now')}</dt><dd>{t('market.perMonth', { value: i18n.price(now) })}</dd></div>}{ready && <div><dt>{t(room ? 'market.wages' : 'market.payroll')}</dt><dd>{room ? t('market.perMonth', { value: i18n.money(room) }) : t('market.noRoom')}</dd></div>}</dl>
        <MoneyField label={t('transfers.wage')} value={wage} onChange={setWage} />
        {room && wageCentsMonth && BigInt(wageCentsMonth) > BigInt(room) && <Notice kind="warn"><p>{t('transfers.talk.overBy', { missing: i18n.price(String(BigInt(wageCentsMonth) - BigInt(room))) })}</p></Notice>}
        {ready && !room && <Notice kind="warn"><p>{t('transfers.talk.noRoom', { missing: i18n.price(wageCentsMonth ?? '0') })}</p></Notice>}
        <Select label={t('transfers.seasons')} value={seasons} options={SEASONS.map((s) => [s, s] as const)} onChange={setSeasons} />
        <MoneyField label={t('transfers.talk.signing')} hint={t('transfers.talk.signingHint')} value={signing} onChange={setSigning} />
        {total && <dl className="money-now"><div><dt>{t('transfers.talk.firstPart')}</dt><dd>{i18n.price(String(first))}</dd></div>{signingCents !== '0' && <div><dt>{t('transfers.talk.signing')}</dt><dd>{i18n.price(signingCents ?? "0")}</dd></div>}<div><dt>{t('transfers.talk.agent', { pct: n.talk!.agentPct })}</dt><dd>{i18n.price(agent!)}</dd></div><div><dt>{t('transfers.talk.total')}</dt><dd>{i18n.price(total)}</dd></div></dl>}
        <Failure error={error} />
        <div className="actions"><Button type="submit" kind="primary" busy={busy} disabled={!wageCentsMonth || wageCentsMonth === '0' || !signingCents}>{t('transfers.talk.send')}</Button><Button onClick={onClose}>{t('transfers.reply.later')}</Button></div>
      </form>
    </Dialog>
  );
}

/** Antes de comprar: ele seria titular? Compara a estimativa dos observadores com o melhor do principal na mesma posição. */
function Starter({ clubId, position, level }: { clubId: string; position: string; level: { low: number; high: number } }) {
  const team = useQuery('getClub', { params: { clubId } }).data?.teams.find((x) => x.category === 'men_first')?.id;
  return team ? <StarterOf teamId={team} position={position} level={level} /> : null;
}
function StarterOf({ teamId, position, level }: { teamId: string; position: string; level: { low: number; high: number } }) {
  const { i18n } = useUi(), { t } = i18n;
  const players = useQuery('getSquad', { params: { teamId } }, WORLD_REFRESH).data?.players;
  if (!players) return null;
  const best = players.filter((p) => p.position === position && !p.injury).flatMap((p) => { const n = levelOf(p); return n === null ? [] : [{ name: p.name, level: Math.round(n) }]; }).sort((a, b) => b.level - a.level)[0];
  const where = i18n.code('position', position);
  const text = !best ? t('transfers.starterNone', { position: where })
    : t(level.low > best.level ? 'transfers.starterYes' : level.high < best.level ? 'transfers.starterNo' : 'transfers.starterMaybe', { position: where, player: best.name, level: best.level });
  return <p className="strong">{text}</p>;
}

/** "Em 3 parcelas anuais; mais 1.000.000 se fizer 20 jogos.", ou nada. */
function usePlanText() {
  const { i18n } = useUi();
  return (p: { installments: number; bonusCents?: string | undefined; bonusGames?: number | undefined } | null | undefined) => (p ? [
    p.installments > 1 && i18n.t('transfers.plan.sayParts', { n: p.installments }),
    !!p.bonusGames && !!p.bonusCents && i18n.t('transfers.plan.sayBonus', { value: i18n.price(p.bonusCents), n: p.bonusGames }),
  ].filter(Boolean).join(' ') : '');
}

/** Primeira proposta por um atleta de outro clube. */
export function Propose({ clubId, target, onClose, onDone }: { clubId: string; target: Target; onClose: () => void; onDone: () => void }) {
  const { i18n, say } = useUi();
  const { t } = i18n;
  const [fee, setFee] = useState(target.guide ? whole(target.guide) : '');
  const [wage, setWage] = useState(target.wage ? whole(target.wage) : '');
  const [seasons, setSeasons] = useState<(typeof SEASONS)[number]>('3');
  const [pct, setPct] = useState('0'), [profit, setProfit] = useState(false);
  const [times, setTimes] = useState('1'), [games, setGames] = useState('0'), [bonus, setBonus] = useState('');
  const bonusCents = games === '0' ? null : centsOf(bonus), plan = { installments: Number(times), ...(bonusCents && { bonusCents, bonusGames: Number(games) }) };
  const planText = usePlanText();
  const [category, setCategory] = useState<Proposal['category']>('men_first');
  const { busy, error, run } = useAction();
  const [reply, setReply] = useState<Negotiation | null>(null), [confirming, setConfirming] = useState(false), outcome = useOutcome();
  const feeCents = centsOf(fee), wageCentsMonth = centsOf(wage), { wages: room, cash, ready } = useMeans(clubId);
  const send = async (e: FormEvent) => {
    e.preventDefault();
    if (!feeCents || !wageCentsMonth) return;
    if (!confirming) return setConfirming(true);
    let after: Negotiation | null = null;
    if (!await run(async (call) => { after = await call('proposeTransfer', { params: { clubId }, body: { playerId: target.id, feeCents, wageCentsMonth, seasons: Number(seasons), category: category ?? 'men_first', sellOnPct: Number(pct), sellOnProfit: profit, ...plan } }); }) || !after) return;
    // Clube do computador responde na hora: a resposta fica na tela até a pessoa fechar.
    if ((after as Negotiation).replyBy || outcome(after)) return setReply(after);
    say(t('transfers.sent', { club: target.club })); onDone();
  };
  if (reply) return <Reply clubId={clubId} first={reply} onDone={onDone} />;
  return (
    <Dialog title={t('transfers.proposeFor', { player: target.name })} onClose={onClose}>
      <form className="stack" onSubmit={(e) => void send(e)}>
        <p>{t('transfers.proposeHint', { club: target.club })}</p>
        {target.refuses ? <><Notice kind="info"><p>{t(`transfers.athlete.${target.refuses}`)}</p></Notice><div className="actions"><Button onClick={onClose}>{t('app.close')}</Button></div></> : <>
          {target.position && target.level && <Starter clubId={clubId} position={target.position} level={target.level} />}
          {/* O que o clube tem, antes de digitar: sem isto a pessoa só descobria errando. */}
          {ready && <dl className="money-now"><div><dt>{t('market.cash')}</dt><dd>{i18n.money(cash ?? '0')}</dd></div><div><dt>{t(room ? 'market.wages' : 'market.payroll')}</dt><dd>{room ? t('market.perMonth', { value: i18n.money(room) }) : t('market.noRoom')}</dd></div></dl>}
          <MoneyField label={t('transfers.fee')} {...(target.guide && { hint: t('transfers.guideHint', { value: i18n.price(target.guide) }) })} value={fee} onChange={(v) => { setFee(v); setConfirming(false); }} />
          {target.clause && <div className="stack"><p className="hint">{t('transfers.clause', { value: i18n.price(target.clause) })}</p><div className="actions"><Button onClick={() => { setFee(String(BigInt(target.clause!) / 100n)); setTimes('1'); setPct('0'); setConfirming(false); }}>{t('transfers.clause.use')}</Button></div></div>}
          <MoneyField label={t('transfers.wage')} hint={`${t('transfers.wageHint')}${target.wage ? ` ${t('transfers.wageEnough', { value: i18n.price(target.wage) })}` : ''}${room ? ` ${t('transfers.wageRoom', { value: i18n.money(room) })}` : ''}`} value={wage} onChange={(v) => { setWage(v); setConfirming(false); }} />
          {target.guide && feeCents && BigInt(feeCents) * 2n < BigInt(target.guide) && <Notice kind="info"><p>{t('transfers.tooLow')}</p></Notice>}
          {cash && feeCents && BigInt(feeCents) / BigInt(times) > BigInt(cash) && <Notice kind="info"><p>{t('transfers.feeOver')}</p></Notice>}
          <PayrollWarning clubId={clubId} wage={wageCentsMonth} fee={feeCents && String(BigInt(feeCents) / BigInt(times))} />
          <ShareField value={pct} profit={profit} selling={false} onChange={(v) => { setPct(v); setConfirming(false); }} onProfit={(v) => { setProfit(v); setConfirming(false); }} />
          <Select label={t('transfers.plan.times')} hint={t('transfers.plan.timesHint')} value={times} options={(['1', '2', '3'] as const).map((n) => [n, n === '1' ? t('transfers.plan.cash') : t('transfers.plan.parts', { n })] as const)} onChange={(v) => { setTimes(v); setConfirming(false); }} />
          <Select label={t('transfers.plan.bonus')} value={games} options={(['0', '10', '20', '30'] as const).map((n) => [n, n === '0' ? t('transfers.plan.none') : t('transfers.plan.games', { n })] as const)} onChange={(v) => { setGames(v); setConfirming(false); }} />
          {games !== '0' && <MoneyField label={t('transfers.plan.bonusValue')} value={bonus} onChange={(v) => { setBonus(v); setConfirming(false); }} />}
          {planText(plan) && <p className="hint">{planText(plan)}</p>}
          <Select label={t('transfers.seasons')} hint={t('transfers.seasonsHint')} value={seasons} options={SEASONS.map((n) => [n, n] as const)} onChange={setSeasons} />
          <Select label={t('transfers.team')} value={category ?? 'men_first'} options={CATEGORIES.map((c) => [c, i18n.code('category', c)] as const)} onChange={setCategory} />
          <Failure error={error} />
          {(!feeCents || !wageCentsMonth) && <p className="hint">{t('transfers.needAmounts')}</p>}
          {confirming && feeCents && wageCentsMonth ? <BuyCheck installments={Number(times)} sellOnPct={Number(pct)} profit={profit} feeCents={feeCents} wageCentsMonth={wageCentsMonth} club={target.club} busy={busy} onBack={() => setConfirming(false)} />
            : <div className="actions"><Button type="submit" kind="primary" busy={busy} disabled={!feeCents || !wageCentsMonth}>{t('transfers.send')}</Button><Button onClick={onClose}>{t('app.cancel')}</Button></div>}
        </>}
      </form>
    </Dialog>
  );
}

/** A resposta do clube, com o que dá para fazer ali mesmo: aceitar, contrapropor ou decidir depois na aba Propostas. */
function Reply({ clubId, first, onDone }: { clubId: string; first: Negotiation; onDone: () => void }) {
  const { i18n } = useUi();
  const { t } = i18n;
  const [n, setN] = useState(first), [countering, setCountering] = useState(false), [terms, setTerms] = useState(false), outcome = useOutcome();
  const { busy, error, run, clear } = useAction();
  const share = useShare();
  // Enquanto o clube do computador pensa, a tela pergunta de tempos em tempos se a resposta saiu.
  const later = useQuery('getTransfers', { params: { clubId }, query: { limit: '50' } }, n.replyBy ? 4000 : undefined).data?.negotiations.find((x) => x.id === n.id);
  useEffect(() => { if (later && later.version > n.version) setN(later); }, [later, n.version]);
  const send = async (a: Answer) => {
    let after: Negotiation | null = null;
    if (!await run(async (call) => { after = await call('answerTransfer', { params: { clubId, negotiationId: n.id }, body: a }); }) || !after) return;
    setN(after);
    setCountering(false);
    setTerms(false);
  };
  if (countering) return <Counter clubId={clubId} n={n} busy={busy} error={error} send={(a) => void send(a)} onClose={() => setCountering(false)} />;
  if (terms && talking(n)) return <Talk clubId={clubId} n={n} busy={busy} error={error} send={(a) => void send(a)} onClose={() => setTerms(false)} />;
  const open = n.state === 'open' && mine(n) && !n.talk;
  return (
    <Dialog title={n.talk && !n.replyBy ? t('transfers.talk.from', { player: n.player.name }) : t(n.replyBy ? 'transfers.sentTitle' : 'transfers.reply.title', { club: n.counterpart.name })} onClose={onDone}>
      <div className="stack">
        <p role="status">{n.replyBy ? t('transfers.replyBy', { club: n.counterpart.name, when: i18n.day(n.replyBy.slice(0, 10)) }) : outcome(n) ?? t('transfers.answered')}</p>
        {n.replyBy && <p className="hint">{t('transfers.replyWait')}</p>}
        {open && n.keepTalkingFeeCents && <Notice kind="info"><p>{t('transfers.acceptBuying', { value: `${i18n.price(n.feeCents)}${share(n.sellOnPct, n.sellOnProfit)}`, club: n.counterpart.name })}</p></Notice>}
        <Failure error={error} />
        <div className="actions">
          {talking(n) ? <>
            <Button kind="primary" onClick={() => { clear(); setTerms(true); }}>{t('transfers.talk.negotiate')}</Button>
            <Button onClick={onDone}>{t('transfers.reply.later')}</Button>
          </> : open ? <>
            <Button kind="primary" busy={busy} onClick={() => void send({ version: n.version, action: 'accept' })}>{t('transfers.acceptFor', { value: i18n.price(n.feeCents) })}</Button>
            <Button onClick={() => { clear(); setCountering(true); }}>{t('transfers.counter')}</Button>
            <Button onClick={onDone}>{t('transfers.reply.later')}</Button>
          </> : <Button kind="primary" onClick={onDone}>{t(n.replyBy ? 'app.close' : 'transfers.reply.ok')}</Button>}
        </div>
      </div>
    </Dialog>
  );
}

/** O último passo antes de mandar um valor que pode fechar o negócio na hora. */
function BuyCheck({ profit, feeCents, sellOnPct, wageCentsMonth, club, busy, onBack, installments = 1 }: { profit: boolean; sellOnPct: number; feeCents: string; wageCentsMonth: string; club: string; busy: boolean; onBack: () => void; installments?: number }) {
  const { i18n } = useUi();
  const { t } = i18n;
  const share = useShare();
  // Parcelado: hoje sai só a primeira parte; o resto fica para os anos seguintes. Mesma conta da conversa.
  const fee = BigInt(feeCents), now = installments > 1 ? (fee / BigInt(installments) / 100n) * 100n : fee, rest = fee - now;
  return (
    <>
      {installments > 1
        ? <Notice kind="info"><p>{t('transfers.confirmParts', { club, now: i18n.price(String(now)), rest: i18n.price(String(rest)), n: installments - 1, wage: i18n.price(wageCentsMonth) })}</p></Notice>
        : <Notice kind="info"><p>{t('transfers.confirmHint', { club, value: `${i18n.price(feeCents)}${share(sellOnPct, profit)}`, wage: i18n.price(wageCentsMonth) })}</p></Notice>}
      <div className="actions"><Button autoFocus type="submit" kind="primary" busy={busy}>{installments > 1 ? t('transfers.confirmBuyNow', { value: i18n.price(String(now)) }) : t('transfers.confirmBuy', { value: i18n.price(feeCents) })}</Button><Button onClick={onBack}>{t('transfers.back')}</Button></div>
    </>
  );
}

/** O que a conversa com o clube do computador ainda aguenta. */
function useLastChance() {
  const { i18n } = useUi();
  return (n: Negotiation) => (n.keepTalkingFeeCents ? i18n.t(rounds(n) < 3 ? 'transfers.keepTalking' : 'transfers.lastWord', { value: i18n.price(n.keepTalkingFeeCents) }) : null);
}

function History({ n }: { n: Negotiation }) {
  const { i18n } = useUi();
  const { t } = i18n;
  return (
    <details><summary>{t('transfers.history')}</summary><ol className="entries">{n.history.map((h, i) => (
      <li key={i}><span>{i18n.day(h.day)}: {i18n.code('transfers.side', h.side)}, {i18n.code('transfers.kind', h.kind)}{h.reason && ` (${i18n.code('transfers.reason', h.reason)})`}</span>
        <span className="num">{i18n.price(h.feeCents)}{h.sellOnPct > 0 && ` ${t(h.sellOnProfit ? 'transfers.sellOn.plusProfit' : 'transfers.sellOn.plus', { pct: h.sellOnPct })}`}{h.wageCentsMonth && `, ${t(h.side === 'player' && h.kind === 'reject' ? 'transfers.wanted' : 'transfers.wageOf', { value: i18n.price(h.wageCentsMonth) })}`}</span></li>
    ))}</ol></details>
  );
}

function Counter({ clubId, n, send, busy, error, onClose }: { clubId: string; n: Negotiation; send: (a: Answer) => void; busy: boolean; error: unknown; onClose: () => void }) {
  const { i18n: { t } } = useUi();
  const [fee, setFee] = useState(whole(n.feeCents));
  const [wage, setWage] = useState(n.wageCentsMonth ? whole(n.wageCentsMonth) : '');
  // Campo não mexido vale o que está na mesa, inclusive a parte menor que uma unidade.
  const keep = (text: string, now: string | null) => (now && text === whole(now) ? now : centsOf(text));
  const feeCents = keep(fee, n.feeCents), wageCentsMonth = keep(wage, n.wageCentsMonth), buying = n.role === 'buyer';
  const [pct, setPct] = useState(String(n.sellOnPct)), [profit, setProfit] = useState(n.sellOnProfit);
  const [confirming, setConfirming] = useState(false), warning = useLastChance()(n);
  return (
    <Dialog title={t('transfers.counterFor', { player: n.player.name })} onClose={onClose}>
      <form className="stack" key={clubId} onSubmit={(e) => { e.preventDefault(); if (!feeCents) return; if (buying && !confirming) return setConfirming(true); send({ version: n.version, action: 'counter', feeCents, sellOnPct: Number(pct), sellOnProfit: profit, ...(buying && wageCentsMonth && { wageCentsMonth }) }); }}>
        {warning && <Notice kind="info"><p>{warning}</p></Notice>}
        <MoneyField label={t('transfers.fee')} value={fee} onChange={(v) => { setFee(v); setConfirming(false); }} />
        <ShareField value={pct} profit={profit} selling={!buying} onChange={(v) => { setPct(v); setConfirming(false); }} onProfit={(v) => { setProfit(v); setConfirming(false); }} />
        {buying && <MoneyField label={t('transfers.wage')} value={wage} onChange={(v) => { setWage(v); setConfirming(false); }} />}
        <Failure error={error} />
        {confirming && feeCents && wageCentsMonth ? <BuyCheck installments={n.plan?.installments ?? 1} sellOnPct={Number(pct)} profit={profit} feeCents={feeCents} wageCentsMonth={wageCentsMonth} club={n.counterpart.name} busy={busy} onBack={() => setConfirming(false)} />
          : <div className="actions"><Button type="submit" kind="primary" busy={busy} disabled={!feeCents || (buying && !wageCentsMonth)}>{t('transfers.counter')}</Button><Button onClick={onClose}>{t('app.cancel')}</Button></div>}
      </form>
    </Dialog>
  );
}

/** Contrapropostas que o vendedor já fez: o clube do computador para na terceira. */
const rounds = (n: Negotiation) => n.history.filter((h) => h.side === 'seller' && h.kind === 'counter').length;
type Doing = 'accept' | 'reject' | 'withdraw' | 'counter' | 'terms';
function Offer({ clubId, n, canAct, reload }: { clubId: string; n: Negotiation; canAct: boolean; reload: () => Promise<void> }) {
  const { i18n, say } = useUi();
  const { t } = i18n;
  const [doing, set] = useState<Doing | null>(null), [block, setBlock] = useState(false), outcome = useOutcome();
  const { busy, error, run, clear } = useAction();
  const errorText = useErrorText();
  const share = useShare();
  // Do outro lado pode estar um amigo: aí não há virada de dia que traga a resposta.
  const friend = useWorlds().data?.worlds.some((w) => w.members.some((m) => !m.you && m.club?.id === n.counterpart.clubId)) ?? false;
  const send = async (a: Answer) => {
    let after: Negotiation | null = null;
    const ok = await run(async (call) => {
      try { after = await call('answerTransfer', { params: { clubId, negotiationId: n.id }, body: a }); }
      catch (e) { if (e instanceof ApiError && ['version_conflict', 'negotiation_closed', 'not_your_turn'].includes(e.code)) { say(errorText(e)); await reload(); } throw e; }
      await reload();
    });
    if (!ok || !after) return;
    set(null);
    // O aceite pode terminar em recusa do atleta, e a contraproposta já volta respondida: diz o que de fato aconteceu.
    say(outcome(after) ?? t('transfers.answered'));
  };
  const athleteSays = (a: NonNullable<Negotiation['athlete']>, age: number) => {
    if (a.interest === 'no' && a.why === 'ambition' && age >= 27) return t('transfers.athlete.veteran');
    if (a.interest === 'no') return t(`transfers.athlete.${a.why === 'money' ? 'money' : 'ambition'}`);
    if (a.why === 'synthetic_pitch' && a.wageCentsMonth) return t('transfers.athlete.plastic', { value: i18n.price(a.wageCentsMonth) });
    return a.wageCentsMonth ? t('transfers.athlete.asks', { value: i18n.price(a.wageCentsMonth) }) : t(a.interest === 'likely' ? 'transfers.athlete.would' : 'transfers.athlete.hardly');
  };
  const lastChance = useLastChance(), planText = usePlanText();
  const offered = [...n.history].reverse().find((h) => h.side === 'buyer' && h.feeCents)?.feeCents;
  const club = useClubLook(), buying = n.role === 'buyer', act = (k: Exclude<Doing, 'terms'>) => <Button key={k} kind={k === 'accept' ? 'primary' : 'plain'} aria-label={t(`transfers.${k}One`, { player: n.player.name })} onClick={() => { clear(); setBlock(false); set(k); }}>{t(`transfers.${k}`)}</Button>;
  return (
    <li>
      <Jersey id={n.player.id} name={n.player.name} club={buying ? n.counterpart : club} keeper={n.player.position === 'GK'} />
      <p className="offer-who"><strong><Link to={href.player(n.player.id)}>{n.player.name}</Link></strong> <Position code={n.player.position} full /> {t('transfers.years', { n: n.player.age })}</p>
      <p>{t(buying ? 'transfers.buyingFrom' : 'transfers.offeredBy', { club: n.counterpart.name })} <strong className="num">{i18n.price(n.feeCents)}</strong>{share(n.sellOnPct, n.sellOnProfit)}{n.wageCentsMonth && `, ${t('transfers.wageOf', { value: i18n.price(n.wageCentsMonth) })}`}{n.contractEndsOn && `, ${t('transfers.contractUntil', { day: i18n.day(n.contractEndsOn) })}`}</p>
      <p className="hint">{n.state === 'open' ? t(mine(n) ? 'transfers.yourTurn' : 'transfers.theirTurn', { day: i18n.day(n.expiresOn) }) : `${i18n.code('transfers.state', n.state)}${n.closeReason ? `: ${i18n.code('transfers.reason', n.closeReason)}` : ''}${n.closedOn ? `, ${i18n.day(n.closedOn)}` : ''}`}</p>
      {n.state !== 'open' && n.closeReason && CHANGES[n.closeReason] && <p className="hint">{t(CHANGES[n.closeReason]! as never)}</p>}
      {n.state !== 'open' && n.closeReason === 'fee_too_low' && [...n.history].reverse().some((h) => h.side === 'seller' && h.kind === 'counter') && <p className="hint">{t('transfers.change.askWas', { fee: i18n.price([...n.history].reverse().find((h) => h.side === 'seller' && h.kind === 'counter')!.feeCents) })}</p>}
      {/* Na contraproposta, o valor da linha de cima já é o do outro lado: sem dizer o seu, os dois se confundem. */}
      {buying && mine(n) && offered && offered !== n.feeCents && <p className="hint">{t('transfers.youOffered', { value: i18n.price(offered) })}</p>}
      {n.replyBy && <p className="hint">{t('transfers.replyBy', { club: n.counterpart.name, when: i18n.day(n.replyBy.slice(0, 10)) })}</p>}
      {n.state === 'open' && <Steps incoming={!buying} done={n.talk || (mine(n) && buying) ? 2 : 1} />}
      {talking(n) && <p>{t(String(n.talk!.ask!.wageCentsMonth) === String(n.wageCentsMonth) ? 'transfers.talk.accepts' : 'transfers.talk.asks', { wage: i18n.price(n.talk!.ask!.wageCentsMonth), n: n.talk!.ask!.seasons, signing: i18n.price(n.talk!.ask!.signingCents) })}</p>}
      {talking(n) && !!n.talk!.rivals && <p className="hint">{t('transfers.talk.rivals', { n: n.talk!.rivals })}</p>}
      {talking(n) && n.talk!.round > 1 && <p className="hint">{t('transfers.talk.refusedOffer', { offer: i18n.price(n.wageCentsMonth ?? "0"), wage: i18n.price(n.talk!.ask!.wageCentsMonth) })}</p>}
      {talking(n) && <p className="hint">{t('transfers.talk.seasonsByAgent', { n: n.talk!.ask!.seasons })}</p>}
      {talking(n) && n.talk!.previousAsk && n.talk!.previousAsk.wageCentsMonth !== String(n.talk!.ask!.wageCentsMonth) && <p className="hint">{t(Number(n.talk!.previousAsk.wageCentsMonth) > Number(n.talk!.ask!.wageCentsMonth) ? 'transfers.talk.lowered' : 'transfers.talk.raised', { from: i18n.price(n.talk!.previousAsk.wageCentsMonth), to: i18n.price(n.talk!.ask!.wageCentsMonth) })}</p>}
      {talking(n) && n.talk!.previousAsk && n.talk!.previousAsk.contractUntil.slice(0, 4) !== n.talk!.previousAsk.contractUntilNow.slice(0, 4) && <p className="hint">{t('transfers.talk.untilMoved', { from: n.talk!.previousAsk.contractUntil.slice(0, 4), to: n.talk!.previousAsk.contractUntilNow.slice(0, 4) })}</p>}
      {n.state === 'open' && n.talk && !buying && <p className="hint">{t('transfers.talk.selling', { club: n.counterpart.name })}</p>}
      {n.talk?.signed && <p className="hint">{t('transfers.talk.signed', { signing: i18n.price(n.talk.signed.signingCents), agent: i18n.price(n.talk.signed.agentCents) })}</p>}
      {n.state === 'open' && !mine(n) && !n.replyBy && !n.talk && <p className="hint">{friend ? t('market.waitFriend', { club: n.counterpart.name }) : t('market.waitDay')}</p>}
      {n.athlete && <p className={n.athlete.interest === 'likely' ? 'hint' : 'hint out'}>{athleteSays(n.athlete, n.player.age)}</p>}
      {/* Em que rodada a conversa está e o que a próxima oferta precisa alcançar: dito antes, não depois da recusa. */}
      {n.keepTalkingFeeCents && <p className="hint out">{rounds(n) < 3 && `${t('transfers.round', { n: rounds(n) })} `}{lastChance(n)}</p>}
      {n.blockedUntil && <p className="hint out">{t(buying ? 'transfers.blocked' : 'transfers.blockedByYou', { club: n.counterpart.name, day: i18n.day(n.blockedUntil) })}</p>}
      {planText(n.plan) && <p className="hint">{planText(n.plan)}</p>}
      <History n={n} />
      {canAct && n.state === 'open' && <div className="actions">{talking(n) ? <Button kind="primary" aria-label={t('transfers.talk.negotiateOne', { player: n.player.name })} onClick={() => { clear(); set('terms'); }}>{t('transfers.talk.negotiate')}</Button> : mine(n) && (['accept', 'counter', 'reject'] as const).map(act)}{buying && act('withdraw')}</div>}
      {!doing && <Failure error={error} />}
      {doing === 'counter' && <Counter clubId={clubId} n={n} busy={busy} error={error} send={(a) => void send(a)} onClose={() => set(null)} />}
      {doing === 'terms' && talking(n) && <Talk clubId={clubId} n={n} busy={busy} error={error} send={(a) => void send(a)} onClose={() => set(null)} />}
      {doing && doing !== 'counter' && doing !== 'terms' && <Confirm danger={doing !== 'accept'} title={t(`transfers.${doing}Title`, { player: n.player.name })} action={t(`transfers.${doing}`)} busy={busy} error={error} onConfirm={() => void send({ version: n.version, action: doing, ...(doing === 'reject' && !buying && block && { block }) })} onClose={() => set(null)}>
        <p>{t(doing === 'accept' ? (buying ? 'transfers.acceptBuying' : 'transfers.acceptSelling') : 'transfers.finalHint', { value: `${i18n.price(n.feeCents)}${share(n.sellOnPct, n.sellOnProfit)}`, club: n.counterpart.name })}</p>
        {doing === 'reject' && !buying && <Check label={t('transfers.shut', { club: n.counterpart.name })} checked={block} onChange={setBlock} />}
      </Confirm>}
    </li>
  );
}

type Found = Routes['getTransferTargets']['response']['players'][number];
const stance = (p: Found): Pick<Target, 'wage' | 'refuses'> => (p.interest === 'no' && (p.why !== 'ambition' || p.age < 27) ? { refuses: p.why === 'money' ? 'money' : 'ambition' } : p.interest === 'no' ? {} : { wage: p.guideWageCentsMonth });
/** A resposta que o atleta daria hoje a este clube. É conta do servidor, a mesma de quando a proposta chega. */
function useReply(payroll: string | null): (p: Found) => { good: boolean; text: string; more?: string } {
  const { i18n } = useUi();
  const { t } = i18n;
  return (p) => {
    if (p.interest === 'no') return p.why === 'money' ? { good: false, text: t('transfers.reply.no') } : p.age >= 30 ? { good: false, text: t('why.ambition.veteran'), more: t('why.ambition.veteran.more') } : p.age >= 27 ? { good: false, text: t('why.ambition'), more: t('why.ambition.more') } : { good: false, text: t('why.ambition.young'), more: t('why.ambition.more') };
    if (p.why === 'synthetic_pitch') return { good: false, text: t('why.synthetic_pitch'), more: t('why.synthetic_pitch.more') };
    const value = i18n.price(p.guideWageCentsMonth), key = p.interest !== 'likely' ? 'unlikely' : p.preContract === 'offer' ? 'ahead' : 'likely';
    // Uma linha com a resposta; quanto isso é da folha abre ao tocar.
    const more = [payroll && payroll !== '0' && t('transfers.ofPayroll', { share: i18n.percent(Number(p.guideWageCentsMonth) / Number(payroll)) }), !p.fitsPayroll && t('transfers.reply.noRoom')].filter(Boolean).join(' ');
    return { good: p.interest === 'likely' && p.fitsPayroll, text: t(`transfers.reply.${key}`, { value }), ...(more && { more }) };
  };
}

function Targets({ means, home, clubId, universeId, canPropose, closedUntil, reload, talking, follow }: { closedUntil: string | null; means: Means; /** País do clube: a busca começa por ele. */ home: string; clubId: string; universeId: string; canPropose: boolean; /** Atletas por quem já há conversa aberta: em vez de outra proposta, o caminho até ela. */ talking: ReadonlySet<string>; follow: () => void; reload: () => Promise<void> }) {
  const { i18n } = useUi();
  const { t } = i18n;
  type Position = NonNullable<Routes['getTransferTargets']['query']['position']>;
  const [position, setPosition] = useState<Position>('ST');
  const [country, setCountry] = useState(home);
  const [maxAge, setMaxAge] = useState('');
  const [minLevel, setMinLevel] = useState('');
  const [target, setTarget] = useState<Target | null>(null);
  const [ahead, setAhead] = useState<Found | null>(null);
  // Abre em quem um clube deste tamanho procuraria: uma parte do caixa e da folha. O resto está a um toque.
  const [scope, setScope] = useState<Scope>(means.cash ? 'sensible' : 'any');
  const caps = capsOf(means, scope), maxFeeCents = caps?.fee, maxWageCentsMonth = caps?.wage;
  const worlds = useQuery('getUniverses', {}), countries = worlds.data?.universes.find((u) => u.id === universeId)?.countries ?? [];
  const reply = useReply(means.payroll);
  const reach = (x: Scope) => { const c = capsOf(means, x); return c ? t(`transfers.scope.${x as 'sensible' | 'affordable'}`, { most: c.wage ? t('transfers.scope.both', { fee: i18n.money(c.fee), wage: i18n.money(c.wage) }) : i18n.money(c.fee) }) : t('transfers.scope.any'); };
  // Quanto do clube este atleta leva: o preço sozinho não diz se é caro para quem compra.
  const share = (part: string, whole: string | null) => (whole && whole !== '0' ? i18n.percent(Number(part) / Number(whole)) : null);
  // Quem digita um nome quer aquele atleta: posição, país, idade, nível e teto de gasto não escondem ninguém.
  const [name, setName] = useState(''), byName = name.trim().length >= 3;
  const [sort, setSort] = useState<Sort>('');
  const list = usePages('getTransferTargets', { params: { clubId }, query: byName ? { name: name.trim(), limit: '12', ...SORTS[sort] } : { position, limit: '12', ...SORTS[sort], ...(country && { country }), ...(maxAge && { maxAge }), ...(minLevel && { minLevel }), ...(maxFeeCents && { maxFeeCents }), ...(maxWageCentsMonth && { maxWageCentsMonth }) } });
  return (
    <Panel title={t('transfers.search')}>
      <p className="hint">{t('transfers.searchHint')}</p>
      {!worlds.data && <Failure error={worlds.error} retry={worlds.reload} />}
      <Field label={t('transfers.byName')} hint={t('transfers.byNameHint')} type="search" maxLength={60} value={name} onChange={(e) => setName(e.target.value)} />
      {!byName && <><PositionChips label={t('squad.position')} value={position} onChange={setPosition} />
      <Filters active={[countries.find((c) => c.id === country)?.name, maxAge && `${t('transfers.maxAge')}: ${maxAge}`, minLevel && `${t('transfers.minLevel')}: ${minLevel}`, caps && reach(scope)]}>
        <Select label={t('universes.country')} value={country} options={[['', t('universes.allCountries')], ...countries.map((c) => [c.id, c.name] as const)]} onChange={setCountry} />
        <Select label={t('transfers.maxAge')} value={maxAge} options={[['', t('transfers.any')], ...['18', '21', '23', '25', '28', '32'].map((n) => [n, n] as const)]} onChange={setMaxAge} />
        <Select label={t('transfers.minLevel')} value={minLevel} options={[['', t('transfers.any')], ...['40', '50', '60', '70', '80'].map((n) => [n, n] as const)]} onChange={setMinLevel} />
        {means.cash && <Select label={t('transfers.scope')} value={scope} options={SCOPES.map((x) => [x, reach(x)] as const)} onChange={setScope} />}
      </Filters></>}
      <SortBy options={['', 'level', 'value', 'wage', 'age']} value={sort} onChange={setSort} />
      <Loaded query={list.first}>{() => { const players = list.pages.flatMap((p) => p.players); return !players.length ? <div role="status"><p>{t(caps && !byName ? 'transfers.noneWithin' : 'transfers.noTargets')}</p>{!byName && (caps || country) && <div className="actions"><Button onClick={() => { setScope(scope === 'sensible' ? 'affordable' : 'any'); setCountry(''); }}>{t('transfers.widen')}</Button></div>}</div> : (
        <ul className="market">{players.map((p) => (
          <MarketCard key={p.id} row note={reply(p)} weight={share(p.guideFeeCents, means.cash)} player={{ ...p, country: countries.find((c) => c.id === p.countryId)?.name }} club={p.club} price={[t('transfers.guide'), i18n.price(p.guideFeeCents)]} from={<Link to={href.club(p.club.id)}><ClubName club={p.club} /></Link>}
            action={<>{p.preContract === 'offer' && <Button className="card-cta" kind="primary" aria-label={t('pre.aheadOne', { player: p.name })} onClick={() => setAhead(p)}>{t('pre.ahead')}</Button>}{p.preContract === 'waiting' && <span className="hint">{t('pre.waiting')}</span>}{p.blockedUntil ? <p className="hint out card-cta">{t('transfers.blocked', { club: p.club.name, day: i18n.day(p.blockedUntil) })}</p> : talking.has(p.id) ? (<Button className="card-cta" onClick={follow}>{t('market.talking')}</Button>) : (closedUntil ? <p className="hint card-cta">{t('market.proposeFrom', { day: i18n.day(closedUntil) })}</p> : canPropose && (p.why !== 'ambition' || p.age >= 27) && <Button className="card-cta" aria-label={t('transfers.proposeOne', { player: p.name })} onClick={() => setTarget({ id: p.id, name: p.name, club: p.club.name, position: p.position, level: p.level, guide: p.guideFeeCents, clause: p.releaseClauseCents, ...stance(p) })}>{t('transfers.propose')}</Button>)}</>} />
        ))}</ul>
      ); }}</Loaded>
      <More list={list} />
      {ahead && <PreOffer clubId={clubId} target={ahead} onClose={() => setAhead(null)} onSent={() => { setAhead(null); void list.first.reload(); }} />}
      {target && <Propose clubId={clubId} target={target} onClose={() => setTarget(null)} onDone={() => { setTarget(null); void reload(); }} />}
    </Panel>
  );
}

/** O que o clube pode gastar hoje: o caixa, o que ainda cabe na folha e a própria folha. Sem permissão de ver o caixa, nada; `ready` evita buscar duas vezes. */
export interface Means { ready: boolean; cash: string | null; wages: string | null; payroll: string | null; limit: string | null; due: string | null }
export function useMeans(clubId: string): Means {
  const { data, error } = useQuery('getClubFinance', { params: { clubId }, query: { limit: '1' } }, WORLD_REFRESH);
  if (!data) return { ready: !!error, cash: null, wages: null, payroll: null, limit: null, due: null };
  const cash = BigInt(data.accounts.find((a) => a.code === 'cash')?.balanceCents ?? 0), payroll = BigInt(data.health.wagesCentsMonth), wages = BigInt(data.health.sustainableWagesCentsMonth) - payroll;
  return { ready: true, cash: cash > 0n ? String(cash) : null, wages: wages > 0n ? String(wages) : null, payroll: payroll > 0n ? String(payroll) : null, limit: data.health.sustainableWagesCentsMonth, due: data.health.installments.dueYearCents === '0' ? null : data.health.installments.dueYearCents };
}

/** Antes de confirmar: quanto a folha passa do que o clube sustenta com este salário, e por quantos meses o caixa cobre. Avisa, não impede. */
export function PayrollWarning({ clubId, wage, replaces, fee }: { clubId: string; wage: string | null; replaces?: string; fee?: string | null }) {
  const { i18n } = useUi();
  const { t } = i18n, over = payrollOver(useMeans(clubId), wage, replaces, fee);
  if (!over) return null;
  const { excess, months } = over, lasts = months === 0 ? 'none' : months === 1 ? 'one' : months > 60 ? 'long' : 'other';
  return <Notice kind="info"><p>{t('payroll.over', { value: i18n.money(excess) })} {t(`payroll.lasts.${lasts}`, { n: months })}</p></Notice>;
}

function Window({ market: { window: w, canNegotiate } }: { market: Market }) {
  const { i18n } = useUi();
  const { t } = i18n;
  if (!w) return <Notice kind="info"><p>{t('transfers.noMarket')}</p></Notice>;
  return <Notice kind="info"><p>{t(w.open ? 'transfers.windowOpen' : 'transfers.windowNext', { name: i18n.code('transfers.window', w.code), opens: i18n.day(w.opensOn), closes: i18n.day(w.closesOn) })}{!canNegotiate && ` ${t('transfers.readOnly')}`}</p></Notice>;
}

/** O que dá para gastar, dito antes de procurar. */
function MoneyNow({ means }: { means: Means }) {
  const { i18n } = useUi();
  const { t } = i18n;
  if (!means.cash) return null;
  return <dl className="money-now"><div><dt>{t('market.cash')}</dt><dd>{i18n.money(means.cash)}</dd></div><div><dt>{t(means.wages ? 'market.wages' : 'market.payroll')}</dt><dd>{means.wages ? t('market.perMonth', { value: i18n.money(means.wages) }) : t('market.noRoom')}</dd></div>{means.due && <div><dt>{t('market.due')}</dt><dd>{i18n.money(means.due)}</dd></div>}</dl>;
}

export function TransfersSection({ clubId, countryId, universeId }: { clubId: string; countryId: string; universeId: string }) {
  const { i18n: { t } } = useUi(), means = useMeans(clubId);
  const open = usePages('getTransfers', { params: { clubId }, query: { state: 'open', limit: '100' } }, WORLD_REFRESH);
  const closed = usePages('getTransfers', { params: { clubId }, query: { state: 'closed', limit: '20' } }, WORLD_REFRESH);
  const reload = async () => { await Promise.all([open.first.reload(), closed.first.reload()]); };
  const [picked, pick] = useState<MarketTab | null>(null);
  // Pedido de empréstimo de outro clube também é proposta esperando resposta.
  const asks = useQuery('getClubLoans', { params: { clubId } }, WORLD_REFRESH).data?.requests.length ?? 0;
  return (
    <Loaded query={open.first}>{(market) => {
      // Conversa aberta segue a janela de quem compra, que pode ser de outro país: só propor depende da janela daqui.
      const canAct = market.canNegotiate && (market.window?.open ?? false), all = open.pages.flatMap((p) => p.negotiations);
      const waiting = all.filter(mine), others = all.filter((n) => !mine(n)), past = closed.pages.flatMap((p) => p.negotiations);
      const list = (l: Negotiation[]) => <ul className="offers">{l.map((n) => <Offer key={n.id} clubId={clubId} n={n} canAct={market.canNegotiate} reload={reload} />)}</ul>;
      // Quem tem resposta a dar entra direto nela; os outros entram procurando.
      const tab = picked ?? (waiting.length || asks ? 'offers' : 'search');
      return (
        <div className="stack">
          <Window market={market} />
          <MoneyNow means={means} />
          <MarketTabs tab={tab} open={pick} offers={all.length + asks} />
          {tab === 'search' && market.window && means.ready && <Targets means={means} home={countryId} clubId={clubId} universeId={universeId} canPropose={canAct} closedUntil={market.window.open ? null : market.window.opensOn} talking={new Set(all.filter((n) => n.role === 'buyer').map((n) => n.player.id))} follow={() => pick('offers')} reload={async () => { await reload(); pick('offers'); }} />}
          {tab === 'free' && means.ready && <FreeAgents wages={means.wages} clubId={clubId} universeId={universeId} />}
          {tab === 'free' && <PreContractTargets clubId={clubId} universeId={universeId} />}
          {tab === 'loan' && <LoanMarket clubId={clubId} onDone={reload} />}
          {tab === 'offers' && (
            <>
              <LoanRequests clubId={clubId} onChange={reload} />
              <LoanAsks clubId={clubId} />
              {waiting.length > 0 && <Panel title={t('transfers.waiting')}>{list(waiting)}</Panel>}
              {(others.length > 0 || open.next) && <Panel title={t(waiting.length ? 'transfers.openTitle' : 'transfers.openOnly')}>{list(others)}<More list={open} /></Panel>}
              {!all.length && !asks && !open.next && <Panel title={t('transfers.openOnly')}><Empty title={t('market.noOffers')}><p>{t('market.noOffersHint')}</p><div className="actions"><Button kind="primary" onClick={() => pick('search')}>{t('transfers.search')}</Button></div></Empty></Panel>}
              <PreContractDeals quiet clubId={clubId} />
              {market.rights.owed.length > 0 && <Owed owed={market.rights.owed} />}
              <Rights clubId={clubId} rights={market.rights} reload={reload} />
              <Panel title={t('transfers.closedTitle')}><Loaded query={closed.first}>{() => (past.length ? list(past) : <Empty title={t('transfers.noClosed')}><p>{t('transfers.noClosedHint')}</p></Empty>)}</Loaded><More list={closed} /></Panel>
            </>
          )}
        </div>
      );
    }}</Loaded>
  );
}

/** Percentuais de revenda vivos e o que já entrou ou saiu por eles e pela solidariedade ao formador. */
/** Parcelas e bônus que ainda vão trocar de mãos. */
function Owed({ owed }: { owed: Market['rights']['owed'] }) {
  const { i18n } = useUi();
  const { t } = i18n;
  return (
    <Panel title={t('transfers.plan.title')}>
      <ul className="entries owed">{owed.map((o, i) => (
        <li key={i}><span><Link to={href.player(o.playerId)}>{o.player}</Link>: {t(o.received ? 'transfers.plan.toReceive' : 'transfers.plan.toPay', { club: o.club })} {o.dueOn ? t('transfers.plan.on', { day: i18n.day(o.dueOn) }) : t('transfers.plan.after', { n: o.games!, done: o.played })}</span><span className="num">{i18n.price(o.amountCents)}</span></li>
      ))}</ul>
    </Panel>
  );
}

function Rights({ clubId, rights: r, reload }: { clubId: string; rights: Market['rights']; reload: () => Promise<void> }) {
  const { i18n } = useUi();
  const { t } = i18n;
  return (
    <Panel title={t('transfers.rights.title')}>
      <p className="hint">{t('transfers.rights.hint')}</p>
      {r.offers.length > 0 && <StakeOffers clubId={clubId} offers={r.offers} reload={reload} />}
      {!r.receivable.length && !r.payable.length && !r.paid.length && !r.offers.length && <p>{t('transfers.rights.none')}</p>}
      {(r.receivable.length > 0 || r.payable.length > 0) && <ul className="entries">
        {r.receivable.map((c) => <li key={`r${c.playerId}`}><span><Link to={href.player(c.playerId)}>{c.player}</Link>: {t('transfers.rights.receive', { club: c.club })}</span><span className="num">{c.pct}%{c.profit && ` ${t('transfers.rights.ofProfit')}`}</span><StakesButton clubId={clubId} playerId={c.playerId} name={c.player} onDone={() => void reload()} /></li>)}
        {r.payable.map((c) => <li key={`p${c.playerId}${c.since}`}><span><Link to={href.player(c.playerId)}>{c.player}</Link>: {t('transfers.rights.pay', { club: c.club })}</span><span className="num">{c.pct}%{c.profit && ` ${t('transfers.rights.ofProfit')}`}</span><StakesButton clubId={clubId} playerId={c.playerId} name={c.player} onDone={() => void reload()} /></li>)}
      </ul>}
      {r.paid.length > 0 && <ul className="entries">{r.paid.map((x, i) => (
        <li key={i}><span>{i18n.day(x.day)}: <Link to={href.player(x.playerId)}>{x.player}</Link>, {t(`transfers.rights.${x.kind}`)} ({t(x.received ? 'transfers.rights.from' : 'transfers.rights.to', { club: x.club })})</span><span className="num">{x.received ? '+' : '−'}{i18n.price(x.amountCents)}</span></li>
      ))}</ul>}
    </Panel>
  );
}

/** Por quantos dias do mundo um negócio fechado é novidade. */
const DONE_DAYS = 3;

/** Negócio que acabou de ter fim sem a pessoa ver: com um amigo, ou respondido pelo computador depois. Fechado, recusado ou vencido: sem isto, some sem explicação. */
export function DoneDeals({ clubId, club, universeId }: { clubId: string; club: string; universeId: string }) {
  const { i18n } = useUi();
  const { t } = i18n;
  const d = useQuery('getTransfers', { params: { clubId }, query: { state: 'closed', limit: '20' } }, WORLD_REFRESH).data;
  const friends = new Set(useWorlds().data?.worlds.find((w) => w.universeId === universeId)?.members.flatMap((m) => (!m.you && m.club ? [m.club.id] : [])));
  const done = d?.negotiations.filter((n) => (n.state === 'completed' || n.state === 'rejected' || n.state === 'expired' || (n.state === 'withdrawn' && n.role === 'seller')) && (friends.has(n.counterpart.clubId) || n.answeredLater) && n.closedOn !== null && Date.parse(d.currentDay) - Date.parse(n.closedOn) <= DONE_DAYS * 86_400_000) ?? [];
  return <>{done.map((n) => <Notice key={n.id} kind="info"><p>{t(n.state === 'completed' ? (n.role === 'seller' ? 'transfers.doneSell' : 'transfers.doneBuy') : `transfers.done.${n.state as 'rejected' | 'expired' | 'withdrawn'}`, { club, player: n.player.name, other: n.counterpart.name, value: i18n.money(n.feeCents) })} <Link to={href.club(clubId, 'transfers')}>{t('transfers.see')}</Link></p></Notice>)}</>;
}

/** Aviso das propostas que só andam se a pessoa responder: vencem sozinhas, e o clube nunca responde por ela. */
export function PendingOffers({ clubId, club }: { clubId: string; club: string }) {
  const { i18n } = useUi();
  const { t } = i18n;
  const query = useQuery('getTransfers', { params: { clubId }, query: { state: 'open', limit: '100' } }, WORLD_REFRESH);
  const waiting = query.data?.negotiations.filter(mine) ?? [];
  if (!query.data) return <Failure error={query.error} retry={query.reload} />;
  if (!waiting.length) return null;
  const first = waiting.map((n) => n.expiresOn).sort()[0]!;
  // Cada proposta com quem, quanto e até quando: um aviso só com a contagem passava batido, e a proposta vencia.
  const soon = [...waiting].sort((a, b) => a.expiresOn.localeCompare(b.expiresOn));
  return (
    <Notice kind="info">
      <p><strong>{t(waiting.length === 1 ? 'transfers.pendingOne' : 'transfers.pending', { club, n: waiting.length, day: i18n.day(first) })}</strong></p>
      <ul>{soon.slice(0, 3).map((n) => <li key={n.id}>{t(n.role === 'seller' ? 'transfers.pendingSell' : n.talk ? 'transfers.pendingTalk' : 'transfers.pendingBuy', { player: n.player.name, club: n.counterpart.name, value: i18n.money(n.feeCents), day: i18n.day(n.expiresOn) })}</li>)}</ul>
      <Link className="btn primary" to={href.club(clubId, 'transfers')}>{t('transfers.see')}</Link>
    </Notice>
  );
}

/** Na ficha de um atleta de outro clube do mesmo universo, para quem pode negociar. Fora da janela diz quando abre. */
export function ProposeFor({ target, universeId, clubId }: { target: Target; universeId: string; clubId: string }) {
  const club = useMe().clubs.find((c) => c.universeId === universeId && c.id !== clubId && c.permissions.includes('transfers.negotiate'));
  return club ? <ProposeFrom clubId={club.id} target={target} /> : null;
}

function ProposeFrom({ clubId, target }: { clubId: string; target: Target }) {
  const { i18n: { t } } = useUi();
  const query = useQuery('getTransfers', { params: { clubId }, query: { state: 'open', limit: '1' } }, WORLD_REFRESH), market = query.data;
  const [asking, ask] = useState(false);
  if (!market) return <Failure error={query.error} retry={query.reload} />;
  if (!market.window?.open) return <Window market={market} />;
  return <><div className="actions"><Button onClick={() => ask(true)}>{t('transfers.propose')}</Button></div>{asking && <ProposeKnown clubId={clubId} target={target} onClose={() => ask(false)} />}</>;
}

/** Vinda da ficha, a proposta ainda não traz o valor de referência nem o salário: a mesma busca do mercado os diz. */
function ProposeKnown({ clubId, target, onClose }: { clubId: string; target: Target; onClose: () => void }) {
  const { data, error } = useQuery('getTransferTargets', { params: { clubId }, query: { name: target.name.slice(0, 60), limit: '50' } });
  if (!data && !error) return null;
  const p = data?.players.find((x) => x.id === target.id);
  if (p?.blockedUntil) return <Blocked club={p.club.name} day={p.blockedUntil} onClose={onClose} />;
  return <Propose clubId={clubId} target={p ? { ...target, position: p.position, level: p.level, guide: p.guideFeeCents, clause: p.releaseClauseCents, ...stance(p) } : target} onClose={onClose} onDone={onClose} />;
}

function Blocked({ club, day, onClose }: { club: string; day: string; onClose: () => void }) {
  const { i18n } = useUi();
  const { t } = i18n;
  return <Dialog title={t('transfers.reply.title', { club })} onClose={onClose}><div className="stack"><p>{t('transfers.blocked', { club, day: i18n.day(day) })}</p><div className="actions"><Button kind="primary" onClick={onClose}>{t('transfers.reply.ok')}</Button></div></div></Dialog>;
}
