import { Link, useUi } from '../app/context.tsx';
import { useQuery } from '../app/data.ts';
import { WORLD_REFRESH, useMe } from '../app/me.tsx';
import { href } from '../app/paths.ts';

/** Como anda a venda de quem está na lista: há proposta aberta e de quem é a vez. Só para quem vê as negociações. */
export function ForSale(props: ForSaleProps) {
  const sees = useMe().clubs.find((c) => c.id === props.clubId)?.permissions.includes('transfers.view');
  return sees ? <Offers {...props} /> : null;
}
/** since: o dia em que foi posto à venda; today: o dia do jogo. */
interface ForSaleProps { clubId: string; playerId: string; since: string | null; today: string }
function Offers({ clubId, playerId, since, today }: ForSaleProps) {
  const { i18n } = useUi();
  const { t } = i18n;
  const d = useQuery('getTransfers', { params: { clubId }, query: { state: 'open', limit: '100' } }, WORLD_REFRESH).data;
  if (!d) return null;
  const open = d.negotiations.filter((n) => n.role === 'seller' && n.player.id === playerId && n.state === 'open');
  // A que espera resposta do clube vem primeiro.
  const offer = open.find((n) => n.awaiting === 'seller') ?? open[0];
  const days = since === null ? 0 : Math.round((Date.parse(today) - Date.parse(since)) / 86_400_000);
  const age = since === null ? null : days > 1 ? t('sale.days', { n: days }) : t('sale.since', { day: i18n.day(since) });
  if (!offer) return <p className="hint for-sale">{age ?? t('sale.listed')} {t('sale.none')}</p>;
  return (
    <p className="for-sale">
      {age && <span className="hint">{age} </span>}
      {t(offer.awaiting === 'seller' ? 'sale.waiting' : 'sale.running', { value: i18n.money(offer.feeCents), club: offer.counterpart.name, day: i18n.day(offer.expiresOn) })}{' '}
      <Link to={href.club(clubId, 'transfers')} {...(offer.awaiting === 'seller' && { className: 'btn primary' })}>{t('sale.see')}</Link>
    </p>
  );
}
