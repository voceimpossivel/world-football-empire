import { Link, useUi } from '../app/context.tsx';
import { useQuery } from '../app/data.ts';
import { WORLD_REFRESH, useMe } from '../app/me.tsx';
import { href } from '../app/paths.ts';

/** Como anda a venda de quem está na lista: há proposta aberta e de quem é a vez. Só para quem vê as negociações. */
export function ForSale({ clubId, playerId }: { clubId: string; playerId: string }) {
  const sees = useMe().clubs.find((c) => c.id === clubId)?.permissions.includes('transfers.view');
  return sees ? <Offers clubId={clubId} playerId={playerId} /> : null;
}
function Offers({ clubId, playerId }: { clubId: string; playerId: string }) {
  const { i18n } = useUi();
  const { t } = i18n;
  const d = useQuery('getTransfers', { params: { clubId }, query: { state: 'open', limit: '100' } }, WORLD_REFRESH).data;
  if (!d) return null;
  const open = d.negotiations.filter((n) => n.role === 'seller' && n.player.id === playerId && n.state === 'open');
  // A que espera resposta do clube vem primeiro.
  const offer = open.find((n) => n.awaiting === 'seller') ?? open[0];
  if (!offer) return <p className="hint for-sale">{t('sale.none')}</p>;
  return (
    <p className="for-sale">
      {t(offer.awaiting === 'seller' ? 'sale.waiting' : 'sale.running', { value: i18n.money(offer.feeCents), club: offer.counterpart.name, day: i18n.day(offer.expiresOn) })}{' '}
      <Link to={href.club(clubId, 'transfers')} {...(offer.awaiting === 'seller' && { className: 'btn primary' })}>{t('sale.see')}</Link>
    </p>
  );
}
