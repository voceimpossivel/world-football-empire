import { useState, type ReactNode } from 'react';
import type { Routes } from '../api/v1.gen.ts';
import { Link, useUi } from '../app/context.tsx';
import { usePages, useQuery } from '../app/data.ts';
import { addDays, formOf, mainLeague } from '../app/game.ts';
import { WORLD_REFRESH } from '../app/me.tsx';
import { href } from '../app/paths.ts';
import { Check, Empty, Loaded, More, Panel, Select } from '../ui/kit.tsx';
import { useCompetitions } from './dashboard.tsx';
import { FixtureList } from './fixtures.tsx';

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

const SPAN = 60, RESULTS = 3;
/** O placar é o fato mais recente do clube, e nem todo jogo vira notícia: os últimos do time principal abrem a página. */
function Results({ clubId, today }: { clubId: string; today: string }) {
  const { i18n: { t } } = useUi();
  const teamId = mainLeague(useCompetitions(clubId))?.teamId;
  const d = useQuery('getClubFixtures', { params: { clubId }, query: { from: addDays(today, -SPAN), to: today, limit: '100', ...(teamId && { teamId }) } }, WORLD_REFRESH).data;
  const last = teamId ? (d?.fixtures.filter((f) => formOf(f)) ?? []).slice(-RESULTS).reverse() : [];
  return last.length ? <Panel title={t('club.recent')}><FixtureList fixtures={last} /></Panel> : null;
}

/** Notícias saem de fatos do mundo e chegam escritas no idioma pedido. */
export function NewsSection({ clubId, universeId, today }: { clubId: string; universeId: string; today: string }) {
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
      {from === 'club' && !main && <Results clubId={clubId} today={today} />}
      <Panel title={t(from === 'club' ? 'news.fromClub' : 'news.fromWorld')}>{from === 'club' ? <OfClub clubId={clubId} query={query} instead={<OfWorld universeId={universeId} query={query} />} /> : <OfWorld universeId={universeId} query={query} />}</Panel>
    </>
  );
}
