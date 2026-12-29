import { useState } from 'react';
import type { Routes } from '../api/v1.gen.ts';
import { Link, useUi } from '../app/context.tsx';
import { usePages, useQuery } from '../app/data.ts';
import { WORLD_REFRESH } from '../app/me.tsx';
import { href } from '../app/paths.ts';
import { ClubName } from '../ui/club.tsx';
import { Bar, Empty, Loaded, More, PageTitle, Select, TableWrap } from '../ui/kit.tsx';
import { WorldClock } from './pace.tsx';

type Universe = Routes['getUniverses']['response']['universes'][number];

function Clubs({ universe }: { universe: Universe }) {
  const { i18n } = useUi();
  const { t } = i18n;
  const [country, setCountry] = useState('');
  const list = usePages('getUniverseClubs', { params: { universeId: universe.id }, query: country ? { country, limit: '100' } : { limit: '100' } });
  return (
    <>
      <div className="filters"><Select label={t('universes.country')} value={country} options={[['', t('universes.allCountries')], ...universe.countries.map((c) => [c.id, c.name] as const)]} onChange={setCountry} /></div>
      <Loaded query={list.first}>{() => (
        <TableWrap><table>
          <thead><tr><th scope="col">{t('club.club')}</th><th scope="col">{t('universes.country')}</th><th scope="col">{t('universes.division')}</th><th scope="col" className="num">{t('universes.reputation')}</th><th scope="col">{t('universes.control')}</th></tr></thead>
          <tbody>{list.pages.flatMap((p) => p.clubs).map((c) => (
            <tr key={c.id}>
              <th scope="row"><Link to={href.club(c.id)}><ClubName name={c.name} /></Link></th><td>{c.country.name}</td><td>{c.division?.name ?? t('app.none')}</td><td className="num fresh">{c.reputation}<Bar value={c.reputation} /></td>
              <td>{t(`universes.control.${c.control}`)}</td>
            </tr>
          ))}</tbody>
        </table></TableWrap>
      )}</Loaded>
      <More list={list} />
    </>
  );
}

export function UniversesPage() {
  const { i18n } = useUi();
  const { t } = i18n;
  const list = useQuery('getUniverses', {}, WORLD_REFRESH);
  const [picked, pick] = useState<string | null>(null);
  return (
    <>
      <PageTitle sub={<p className="lede">{t('universes.intro')}</p>}>{t('universes.title')}</PageTitle>
      <Loaded query={list}>{({ universes }) => {
        const universe = universes.find((u) => u.id === picked) ?? universes[0];
        if (!universe) return <Empty title={t('universes.empty')}><p>{t('universes.emptyHint')}</p></Empty>;
        return (
          <>
            {universes.length > 1 && <div className="filters"><Select label={t('universes.universe')} value={universe.id} options={universes.map((u) => [u.id, u.name] as const)} onChange={pick} /></div>}
            <p>{t('universes.today', { name: universe.name, day: i18n.day(universe.currentDay) })}</p>
            {universe.pace && <WorldClock pace={universe.pace} today={universe.currentDay} />}
            <Clubs key={universe.id} universe={universe} />
          </>
        );
      }}</Loaded>
    </>
  );
}
