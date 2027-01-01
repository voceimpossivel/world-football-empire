import { Fragment, useState, type ReactNode } from 'react';
import { useUniverseName } from '../app/worlds.tsx';
import type { Routes } from '../api/v1.gen.ts';
import { Link, useUi } from '../app/context.tsx';
import { useQuery } from '../app/data.ts';
import { byCountry, plain, seasonName } from '../app/game.ts';
import { WORLD_REFRESH, useMe } from '../app/me.tsx';
import { href } from '../app/paths.ts';
import { ClubName, Crest } from '../ui/club.tsx';
import { Button, Empty, Field, Icon, Loaded, Notice, PageTitle, Panel, Select, TableWrap } from '../ui/kit.tsx';
import { Score } from './fixtures.tsx';

type Championship = Routes['getUniverseCompetitions']['response']['competitions'][number];

function Row({ c }: { c: Championship }) {
  const { i18n } = useUi();
  const { t } = i18n;
  // O servidor diz em que ano começa a edição de agora; a anterior começa com a mesma distância do seu nome.
  const before = c.lastChampion && seasonName({ season: c.lastChampion.season, seasonStartsYear: Number(c.lastChampion.season) - Number(c.edition.season) + c.edition.seasonStartsYear });
  return (
    <li>
      <span className="tier" aria-hidden="true">{c.tier !== null ? t('champs.tier', { n: c.tier }) : <Icon name="competitions" />}</span>
      <div><h3><Link to={href.edition(c.edition.id)}>{c.name}</Link></h3><p className="hint">{seasonName(c.edition)}, {t(`competitions.state.${c.edition.state}`)}</p></div>
      {c.lastChampion && <p className="hint last">{t('champs.last', { season: before! })} <Link to={href.side(c.lastChampion.team)}><ClubName club={c.lastChampion.team} /></Link></p>}
    </li>
  );
}

function World({ universeId, home }: { universeId: string; home: string | null }) {
  const { i18n } = useUi();
  const { t } = i18n;
  const [country, setCountry] = useState('');
  const [category, setCategory] = useState('men_first');
  const [text, setText] = useState('');
  const query = useQuery('getUniverseCompetitions', { params: { universeId } }, WORLD_REFRESH);
  return (
    <Loaded query={query}>{({ competitions }) => {
      if (!competitions.length) return <Empty title={t('champs.empty')}><p>{t('champs.emptyHint')}</p></Empty>;
      const categories = [...new Set(competitions.map((c) => c.category))], kind = categories.includes(category) ? category : categories[0]!;
      const groups = byCountry(competitions.filter((c) => c.category === kind), home, i18n.locale), wanted = plain(text);
      // O nome do país também acha: "alemanha" mostra tudo o que há lá.
      const shown = groups.filter((g) => !country || (g.country?.id ?? 'world') === country).flatMap((g) => {
        const hit = (c: Championship) => plain(c.name).includes(wanted), all = plain(g.country?.name ?? t('champs.international')).includes(wanted);
        const of = all ? g : { ...g, list: g.list.filter(hit), regional: g.regional.filter(hit) };
        return of.list.length + of.regional.length ? [of] : [];
      });
      return (
        <>
          <div className="filters">
            <Field label={t('champs.search')} type="search" value={text} onChange={(e) => setText(e.target.value)} />
            <Select label={t('universes.country')} value={country} options={[['', t('universes.allCountries')], ...groups.map((g) => [g.country?.id ?? 'world', g.country?.name ?? t('champs.international')] as const)]} onChange={setCountry} />
            {categories.length > 1 && <Select label={t('club.team')} value={kind} options={categories.map((c) => [c, i18n.code('category', c)] as const)} onChange={(c) => { setCategory(c); setCountry(''); }} />}
          </div>
          {!shown.length && <p role="status">{t('champs.notFound')}</p>}
          <div className="books">{shown.map((g) => {
            const name = g.country?.name ?? t('champs.international'), code = g.country && <span className="country-code" aria-hidden="true">{g.country.code}</span>;
            const body = <>{g.list.length > 0 && <ul className="champs">{g.list.map((c) => <Row key={c.id} c={c} />)}</ul>}{g.regional.length > 0 && <details className="regional" open={wanted !== ''}><summary>{t('champs.regional', { n: g.regional.length })}</summary><ul className="champs">{g.regional.map((c) => <Row key={c.id} c={c} />)}</ul></details>}</>;
            // Abertos: o país da pessoa e os internacionais. Os outros países abrem com um toque, ou com a busca.
            if (!g.country || g.country.id === home || groups.length <= 4) return <Panel key={g.country?.id ?? 'world'} title={name} aside={code}>{body}</Panel>;
            return <details key={g.country.id} className="panel round abroad" open={wanted !== '' || country !== ''}><summary><div><h2>{name}</h2><p className="hint">{t('champs.count', { n: g.list.length + g.regional.length })}</p></div>{code}</summary>{body}</details>;
          })}</div>
        </>
      );
    }}</Loaded>
  );
}

