import { useState } from 'react';
import type { Routes } from '../api/v1.gen.ts';
import { Link, useUi } from '../app/context.tsx';
import { usePages, useQuery } from '../app/data.ts';
import { href } from '../app/paths.ts';
import { Empty, Loaded, More, PageTitle, Select } from '../ui/kit.tsx';

type Universe = Routes['getUniverses']['response']['universes'][number];

function Clubs({ universe }: { universe: Universe }) {
  const { i18n } = useUi();
  const { t } = i18n;
  const [country, setCountry] = useState('');
  // Países conhecidos até agora. O contrato não tem uma lista de países; ela cresce com as páginas lidas sem filtro.
  const all = usePages('getUniverseClubs', { params: { universeId: universe.id }, query: { limit: '100' } });
  const some = usePages('getUniverseClubs', { params: { universeId: universe.id }, query: country ? { country, limit: '100' } : { limit: '100' } });
  const countries = new Map(all.pages.flatMap((p) => p.clubs.map((c) => [c.country.id, c.country.name] as const)));
  const list = country ? some : all;
  return (
    <>
      <div className="filters"><Select label={t('universes.country')} value={country} options={[['', t('universes.allCountries')], ...countries]} onChange={setCountry} /></div>
      <Loaded query={list.first}>{() => (
        <div className="table-wrap"><table>
          <thead><tr><th scope="col">{t('club.club')}</th><th scope="col">{t('universes.country')}</th><th scope="col">{t('universes.division')}</th><th scope="col" className="num">{t('universes.reputation')}</th><th scope="col">{t('universes.control')}</th></tr></thead>
          <tbody>{list.pages.flatMap((p) => p.clubs).map((c) => (
            <tr key={c.id}>
              <th scope="row"><Link to={href.club(c.id)}>{c.name}</Link></th><td>{c.country.name}</td><td>{c.division?.name ?? t('app.none')}</td><td className="num">{c.reputation}</td>
              <td>{t(`universes.control.${c.control}`)}</td>
            </tr>
          ))}</tbody>
        </table></div>
      )}</Loaded>
      <More list={list} />
    </>
  );
}

export function UniversesPage() {
  const { i18n } = useUi();
  const { t } = i18n;
  const list = useQuery('getUniverses', {});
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
            <Clubs key={universe.id} universe={universe} />
          </>
        );
      }}</Loaded>
    </>
  );
}
