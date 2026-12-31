import { useState } from 'react';
import { useUniverseName } from '../app/worlds.tsx';
import type { Routes } from '../api/v1.gen.ts';
import { Link, useUi } from '../app/context.tsx';
import { usePages, useQuery } from '../app/data.ts';
import { WORLD_REFRESH, useMe } from '../app/me.tsx';
import { href } from '../app/paths.ts';
import { ClubName } from '../ui/club.tsx';
import { CountrySelect, DivisionPicker, HOME, homeCountry, useDivisions } from '../ui/divisions.tsx';
import { Bar, Empty, Loaded, More, PageTitle, Select, TableWrap } from '../ui/kit.tsx';
import { WorldClock } from './pace.tsx';

type Universe = Routes['getUniverses']['response']['universes'][number];

function Clubs({ universe }: { universe: Universe }) {
  const { i18n: { locale } } = useUi();
  // Com um país só, a coluna e o filtro não dizem nada.
  const many = universe.countries.filter((c) => c.clubs).length > 1;
  const [country, setCountry] = useState(!many || homeCountry(universe.countries, locale) === universe.countries.find((c) => c.code === HOME[locale])?.id ? homeCountry(universe.countries, locale) : '');
  // Divisão é de um país: olhando todos juntos, não há o que separar.
  const divisions = useDivisions(universe.id, universe.countries.find((c) => c.id === country));
  return (
    <>
      {many && <div className="filters"><CountrySelect countries={universe.countries} value={country} onChange={setCountry} all /></div>}
      <DivisionPicker divisions={divisions} all />
      {divisions.tier !== undefined && <ClubTable key={`${country}-${divisions.tier}`} universe={universe} country={country} tier={divisions.tier} />}
    </>
  );
}

function ClubTable({ universe, country, tier }: { universe: Universe; country: string; tier: number | null }) {
  const { i18n: { t } } = useUi();
  const many = universe.countries.length > 1;
  const list = usePages('getUniverseClubs', { params: { universeId: universe.id }, query: { limit: '50', ...(country && { country }), ...(tier !== null && { tier: String(tier) }) } });
  return (
    <>
      <Loaded query={list.first}>{() => (
        <TableWrap><table className="stacked slim atlas" role="table">
          <thead role="rowgroup"><tr role="row"><th scope="col">{t('club.club')}</th>{many && !country && <th scope="col">{t('universes.country')}</th>}<th scope="col">{t('universes.division')}</th><th scope="col" className="num">{t('universes.reputation')}</th></tr></thead>
          <tbody role="rowgroup">{list.pages.flatMap((p) => p.clubs).map((c) => (
            <tr key={c.id} role="row">
              <th scope="row" role="rowheader"><Link to={href.club(c.id)}><ClubName club={c} /></Link>{' '}{c.control === 'human' && <span className="hint human">{t('universes.yours')}</span>}</th>{many && !country && <td role="cell" data-label={t('universes.country')}>{c.country.name}</td>}<td role="cell" data-label={t('universes.division')}>{c.division?.name ?? t('app.none')}</td><td role="cell" className="num fresh" data-label={t('universes.reputation')}>{c.reputation}<Bar value={c.reputation} /></td>
            </tr>
          ))}</tbody>
        </table></TableWrap>
      )}</Loaded>
      <More list={list} />
    </>
  );
}

export function UniversesPage({ at }: { at: string | null }) {
  const { i18n } = useUi();
  const { t } = i18n;
  const list = useQuery('getUniverses', {}, WORLD_REFRESH);
  const { clubs } = useMe();
  const [picked, pick] = useState<string | null>(at);
  const nameOf = useUniverseName();
  return (
    <>
      <PageTitle scene sub={<p className="lede">{t('universes.intro')}</p>}>{t('universes.title')}</PageTitle>
      <Loaded query={list}>{({ universes }) => {
        const universe = universes.find((u) => u.id === picked) ?? universes.find((u) => u.id === clubs[0]?.universeId) ?? universes[0];
        if (!universe) return <Empty title={t('universes.empty')}><p>{t('universes.emptyHint')}</p></Empty>;
        // Escolhendo o primeiro clube de um mundo de pessoas, a lista vem antes: trocar de mundo e o relógio só atrapalham.
        const choosing = universe.access !== 'official' && !clubs.some((c) => c.universeId === universe.id);
        return (
          <>
            {!choosing && universes.length > 1 && <div className="filters"><Select label={t('universes.universe')} value={universe.id} options={universes.map((u) => [u.id, nameOf(u)] as const)} onChange={pick} /></div>}
            {universe.access !== 'official' && <p><Link to={href.worlds()}>{t('worlds.title')}</Link></p>}
            <p>{t('universes.today', { name: universe.name, day: i18n.day(universe.currentDay) })}</p>
            {!choosing && universe.pace && <WorldClock pace={universe.pace} today={universe.currentDay} />}
            <Clubs key={universe.id} universe={universe} />
          </>
        );
      }}</Loaded>
    </>
  );
}