/** Escolhe o universo: o do clube da pessoa abre primeiro. */
export function InUniverse({ children }: { children: (universeId: string, clubId: string | undefined) => ReactNode }) {
  const { i18n: { t } } = useUi();
  const list = useQuery('getUniverses', {}, WORLD_REFRESH);
  const { clubs } = useMe();
  const [picked, pick] = useState<string | null>(null);
  const nameOf = useUniverseName();
  return (
    <Loaded query={list}>{({ universes }) => {
      const universe = universes.find((u) => u.id === picked) ?? universes.find((u) => u.id === clubs[0]?.universeId) ?? universes[0];
      if (!universe) return <Empty title={t('universes.empty')}><p>{t('universes.emptyHint')}</p></Empty>;
      return (
        <>
          {universes.length > 1 && <div className="filters"><Select label={t('universes.universe')} value={universe.id} options={universes.map((u) => [u.id, nameOf(u)] as const)} onChange={pick} /></div>}
          <Fragment key={universe.id}>{children(universe.id, clubs.find((c) => c.universeId === universe.id)?.id)}</Fragment>
        </>
      );
    }}</Loaded>
  );
}
export function ChampionshipsPage() {
  const { i18n: { t } } = useUi();
  return (
    <>
      <PageTitle scene sub={<p className="lede">{t('champs.intro')}</p>}>{t('champs.title')}</PageTitle>
      <InUniverse>{(universeId, clubId) => (clubId ? <HomeOf clubId={clubId} universeId={universeId} /> : <World universeId={universeId} home={null} />)}</InUniverse>
    </>
  );
}
/** O país do clube da pessoa abre a lista. */
function HomeOf({ clubId, universeId }: { clubId: string; universeId: string }) {
  const club = useQuery('getClub', { params: { clubId } });
  return <World universeId={universeId} home={club.data?.country.id ?? null} />;
}

type Round = Routes['getEditionFixtures']['response']['rounds'][number];

/** Os jogos de uma rodada; sem escolha, a da vez, que quem diz é o servidor. */
export function EditionGames({ editionId, format }: { editionId: string; format: 'league' | 'cup' | 'staged' }) {
  const { i18n } = useUi();
  const { t } = i18n;
  const mine = new Set(useMe().clubs.map((c) => c.id));
  const [picked, pick] = useState<number | null>(null);
  const query = useQuery('getEditionFixtures', { params: { editionId }, query: picked === null ? {} : { round: String(picked) } }, WORLD_REFRESH);
  return (
    <Loaded query={query}>{({ round, rounds, roundsBefore, fixtures }) => {
      if (round === null) return <Empty title={t('champs.noGames')}><p>{t('champs.noGamesHint')}</p></Empty>;
      const name = (r: Round) => {
        const same = rounds.filter((x) => x.stage === r.stage), n = same.indexOf(r) + 1;
        const plain = t(format === 'cup' ? 'competitions.round' : 'champs.round', { n: (r.stage ? n : r.round) + (!r.stage || r.stage === 'liga' ? roundsBefore : 0) });
        return !r.stage || same.length === rounds.length ? plain : same.length > 1 ? `${i18n.code('stage', r.stage)}, ${plain}` : i18n.code('stage', r.stage);
      };
      const at = rounds.findIndex((r) => r.round === round), days = [...new Set(fixtures.map((f) => f.day))].sort();
      return (
        <div className="stack">
          <div className="filters rounds">
            <Button aria-label={t('champs.previous')} disabled={at <= 0} onClick={() => pick(rounds[at - 1]!.round)}>←</Button>
            <Select label={t('champs.pick')} value={String(round)} options={rounds.map((r) => [String(r.round), name(r)] as const)} onChange={(r) => pick(Number(r))} />
            <Button aria-label={t('champs.next')} disabled={at < 0 || at >= rounds.length - 1} onClick={() => pick(rounds[at + 1]!.round)}>→</Button>
          </div>
          {days.map((day) => (
            <Panel key={day} title={i18n.weekday(day)}>
              <ul className="day-games">{fixtures.filter((f) => f.day === day).map((f) => {
                const own = mine.has(f.home.clubId ?? '') || mine.has(f.away.clubId ?? ''), s = f.match?.status === 'completed' ? f.match.score : null;
                return (
                  <li key={f.id} className={own ? 'own' : undefined}>
                    <Link to={href.side(f.home)}><span>{f.home.name}</span><Crest club={f.home} size="s" /></Link>
                    <span className="versus">{own ? <Score match={f.match} /> : s ? <strong>{s.home}–{s.away}</strong> : <span className="hint">{t(f.match ? `match.status.${f.match.status}` : 'match.notPlayed')}</span>}</span>
                    <Link to={href.side(f.away)}><Crest club={f.away} size="s" /><span>{f.away.name}</span></Link>
                    {(!own && f.match?.penalties || f.replay) && <span className="hint note">{!own && f.match?.penalties && t('match.inKicks', { home: f.match.penalties.home, away: f.match.penalties.away })} {f.replay && t('fixtures.replay')}</span>}
                  </li>
                );
              })}</ul>
            </Panel>
          ))}
        </div>
      );
    }}</Loaded>
  );
}

