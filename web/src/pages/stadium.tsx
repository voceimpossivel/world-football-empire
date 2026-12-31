import { useState } from 'react';
import type { Routes } from '../api/v1.gen.ts';
import { Link, useUi } from '../app/context.tsx';
import { useAction, useQuery } from '../app/data.ts';
import { WORLD_REFRESH } from '../app/me.tsx';
import { href } from '../app/paths.ts';
import { ArenaView } from '../ui/arena.tsx';
import { useClubLook } from '../ui/club.tsx';
import { GroundShape, type GroundPlan } from '../ui/ground.tsx';
import { Button, Confirm, Empty, Loaded, Panel, Select, TableWrap } from '../ui/kit.tsx';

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
  const { t } = i18n;
  const shape = useShapeText();
  const place = [h.city, h.region].filter(Boolean).join(', ');
  const facts = [
    [t('history.capacity'), t('history.seats', { n: i18n.number(h.capacity) })], [t('history.city'), place], [t('stadium.opened'), h.openedYear], [t('stadium.surface'), t(`stadium.surface.${h.surface}`)],
    [t('stadium.owner'), h.owner && `${h.owner.name} (${t(`stadium.owner.${h.owner.kind}`)})`],
  ].filter((f) => f[1]);
  const known = h.plan?.outline ? h.plan : null;
  return (
    <Panel title={h.name}>
      <ArenaView name={h.name} capacity={h.capacity} plan={h.plan} club={useClubLook()}>{known && <figure className="ground-view"><GroundShape plan={known} capacity={h.capacity} label={t('stadium.shapeOf', { name: h.name })} /></figure>}</ArenaView>
      <p className="hint arena-note">{h.plan && `${shape(h.plan)} `}{t(known ? 'arena.known' : 'arena.guess')}</p>
      <dl className="facts">{facts.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
      <p>{t(`stadium.tenure.${h.tenure}`, { n: h.rentPercent })}</p>
      {h.others.length > 0 && <div><h3>{t('stadium.others')}</h3><ul className="tenants">{h.others.map((o) => <li key={o.clubId}><Link to={href.club(o.clubId, 'stadium')}>{o.name}</Link> <span className="hint">{t(`stadium.as.${o.tenure}`)}</span></li>)}</ul></div>}
      {(!h.owner || h.source) && <p className="hint">{!h.owner && `${t('stadium.noOwner')} `}{h.source && <a href={h.source} target="_blank" rel="noreferrer">{t('stadium.source')}</a>}</p>}
    </Panel>
  );
}

function useShowText(): (s: { kind: Offer['kind']; startsOn: string; nights: number }) => string {
  const { i18n } = useUi();
  return (s) => i18n.t(s.nights > 1 ? 'stadium.show.nights' : 'stadium.show.night', { kind: i18n.t(`stadium.show.${s.kind}`), day: i18n.day(s.startsOn), n: s.nights });
}

