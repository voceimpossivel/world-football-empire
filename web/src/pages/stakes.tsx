import { useState } from 'react';
import type { Routes } from '../api/v1.gen.ts';
import { useUi } from '../app/context.tsx';
import { useAction, useQuery } from '../app/data.ts';
import { useMe } from '../app/me.tsx';
import { Button, Dialog, Failure, Loaded, Notice } from '../ui/kit.tsx';

type Option = Routes['getPlayerStakes']['response']['options'][number];

/** Fatias do passe: o que dá para vender, recomprar ou comprar deste atleta hoje, com preço e confirmação. */
function Stakes({ clubId, playerId, name, onClose, onDone }: { clubId: string; playerId: string; name: string; onClose: () => void; onDone: () => void }) {
  const { i18n, say } = useUi();
  const { t } = i18n;
  const query = useQuery('getPlayerStakes', { params: { clubId, playerId } });
  const [chosen, choose] = useState<Option | null>(null);
  const { busy, error, run, clear } = useAction();
  const line = (o: Option) => t(`stakes.${o.action}`, { pct: o.pct, club: o.club ?? '', value: i18n.price(o.priceCents) });
  const close = (o: Option) => void run(async (call) => {
    await call('dealPlayerStake', { params: { clubId, playerId }, body: { action: o.action, pct: o.pct, priceCents: o.priceCents, club: o.club! } });
    say(t('stakes.done')); onDone();
  });
  return (
    <Dialog title={t('stakes.title', { player: name })} onClose={onClose}>
      <div className="stack">
        <p className="hint">{t('stakes.hint')}</p>
        <Loaded query={query}>{(data) => {
          if (!data.window?.open) return <Notice kind="info"><p>{t('stakes.closed', { day: data.window ? i18n.day(data.window.opensOn) : '–' })}</p></Notice>;
          if (!data.canNegotiate) return <p>{t('transfers.readOnly')}</p>;
          if (!data.options.length) return <p>{t('stakes.none')}</p>;
          if (chosen) return (
            <>
              <Notice kind="info"><p>{line(chosen)}. {t('stakes.final')}</p></Notice>
              <Failure error={error} />
              <div className="actions"><Button autoFocus kind="primary" busy={busy} onClick={() => close(chosen)}>{t('stakes.confirm', { value: i18n.price(chosen.priceCents) })}</Button><Button onClick={() => { clear(); choose(null); void query.reload(); }}>{t('transfers.back')}</Button></div>
            </>
          );
          const why = new Set(data.options.flatMap((o) => (o.refusal ? [o.refusal] : [])));
          return (
            <>
              <ul className="stake-options">{data.options.filter((o) => !o.refusal).map((o) => <li key={`${o.action}${o.pct}`}><Button onClick={() => choose(o)}>{line(o)}</Button></li>)}</ul>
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
