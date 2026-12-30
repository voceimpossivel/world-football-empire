import { Fragment, useState, type ReactNode } from 'react';
import type { Routes } from '../api/v1.gen.ts';
import { Link, useUi } from '../app/context.tsx';
import { useQuery } from '../app/data.ts';
import { plain } from '../app/game.ts';
import { WORLD_REFRESH } from '../app/me.tsx';
import { href } from '../app/paths.ts';
import { Position } from '../ui/club.tsx';
import { Empty, Field, Loaded, Notice, PageTitle, Panel } from '../ui/kit.tsx';
import { InUniverse } from './championships.tsx';

export type CallUp = Routes['getClubCallUps']['response']['callUps'][number];
type Nation = Routes['getNationalTeam']['response'];

/** Quem do clube está, ou vai estar, com a sua seleção. Vazio enquanto não se sabe. */
export function useCallUps(clubId: string): CallUp[] {
  return useQuery('getClubCallUps', { params: { clubId } }, WORLD_REFRESH).data?.callUps ?? [];
}
export function CalledUp({ list }: { list: readonly CallUp[] }) {
  const { i18n } = useUi();
  const { t } = i18n;
  if (!list.length) return null;
  // Quase sempre é uma data FIFA só: o período aparece uma vez, com os nomes em seguida.
  const spans = new Map<string, CallUp[]>();
  for (const c of list) { const k = `${c.from} ${c.to}`; spans.set(k, [...(spans.get(k) ?? []), c]); }
  return (
    <Notice kind="info">
      {[...spans].map(([k, who]) => (
        <Fragment key={k}>
          <p>{t('nations.away', { from: i18n.day(who[0]!.from), to: i18n.day(who[0]!.to) })}</p>
          <ul className="away">{who.map((c) => <li key={c.playerId}><Link to={href.player(c.playerId)}>{c.name}</Link> <Link to={href.nation(c.teamId)} aria-label={c.country.name}><Code>{c.country.code}</Code></Link></li>)}</ul>
        </Fragment>
      ))}
    </Notice>
  );
}

const Code = ({ children }: { children: string }) => <span className="country-code" aria-hidden="true">{children}</span>;

/** O país do clube da pessoa vem primeiro; a busca acha pelo nome, sem ligar para acento. */
function Nations({ universeId, clubId }: { universeId: string; clubId: string | undefined }) {
  const { i18n: { t, locale } } = useUi();
  const [text, setText] = useState('');
  const query = useQuery('getNationalTeams', { params: { universeId } }, WORLD_REFRESH);
  return (
    <Loaded query={query}>{({ teams }) => {
      if (!teams.length) return <Empty title={t('nations.empty')}><p>{t('nations.emptyHint')}</p></Empty>;
      const sorted = [...teams].sort((a, b) => a.country.name.localeCompare(b.country.name, locale)), shown = sorted.filter((x) => plain(x.country.name).includes(plain(text)));
      const list = (l: typeof teams) => <ul className="nations">{l.map((x) => <li key={x.teamId}><Link to={href.nation(x.teamId)}><Code>{x.country.code}</Code><span>{x.country.name}</span></Link></li>)}</ul>;
      return (
        <div className="stack">
          {clubId && !text && <Own clubId={clubId}>{(home) => { const own = sorted.filter((x) => x.country.id === home); return own.length > 0 && <Panel title={t('nations.home')}>{list(own)}</Panel>; }}</Own>}
          <div className="filters"><Field label={t('nations.search')} type="search" value={text} onChange={(e) => setText(e.target.value)} /></div>
          {shown.length ? list(shown) : <p role="status">{t('nations.notFound')}</p>}
        </div>
      );
    }}</Loaded>
  );
}
function Own({ clubId, children }: { clubId: string; children: (country: string) => ReactNode }) {
  const { data } = useQuery('getClub', { params: { clubId } });
  return data ? children(data.country.id) : null;
}
export function NationsPage() {
  const { i18n: { t } } = useUi();
  return <><PageTitle scene sub={<p className="lede">{t('nations.intro')}</p>}>{t('nations.title')}</PageTitle><InUniverse>{(universeId, clubId) => <Nations key={universeId} universeId={universeId} clubId={clubId} />}</InUniverse></>;
}

function Squad({ c }: { c: NonNullable<Nation['callUp']> }) {
  const { i18n } = useUi();
  const { t } = i18n;
  return (
    <Panel title={t('nations.squad')} aside={<p className="hint">{t('nations.span', { from: i18n.day(c.from), to: i18n.day(c.to) })}</p>}>
      <ul className="called">{c.players.map((p) => <li key={p.playerId}><Position code={p.position} /><Link to={href.player(p.playerId)}>{p.name}</Link>{p.club ? <Link className="hint" to={href.club(p.club.id)}>{p.club.name}</Link> : <span className="hint">{t('squad.noContract')}</span>}</li>)}</ul>
    </Panel>
  );
}
function Games({ d }: { d: Nation }) {
  const { i18n } = useUi();
  const { t } = i18n;
  // Primeiro os que faltam, do mais próximo; depois os resultados, do mais novo.
  const next = d.fixtures.filter((f) => !f.score).reverse(), games = [...next, ...d.fixtures.filter((f) => f.score)];
  if (!games.length) return <Panel title={t('nations.games')}><p className="hint">{t('nations.noGames')}</p></Panel>;
  return (
    <Panel title={t('nations.games')}><ul className="day-games">{games.map((f) => (
      <li key={f.id}>
        <Link to={href.nation(f.home.teamId)}><span>{f.home.country.name}</span><Code>{f.home.country.code}</Code></Link>
        <span className="versus">{f.score ? <strong>{f.score.home}–{f.score.away}</strong> : <span className="hint">{t(f.status ? `match.status.${f.status}` : 'match.notPlayed')}</span>}</span>
        <Link to={href.nation(f.away.teamId)}><Code>{f.away.country.code}</Code><span>{f.away.country.name}</span></Link>
        <span className="hint note">{i18n.day(f.day)}</span>
      </li>
    ))}</ul></Panel>
  );
}
export function NationPage({ teamId }: { teamId: string }) {
  const { i18n } = useUi(), { t } = i18n;
  const query = useQuery('getNationalTeam', { params: { teamId } }, WORLD_REFRESH);
  return (
    <Loaded query={query}>{(d) => (
      <>
        <PageTitle scene sub={<><p className="lede"><Link to={href.nations()}>{t('nations.title')}</Link></p><dl className="facts bio"><div><dt>{t('nations.nextCall')}</dt><dd>{i18n.day(d.nextWindow.calledOn)}</dd></div><div><dt>{t('nations.nextGames')}</dt><dd>{t('nations.span', { from: i18n.day(d.nextWindow.from), to: i18n.day(d.nextWindow.to) })}</dd></div></dl></>}>{d.country.name}</PageTitle>
        <div className="dash even">
          {d.callUp ? <Squad c={d.callUp} /> : <Panel title={t('nations.squad')}><p className="hint">{t('nations.never')}</p></Panel>}
          <Games d={d} />
        </div>
      </>
    )}</Loaded>
  );
}
