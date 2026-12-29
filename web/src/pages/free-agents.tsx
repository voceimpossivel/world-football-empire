import { useState } from 'react';
import type { Routes } from '../api/v1.gen.ts';
import { Link, useUi } from '../app/context.tsx';
import { usePages, useQuery } from '../app/data.ts';
import { POSITIONS } from '../app/game.ts';
import { href } from '../app/paths.ts';
import { Bar, Button, Loaded, More, Panel, Select, TableWrap } from '../ui/kit.tsx';
import { Deal } from './deal.tsx';

type Free = Routes['getFreeAgents']['response']['players'][number];
type Category = NonNullable<Routes['signFreeAgent']['body']['category']>;
const CATEGORIES = ['men_first', 'men_u20', 'men_u17'] as const;

/** Atletas sem clube: não há com quem negociar além deles. */
export function FreeAgents({ clubId, universeId }: { clubId: string; universeId: string }) {
  const { i18n, say } = useUi();
  const { t } = i18n;
  type Position = Routes['getFreeAgents']['query']['position'];
  const [position, setPosition] = useState<Position>('ST');
  const [maxAge, setMaxAge] = useState('');
  const [target, setTarget] = useState<Free | null>(null);
  const [category, setCategory] = useState<Category>('men_first');
  const countries = useQuery('getUniverses', {}).data?.universes.find((u) => u.id === universeId)?.countries ?? [];
  const list = usePages('getFreeAgents', { params: { clubId }, query: { position, limit: '25', ...(maxAge && { maxAge }) } });
  return (
    <Panel title={t('free.title')}>
      <p className="hint">{t('free.hint')}</p>
      <div className="filters">
        <Select label={t('free.position')} value={position} options={POSITIONS.map((p) => [p as Position, i18n.code('position', p)] as const)} onChange={setPosition} />
        <Select label={t('free.maxAge')} value={maxAge} options={[['', t('transfers.any')], ...['18', '21', '23', '25', '28', '32'].map((n) => [n, n] as const)]} onChange={setMaxAge} />
      </div>
      <Loaded query={list.first}>{(first) => {
        const players = list.pages.flatMap((p) => p.players), can = first.canSign && (first.window?.open ?? false);
        if (!players.length) return <p role="status">{t('free.none')}</p>;
        return (
          <TableWrap><table>
            <thead><tr><th scope="col">{t('squad.name')}</th><th scope="col">{t('universes.country')}</th><th scope="col" className="num">{t('squad.age')}</th><th scope="col">{t('transfers.level')}</th><th scope="col" className="num">{t('free.wage')}</th>{can && <th scope="col">{t('members.action')}</th>}</tr></thead>
            <tbody>{players.map((p) => (
              <tr key={p.id}>
                <th scope="row"><Link to={href.player(p.id)}>{p.name}</Link></th><td>{countries.find((c) => c.id === p.countryId)?.name ?? '–'}</td><td className="num">{p.age}</td>
                <td className="with-bar"><span className="num">{t('player.between', { low: p.level.low, high: p.level.high })}</span><Bar value={p.level.high} low={p.level.low} /></td><td className="num">{i18n.money(p.guideWageCentsMonth)}</td>
                {can && <td><Button kind="quiet" aria-label={t('free.signOne', { player: p.name })} onClick={() => setTarget(p)}>{t('free.sign')}</Button></td>}
              </tr>
            ))}</tbody>
          </table></TableWrap>
        );
      }}</Loaded>
      <More list={list} />
      {target && <Deal title={t('free.signTitle', { player: target.name })} wage={target.guideWageCentsMonth} seasons={1} offersLeft={null} onClose={() => setTarget(null)}
        extra={<Select label={t('transfers.team')} value={category} options={CATEGORIES.map((c) => [c, i18n.code('category', c)] as const)} onChange={setCategory} />}
        send={(call, terms) => call('signFreeAgent', { params: { clubId }, body: { ...terms, playerId: target.id, category } })}
        onSigned={(a) => { say(t('free.signed', { player: target.name, day: i18n.day(a.contractEndsOn) })); setTarget(null); void list.first.reload(); }} />}
    </Panel>
  );
}
