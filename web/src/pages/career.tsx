import { useState } from 'react';
import type { Routes } from '../api/v1.gen.ts';
import { Link, useUi } from '../app/context.tsx';
import { countryName } from '../app/country.ts';
import { href } from '../app/paths.ts';
import { Panel } from '../ui/kit.tsx';
import '../ui/stats.css';

type Career = NonNullable<Routes['getPlayer']['response']['career']>;
interface Spell { from: number | null; to: number | null; matches: number | null; goals: number | null }
const SHORT = 6;

/**
 * A linha que resume os números reais: os do clube em que ele entrou no último ano antes do jogo e, na falta deles,
 * a soma do que a fonte informa na carreira, dita como mínimo quando falta algum clube.
 */
export function Numbers({ career: c, clubId, keeper, estimate = null }: { career: Career | null; clubId: string | undefined; keeper: boolean; estimate?: number | null }) {
  const { i18n } = useUi();
  const { t } = i18n;
  const year = c ? Number(c.readOn.slice(0, 4)) : 0, known = (c?.clubs ?? []).filter((x) => x.matches !== null);
  if (!c || !known.length) {
    return estimate === null ? <p className="hint">{t('career.noNumbers')}</p>
      : <p><strong>{t('career.estimate')}:</strong> {t('career.manyMatches', { n: estimate })} <span className="hint">({t('career.estimateHint')})</span></p>;
  }
  const last = known.filter((x) => x.from === year), one = last.find((x) => x.clubId !== null && x.clubId === clubId) ?? last.at(-1);
  // Para o goleiro, "0 gols" não diz nada.
  const said = (matches: number, goals: number | null) => [t(matches === 1 ? 'career.oneMatch' : 'career.manyMatches', { n: matches }), ...(goals === null || (keeper && goals === 0) ? [] : [t(goals === 1 ? 'career.oneGoal' : 'career.manyGoals', { n: goals })])].join(', ');
  if (one) return <p><strong>{t(one.clubId !== null && one.clubId === clubId ? 'career.here' : 'career.there', { club: one.name, year })}:</strong> {said(one.matches!, one.goals)} <span className="hint">({t('career.readOn', { day: i18n.day(c.readOn) })})</span></p>;
  const sum = (list: (number | null)[]) => (list.every((x) => x === null) ? null : list.reduce<number>((a, x) => a + (x ?? 0), 0));
  return <p><strong>{t(known.length < c.clubs.length ? 'career.totalAtLeast' : 'career.total')}:</strong> {said(sum(known.map((x) => x.matches))!, sum(known.map((x) => x.goals)))} <span className="hint">({t('career.readOn', { day: i18n.day(c.readOn) })})</span></p>;
}