type Leaders = Routes['getEditionLeaders']['response'];
type Look = Leaders['scorers'][number]['team'];
function Board({ title, heads, rows }: { title: string; heads: string[]; rows: { id: string; to: string; name: string; team: Look | null; values: number[] }[] }) {
  const { i18n: { t } } = useUi();
  // Empatados dividem a colocação.
  const place = (i: number): number => rows.findIndex((r) => r.values.join() === rows[i]!.values.join()) + 1;
  return (
    <Panel title={title}><TableWrap><table className="board">
      <thead><tr><th scope="col" className="num">{t('table.position')}</th><th scope="col">{t(rows[0]!.team ? 'champs.player' : 'club.club')}</th>{heads.map((h) => <th key={h} scope="col" className="num">{h}</th>)}</tr></thead>
      <tbody>{rows.map((r, i) => <tr key={r.id}><td className="num">{place(i)}</td><th scope="row"><Link to={r.to}>{r.name}</Link>{r.team && <span className="hint"><ClubName club={r.team} /></span>}</th>{r.values.map((v, k) => <td key={heads[k]} className={k ? 'num' : 'num strong'}>{v}</td>)}</tr>)}</tbody>
    </table></TableWrap></Panel>
  );
}
/** Prêmios individuais da edição: saem quando ela acaba. */
export function EditionAwards({ editionId }: { editionId: string }) {
  const { i18n: { t } } = useUi();
  const query = useQuery('getEditionAwards', { params: { editionId } }, WORLD_REFRESH);
  const d = query.data;
  if (!d) return null;
  const kinds = ['best', 'scorer', 'assists', 'keeper', 'young'] as const;
  return (
    <Panel title={t('awards.title')}>
      {!d.finished ? <p className="hint">{t('awards.none')}</p> : (
        <ul className="campaigns">{kinds.flatMap((k) => d.awards.filter((a) => a.kind === k).map((a) => (
          <li key={`${k}-${a.playerId}`}><strong>{t(`awards.${k}`)}</strong> <span>{a.name}</span> <span className="hint">{a.team.name}. {k === 'best' || k === 'keeper' || k === 'young' ? `${a.value.toFixed(2).replace('.', ',')} ${t('awards.unitRating')}` : `${a.value} ${t(k === 'scorer' ? 'awards.unitGoals' : 'awards.unitAssists')}`}</span></li>
        )))}</ul>
      )}
    </Panel>
  );
}
export function EditionLeaders({ editionId }: { editionId: string }) {
  const { i18n: { t } } = useUi();
  const query = useQuery('getEditionLeaders', { params: { editionId } }, WORLD_REFRESH);
  return (
    <>
    <EditionAwards editionId={editionId} />
    <Fragment>
    <Loaded query={query}>{(d) => (!d.matches ? <Empty title={t('champs.noLeaders')}><p>{t('champs.noLeadersHint')}</p></Empty> : (
      <div className="stack">
        <p className="lede">{t('champs.total', { matches: d.matches, goals: d.goals })}</p>
        {d.goalsWithoutAuthor > 0 && <Notice kind="info"><p>{t('champs.noAuthor', { n: d.goalsWithoutAuthor })}</p></Notice>}
        <div className="books">
          {d.scorers.length > 0 && <Board title={t('champs.scorers')} heads={[t('champs.goals')]} rows={d.scorers.map((p) => ({ id: p.playerId, to: href.player(p.playerId), name: p.name, team: p.team, values: [p.goals] }))} />}
          {d.cleanSheets.length > 0 && <Board title={t('champs.cleanSheets')} heads={[t('champs.sheets'), t('table.played')]} rows={d.cleanSheets.map((x) => ({ id: x.team.teamId, to: href.side(x.team), name: x.team.name, team: null, values: [x.cleanSheets, x.matches] }))} />}
          {d.cards.length > 0 && <Board title={t('champs.cards')} heads={[t('champs.yellows'), t('champs.reds')]} rows={d.cards.map((p) => ({ id: p.playerId, to: href.player(p.playerId), name: p.name, team: p.team, values: [p.yellows, p.reds] }))} />}
        </div>
      </div>
    ))}</Loaded>
    </Fragment>
    </>
  );
}
