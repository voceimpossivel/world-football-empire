import { useState } from 'react';
import type { Routes } from '../api/v1.gen.ts';
import { Link, useUi } from '../app/context.tsx';
import { useAction, useQuery } from '../app/data.ts';
import { WORLD_REFRESH } from '../app/me.tsx';
import { href } from '../app/paths.ts';
import { ArenaView } from '../ui/arena.tsx';
import { useClubLook } from '../ui/club.tsx';
import { GroundShape, type GroundPlan } from '../ui/ground.tsx';
import { Button, Confirm, Empty, Loaded, Notice, Panel, Select, TableWrap, useErrorText } from '../ui/kit.tsx';

type Ground = Routes['getClubStadium']['response'];
type Home = NonNullable<Ground['home']>;
type Inside = NonNullable<Ground['inside']>;
type Offer = Inside['offers'][number];
type Game = Inside['games'][number];
type Reload = () => Promise<void>;

/** O que se sabe do formato, em palavras. O desenho não é a única forma de saber. */
function useShapeText(): (p: GroundPlan) => string {
  const { i18n: { t } } = useUi();
  return (p) => {
    const said: string[] = [];
    if (p.outline) said.push(t(`stadium.outline.${p.outline}`));
    if (p.track !== null) said.push(t(p.track ? 'stadium.track' : 'stadium.noTrack'));
    if (p.stands) {
      const all = Object.values(p.stands), tiers = all.flatMap((s) => s.tiers ?? []), roofs = all.map((s) => s.roof);
      if (tiers.length) said.push(t('stadium.tiers', { n: Math.max(...tiers) }));
      if (roofs.every((r) => r === 'full')) said.push(t('stadium.roof.full'));
      else if (roofs.every((r) => r === 'none')) said.push(t('stadium.roof.none'));
      else if (roofs.some((r) => r === 'full' || r === 'partial')) said.push(t('stadium.roof.partial'));
    }
    return said.join(' ');
  };
}

