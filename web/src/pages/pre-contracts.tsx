import { useState } from 'react';
import type { Routes } from '../api/v1.gen.ts';
import { Link, useUi } from '../app/context.tsx';
import { usePages, useQuery } from '../app/data.ts';
import { POSITIONS } from '../app/game.ts';
import { WORLD_REFRESH } from '../app/me.tsx';
import { href } from '../app/paths.ts';
import { Button, Filters, Loaded, More, Panel, Select, TableWrap } from '../ui/kit.tsx';
import { Deal } from './deal.tsx';
import { MarketCard } from './market-card.tsx';

type Target = Routes['getPreContractTargets']['response']['players'][number];
type Position = Routes['getPreContractTargets']['query']['position'];

/** Quem assinou ou ainda pensa em uma proposta para o ano que vem, dos dois lados. Sem ninguém, não ocupa espaço. */
export function PreContractDeals({ clubId, quiet }: { clubId: string; /** Só aparece quando há alguém. */ quiet?: boolean }) {
  const { i18n } = useUi();
  const { t } = i18n;
  const query = useQuery('getPreContracts', { params: { clubId } }, WORLD_REFRESH);
  if (quiet && !query.data?.deals.length) return null;
  return (
    <Panel title={t('pre.deals')}>
      <Loaded query={query}>{(d) => (!d.deals.length ? <p role="status">{t('pre.noDeals')}</p> : (
        <TableWrap><table className="stacked" role="table">
          <thead role="rowgroup"><tr role="row"><th scope="col">{t('squad.name')}</th><th scope="col">{t('pre.move')}</th><th scope="col">{t('pre.state')}</th><th scope="col">{t('contracts.until')}</th></tr></thead>
          <tbody role="rowgroup">{d.deals.map((x) => (
            <tr key={`${x.player.id}/${x.club.id}`} role="row">
              <th scope="row" role="rowheader"><Link to={href.player(x.player.id)}>{x.player.name}</Link> <span className="hint">{i18n.code('position.short', x.player.position)}, {t('transfers.years', { n: x.player.age })}</span></th>
              <td role="cell" data-label={t('pre.move')}>{t(x.direction === 'in' ? 'pre.in' : 'pre.out', { club: x.club.name })}</td>
              <td role="cell" data-label={t('pre.state')}>{t(`pre.${x.state}`, { day: i18n.day(x.day) })}{x.why && <span className="hint"> {t(`pre.why.${x.why}`)}</span>}</td>
              <td role="cell" data-label={t('contracts.until')}>{x.contractEndsOn ? `${i18n.day(x.contractEndsOn)}, ${i18n.money(x.wageCentsMonth!)}` : '–'}</td>
            </tr>
          ))}</tbody>
        </table></TableWrap>
      ))}</Loaded>
    </Panel>
  );
}

/** Atletas nos últimos seis meses de contrato com outro clube: dá para assinar agora e recebê-los em janeiro, sem pagar transferência. */
export function PreContractTargets({ clubId, universeId }: { clubId: string; universeId: string }) {
  const { i18n } = useUi();
  const { t } = i18n;
  const [position, setPosition] = useState<Position>('ST'), [maxAge, setMaxAge] = useState(''), [target, setTarget] = useState<Target | null>(null);
  const countries = useQuery('getUniverses', {}).data?.universes.find((u) => u.id === universeId)?.countries ?? [];
  const list = usePages('getPreContractTargets', { params: { clubId }, query: { position, limit: '12', ...(maxAge && { maxAge }) } });
  const note = (p: Target) => (p.interest === 'likely' ? { good: p.fitsPayroll, text: t(p.fitsPayroll ? 'pre.likely' : 'pre.tooDear') } : { good: false, text: t(p.why === 'ambition' ? 'why.ambition' : p.why === 'club_level' || p.why === 'synthetic_pitch' ? `why.${p.why}` : p.interest === 'no' ? 'pre.no' : 'pre.unlikely'), ...((p.why === 'ambition' || p.why === 'club_level' || p.why === 'synthetic_pitch') && { more: t(`why.${p.why}.more`) }) });
  return (
    <Panel title={t('pre.title')}>
      <Loaded query={list.first}>{(first) => {
        const players = list.pages.flatMap((p) => p.players), days = { opens: i18n.day(first.period.opensOn), closes: i18n.day(first.period.closesOn) };
        if (!first.period.open) return <p className="hint">{t('pre.closed', days)}</p>;
        return (
          <>
            <p className="hint">{t('pre.hint', days)}</p>
            <Filters active={[i18n.code('position', position), maxAge && `${t('pre.maxAge')}: ${maxAge}`]}>
              <Select label={t('pre.position')} value={position} options={POSITIONS.map((p) => [p as Position, i18n.code('position', p)] as const)} onChange={setPosition} />
              <Select label={t('pre.maxAge')} value={maxAge} options={[['', t('transfers.any')], ...['21', '23', '25', '28', '32'].map((n) => [n, n] as const)]} onChange={setMaxAge} />
            </Filters>
            {!players.length ? <p role="status">{t('pre.none')}</p> : <ul className="market">{players.map((p) => (
              <MarketCard key={p.id} player={{ ...p, country: countries.find((c) => c.id === p.countryId)?.name }} club={p.club} from={<Link to={href.club(p.club.id)}>{p.club.name}</Link>} price={[t('pre.wage'), p.interest === 'no' ? '–' : i18n.money(p.guideWageCentsMonth)]} note={note(p)}
                action={first.canSign && p.interest !== 'no' && <Button kind="primary" aria-label={t('pre.offerOne', { player: p.name })} onClick={() => setTarget(p)}>{t('pre.offer')}</Button>} />
            ))}</ul>}
          </>
        );
      }}</Loaded>
      <More list={list} />
      {target && <PreOffer clubId={clubId} target={target} onClose={() => setTarget(null)} onSent={() => { setTarget(null); void list.first.reload(); }} />}
    </Panel>
  );
}

/** A proposta para o ano que vem: a mesma da lista de fim de contrato e do resultado da busca. */
export function PreOffer({ clubId, target, onClose, onSent }: { clubId: string; target: { id: string; name: string; club: { name: string }; guideWageCentsMonth: string }; onClose: () => void; onSent: () => void }) {
  const { i18n, say } = useUi();
  const { t } = i18n;
  let decides = '';
  return (
    <Deal title={t('pre.offerTitle', { player: target.name })} wage={target.guideWageCentsMonth} seasons={2} seasonsHint={t('pre.seasonsHint')} offersLeft={null} onClose={onClose}
      extra={<p className="hint">{t('pre.thinks', { club: target.club.name })}</p>}
      send={async (call, terms) => { const a = await call('offerPreContract', { params: { clubId }, body: { ...terms, playerId: target.id } }); if (a.decidesOn) decides = i18n.day(a.decidesOn); return { ...a, outcome: a.outcome === 'listening' ? 'accepted' : 'refused' }; }}
      onSigned={() => { say(t('pre.sent', { player: target.name, day: decides })); onSent(); }} />
  );
}