/** O que ele fez de verdade antes do jogo. Os números são de liga, vêm com atraso e nulo é falta de dado, dita uma vez no rodapé. */
export function RealCareer({ career: c, clubId, keeper, estimate }: { career: Career; clubId: string | undefined; keeper: boolean; estimate: number | null }) {
  const { i18n } = useUi();
  const { t } = i18n;
  const [all, showAll] = useState(false), clubs = [...c.clubs].reverse(), national = [...c.national].reverse();
  const did = (x: Spell) => [...(x.matches === null ? [] : [t('career.matches', { n: x.matches })]), ...(x.goals === null || (keeper && x.goals === 0) ? [] : [t('career.goals', { n: x.goals })])];
  // Sem ano de saída não quer dizer que siga lá: só o clube em que ele está no jogo é o atual.
  const years = (x: Spell, here = false) => (x.from === null && x.to === null ? t('career.noYears') : x.to === null ? t(here ? 'career.now' : 'career.from', { from: x.from! }) : x.from === null ? t('career.until', { to: x.to }) : x.from === x.to ? String(x.from) : `${x.from}–${x.to}`);
  const gap = [...clubs, ...national].some((x) => x.matches === null);
  const last = c.lastSeason, level = (x: string) => (x === 'A' ? t('career.senior') : x === 'B' ? t('career.teamB') : x === 'olympic' ? t('career.olympic') : t('career.under', { n: x.slice(1) }));
  return (
    <Panel title={t('career.title')}>
      <Numbers estimate={estimate} career={c} clubId={clubId} keeper={keeper} />
      {last && (last.leagues.length > 0 || last.assists !== null || last.cleanSheets !== null) && (
        <dl className="tiles career-last">
          {last.leagues.map((x) => <div key={x.league}><dt>{x.league} {x.season}</dt><dd>{i18n.number(x.goals)}</dd><dd className="hint">{t('career.leagueGoals')}{x.penalties > 0 && `, ${t('career.penalties', { n: x.penalties })}`}</dd></div>)}
          {last.assists !== null && <div><dt>{t('career.brazil26')}</dt><dd>{i18n.number(last.assists)}</dd><dd className="hint">{t('stats.assists').toLocaleLowerCase(i18n.locale)}</dd></div>}
          {last.cleanSheets !== null && <div><dt>{t('career.brazil26')}</dt><dd>{i18n.number(last.cleanSheets)}</dd><dd className="hint">{t('career.clean')}</dd></div>}
        </dl>
      )}
      {c.titles.length > 0 && <section className="titles"><h3>{t('career.titles')}</h3><ul>{c.titles.map((x) => (
        <li key={`${x.name}|${x.team}`}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 3h10v2h4v3a5 5 0 0 1-4.6 5A6 6 0 0 1 13 15.9V18h3v3H8v-3h3v-2.1A6 6 0 0 1 7.6 13 5 5 0 0 1 3 8V5h4Zm0 4H5v1a3 3 0 0 0 2 2.8Zm10 0v3.8A3 3 0 0 0 19 8V7Z" /></svg>
          <span><strong>{x.name}</strong><span className="hint">{x.team}</span></span><span className="title-years">{x.years.join(' · ')}</span>
        </li>
      ))}</ul><p className="hint">{t('career.titlesHint')}</p></section>}
      {clubs.length > 0 && <>
        <ol className="spells">{clubs.slice(0, all ? undefined : SHORT).map((x, i) => {
          const here = i === 0 && x.clubId !== null && x.clubId === clubId;
          return <li key={i} data-here={here || undefined}><span className="spell-years">{years(x, here)}</span><span><strong>{x.clubId ? <Link to={href.club(x.clubId)}>{x.name}</Link> : x.name}</strong>{x.loan && <span className="hint"> {t('career.loan')}</span>}<span className="hint spell-did">{[...(x.country ? [countryName(x.country, i18n.locale)] : []), ...did(x)].join(', ')}</span></span></li>;
        })}</ol>
        {clubs.length > SHORT && !all && <div className="actions"><button type="button" className="btn plain" onClick={() => showAll(true)}>{t('career.all', { n: clubs.length })}</button></div>}
      </>}
      {national.length > 0 && <section className="career-part"><h3>{t('career.national')}</h3><ol className="spells">{national.map((x, i) => <li key={i}><span className="spell-years">{years(x)}</span><span><strong>{countryName(x.country, i18n.locale)}, {level(x.level)}</strong>{did(x).length > 0 && <span className="hint spell-did">{did(x).join(', ')}</span>}</span></li>)}</ol></section>}
      {c.honours.length > 0 && <section className="career-part"><h3>{t('career.honours')}</h3><ul className="honours">{c.honours.map((x) => <li key={x.name}><strong>{x.name}</strong>{x.years.length > 0 && <span className="hint"> {i18n.names(x.years.map(String))}</span>}</li>)}</ul></section>}
      <p className="hint">{t('career.hint', { day: i18n.day(c.readOn) })}{gap && ` ${t('career.unknown')}`}{c.source && <> <a href={c.source} target="_blank" rel="noreferrer">{t(c.source.includes('wikipedia.org') ? 'career.source.wikipedia' : 'career.source.wikidata')}</a></>}</p>
    </Panel>
  );
}
