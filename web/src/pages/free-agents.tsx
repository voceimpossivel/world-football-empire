import { useRef, useState } from 'react';
import type { Routes } from '../api/v1.gen.ts';
import { useUi } from '../app/context.tsx';
import { usePages, useQuery } from '../app/data.ts';
import { Button, Loaded, Filters, More, Notice, Panel, Select } from '../ui/kit.tsx';
import { Deal } from './deal.tsx';
import { MarketCard, SortBy, SORTS, type Sort } from './market-card.tsx';
import { PositionChips } from './market-tabs.tsx';

type Free = Routes['getFreeAgents']['response']['players'][number];
type Category = NonNullable<Routes['signFreeAgent']['body']['category']>;
const CATEGORIES = ['men_first', 'men_u20', 'men_u17'] as const;

/** Atletas sem clube: não há com quem negociar além deles. */
export function FreeAgents({ wages, clubId, universeId }: { /** Quanto ainda cabe na folha por mês. */ wages: string | null; clubId: string; universeId: string }) {
  const { i18n, say } = useUi();
  const { t } = i18n;
  type Position = Routes['getFreeAgents']['query']['position'];
  const [position, setPosition] = useState<Position>('ST');
  const [maxAge, setMaxAge] = useState('');
  const [sort, setSort] = useState<Exclude<Sort, 'value'>>('');
  const [target, setTarget] = useState<Free | null>(null);
  // Referência, não estado: o aviso é montado pela mesma renderização que enviou a proposta.
  const offered = useRef('0');
  const [category, setCategory] = useState<Category>('men_first');
  const [within, setWithin] = useState<'wages' | 'any'>(wages ? 'wages' : 'any'), maxWageCentsMonth = within === 'wages' ? wages : null;
  const countries = useQuery('getUniverses', {}).data?.universes.find((u) => u.id === universeId)?.countries ?? [];
  const list = usePages('getFreeAgents', { params: { clubId }, query: { position, limit: '12', ...SORTS[sort], ...(maxAge && { maxAge }), ...(maxWageCentsMonth && { maxWageCentsMonth }) } });
  return (
    <Panel title={t('free.title')}>
      <p className="hint">{t('free.hint')}</p>
      <PositionChips label={t('free.position')} value={position!} onChange={setPosition} />
      <Filters active={[maxAge && `${t('free.maxAge')}: ${maxAge}`, maxWageCentsMonth && t('free.upTo', { value: i18n.money(maxWageCentsMonth) })]}>
        <Select label={t('free.maxAge')} value={maxAge} options={[['', t('transfers.any')], ...['18', '21', '23', '25', '28', '32'].map((n) => [n, n] as const)]} onChange={setMaxAge} />
        {wages && <Select label={t('free.wage')} value={within} options={[['wages', t('free.upTo', { value: i18n.money(wages) })], ['any', t('transfers.any')]] as const} onChange={setWithin} />}
      </Filters>
      <SortBy options={['', 'level', 'wage', 'age']} value={sort} onChange={(v) => setSort(v as Exclude<Sort, 'value'>)} />
      <Loaded query={list.first}>{(first) => {
        const players = list.pages.flatMap((p) => p.players), can = first.canSign && (first.window?.open ?? false);
        // Fora da janela só tem botão quem já estava sem clube quando ela fechou: a tela diz por quê.
        const closed = first.canSign && !can && <Notice kind="info"><p>{first.window && first.window.opensOn > first.currentDay ? t('free.closedUntil', { day: i18n.day(first.window.opensOn) }) : t('free.closed')}</p></Notice>;
        if (!players.length) return <>{closed}<p role="status">{t(maxWageCentsMonth ? 'free.noneWithin' : 'free.none')}</p></>;
        return (<>
          {closed}
          <ul className="market">{players.map((p) => (
            <MarketCard key={p.id} player={p} club={{ name: '' }} {...(p.why && p.why !== 'money' && { note: { good: false, text: t(`why.${p.why}`), more: p.why === 'ambition' ? t('why.ambition.more') : `${t('why.club_level.more')} ${t('why.asks', { value: i18n.money(p.askWageCentsMonth ?? p.guideWageCentsMonth) })}` } })} price={[t(wages && BigInt(p.guideWageCentsMonth) > BigInt(wages) ? 'free.wageOver' : 'free.wage'), i18n.money(p.guideWageCentsMonth)]} from={countries.find((c) => c.id === p.countryId)?.name ?? '–'}
              action={first.canSign && p.signableNow && p.interest !== 'no' && <Button kind="primary" aria-label={t('free.signOne', { player: p.name })} onClick={() => setTarget(p)}>{t('free.sign')}</Button>} />
          ))}</ul>
        </>);
      }}</Loaded>
      <More list={list} />
      {target && <Deal title={t('free.signTitle', { player: target.name })} wage={target.askWageCentsMonth ?? target.guideWageCentsMonth} seasons={1} offersLeft={null} submitLabel={t('free.sign')} payroll={{ clubId }} onClose={() => setTarget(null)}
        extra={<Select label={t('transfers.team')} value={category} options={CATEGORIES.map((c) => [c, i18n.code('category', c)] as const)} onChange={setCategory} />}
        send={(call, terms) => { offered.current = terms.wageCentsMonth; return call('signFreeAgent', { params: { clubId }, body: { ...terms, playerId: target.id, category } }); }}
        onSigned={(a) => { say(t('free.signed', { player: target.name, day: i18n.day(a.contractEndsOn), wage: i18n.price(offered.current) })); setTarget(null); void list.first.reload(); }} />}
    </Panel>
  );
}
