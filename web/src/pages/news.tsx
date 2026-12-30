import { useState, type ReactNode } from 'react';
import type { Routes } from '../api/v1.gen.ts';
import { Link, useUi } from '../app/context.tsx';
import { usePages } from '../app/data.ts';
import { WORLD_REFRESH } from '../app/me.tsx';
import { href } from '../app/paths.ts';
import { Check, Empty, Loaded, More, Panel, Select } from '../ui/kit.tsx';

type Item = Routes['getClubNews']['response']['news'][number];

function Story({ n }: { n: Item }) {
  const { i18n: { t, day } } = useUi();
  const links = [n.matchId && [href.match(n.matchId), t('news.match')], n.playerId && [href.player(n.playerId), t('news.player')], n.editionId && [href.edition(n.editionId), t('news.edition')], [href.club(n.clubId), t('news.club')]] as const;
  return (
    <li data-weight={n.importance}>
      <h3>{n.headline}</h3>
      <p className="hint">{day(n.day)}</p>
      <p>{n.body}</p>
      <p className="links">{links.map((l) => l && <Link key={l[1]} to={l[0]} aria-label={`${l[1]}: ${n.headline}`}>{l[1]}</Link>)}</p>
    </li>
  );
}

type Query = { locale: NonNullable<Routes['getClubNews']['query']['locale']>; limit: string; minImportance?: string };
type Pages = ReturnType<typeof usePages<'getClubNews'>>;

function Stories({ list, instead, clubId }: { list: Pages; /** O que mostrar sob o aviso de lista vazia. */ instead?: ReactNode; /** Num clube, desfalque só do próprio clube: o do adversário não é notícia dele. */ clubId?: string }) {
  const { i18n: { t } } = useUi();
  const news = list.pages.flatMap((p) => p.news).filter((n) => !clubId || n.code !== 'absence' || n.clubId === clubId);
  const none = () => {
    if (!instead) return <Empty title={t('news.empty')}><p>{t('news.emptyHint')}</p></Empty>;
    return <div className="stack"><p>{t('news.none')}</p><h3>{t('news.fromWorld')}</h3>{instead}</div>;
  };
  return <><Loaded query={list.first}>{() => (news.length ? <ul className="offers stories">{news.map((n) => <Story key={n.id} n={n} />)}</ul> : none())}</Loaded><More list={list} /></>;
}
const OfClub = ({ clubId, query, instead }: { clubId: string; query: Query; instead: ReactNode }) => <Stories clubId={clubId} instead={instead} list={usePages('getClubNews', { params: { clubId }, query }, WORLD_REFRESH)} />;
const OfWorld = ({ universeId, query }: { universeId: string; query: Query }) => <Stories list={usePages('getUniverseNews', { params: { universeId }, query }, WORLD_REFRESH)} />;

/** Notícias saem de fatos do mundo e chegam escritas no idioma pedido. */
export function NewsSection({ clubId, universeId }: { clubId: string; universeId: string }) {
  const { i18n: { t, locale } } = useUi();
  const [from, setFrom] = useState<'club' | 'world'>('club');
  const [main, setMain] = useState(false);
  const query: Query = { locale, limit: '20', ...(main && { minImportance: '2' }) };
  return (
    <>
      <div className="filters">
        <Select label={t('news.from')} value={from} options={[['club', t('news.fromClub')], ['world', t('news.fromWorld')]] as const} onChange={setFrom} />
        <Check label={t('news.main')} checked={main} onChange={setMain} />
      </div>
      <Panel title={t(from === 'club' ? 'news.fromClub' : 'news.fromWorld')}>{from === 'club' ? <OfClub clubId={clubId} query={query} instead={<OfWorld universeId={universeId} query={query} />} /> : <OfWorld universeId={universeId} query={query} />}</Panel>
    </>
  );
}
