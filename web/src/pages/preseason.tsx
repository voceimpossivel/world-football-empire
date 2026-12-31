import { useEffect, useRef } from 'react';
import { Link, useUi } from '../app/context.tsx';
import { useQuery } from '../app/data.ts';
import { href } from '../app/paths.ts';
import { Button, Dialog } from '../ui/kit.tsx';
import { useRoomAsks } from './dashboard.tsx';
import { mine } from './transfers.tsx';

/**
 * Antes de saltar até a pré-temporada: o que tem prazo até lá e passaria em silêncio. Sem nada pendente, vai direto.
 */
export function BeforeSkip({ clubId, until, onGo, onClose }: { clubId: string; until: string; onGo: () => void; onClose: () => void }) {
  const { i18n: { t, day } } = useUi();
  const params = { params: { clubId } };
  const season = useQuery('getSeasonPreview', params), deals = useQuery('getTransfers', { ...params, query: { state: 'open', limit: '100' } }), loans = useQuery('getClubLoans', params);
  const room = useRoomAsks(clubId);
  const ready = [season, deals, loans].every((q) => q.data || q.error);
  const leaving = season.data?.canManage && season.data.turnsOn <= until ? season.data.players.filter((p) => p.outcome === 'not_renewed' && p.category === 'men_first').length : 0;
  const offers = deals.data?.negotiations.filter(mine).length ?? 0, asked = loans.data?.canManage ? loans.data.requests.length : 0;
  const items = [
    leaving && { key: 'contracts', to: href.club(clubId, 'contracts'), text: t('preseason.contracts', { n: leaving, day: day(season.data!.turnsOn) }) },
    offers && { key: 'offers', to: href.club(clubId, 'transfers'), text: t('preseason.offers', { n: offers }) },
    asked && { key: 'loans', to: href.club(clubId, 'contracts'), text: t('preseason.loans', { n: asked }) },
    room && { key: 'room', to: href.club(clubId, 'daily'), text: t('preseason.room', { n: room }) },
  ].filter((x) => !!x);
  const went = useRef(false);
  const go = () => { if (!went.current) { went.current = true; onGo(); onClose(); } };
  useEffect(() => { if (ready && !items.length) go(); });
  if (!ready || !items.length) return null;
  return (
    <Dialog title={t('preseason.title', { day: day(until) })} onClose={onClose}>
      <div className="stack">{items.map((x) => <p key={x.key} onClick={onClose}>{x.text} <Link to={x.to}>{t(`preseason.see.${x.key as 'contracts' | 'offers' | 'loans' | 'room'}`)}</Link></p>)}</div>
      <div className="actions"><Button kind="primary" onClick={go}>{t('preseason.go')}</Button></div>
    </Dialog>
  );
}