function Offers({ clubId, offers, canManage, reload }: { clubId: string; offers: Offer[]; canManage: boolean; reload: Reload }) {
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
  return (
    <Panel title={t('stadium.offers')}>
      <p className="hint">{t('stadium.offersHint')}</p>
      {!offers.length ? <p>{t('stadium.noOffers')}</p> : (
        <ul className="posts">{offers.map((o) => (
          <li key={o.id}>
            <h3>{text(o)}</h3>
            <p><strong className="num">{i18n.price(o.feeCents)}</strong> {t('stadium.offer.closed', { from: i18n.day(o.closedFrom), to: i18n.day(o.closedTo) })}</p>
            <p>{o.games.length ? t('stadium.offer.moves', { games: moved(o) }) : t('stadium.offer.free')}</p>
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
          {doing.accept && doing.offer.games.length > 0 && <p>{t('stadium.offer.moves', { games: moved(doing.offer) })}</p>}
          <p className="hint">{t('stadium.offer.final')}</p>
        </Confirm>
      )}
    </Panel>
  );
}

function Works({ clubId, home, work, inside, canManage, reload }: { clubId: string; home: Home; work: Ground['work']; inside: Inside | null; canManage: boolean; reload: Reload }) {
  const { i18n, say } = useUi();
  const { t } = i18n;
  const [picked, pick] = useState<Inside['works'][number] | null>(null);
  const { busy, error, run, clear } = useAction();
  const send = async () => {
    const { seats, costCents } = picked!;
    const ok = await run(async (call) => { try { await call('startWork', { params: { clubId }, body: { seats, costCents } }); } finally { await reload(); } });
    if (ok) { say(t('stadium.work.started', { n: i18n.number(seats) })); pick(null); }
  };
  const works = inside?.works ?? [];
  if (!work && !works.length) return null;
  return (
    <Panel title={t('stadium.work')}>
      {work ? <p>{t('stadium.work.under', { n: i18n.number(work.seats), day: i18n.day(work.readyOn), closed: i18n.number(work.closedSeats) })}</p> : (
        <>
          <p className="hint">{t('stadium.work.hint')}</p>
          <ul className="posts">{works.map((w) => (
            <li key={w.seats}>
              <h3>{t('stadium.work.size', { n: i18n.number(w.seats), total: i18n.number(home.capacity + w.seats) })}</h3>
              <p className="num"><strong>{i18n.price(w.costCents)}</strong></p>
              <p>{t('stadium.work.until', { day: i18n.day(w.readyOn), closed: i18n.number(w.closedSeats) })}</p>
              <p>{BigInt(w.yearCents) > 0n ? t('stadium.work.gain', { value: i18n.money(w.yearCents) }) : t('stadium.work.noGain')}</p>
              {canManage && (w.affordable
                ? <div className="actions"><Button aria-label={`${t('stadium.work.start')}: ${t('stadium.work.size', { n: i18n.number(w.seats), total: i18n.number(home.capacity + w.seats) })}`} onClick={() => { clear(); pick(w); }}>{t('stadium.work.start')}</Button></div>
                : <p className="hint">{t('stadium.work.noMoney')}</p>)}
            </li>
          ))}</ul>
        </>
      )}
      {picked && (
        <Confirm title={t('stadium.work.title', { n: i18n.number(picked.seats) })} action={t('stadium.work.start')} busy={busy} error={error} onConfirm={() => void send()} onClose={() => pick(null)}>
          <p className="num"><strong>{i18n.price(picked.costCents)}</strong></p>
          <p>{t('stadium.work.until', { day: i18n.day(picked.readyOn), closed: i18n.number(picked.closedSeats) })}</p>
          <p className="hint">{t('stadium.work.final')}</p>
        </Confirm>
      )}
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
  const where = (g: Game) => (g.neutral ? t('stadium.game.neutral') : g.chosen ? g.chosen.name : g.blockedByShow ? t('stadium.game.show') : home.name);
  return (
    <Panel title={t('stadium.games')}>
      {!inside.games.length ? <p>{t('stadium.noGames')}</p> : (
        <ul className="posts venues">{inside.games.map((g) => (
          <li key={g.fixtureId}>
            <div><strong>{g.opponent}</strong><p className="hint">{i18n.weekday(g.day)}{g.competition && `, ${g.competition}`}</p></div>
            <p data-moved={g.chosen || g.blockedByShow ? '' : undefined}>{where(g)}</p>
            {canManage && !g.neutral && inside.options.length > 0 && <Button aria-label={t('stadium.venue.changeOf', { opponent: g.opponent, day: i18n.day(g.day) })} onClick={() => set(g.fixtureId)}>{t('stadium.venue.change')}</Button>}
          </li>
        ))}</ul>
      )}
      {open && <VenueDialog clubId={clubId} home={home} game={open} inside={inside} reload={reload} onClose={() => set(null)} />}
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

export function StadiumSection({ clubId }: { clubId: string }) {
  const { i18n: { t } } = useUi();
  const text = useShowText();
  const query = useQuery('getClubStadium', { params: { clubId } }, WORLD_REFRESH), { reload } = query;
  return (
    <Loaded query={query}>{({ home, inside, shows, work, canManage, currentDay }) => (!home ? <Empty title={t('stadium.none')}><p>{t('stadium.noneHint')}</p></Empty> : (
      <div className="stack">
        <About home={home} />
        {inside && <Money inside={inside} today={currentDay} />}
        {inside && home.tenure !== 'tenant' && <Offers clubId={clubId} offers={inside.offers} canManage={canManage} reload={reload} />}
        <Works clubId={clubId} home={home} work={work} inside={inside} canManage={canManage} reload={reload} />
        <Panel title={t('stadium.shows')}>{shows.length ? <ul className="tenants">{shows.map((s) => <li key={s.id}>{text(s)}</li>)}</ul> : <p>{t('stadium.noShows')}</p>}</Panel>
        {inside && <Games clubId={clubId} home={home} inside={inside} canManage={canManage} reload={reload} />}
      </div>
    ))}</Loaded>
  );
}
