import { useState } from 'react';
import { centsOf } from '../app/game.ts';
import { MoneyField } from './transfers.tsx';
import type { Routes } from '../api/v1.gen.ts';
import { useUi } from '../app/context.tsx';
import { useAction, useQuery } from '../app/data.ts';
import { useMe } from '../app/me.tsx';
import { Button, Dialog, Failure, Loaded, Notice, Select } from '../ui/kit.tsx';

type Option = Routes['getPlayerStakes']['response']['options'][number];

/** Fatias do passe: o que dá para vender, recomprar ou comprar deste atleta hoje, com preço e confirmação. */
function Stakes({ clubId, playerId, name, onClose, onDone }: { clubId: string; playerId: string; name: string; onClose: () => void; onDone: () => void }) {
  const { i18n, say } = useUi();
  const { t } = i18n;
  const query = useQuery('getPlayerStakes', { params: { clubId, playerId } });
  const [chosen, choose] = useState<Option | null>(null);
  const [share, setShare] = useState(''), [price, setPrice] = useState('');
  const { busy, error, run, clear } = useAction();
  const line = (o: Option, value: string) => t(`stakes.${o.action}${o.propose ? '.propose' : ''}`, { pct: o.pct, club: o.club ?? '', value: i18n.price(value) });
  const from = (o: Option) => o.source && [o.source.profile ? t(`stakes.profile.${o.source.profile}`) : t('stakes.person'), t(o.source.sameCountry ? 'stakes.home' : 'stakes.abroad')].join(', ');
  const pick = (o: Option) => { choose(o); setPrice(String(BigInt(o.priceCents) / 100n)); };
  const close = (o: Option, priceCents: string) => void run(async (call) => {
    const done = await call('dealPlayerStake', { params: { clubId, playerId }, body: { action: o.action, pct: o.pct, priceCents, club: o.club! } });
    say(t(done.proposed ? 'stakes.proposed' : 'stakes.done')); onDone();
  });
  return (
    <Dialog title={t('stakes.title', { player: name })} onClose={onClose}>
      <div className="stack">
        <p className="hint">{t('stakes.hint')}</p>
        <Loaded query={query}>{(data) => {
          if (!data.window?.open) return <Notice kind="info"><p>{t('stakes.closed', { day: data.window ? i18n.day(data.window.opensOn) : '–' })}</p></Notice>;
          if (!data.canNegotiate) return <p>{t('transfers.readOnly')}</p>;
          if (!data.options.length) return <p>{t('stakes.none')}</p>;
          if (chosen) {
            const priceCents = chosen.propose ? centsOf(price) : chosen.priceCents, range = chosen.propose;
            const outside = !!range && (!priceCents || BigInt(priceCents) < BigInt(range.minCents) || BigInt(priceCents) > BigInt(range.maxCents));
            return (
              <>
                {range && <MoneyField label={t('stakes.price')} hint={t('stakes.priceHint', { min: i18n.price(range.minCents), max: i18n.price(range.maxCents) })} value={price} onChange={setPrice} />}
                {!outside && <Notice kind="info"><p>{line(chosen, priceCents!)}. {t(range ? 'stakes.wait' : 'stakes.final')}</p></Notice>}
                <Failure error={error} />
                <div className="actions"><Button autoFocus={!range} kind="primary" busy={busy} disabled={outside} onClick={() => close(chosen, priceCents!)}>{range ? t('stakes.send') : t('stakes.confirm', { value: i18n.price(chosen.priceCents) })}</Button><Button onClick={() => { clear(); choose(null); void query.reload(); }}>{t('transfers.back')}</Button></div>
              </>
            );
          }
          // Vendendo, primeiro o tamanho da fatia; depois quem se interessa por ela, cada um com o seu preço.
          const sizes = [...new Set(data.options.filter((o) => o.action === 'sell').map((o) => String(o.pct)))];
          const size = sizes.includes(share) ? share : sizes.includes('20') ? '20' : sizes[0];
          const shown = data.options.filter((o) => o.action !== 'sell' || String(o.pct) === size);
          const why = new Set(shown.flatMap((o) => (o.refusal ? [o.refusal] : [])));
          return (
            <>
              {size && <Select label={t('stakes.size')} value={size} options={sizes.map((s) => [s, `${s}%`] as const)} onChange={setShare} />}
              <ul className="stake-options">{shown.filter((o) => !o.refusal).map((o) => (
                <li key={`${o.action}${o.pct}${o.club}`}><Button onClick={() => pick(o)}>{line(o, o.priceCents)}</Button><p className="hint">{from(o)}</p></li>
              ))}</ul>
              {[...why].map((w) => <p key={w} className="hint">{t(`stakes.refusal.${w}`)}</p>)}
            </>
          );
        }}</Loaded>
      </div>
    </Dialog>
  );
}

