import type { Routes } from '../api/v1.gen.ts';
import { Link, useUi } from '../app/context.tsx';
import { useQuery } from '../app/data.ts';
import { WORLD_REFRESH, useMe } from '../app/me.tsx';
import { href } from '../app/paths.ts';
import { Empty, Loaded, Notice, PageTitle, Panel } from '../ui/kit.tsx';

type Standings = Routes['getStandings']['response'];

export function CompetitionsSection({ clubId }: { clubId: string }) {
  const { i18n } = useUi();
  const { t } = i18n;
  const query = useQuery('getClubCompetitions', { params: { clubId } }, WORLD_REFRESH);
  return (
    <Loaded query={query}>{({ competitions }) => (!competitions.length ? <Empty title={t('competitions.empty')}><p>{t('competitions.emptyHint')}</p></Empty> : (
      <div className="table-wrap"><table>
        <thead><tr><th scope="col">{t('fixtures.competition')}</th><th scope="col">{t('club.team')}</th><th scope="col">{t('competitions.state')}</th><th scope="col">{t('competitions.standing')}</th><th scope="col" className="num">{t('table.played')}</th><th scope="col" className="num">{t('table.points')}</th></tr></thead>
        <tbody>{competitions.map((c) => (
          <tr key={`${c.teamId}-${c.edition.id}`}>
            <th scope="row"><Link to={href.edition(c.edition.id)}>{c.edition.competition.name}</Link> <span className="hint">{c.edition.season}</span></th>
            <td>{i18n.code('category', c.category)}</td><td>{t(`competitions.state.${c.edition.state}`)}</td>
            <td>{c.league ? (c.league.position === null ? t('competitions.noResults') : t('competitions.position', { n: c.league.position })) : c.cup ? `${t('competitions.round', { n: c.cup.round })}, ${t(`competitions.cup.${c.cup.status}`)}` : t('app.none')}</td>
            <td className="num">{c.league?.played ?? '–'}</td><td className="num">{c.league?.points ?? '–'}</td>
          </tr>
        ))}</tbody>
      </table></div>
    ))}</Loaded>
  );
}

function LeagueTable({ rows, mine }: { rows: NonNullable<Standings['table']>; mine: Set<string> }) {
  const { i18n: { t } } = useUi();
  const cols = ['played', 'won', 'drawn', 'lost', 'goalsFor', 'goalsAgainst'] as const;
  return (
    <div className="table-wrap"><table>
      <thead><tr><th scope="col" className="num">{t('table.position')}</th><th scope="col">{t('club.club')}</th><th scope="col" className="num">{t('table.points')}</th>{cols.map((c) => <th key={c} scope="col" className="num">{t(`table.${c}`)}</th>)}<th scope="col" className="num">{t('table.difference')}</th></tr></thead>
      <tbody>{rows.map((r) => (
        <tr key={r.team.teamId} className={mine.has(r.team.clubId) ? 'mine' : undefined}>
          <td className="num">{r.position ?? '–'}{r.byLot && <abbr title={t('table.byLot')}>*</abbr>}</td>
          <th scope="row"><Link to={href.club(r.team.clubId)}>{r.team.name}</Link>{mine.has(r.team.clubId) && <span className="hint"> ({t('table.yours')})</span>}</th>
          <td className="num strong">{r.points}</td>{cols.map((c) => <td key={c} className="num">{r[c]}</td>)}<td className="num">{r.goalsFor - r.goalsAgainst}</td>
        </tr>
      ))}</tbody>
    </table></div>
  );
}

function Bracket({ ties }: { ties: NonNullable<Standings['bracket']> }) {
  const { i18n: { t } } = useUi();
  const rounds = [...new Set(ties.map((x) => x.round))].sort((a, b) => a - b);
  return <div className="stack">{rounds.map((n) => (
    <Panel key={n} title={t('competitions.round', { n })}>
      <ul className="ties">{ties.filter((x) => x.round === n).map((x) => (
        <li key={x.slot}>
          {[x.home, x.away].map((s, i) => s && <span key={s.teamId} className={s.teamId === x.winnerTeamId ? 'strong' : undefined}>{i > 0 && ` ${t('match.versus')} `}<Link to={href.club(s.clubId)}>{s.name}</Link></span>)}
          <span className="hint">{x.decidedBy === null ? t('competitions.undecided') : x.decidedBy === 'bye' ? t('competitions.by.bye') : t(`competitions.by.${x.decidedBy}`, { winner: (x.winnerTeamId === x.away?.teamId ? x.away : x.home)!.name })}</span>
        </li>
      ))}</ul>
    </Panel>
  ))}</div>;
}

/** Quem ganhou uma edição encerrada; o servidor diz só a equipe. */
function Champion({ d }: { d: Standings }) {
  const { i18n: { t } } = useUi();
  const teams = [...(d.table ?? []).map((r) => r.team), ...(d.bracket ?? []).flatMap((x) => [x.home, x.away])];
  const team = teams.find((x) => x && x.teamId === d.edition.championTeamId);
  return team ? <p>{t('competitions.champion')}: <strong><Link to={href.club(team.clubId)}>{team.name}</Link></strong></p> : null;
}

export function EditionPage({ editionId }: { editionId: string }) {
  const { i18n } = useUi();
  const { t } = i18n;
  const mine = new Set(useMe().clubs.map((c) => c.id));
  const query = useQuery('getStandings', { params: { editionId } }, WORLD_REFRESH);
  return (
    <Loaded query={query}>{(d) => (
      <>
        <PageTitle sub={<p className="lede">{i18n.code('category', d.edition.competition.category)}, {d.edition.season}, {t(`competitions.state.${d.edition.state}`)}</p>}>{d.edition.competition.name}</PageTitle>
        {d.edition.championTeamId && <Champion d={d} />}
        {d.matchesWithoutScore > 0 && <Notice kind="info"><p>{t('competitions.withoutScore', { n: d.matchesWithoutScore })}</p></Notice>}
        {d.table?.every((r) => r.position === null) && <p className="hint">{t('competitions.alphabetical')}</p>}
        {d.table && <LeagueTable rows={d.table} mine={mine} />}
        {d.table?.some((r) => r.byLot) && <p className="hint">* {t('table.byLot')}</p>}
        {d.bracket && (d.bracket.length ? <Bracket ties={d.bracket} /> : <Empty title={t('competitions.noBracket')}><p>{t('competitions.noBracketHint')}</p></Empty>)}
      </>
    )}</Loaded>
  );
}