function About({ home: h }: { home: Home }) {
  const { i18n } = useUi();
  const { t, code } = i18n;
  const shape = useShapeText();
  const place = [h.city, h.region].filter(Boolean).join(', ');
  const facts = [
    [t('history.capacity'), t('history.seats', { n: i18n.number(h.capacity) })], [t('history.city'), place], [t('stadium.opened'), h.openedYear], [t('stadium.surface'), t(`stadium.surface.${h.surface}`)],
    [t('stadium.drainage'), `${code('stadium.drainage', String(h.drainage))} (${t('stadium.floodRisk', { n: i18n.number(h.floodPercent) })})`], [t('stadium.services'), code('stadium.services', String(h.services))],
    [t('stadium.owner'), h.owner && `${h.owner.name} (${t(`stadium.owner.${h.owner.kind}`)})`],
  ].filter((f) => f[1]);
  const known = h.plan?.outline ? h.plan : null;
  return (
    <Panel title={h.name}>
      <ArenaView name={h.name} capacity={h.capacity} plan={h.plan} club={useClubLook()}>{known && <figure className="ground-view"><GroundShape plan={known} capacity={h.capacity} label={t('stadium.shapeOf', { name: h.name })} /></figure>}</ArenaView>
      <p className="hint arena-note">{h.plan && `${shape(h.plan)} `}{t(known ? 'arena.known' : 'arena.guess')}</p>
      <dl className="facts">{facts.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
      <div><h3>{t('stadium.sectors')}</h3><SectorList seats={h.sectors} />{!h.sectorsKnown && <p className="hint">{t('stadium.sectors.usual')}</p>}</div>
      <p>{t(`stadium.tenure.${h.tenure}`, { n: h.rentPercent })}</p>
      {h.others.length > 0 && <div><h3>{t('stadium.others')}</h3><ul className="tenants">{h.others.map((o) => <li key={o.clubId}><Link to={href.club(o.clubId, 'stadium')}>{o.name}</Link> <span className="hint">{t(`stadium.as.${o.tenure}`)}</span></li>)}</ul></div>}
      {(!h.owner || h.source) && <p className="hint">{!h.owner && `${t('stadium.noOwner')} `}{h.source && <a href={h.source} target="_blank" rel="noreferrer">{t('stadium.source')}</a>}</p>}
    </Panel>
  );
}

const SECTORS = ['popular', 'standard', 'premium', 'box'] as const;
function SectorList({ seats }: { seats: Home['sectors'] }) {
  const { i18n } = useUi();
  return <dl className="facts">{SECTORS.map((k) => <div key={k}><dt>{i18n.t(`stadium.sector.${k}`)}</dt><dd>{i18n.number(seats[k])}</dd></div>)}</dl>;
}

type Offered = { costCents: string; yearCents: string; gameCents: string; homeGames: number; lostCents: string; readyOn: string; closedSeats: number; closed: boolean; affordable: boolean };
/** O que se diz de qualquer obra antes de contratar. */
/** Acima disto, dizer o número de anos não ajuda a decidir. */
const PAYS_WITHIN = 40;
/** Acima disto a obra não compensa no tempo que alguém joga: a tela diz isso com todas as letras. */
const WORTH_WITHIN = 10;
const paybackYears = (o: { costCents: string; lostCents: string; yearCents: string }): number => Math.max(1, Math.round((Number(o.costCents) + Number(o.lostCents)) / Number(o.yearCents)));

function Terms({ offer: o, kind, empty = null }: { offer: Offered; kind: WorkOrder['kind']; empty?: number | null }) {
  const { i18n } = useUi();
  const { t } = i18n;
  const until = o.closed ? t('stadium.work.shut', { day: i18n.day(o.readyOn) }) : o.closedSeats ? t('stadium.work.until', { day: i18n.day(o.readyOn), closed: i18n.number(o.closedSeats) }) : t('stadium.work.ready', { day: i18n.day(o.readyOn) });
  return (
    <>
      <p>{t('stadium.work.cost', { value: i18n.money(o.costCents) })} {until}</p>
      {o.lostCents !== '0' && <p>{t('stadium.work.lost', { value: i18n.money(o.lostCents) })}</p>}
      {kind !== 'drainage' && <p>{BigInt(o.yearCents) > 0n ? t('stadium.work.gain', { value: i18n.money(o.yearCents), game: i18n.money(o.gameCents), n: o.homeGames }) : t(kind === 'expand' ? 'stadium.work.noGain' : 'stadium.work.noIncome')}</p>}
      {kind !== 'drainage' && BigInt(o.yearCents) > 0n && (paybackYears(o) <= WORTH_WITHIN || paybackYears(o) > PAYS_WITHIN) && <p><strong>{paybackYears(o) > PAYS_WITHIN ? t('stadium.work.neverPays', { n: PAYS_WITHIN }) : t(paybackYears(o) === 1 ? 'stadium.work.payback.one' : 'stadium.work.payback', { n: paybackYears(o) })}</strong></p>}
      {kind !== 'drainage' && BigInt(o.yearCents) > 0n && paybackYears(o) > WORTH_WITHIN && paybackYears(o) <= PAYS_WITHIN && <p><strong>{t('stadium.work.notWorth', { n: paybackYears(o) })}</strong></p>}
      {kind === 'expand' && empty !== null && (BigInt(o.yearCents) <= 0n || paybackYears(o) > WORTH_WITHIN) && <p className="hint">{t('stadium.work.emptyNow', { share: i18n.percent(empty) })}</p>}
    </>
  );
}

type WorkOrder = Routes['startWork']['body'];
interface Picked { title: string; order: WorkOrder; offer: Offered; done: string }

function useShowText(): (s: { kind: Offer['kind']; startsOn: string; nights: number }) => string {
  const { i18n } = useUi();
  return (s) => i18n.t(s.nights > 1 ? 'stadium.show.nights' : 'stadium.show.night', { kind: i18n.t(`stadium.show.${s.kind}`), day: i18n.day(s.startsOn), n: s.nights });
}

function Offers({ clubId, offers, usualCents, synthetic, wornDays, canManage, reload }: { clubId: string; offers: Offer[]; usualCents: string; synthetic: boolean; wornDays: number; canManage: boolean; reload: Reload }) {
  const { i18n, say } = useUi();
  const { t } = i18n;
  const text = useShowText();
  const [doing, set] = useState<{ offer: Offer; accept: boolean } | null>(null);
  const { busy, error, run, clear } = useAction();
  const send = async () => {
    const { offer, accept } = doing!;
    const ok = await run(async (call) => { try { await call('answerShow', { params: { clubId, showId: offer.id }, body: { accept } }); } finally { await reload(); } });
    if (ok) { say(t(accept ? 'stadium.offer.accepted' : 'stadium.offer.declined')); set(null); }
  };
  const moved = (o: Offer) => i18n.names(o.games.map((g) => `${g.opponent} (${i18n.day(g.day)})`));
  /** O aluguel do show em bilheterias de um dia comum. */
  const gates = (o: Offer) => Math.max(1, Math.round(Number(o.feeCents) / Number(usualCents)));
  const leaving = (o: Offer) => t(o.games.length === 1 ? 'stadium.offer.moves.one' : 'stadium.offer.moves', { games: moved(o) });
  return (
    <Panel title={t('stadium.offers')}>
      <p className="hint">{t('stadium.offersHint')}</p>
      {!offers.length ? <p>{t('stadium.noOffers')}</p> : (
        <ul className="posts">{offers.map((o) => (
          <li key={o.id}>
            <h3>{text(o)}</h3>
            <p><strong className="num">{i18n.price(o.feeCents)}</strong> {t('stadium.offer.closed', { from: i18n.day(o.closedFrom), to: i18n.day(o.closedTo) })}</p>
            {Number(usualCents) > 0 && <p>{gates(o) === 1 ? t('stadium.offer.worth.one') : t('stadium.offer.worth', { n: i18n.number(gates(o)) })}</p>}
            <p>{o.games.length ? leaving(o) : t('stadium.offer.free')}{o.games.length > 0 && ` ${t('stadium.offer.lost', { value: i18n.money(o.lostCents) })}`}</p>
            <p>{synthetic ? t('stadium.offer.synthetic') : t('stadium.offer.grass', { n: wornDays })}</p>
            <p><strong>{t('stadium.offer.balance', { value: i18n.money(String(BigInt(o.feeCents) - BigInt(o.lostCents))) })}</strong></p>
            <p className="hint">{t('stadium.offer.by', { day: i18n.day(o.answerBy) })}</p>
            {canManage && <div className="actions">
              <Button kind="primary" aria-label={`${t('stadium.offer.accept')}: ${text(o)}`} onClick={() => { clear(); set({ offer: o, accept: true }); }}>{t('stadium.offer.accept')}</Button>
              <Button aria-label={`${t('stadium.offer.decline')}: ${text(o)}`} onClick={() => { clear(); set({ offer: o, accept: false }); }}>{t('stadium.offer.decline')}</Button>
            </div>}
          </li>
        ))}</ul>
      )}
      {doing && (
        <Confirm title={t(doing.accept ? 'stadium.offer.acceptTitle' : 'stadium.offer.declineTitle')} action={t(doing.accept ? 'stadium.offer.accept' : 'stadium.offer.decline')} danger={!doing.accept} busy={busy} error={error} onConfirm={() => void send()} onClose={() => set(null)}>
          <p>{text(doing.offer)}. <strong>{i18n.price(doing.offer.feeCents)}</strong></p>
          {doing.accept && doing.offer.games.length > 0 && <p>{leaving(doing.offer)}</p>}
          <p className="hint">{t('stadium.offer.final')}</p>
        </Confirm>
      )}
    </Panel>
  );
}

function Works({ clubId, home, work, shows, inside, canManage, reload }: { clubId: string; home: Home; work: Ground['work']; shows: Ground['shows']; inside: Inside | null; canManage: boolean; reload: Reload }) {
  const { i18n, say } = useUi();
  const { t } = i18n;
  const [picked, pick] = useState<Picked | null>(null);
  const [size, setSize] = useState('');
  const { busy, error, run, clear } = useAction();
  const send = async () => {
    const { order, done } = picked!;
    const ok = await run(async (call) => { try { await call('startWork', { params: { clubId }, body: order }); } finally { await reload(); } });
    if (ok) { say(done); pick(null); }
  };
  const choose = (p: Picked) => { clear(); pick(p); };
  const sizes = inside?.works ?? [], more = inside?.evolve;
  const wider = sizes.find((w) => String(w.seats) === size) ?? sizes[0];
  /** Parte dos lugares que ficou vazia nos jogos já disputados; nulo sem jogo. */
  const recent = inside?.recent, total = (x: Record<string, number>) => Object.values(x).reduce((a, b) => a + b, 0);
  const empty = recent && total(recent.seats) > 0 ? 1 - total(recent.sold) / total(recent.seats) : null;
  /** O que a linha fechada diz: custo, prazo para se pagar e se cabe no caixa. */
  const short = (o: Offered, kind: WorkOrder['kind']) => [
    i18n.price(o.costCents),
    kind === 'drainage' ? t('stadium.work.shortFloods') : BigInt(o.yearCents) <= 0n || paybackYears(o) > PAYS_WITHIN ? t('stadium.work.shortNever') : paybackYears(o) > WORTH_WITHIN ? t('stadium.work.shortNotWorth', { n: paybackYears(o) }) : t(paybackYears(o) === 1 ? 'stadium.work.shortPays.one' : 'stadium.work.shortPays', { n: paybackYears(o) }),
    o.affordable ? null : t('stadium.work.tooDear'),
  ].filter(Boolean).join(' · ');
  /** Quantas vezes o campo alaga nos jogos em casa do clube. */
  const floods = (percent: number, games: number): string => {
    const year = percent * games / 100;
    if (year <= 0) return t('stadium.flood.never');
    if (year >= 1.5) return t('stadium.flood.year', { n: i18n.number(Math.round(year)) });
    return Math.round(1 / year) <= 1 ? t('stadium.flood.once') : t('stadium.flood.every', { n: i18n.number(Math.round(1 / year)) });
  };
  // Show assinado não se desfaz: obra que fecha a casa não começa com um no caminho, e a tela diz antes do toque.
  const clash = picked?.offer.closed ? shows.filter((s) => s.closedFrom <= picked.offer.readyOn).at(-1) : undefined;
  const under = () => {
    const w = work!, day = i18n.day(w.readyOn), closed = i18n.number(w.closedSeats);
    if (w.kind === 'expand') return t('stadium.work.under', { n: i18n.number(w.seats), day, closed });
    const what = t(w.kind === 'pitch' ? `stadium.pitch.${w.surface!}` : `stadium.evolve.${w.kind}`);
    return w.closed ? t('stadium.work.underShut', { what, day }) : t('stadium.work.underOther', { what, day, closed });
  };
  const evolutions = !more ? [] : [
    more.services && { kind: 'services' as const, title: t('stadium.evolve.services'), hint: t('stadium.evolve.servicesHint'), offer: more.services, order: { kind: 'services' as const, costCents: more.services.costCents } },
    more.pitch && { kind: 'pitch' as const, title: t(`stadium.pitch.${more.pitch.surface!}`), hint: t(`stadium.pitch.${more.pitch.surface!}.hint`), offer: more.pitch, order: { kind: 'pitch' as const, surface: more.pitch.surface!, costCents: more.pitch.costCents } },
    more.drainage && { kind: 'drainage' as const, title: t('stadium.evolve.drainage'), hint: t('stadium.evolve.drainageHint', { now: floods(home.floodPercent, more.drainage.homeGames), after: floods(more.drainageFloodPercent!, more.drainage.homeGames) }), offer: more.drainage, order: { kind: 'drainage' as const, costCents: more.drainage.costCents } },
  ].flatMap((x) => x || []);
  if (!work && !sizes.length && !more?.sectors && !evolutions.length) return null;
  const start = (label: string, p: Picked) => canManage && (p.offer.affordable
    ? <div className="actions"><Button aria-label={`${t('stadium.work.start')}: ${label}`} onClick={() => choose(p)}>{t('stadium.work.start')}</Button></div>
    : <p className="hint">{t('stadium.work.noMoney')}</p>);
  return (
    <>
      <Panel title={t('stadium.work')}>
        {work ? <p>{under()}</p> : (
          <>
            <p className="hint">{t('stadium.work.hint')}</p>
            {inside && <p>{t('stadium.work.cash', { value: i18n.money(inside.cashCents) })}</p>}
            <ul className="posts">
              {wider && (() => {
                const n = i18n.number(wider.seats), title = t('stadium.work.size', { n, total: i18n.number(home.capacity + wider.seats) }), offer = { ...wider, closed: false };
                return (
                  <li>
                    <details className="more"><summary>{t('stadium.work.expand')} <span className="hint">{short(offer, 'expand')}</span></summary>
                      <Select label={t('stadium.work.sizeLabel')} value={String(wider.seats)} onChange={setSize} options={sizes.map((w) => [String(w.seats), t('stadium.work.size', { n: i18n.number(w.seats), total: i18n.number(home.capacity + w.seats) })] as const)} />
                      <Terms offer={offer} kind="expand" empty={empty} />
                      {start(title, { title: t('stadium.work.title', { n }), order: { kind: 'expand', seats: wider.seats, costCents: wider.costCents }, offer, done: t('stadium.work.started', { n }) })}
                    </details>
                  </li>
                );
              })()}
              {evolutions.map((e) => (
                <li key={e.kind}>
                  <details className="more"><summary>{e.title} <span className="hint">{short(e.offer, e.kind)}</span></summary>
                    <p className="hint">{e.hint}</p>
                    <Terms offer={e.offer} kind={e.kind} />
                    {start(e.title, { title: e.title, order: e.order, offer: e.offer, done: t('stadium.work.begun', { what: e.title }) })}
                  </details>
                </li>
              ))}
            </ul>
          </>
        )}
        {picked && (
          <Confirm title={picked.title} action={t('stadium.work.start')} off={clash !== undefined} busy={busy} error={error} onConfirm={() => void send()} onClose={() => pick(null)}>
            <Terms offer={picked.offer} kind={picked.order.kind} empty={empty} />
            {clash && <p className="hint out">{t('stadium.work.show', { day: i18n.day(clash.startsOn), after: i18n.day(clash.closedTo) })}</p>}
            <p className="hint">{t('stadium.work.final')}</p>
          </Confirm>
        )}
      </Panel>
      {!work && more?.sectors && <SectorPlan clubId={clubId} home={home} choose={choose} canManage={canManage} />}
    </>
  );
}

/** A pessoa monta a divisão dos lugares, vê o preço e o efeito, e só então contrata. */
function SectorPlan({ clubId, home, canManage, choose }: { clubId: string; home: Home; canManage: boolean; choose: (p: Picked) => void }) {
  const { i18n } = useUi();
  const { t } = i18n;
  const total = Math.max(1, home.capacity), now = (k: 'popular' | 'premium' | 'box') => String(Math.round((home.sectors[k] * 100) / total));
  const [want, set] = useState({ popular: now('popular'), premium: now('premium'), box: now('box') });
  const [quote, show] = useState<{ want: typeof want; option: Routes['quoteSectors']['response']['option'] } | null>(null);
  const { busy, error, run, clear } = useAction(), errorText = useErrorText();
  const MOST = { popular: 60, premium: 25, box: 10 } as const;
  const ask = () => void run(async (call) => { const r = await call('quoteSectors', { params: { clubId }, query: want }); show({ want, option: r.option }); });
  const option = quote?.option, standard = 100 - Number(want.popular) - Number(want.premium) - Number(want.box);
  return (
    <Panel title={t('stadium.sectors.change')}>
      <p className="hint">{t('stadium.sectors.hint')}</p>
      <div className="filters">
        {(['popular', 'premium', 'box'] as const).map((k) => (
          <Select key={k} label={t('stadium.sectors.share', { sector: t(`stadium.sector.${k}`) })} value={want[k]} onChange={(v) => { clear(); show(null); set({ ...want, [k]: v }); }}
            options={[...new Set([...Array.from({ length: MOST[k] / (k === 'popular' ? 5 : 1) + 1 }, (_, i) => i * (k === 'popular' ? 5 : 1)), Number(now(k))])].sort((a, b) => a - b).map((n) => [String(n), i18n.percent(n / 100)] as const)} />
        ))}
      </div>
      <p>{t('stadium.sectors.rest', { n: i18n.percent(standard / 100) })}</p>
      <div className="actions"><Button busy={busy} onClick={ask}>{t('stadium.sectors.quote')}</Button></div>
      {error ? <Notice kind="error">{errorText(error)}</Notice> : null}
      {quote && !option && <p role="status">{t('stadium.sectors.none')}</p>}
      {quote && option && (
        <div role="status">
          <SectorList seats={option.seats} />
          <p>{t('stadium.sectors.total', { n: i18n.number(option.capacity) })}</p>
          <Terms offer={option} kind="sectors" />
          {canManage && (option.affordable
            ? <div className="actions"><Button kind="primary" onClick={() => choose({ title: t('stadium.sectors.change'), offer: option, order: { kind: 'sectors', popular: Number(quote.want.popular), premium: Number(quote.want.premium), box: Number(quote.want.box), costCents: option.costCents }, done: t('stadium.work.begun', { what: t('stadium.evolve.sectors') }) })}>{t('stadium.work.start')}</Button></div>
            : <p className="hint">{t('stadium.work.noMoney')}</p>)}
        </div>
      )}
    </Panel>
  );
}

/** Perda que merece destaque: mais de 10% do que o preço de costume renderia. */
const bigLoss = (now: string, usual: string): boolean => (BigInt(usual) - BigInt(now)) * 10n > BigInt(usual);
const emptyShare = (r: NonNullable<Inside['recent']>, k: keyof Inside['sectorPrices']): number => 1 - r.sold[k] / r.seats[k];
/** O que os últimos jogos mostraram e quanto vale mexer, sem prometer o que o preço não entrega. */
function SectorTip({ inside }: { inside: Inside }) {
  const { i18n } = useUi(), { t } = i18n, r = inside.recent;
  const empty = r && (['popular', 'standard', 'premium', 'box'] as const).filter((k) => r.seats[k] > 0).map((k) => ({ k, share: emptyShare(r, k) })).sort((a, b) => b.share - a.share)[0];
  let now = 0n, best = 0n;
  for (const { sector, options } of inside.sectorQuotes) {
    now += BigInt((options.find((o) => o.percent === inside.sectorPrices[sector]) ?? options[0]!).netCents);
    best += options.reduce((m, o) => (BigInt(o.netCents) > m ? BigInt(o.netCents) : m), 0n);
  }
  const gain = now > 0n ? Number(best - now) / Number(now) : 0;
  return (
    <>
      {empty && empty.share >= .2 && <p className="strong">{t(r!.games === 1 ? 'stadium.tickets.empty.one' : 'stadium.tickets.empty', { sector: t(`stadium.sector.${empty.k}`), share: i18n.percent(empty.share), n: r!.games })}</p>}
      <p>{gain < .03 ? t('stadium.tickets.little') : t('stadium.tickets.worth', { value: i18n.money(String(best - now)) })}</p>
    </>
  );
}

function Tickets({ clubId, inside, canManage, reload }: { clubId: string; inside: Inside; canManage: boolean; reload: Reload }) {
  const { i18n, say } = useUi();
  const { t } = i18n;
  const [changed, set] = useState<Partial<Record<Inside['tickets'][number]['kind'], number>>>({});
  const { busy, error, run } = useAction(), errorText = useErrorText();
  const [sectors, setSectors] = useState<Partial<Inside['sectorPrices']>>({}), sectorAt = (k: keyof Inside['sectorPrices']) => sectors[k] ?? inside.sectorPrices[k];
  const sectorNames = ['popular', 'standard', 'premium', 'box'] as const, sectorsDirty = sectorNames.some((k) => sectorAt(k) !== inside.sectorPrices[k]);
  const at = (x: Inside['tickets'][number]) => changed[x.kind] ?? x.percent, dirty = sectorsDirty || inside.tickets.some((x) => at(x) !== x.percent);
  const best = (x: Inside['tickets'][number]) => x.options.reduce((a, b) => (BigInt(b.netCents) > BigInt(a.netCents) ? b : a));
  const signed = (cents: bigint) => `${cents < 0n ? '−' : '+'}${i18n.money(String(cents < 0n ? -cents : cents))}`;
  const send = async () => {
    const prices = Object.fromEntries(inside.tickets.map((x) => [x.kind, at(x)])) as Routes['putTicketPrices']['body']['prices'];
    const ok = await run(async (call) => { try { await call('putTicketPrices', { params: { clubId }, body: { prices, ...(sectorsDirty ? { sectors: Object.fromEntries(sectorNames.map((k) => [k, sectorAt(k)])) as Inside['sectorPrices'] } : {}) } }); } finally { await reload(); } });
    if (ok) { say(t('stadium.tickets.saved')); set({}); setSectors({}); }
  };
  return (
    <Panel title={t('stadium.tickets')}>
      <p className="hint">{t('stadium.tickets.hint')}</p>
      {canManage && inside.tickets.some((x) => at(x) !== best(x).percent) && <div className="actions"><Button onClick={() => set(Object.fromEntries(inside.tickets.map((x) => [x.kind, best(x).percent])))}>{t('stadium.tickets.best')}</Button></div>}
      <ul className="posts">{inside.tickets.map((x) => {
        const usual = x.options.find((y) => y.percent === 100), o = x.options.find((y) => y.percent === at(x)) ?? x.options[0]!, name = t(`stadium.tickets.${x.kind}`);
        return (
          <li key={x.kind}>
            {canManage ? <Select label={name} value={String(o.percent)} onChange={(v) => set({ ...changed, [x.kind]: Number(v) })}
              options={x.options.map((y) => [String(y.percent), `${i18n.price(y.priceCents)}${y.percent === 100 ? ` (${t('stadium.tickets.usual')})` : ''}`] as const)} /> : <h3>{name}: {i18n.price(o.priceCents)}</h3>}
            <p className="hint">{t('stadium.tickets.result', { crowd: i18n.number(o.crowd), net: i18n.money(o.netCents) })}</p>
            {usual && o.percent !== 100 && <p className={bigLoss(o.netCents, usual.netCents) ? 'strong' : 'hint'}>{t('stadium.tickets.versus', { net: signed(BigInt(o.netCents) - BigInt(usual.netCents)), crowd: `${o.crowd >= usual.crowd ? '+' : '−'}${i18n.number(Math.abs(o.crowd - usual.crowd))}` })}</p>}
          </li>
        );
      })}</ul>
      <h3>{t('stadium.tickets.bySector')}</h3>
      <p className="hint">{t('stadium.tickets.bySectorHint')}</p>
      <SectorTip inside={inside} />
      <ul className="posts">{inside.sectorQuotes.map(({ sector: k, options }) => {
        const usual = options.find((y) => y.percent === 100)!, o = options.find((y) => y.percent === sectorAt(k)) ?? usual, name = t(`stadium.sector.${k}`);
        const label = (y: typeof o) => `${i18n.price(y.priceCents)}${y.percent === 100 ? ` (${t('stadium.tickets.usual')})` : ` (${i18n.percent(y.percent / 100)})`}`;
        return (
          <li key={k}>
            {canManage ? <Select label={name} value={String(o.percent)} onChange={(v) => setSectors({ ...sectors, [k]: Number(v) })} options={options.map((y) => [String(y.percent), label(y)] as const)} /> : <h3>{name}: {i18n.price(o.priceCents)}</h3>}
            <p className="hint">{t('stadium.tickets.sectorResult', { crowd: i18n.number(o.crowd), seats: i18n.number(o.seats), net: i18n.money(o.netCents) })}</p>
            {inside.recent && inside.recent.seats[k] > 0 && <p className="hint">{t('stadium.tickets.was', { share: i18n.percent(emptyShare(inside.recent, k)) })}</p>}
            {o.percent !== 100 && <p className={bigLoss(o.netCents, usual.netCents) ? 'strong' : 'hint'}>{t('stadium.tickets.versus', { net: signed(BigInt(o.netCents) - BigInt(usual.netCents)), crowd: `${o.crowd >= usual.crowd ? '+' : '−'}${i18n.number(Math.abs(o.crowd - usual.crowd))}` })}</p>}
          </li>
        );
      })}</ul>
      {error ? <Notice kind="error">{errorText(error)}</Notice> : null}
      {canManage && dirty && <div className="actions"><Button kind="primary" busy={busy} onClick={() => void send()}>{t('stadium.tickets.save')}</Button></div>}
    </Panel>
  );
}

function VenueDialog({ clubId, home, game, inside, onClose, reload }: { clubId: string; home: Home; game: Game; inside: Inside; onClose: () => void; reload: Reload }) {
  const { i18n, say } = useUi();
  const { t } = i18n;
  const [picked, pick] = useState(game.chosen?.id ?? '');
  const { busy, error, run } = useAction();
  const free = inside.options.filter((o) => o.id === game.chosen?.id || !game.busy.includes(o.id)), to = free.find((o) => o.id === picked);
  const send = async () => {
    const ok = await run(async (call) => { try { await call('chooseVenue', { params: { clubId, fixtureId: game.fixtureId }, body: { stadiumId: to?.id ?? null } }); } finally { await reload(); } });
    if (ok) { say(t('stadium.venue.done', { opponent: game.opponent, name: to?.name ?? home.name })); onClose(); }
  };
  const row = (name: string, seats: number, rent: number, crowd: number, net: string) => (
    <tr><th scope="row">{name}</th><td className="num">{i18n.number(seats)}</td><td className="num">{i18n.percent(rent / 100)}</td><td className="num">{i18n.number(crowd)}</td><td className="num">{i18n.money(net)}</td></tr>
  );
  return (
    <Confirm title={t('stadium.venue.title', { opponent: game.opponent, day: i18n.day(game.day) })} action={t('stadium.venue.confirm')} busy={busy} error={error} onConfirm={() => void send()} onClose={onClose}>
      <Select label={t('stadium.venue.pick')} value={to?.id ?? ''} onChange={pick} options={[['', t('stadium.venue.home', { name: home.name })], ...free.map((o) => [o.id, `${o.name}${o.city ? `, ${o.city}` : ''} (${i18n.number(o.capacity)})`] as const)]} />
      <TableWrap><table>
        <thead><tr><th scope="col">{t('history.stadium')}</th><th scope="col" className="num">{t('stadium.seats')}</th><th scope="col" className="num">{t('stadium.rent')}</th><th scope="col" className="num">{t('stadium.crowd')}</th><th scope="col" className="num">{t('stadium.net')}</th></tr></thead>
        <tbody>
          {row(home.name, home.capacity, home.rentPercent, inside.usual.crowd, inside.usual.netCents)}
          {to && row(to.name, to.capacity, to.rentPercent, to.crowd, to.netCents)}
        </tbody>
      </table></TableWrap>
      <p className="hint">{t('stadium.venue.hint')} {to && t(`stadium.distance.${to.distance}`)}</p>
    </Confirm>
  );
}

function Games({ clubId, home, inside, canManage, reload }: { clubId: string; home: Home; inside: Inside; canManage: boolean; reload: Reload }) {
  const { i18n } = useUi();
  const { t } = i18n;
  const [picked, set] = useState<string | null>(null), open = inside.games.find((g) => g.fixtureId === picked);
  const where = (g: Game) => (g.neutral ? t('stadium.game.neutral') : g.chosen ? g.chosen.name : g.blockedByShow ? t('stadium.game.show') : g.blockedByWorks ? t('stadium.game.works') : home.name);
  return (
    <Panel title={t('stadium.games')}>
      {!inside.games.length ? <p>{t('stadium.noGames')}</p> : (
        <ul className="posts venues">{inside.games.map((g) => (
          <li key={g.fixtureId}>
            <div><strong>{g.opponent}</strong><p className="hint">{i18n.weekday(g.day)}{g.competition && `, ${g.competition}`}</p></div>
            <p data-moved={g.chosen || g.blockedByShow || g.blockedByWorks ? '' : undefined}>{where(g)}</p>
            {canManage && !g.neutral && inside.options.length > 0 && <Button aria-label={t('stadium.venue.changeOf', { opponent: g.opponent, day: i18n.day(g.day) })} onClick={() => set(g.fixtureId)}>{t('stadium.venue.change')}</Button>}
          </li>
        ))}</ul>
      )}
      {open && <VenueDialog clubId={clubId} home={home} game={open} inside={inside} reload={reload} onClose={() => set(null)} />}
    </Panel>
  );
}

/** Jogos de outros clubes no estádio deste, com o aluguel que cada um deve deixar. */
function Guests({ guests }: { guests: Inside['guests'] }) {
  const { i18n } = useUi();
  const { t } = i18n;
  return (
    <Panel title={t('stadium.guests')}>
      <p className="hint">{t('stadium.guestsHint')}</p>
      <ul className="posts venues">{guests.map((g) => (
        <li key={`${g.day}${g.club}`}>
          <div><strong>{g.club} × {g.opponent}</strong><p className="hint">{i18n.weekday(g.day)}</p></div>
          <p className="num">{t('stadium.guests.rent', { value: i18n.money(g.rentCents) })}</p>
        </li>
      ))}</ul>
    </Panel>
  );
}

type Talk = NonNullable<Inside['rent']>;
const RENTS = [15, 20, 25, 30, 32, 35, 38, 40, 45, 50];
/** O aluguel de um contrato: quanto é, a proposta que espera e os botões para propor ou responder. Serve aos dois lados. */
function RentTalk({ clubId, tenantId, talk, canManage, reload }: { clubId: string; tenantId: string; talk: Talk; canManage: boolean; reload: Reload }) {
  const { i18n: { t, day, money }, say } = useUi();
  const [want, setWant] = useState(talk.percent);
  const { busy, error, run } = useAction(), errorText = useErrorText();
  const act = async (work: Parameters<typeof run>[0]) => { await run(async (call) => { try { await work(call); } finally { await reload(); } }); };
  const mine = clubId === tenantId;
  const told = (r: { status: 'agreed' | 'refused' | 'pending'; percent: number; minimum: number | null; ownerName: string | null }) => say(r.status === 'refused' && r.minimum !== null ? t(mine ? 'stadium.rent.refusedMin' : 'stadium.rent.refusedMax', { n: r.minimum, who: r.ownerName ?? t('stadium.rent.news.owner') }) : t(`stadium.rent.${r.status}`, { n: r.percent }));
  // Contraproposta do computador: o mínimo (ou máximo) dele, com um botão para aceitar na hora.
  const [counter, setCounter] = useState<{ percent: number; who: string } | null>(null);
  const offer = talk.offer;
  // O que a mudança rende ou custa por jogo, antes de propor ou aceitar.
  const change = (percent: number) => {
    const cents = BigInt(talk.gateCents) * BigInt(Math.round((percent - talk.percent) * 10)) / 1000n, side = mine ? 'tenant' : 'owner';
    return cents === 0n ? null : <p className="hint">{t(`stadium.rent.${side}.${cents > 0n ? 'more' : 'less'}`, { value: money(String(cents > 0n ? cents : -cents)) })}</p>;
  };
  return (
    <div>
      <p>{t('stadium.rent.now', { n: talk.percent })}</p>
      {offer && <p><strong>{t(offer.mine ? 'stadium.rent.waiting' : 'stadium.rent.asked', { n: offer.percent, day: day(offer.answerBy) })}</strong></p>}
      {offer && !offer.mine && change(offer.percent)}
      {canManage && offer && !offer.mine && (
        <div className="actions">
          <Button kind="primary" busy={busy} onClick={() => void act(async (call) => told(await call('answerRent', { params: { clubId, tenantId }, body: { accept: true } })))}>{t('stadium.rent.accept', { n: offer.percent })}</Button>
          <Button busy={busy} onClick={() => void act(async (call) => told(await call('answerRent', { params: { clubId, tenantId }, body: { accept: false } })))}>{t('stadium.rent.decline')}</Button>
        </div>
      )}
      {canManage && (
        <div>
          <Select label={t('stadium.rent.other')} value={String(want)} options={[...new Set([...RENTS, talk.percent])].sort((a, b) => a - b).map((n) => [String(n), `${n}%`] as const)} onChange={(v) => setWant(Number(v))} />
          {change(want)}
          {counter && canManage && (
            <div className="actions">
              <p>{t(mine ? 'stadium.rent.counterTenant' : 'stadium.rent.counterOwner', { who: counter.who, n: counter.percent })}</p>
              <Button kind="primary" busy={busy} onClick={() => void act(async (call) => { setCounter(null); told(await call('proposeRent', { params: { clubId, tenantId }, body: { percent: counter.percent } })); })}>{t('stadium.rent.acceptCounter', { n: counter.percent })}</Button>
            </div>
          )}
          <div className="actions">
            <Button busy={busy} disabled={want === talk.percent} onClick={() => void act(async (call) => { const r = await call('proposeRent', { params: { clubId, tenantId }, body: { percent: want } }); told(r); setCounter(r.status === 'refused' && r.minimum !== null ? { percent: r.minimum, who: r.ownerName ?? t('stadium.rent.news.owner') } : null); })}>{t('stadium.rent.propose')}</Button>
          </div>
        </div>
      )}
      {error !== null && error !== undefined && <Notice kind="error">{errorText(error)}</Notice>}
    </div>
  );
}

/** No Início: proposta de aluguel que espera este clube, e a resposta às que ele fez. */
export function RentAsks({ clubId, club }: { clubId: string; club: string }) {
  const { i18n: { t, day } } = useUi();
  const news = useQuery('getRentNews', { params: { clubId } }, WORLD_REFRESH).data?.news.filter((n) => n.state !== 'waiting') ?? [];
  return <>{news.map((n) => <Notice key={`${n.tenantId}${n.state}`} kind="info"><p>{t(`stadium.rent.news.${n.state as 'asked' | 'agreed' | 'refused' | 'expired'}`, { club, other: n.other ?? t('stadium.rent.news.owner'), n: n.percent, day: day(n.day) })} <Link to={`/club/${clubId}/stadium`}>{t('stadium.rent.news.see')}</Link></p></Notice>)}</>;
}

/** Os inquilinos, o que cada um rende por temporada e o fim do contrato, com o que se perde. */
function Tenants({ clubId, tenants, notice, canManage, reload }: { clubId: string; tenants: Inside['tenants']; notice: number; canManage: boolean; reload: Reload }) {
  const { i18n, say } = useUi();
  const { t } = i18n;
  const [ending, set] = useState<Inside['tenants'][number] | null>(null);
  const { busy, error, run, clear } = useAction();
  const send = async () => {
    const { clubId: tenantId, name } = ending!;
    const ok = await run(async (call) => { try { await call('endTenancy', { params: { clubId, tenantId } }); } finally { await reload(); } });
    if (ok) { say(t('stadium.tenants.done', { name })); set(null); }
  };
  return (
    <Panel title={t('stadium.tenants')}>
      <ul className="posts">{tenants.map((x) => (
        <li key={x.clubId}>
          <h3>{x.name}</h3>
          <p>{t('stadium.tenants.worth', { value: i18n.money(x.rentCents) })}</p>
          {x.talk && <RentTalk clubId={clubId} tenantId={x.clubId} talk={x.talk} canManage={canManage} reload={reload} />}
          {x.endsOn && <p><strong>{t('stadium.tenants.leaving', { day: i18n.day(x.endsOn), stadium: x.movesTo! })}</strong></p>}
          {!x.endsOn && x.blocked && <p className="hint">{t(`stadium.tenants.${x.blocked}`)}</p>}
          {!x.endsOn && !x.blocked && canManage && <div className="actions"><Button aria-label={`${t('stadium.tenants.end')}: ${x.name}`} onClick={() => { clear(); set(x); }}>{t('stadium.tenants.end')}</Button></div>}
        </li>
      ))}</ul>
      {ending && (
        <Confirm title={t('stadium.tenants.title', { name: ending.name })} action={t('stadium.tenants.end')} danger busy={busy} error={error} onConfirm={() => void send()} onClose={() => set(null)}>
          <p>{t('stadium.tenants.effect', { n: notice, stadium: ending.movesTo! })}</p>
          <p><strong>{t('stadium.tenants.lose', { value: i18n.money(ending.rentCents) })}</strong></p>
          <p className="hint">{t('stadium.tenants.final')}</p>
        </Confirm>
      )}
    </Panel>
  );
}

function Money({ inside, today }: { inside: Inside; today: string }) {
  const { i18n } = useUi();
  const { t } = i18n;
  const y = inside.year;
  return (
    <dl className="pulse sums">
      <div><dt>{t('stadium.money.shows')}</dt><dd>{i18n.money(y.showsCents)}</dd><dd className="hint">{t('stadium.money.nights', { n: inside.nightsPerYear })}</dd></div>
      <div><dt>{t('stadium.money.rental')}</dt><dd>{i18n.money(y.rentalCents)}</dd><dd className="hint">{t('stadium.money.rentalHint')}</dd></div>
      <div><dt>{t('stadium.money.rent')}</dt><dd>{i18n.money(y.rentCents)}</dd><dd className="hint">{t('stadium.money.year', { year: today.slice(0, 4) })}</dd></div>
    </dl>
  );
}

/** Humor da torcida: o número e só o que mexeu nele. */
function Mood({ mood }: { mood: { total: number; results: number; price: number; idols: number; works: number; crowdPercent: number; formPercent: number } }) {
  const { i18n } = useUi();
  const { t } = i18n;
  // Uma palavra para o número, e a barra vai de 0 a 100 com 50 no meio.
  const word = mood.total < 25 ? 'revolted' : mood.total < 43 ? 'unhappy' : mood.total <= 57 ? 'neutral' : mood.total <= 75 ? 'lively' : 'euphoric';
  const signed = (v: number) => `${v > 0 ? '+' : ''}${v}`;
  // Público por causa do humor: a forma (já contada no jogo) e o resto (preço, venda, obra). A frase soma os dois.
  const total = mood.crowdPercent;
  const effect = total === 0 ? t('stadium.mood.noEffect') : t(total < 0 ? 'stadium.mood.effectLess' : 'stadium.mood.effectMore', { percent: Math.abs(total) });
  // A cor segue o estado: vermelho e laranja quando a torcida está contra, verde quando a favor.
  const color = mood.total < 25 ? '#d9534f' : mood.total < 43 ? '#e8923a' : mood.total <= 57 ? '#8a94a6' : mood.total <= 75 ? '#6cc070' : '#2fbf71';
  return (
    <Panel title={t('stadium.mood')}>
      <p><strong>{t(`stadium.mood.word.${word}`)}</strong> <span className="num">{t('stadium.mood.total', { total: mood.total })}</span></p>
      <div role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={mood.total} aria-label={t('stadium.mood')} style={{ height: 8, background: 'var(--line, #334)', borderRadius: 4, overflow: 'hidden' }}>
        <div style={{ width: `${mood.total}%`, height: '100%', background: color }} />
      </div>
      <ul className="tenants">
        {(['results', 'price', 'idols', 'works'] as const).map((k) => k === 'price' ? <li key={k}>{t(mood.price === 0 ? 'stadium.mood.price.neutral' : mood.price < 0 ? 'stadium.mood.price.down' : 'stadium.mood.price.up', { value: signed(mood.price) })}</li> : <li key={k}>{t(`stadium.mood.${k}`)}: <strong className="num">{signed(mood[k])}</strong></li>)}
      </ul>
      <p>{effect}</p>
      <p className="hint">{t('stadium.mood.hint')}</p>
    </Panel>
  );
}

export function StadiumSection({ clubId }: { clubId: string }) {
  const { i18n: { t } } = useUi();
  const text = useShowText();
  const query = useQuery('getClubStadium', { params: { clubId } }, WORLD_REFRESH), { reload } = query;
  return (
    <Loaded query={query}>{({ home, inside, shows, work, canManage, currentDay }) => (!home ? <Empty title={t('stadium.none')}><p>{t('stadium.noneHint')}</p></Empty> : (
      <div className="stack">
        <About home={home} />
        {inside && <Money inside={inside} today={currentDay} />}
        {inside && home.tenure !== 'tenant' && <Offers clubId={clubId} offers={inside.offers} usualCents={inside.usual.netCents} synthetic={home.surface === 'synthetic'} wornDays={inside.wornDays} canManage={canManage} reload={reload} />}
        {inside && home.tenure !== 'tenant' && inside.guests.length > 0 && <Guests guests={inside.guests} />}
        {inside?.rent && <Panel title={t('stadium.rent.title')}><RentTalk clubId={clubId} tenantId={clubId} talk={inside.rent} canManage={canManage} reload={reload} /></Panel>}
        {inside && inside.tenants.length > 0 && <Tenants clubId={clubId} tenants={inside.tenants} notice={inside.noticeDays} canManage={canManage} reload={reload} />}
        {inside && <Mood mood={inside.mood} />}
        {inside && <Tickets clubId={clubId} inside={inside} canManage={canManage} reload={reload} />}
        <Works clubId={clubId} home={home} work={work} shows={shows} inside={inside} canManage={canManage} reload={reload} />
        <Panel title={t('stadium.shows')}>{shows.length ? <ul className="tenants">{shows.map((s) => <li key={s.id}>{text(s)}</li>)}</ul> : <p>{t('stadium.noShows')}</p>}</Panel>
        {inside && <Games clubId={clubId} home={home} inside={inside} canManage={canManage} reload={reload} />}
      </div>
    ))}</Loaded>
  );
}