/** O botão que abre as fatias deste atleta. clubId: o clube da pessoa. */
export function StakesButton({ clubId, playerId, name, onDone }: { clubId: string; playerId: string; name: string; onDone?: () => void }) {
  const { i18n: { t } } = useUi();
  const [open, set] = useState(false);
  return (
    <>
      <div className="actions"><Button onClick={() => set(true)} aria-label={t('stakes.title', { player: name })}>{t('stakes.open')}</Button></div>
      {open && <Stakes clubId={clubId} playerId={playerId} name={name} onClose={() => set(false)} onDone={() => { set(false); onDone?.(); }} />}
    </>
  );
}

/** Na ficha de um atleta, do seu elenco ou de outro clube do mesmo mundo. */
export function StakesFor({ universeId, playerId, name, onDone }: { universeId: string; playerId: string; name: string; onDone: () => void }) {
  const club = useMe().clubs.find((c) => c.universeId === universeId && c.permissions.includes('transfers.negotiate'));
  return club ? <StakesButton clubId={club.id} playerId={playerId} name={name} onDone={onDone} /> : null;
}

type Offer = Routes['getTransfers']['response'] extends { rights: { offers: (infer O)[] } } ? O : never;

/** Propostas de fatia entre pessoas: quem recebeu aceita (confirmando) ou recusa; quem mandou pode retirar. */
export function StakeOffers({ clubId, offers, reload }: { clubId: string; offers: Offer[]; reload: () => Promise<void> }) {
  const { i18n, say } = useUi();
  const { t } = i18n;
  const [accepting, setAccepting] = useState<string | null>(null);
  const { busy, error, run, clear } = useAction();
  const answer = (o: Offer, action: 'accept' | 'reject' | 'withdraw') => void run(async (call) => {
    await call('answerStakeOffer', { params: { clubId, offerId: o.id }, body: { action } });
    say(t(`stakes.answered.${action}`)); setAccepting(null); await reload();
  });
  return (
    <>
      <Failure error={error} />
      <ul className="stake-options" id="propostas-de-fatia">{offers.map((o) => (
        <li key={o.id}>
          <p>{t(`stakes.${o.received ? 'received' : 'sent'}.${o.action}`, { club: o.club, player: o.player, pct: o.pct, value: i18n.price(o.priceCents) })}</p>
          {o.level && o.worthCents && <p className="hint">{t('stakes.about', { age: o.age!, low: o.level.low, high: o.level.high, value: i18n.price(o.worthCents), pct: o.pct })}</p>}
          <div className="actions">
            {!o.received ? <Button busy={busy} onClick={() => answer(o, 'withdraw')}>{t('stakes.withdraw')}</Button>
              : accepting === o.id ? <><Button autoFocus kind="primary" busy={busy} onClick={() => answer(o, 'accept')}>{t('stakes.confirm', { value: i18n.price(o.priceCents) })}</Button><Button onClick={() => { clear(); setAccepting(null); }}>{t('transfers.back')}</Button></>
                : <><Button kind="primary" onClick={() => setAccepting(o.id)}>{t('stakes.accept')}</Button><Button busy={busy} onClick={() => answer(o, 'reject')}>{t('stakes.reject')}</Button></>}
          </div>
        </li>
      ))}</ul>
    </>
  );
}
