import { useState } from 'react';
import type { Routes } from '../api/v1.gen.ts';
import { Link, useUi } from '../app/context.tsx';
import { useQuery } from '../app/data.ts';
import { addDays, formOf, roundKey, seasonName } from '../app/game.ts';
import { WORLD_REFRESH, useMe } from '../app/me.tsx';
import { href, type EditionView } from '../app/paths.ts';
import { EditionGames, EditionLeaders } from './championships.tsx';
import { Form, MiniTable, type DashClub } from './dashboard.tsx';
import { Score, type Fixture } from './fixtures.tsx';
import { ClubName, Crest } from '../ui/club.tsx';
import { Empty, Icon, Loaded, Notice, PageTitle, Panel, Select, StandingHeads, TableWrap } from '../ui/kit.tsx';
import { Legend, useZones, type Zone } from '../ui/zones.tsx';

type Standings = Routes['getStandings']['response'];

type Entry = Routes['getClubCompetitions']['response']['competitions'][number];
/** "Semifinal" quando se sabe quantas fases há; "Fase 2" quando não. */
function useRound(): (round: number, rounds: number | null) => string {
  const { i18n: { t } } = useUi();
  return (round, rounds) => { const k = roundKey(round, rounds); return k ? t(`competitions.${k}`) : t('competitions.round', { n: round }); };
}

function Campaign({ c }: { c: Entry }) {
  const { i18n } = useUi();
  const { t } = i18n;
  const round = useRound();
  // Quem perde a final é vice-campeão, não "eliminado".
  if (c.cup?.status === 'eliminated' && (c.cup.stage === 'final' || (!c.cup.stage && c.cup.round === c.cup.rounds))) return t('competitions.cup.runnerUp');
  if (c.cup) return c.cup.status === 'champion' ? t('competitions.cup.champion') : `${c.cup.stage ? i18n.code('stage', c.cup.stage) : round(c.cup.round, c.cup.rounds)}, ${t(`competitions.cup.${c.cup.status}`)}`;
  if (c.league) return c.league.position === null ? t('competitions.noResults') : t('competitions.position', { n: c.league.position });
  return t('competitions.noResults');
}

/** Temporadas encerradas deste clube: títulos, acessos, quedas e reputação. */
export function Past({ clubId }: { clubId: string }) {
  const { i18n } = useUi();
  const { t } = i18n;
  const query = useQuery('getClubHistory', { params: { clubId } }, WORLD_REFRESH);
  return (
    <Panel title={t('history.title')}><Loaded query={query}>{({ totals, seasons }) => (!seasons.length ? <p className="hint">{t('history.empty')}</p> : (
      <>
        <dl className="facts">{(['titles', 'youthTitles', 'promotions', 'relegations'] as const).map((k) => <div key={k}><dt>{t(`history.${k}`)}</dt><dd>{totals[k]}</dd></div>)}</dl>
        <TableWrap><table className="stacked" role="table">
          <thead role="rowgroup"><tr role="row"><th scope="col">{t('history.season')}</th><th scope="col">{t('fixtures.competition')}</th><th scope="col">{t('club.team')}</th><th scope="col">{t('competitions.standing')}</th><th scope="col" className="num">{t('table.points')}</th></tr></thead>
          <tbody role="rowgroup">{seasons.flatMap((s) => s.competitions.map((c) => (
            <tr key={c.editionId} role="row">
              <th scope="row" role="rowheader">{seasonName(s)}</th><td role="cell" data-label={t('fixtures.competition')}><Link to={href.edition(c.editionId)}>{c.name}</Link></td><td role="cell" data-label={t('club.team')}>{i18n.code('category', c.category)}</td>
              <td role="cell" data-label={t('competitions.standing')}>{c.champion ? <strong>{t('competitions.cup.champion')}</strong> : c.position !== null ? t('history.position', { n: c.position, of: c.teams }) : c.lastStage === 'final' ? t('competitions.cup.runnerUp') : c.lastStage && c.lastStage !== 'liga' ? t('history.outStage', { stage: i18n.code('stage', c.lastStage) }) : c.lastRound !== null ? t('history.out', { n: c.lastRound }) : '–'}{c.outcome && `, ${t(`history.${c.outcome}`)}`}</td>
              <td role="cell" className="num" data-label={t('table.points')}>{c.points ?? '–'}</td>
            </tr>
          )))}</tbody>
        </table></TableWrap>
        <ul className="entries">{seasons.flatMap((s) => (s.reputation ? [<li key={s.season}><span>{t('history.reputation', { season: seasonName(s) })}</span><span className="num">{s.reputation.before} → {s.reputation.after}</span></li>] : []))}</ul>
      </>
    ))}</Loaded></Panel>
  );
}

/** O que está em jogo vem antes do que ainda não começou. */
const STATES = ['running', 'scheduled', 'finished'];
const TEAMS = ['men_first', 'men_u20', 'men_u17', 'men_u15'];
/** Um clube disputa liga e copa em cada categoria: cada equipe tem o seu bloco, o principal primeiro. */
function byTeam(all: readonly Entry[]): [string, Entry[]][] {
  const at = (k: string) => (TEAMS.includes(k) ? TEAMS.indexOf(k) : TEAMS.length);
  return [...new Set(all.map((c) => c.category))].sort((a, b) => at(a) - at(b) || a.localeCompare(b)).map((k) => [k, all.filter((c) => c.category === k).sort((a, b) => STATES.indexOf(a.edition.state) - STATES.indexOf(b.edition.state))]);
}

/** Como vai a equipe neste campeonato: os últimos resultados e o próximo jogo. */
function Games({ of }: { of: readonly Fixture[] }) {
  const { i18n } = useUi();
  const { t } = i18n;
  const played = of.filter((f) => formOf(f)).slice(-5), next = of.find((f) => !f.match);
  return (
    <>
      {played.length > 0 && <div className="comp-form"><Form fixtures={played} /></div>}
      {next && <p className="comp-next"><Crest club={next.opponent} /><span><span className="hint">{i18n.weekday(next.day)}, {t(next.venue === 'home' ? 'fixtures.home' : 'fixtures.away')}</span> <Link to={href.club(next.opponent.clubId)}>{next.opponent.name}</Link></span></p>}
    </>
  );
}

/** under: as fichas ficam sob o título da equipe, que já diz a categoria. */
function Entries({ list, under, games }: { list: readonly Entry[]; under: boolean; games: readonly Fixture[] }) {
  const { i18n } = useUi();
  const { t } = i18n;
  const Title = under ? 'h3' : 'h2';
  return (
    <ul className="comps">{list.map((c) => (
      <li key={`${c.teamId}-${c.edition.id}`} data-state={c.edition.state}>
        <span className="comp-mark" aria-hidden="true">{c.league?.position ?? <Icon name="competitions" />}</span>
        <div>
          <Title><Link to={href.edition(c.edition.id)}>{c.edition.competition.name}</Link></Title>
          <p className="hint">{!under && `${i18n.code('category', c.category)}, `}{seasonName(c.edition)}</p>
        </div>
        <p className="comp-now"><strong><Campaign c={c} /></strong><span className="hint">{t(`competitions.state.${c.edition.state}`)}{c.league && c.league.played > 0 && `. ${t('dash.points', { points: c.league.points, played: c.league.played })}`}</span></p>
        <Games of={games.filter((f) => f.teamId === c.teamId && f.competition?.editionId === c.edition.id)} />
        {c.champion && <p className="comp-champion"><span className="hint">{t('competitions.champion')}</span> <Link to={href.side(c.champion)}><ClubName club={c.champion} /></Link></p>}
      </li>
    ))}</ul>
  );
}

/** Jogos da equipe principal de antes e depois de hoje: bastam para a forma e o próximo jogo de cada campeonato. */
const BEHIND = 120, AHEAD = 120;
function Now({ club, teamId, ...rest }: { club: DashClub; teamId: string; list: readonly Entry[]; under: boolean }) {
  const d = useQuery('getClubFixtures', { params: { clubId: club.id }, query: { from: addDays(club.currentDay, -BEHIND), to: addDays(club.currentDay, AHEAD), limit: '100', teamId } }, WORLD_REFRESH).data;
  // A tabela vem primeiro: a posição e o que ela vale são o que se procura aqui.
  return <><MiniTable club={club} /><Entries {...rest} games={d?.fixtures ?? []} /></>;
}
/** Uma linha por categoria de base: campeonato, posição e o próximo jogo, sem abrir a lista. */
function BaseSummary({ club, own, category }: { club: DashClub; own: readonly Entry[]; category: string }) {
  const { i18n } = useUi();
  const { t } = i18n;
  const teamId = own[0]!.teamId;
  const d = useQuery('getClubFixtures', { params: { clubId: club.id }, query: { from: club.currentDay, to: addDays(club.currentDay, AHEAD), limit: '20', teamId } }, WORLD_REFRESH).data;
  const next = [...(d?.fixtures ?? [])].sort((a, b) => a.day.localeCompare(b.day))[0];
  const league = own.find((c) => c.league)?.league;
  return (
    <summary>
      <h2>{i18n.code('category', category)}</h2>
      <span className="hint">{own[0]!.edition.competition.name}{league?.position ? ` · ${t('competitions.position', { n: league.position })}` : ''}</span>
      {next && <span className="hint">{t('fixtures.nextMark')}: {i18n.day(next.day)}, {next.venue === 'home' ? t('fixtures.home') : t('fixtures.away')} {next.opponent.name}</span>}
    </summary>
  );
}

export function CompetitionsSection({ club }: { club: DashClub }) {
  const clubId = club.id;
  const { i18n } = useUi();
  const { t } = i18n;
  const [season, setSeason] = useState('');
  const query = useQuery('getClubCompetitions', { params: { clubId }, query: season ? { season } : {} }, WORLD_REFRESH);
  const seasons = useQuery('getClubCompetitions', { params: { clubId }, query: {} }).data?.seasons ?? [];
  return (
    <>
      {seasons.length > 1 && <div className="filters"><Select label={t('history.season')} value={season || seasons[0]!} options={seasons.map((s) => [s, s] as const)} onChange={(s) => setSeason(s === seasons[0] ? '' : s)} /></div>}
      <Loaded query={query}>{({ competitions }) => (!competitions.length ? <Empty title={t('competitions.empty')}><p>{t('competitions.emptyHint')}</p></Empty> : (
        byTeam(competitions).map(([category, own], _, teams) => (
          category === TEAMS[0] || teams.length === 1 ? (
            <section key={category} className="comps-team">
              {teams.length > 1 && <h2>{i18n.code('category', category)}</h2>}
              {category === TEAMS[0] && !season ? <Now club={club} teamId={own[0]!.teamId} list={own} under={teams.length > 1} /> : <Entries list={own} under={teams.length > 1} games={[]} />}
            </section>
          ) : (
            // A base fica a um toque: três equipes abertas empurravam tudo para baixo.
            <details key={category} className="comps-team fold">
              <BaseSummary club={club} own={own} category={category} />
              <Entries list={own} under games={[]} />
            </details>
          )
        ))
      ))}</Loaded>
      <Past clubId={clubId} />
    </>
  );
}

function LeagueTable({ rows, mine, zones }: { zones: Zone[] | null; rows: NonNullable<Standings['table']>; mine: Set<string> }) {
  const { i18n: { t } } = useUi();
  const cols = ['played', 'won', 'drawn', 'lost', 'goalsFor', 'goalsAgainst'] as const;
  const { known, at } = useZones(zones);
  const brought = rows.some((r) => r.brought !== undefined);
  return (
    <><TableWrap><table className="league">
      <thead><tr><th scope="col" className="num">{t('table.position')}</th><th scope="col">{t('club.club')}</th><StandingHeads of={['points']} />{brought && <StandingHeads of={['brought']} />}<StandingHeads of={[...cols, 'difference']} /></tr></thead>
      <tbody>{rows.map((r) => { const own = at(r.position); return (
        <tr key={r.team.teamId} className={mine.has(r.team.clubId ?? '') ? 'mine' : undefined} data-tone={own[0]?.tone}>
          <td className="num">{r.position ?? '–'}{r.position !== null && r.byLot && <abbr title={t('table.byLot')}>*</abbr>}</td>
          <th scope="row"><Link to={href.side(r.team)}><ClubName club={r.team} /></Link>{mine.has(r.team.clubId ?? '') && <span className="hint"> ({t('table.yours')})</span>}{own.length > 0 && <span className="sr">. {own.map((z) => z.name).join(', ')}</span>}</th>
          <td className="num strong">{r.points}</td>{brought && <td className="num">{r.brought}</td>}{cols.map((c) => <td key={c} className={c.startsWith('goals') ? 'num goals' : 'num'}>{r[c]}</td>)}<td className="num">{r.goalsFor - r.goalsAgainst}</td>
        </tr>
      ); })}</tbody>
    </table></TableWrap><Legend zones={known} /></>
  );
}

const OPEN_ROUNDS = 2;
type Tie = NonNullable<Standings['bracket']>[number];
function TieGames({ x }: { x: Tie }) {
  const { i18n } = useUi();
  const { t } = i18n;
  // A súmula é só para quem tem cargo em um dos dois clubes; para os outros, o placar basta.
  const mine = new Set(useMe().clubs.map((c) => c.id)), own = mine.has(x.home.clubId ?? '') || (x.away !== null && mine.has(x.away.clubId ?? ''));
  const name = (teamId: string) => (x.away?.teamId === teamId ? x.away : x.home).name;
  return x.games.map((g) => {
    const score = g.match?.score, line = score && `${name(g.homeTeamId)} ${score.home}–${score.away} ${name(g.homeTeamId === x.home.teamId ? x.away!.teamId : x.home.teamId)}${g.match!.penalties ? ` ${t('match.inKicks', { home: g.match!.penalties.home, away: g.match!.penalties.away })}` : ''}`;
    return <span key={g.fixtureId} className="hint">{line ? i18n.day(g.day) : i18n.dayParts(g.day).slice(1).join(' ')}: {!line ? (own ? <Score match={g.match} /> : t(g.match ? `match.status.${g.match.status}` : 'match.notPlayed')) : own ? <Link to={href.match(g.match!.id)}>{line}</Link> : line}</span>;
  });
}

/** Gols da equipe no confronto inteiro, para ler de relance; os placares de cada jogo vêm logo abaixo. */
function goalsOf(x: Tie, teamId: string): number | null {
  const scores = x.games.flatMap((g) => (g.match?.score ? [g.homeTeamId === teamId ? g.match.score.home : g.match.score.away] : []));
  return scores.length ? scores.reduce((n, v) => n + v, 0) : null;
}

function Bracket({ ties, total, stages, champion, mine }: { mine: Set<string>; ties: Tie[]; total: number | null; stages: Standings['stages']; champion: string | null }) {
  const { i18n } = useUi();
  const { t } = i18n;
  const stage = (n: number) => stages?.find((s) => s.kind === 'knockout' && s.firstRound === n)?.key;
  // Em torneio com fases, a última pode ser um playoff de acesso: só a final faz campeão.
  const title = (n: number, x: Tie) => (stages ? stage(n) === 'final' && x.winnerTeamId === champion : n === total);
  const own = (x: Tie) => mine.has(x.home.clubId ?? '') || (x.away !== null && mine.has(x.away.clubId ?? ''));
  const round = useRound();
  const rounds = [...new Set(ties.map((x) => x.round))].sort((a, b) => b - a);
  // As duas fases mais recentes ficam abertas; as antigas, a um toque.
  return <div className="stack">{rounds.map((n, at) => (
    <details key={n} className="panel round" open={at < OPEN_ROUNDS}>
      <summary><h2>{stage(n) ? i18n.code('stage', stage(n)!) : round(n, total)}</h2><span className="hint">{t('competitions.ties', { n: ties.filter((x) => x.round === n).length })}</span></summary>
      <ul className="ties">{ties.filter((x) => x.round === n).sort((a, b) => Number(own(b)) - Number(own(a)) || a.slot - b.slot).map((x) => (
        <li key={x.slot} className={own(x) ? 'own' : undefined}>
          <div className="sides">{[x.home, x.away].map((side, i) => side && <p key={side.teamId} className={x.winnerTeamId === null ? undefined : side.teamId === x.winnerTeamId ? 'through' : 'gone'}>{i > 0 && <span className="sr">{t('match.versus')} </span>}<Link to={href.side(side)}><ClubName club={side} /></Link>{goalsOf(x, side.teamId) !== null && <strong aria-hidden="true">{goalsOf(x, side.teamId)}</strong>}</p>)}</div>
          <div className="tie-games" data-open={x.games.every((g) => !g.match?.score) || undefined}><TieGames x={x} /></div>
          {(x.decidedBy !== null || x.games.every((g) => g.match)) && <span className="hint">{x.decidedBy === null ? t('competitions.undecided') : x.decidedBy === 'bye' ? t('competitions.by.bye') : t(`competitions.${title(n, x) ? 'won' : 'by'}.${x.decidedBy}`, { winner: (x.winnerTeamId === x.away?.teamId ? x.away : x.home)!.name })}</span>}
        </li>
      ))}</ul>
    </details>
  ))}</div>;
}

/** O grupo de quem comanda vem primeiro. Pontos corridos em fase única são a classificação do campeonato, sem nome de fase. */
function Groups({ stage: s, mine, only }: { stage: NonNullable<Standings['stages']>[number]; mine: Set<string>; only: boolean }) {
  const { i18n } = useUi();
  const { t } = i18n;
  const groups = s.groups.map((rows, i) => ({ rows, n: i + 1, own: rows.some((r) => mine.has(r.team.clubId ?? '')) })).sort((a, b) => Number(b.own) - Number(a.own) || a.n - b.n);
  const many = groups.length > 1;
  return <div className={many ? 'groups' : 'stack'}>{groups.map(({ rows, n, own }) => (
    <div key={n} className={own ? 'own' : undefined}><Panel title={many ? `${i18n.code('stage', s.key)}, ${t('competitions.group', { n })}` : only ? t('competitions.table') : i18n.code('stage', s.key)}>{s.carried && <p className="hint">{t(`competitions.carried.${s.carried}`)}</p>}<LeagueTable rows={rows} mine={mine} zones={s.zones} /></Panel></div>
  ))}</div>;
}

/** Quem ganhou uma edição encerrada; o servidor diz só a equipe. */
function Champion({ d }: { d: Standings }) {
  const { i18n: { t } } = useUi();
  const teams = [...(d.table ?? []).map((r) => r.team), ...(d.stages ?? []).flatMap((x) => x.groups.flat().map((r) => r.team)), ...(d.bracket ?? []).flatMap((x) => [x.home, x.away])];
  const team = teams.find((x) => x && x.teamId === d.edition.championTeamId);
  return team ? <div className="champion"><Crest club={team} size="xl" /><p><span>{t('competitions.champion')}:</span> <strong><Link to={href.side(team)}>{team.name}</Link></strong></p></div> : null;
}

/** Quem está na frente de um campeonato de tabela única em andamento. Grupos não têm um líder só. */
function Leader({ d }: { d: Standings }) {
  const { i18n: { t } } = useUi();
  const groups = d.stages?.filter((s) => s.kind === 'groups') ?? [], rows = d.table ?? (groups.length === 1 && groups[0]!.groups.length === 1 && !d.bracket?.some((x) => x.winnerTeamId) ? groups[0]!.groups[0]! : []);
  const first = rows.find((r) => r.position === 1);
  if (d.edition.state !== 'running' || !first?.played) return null;
  return <div className="champion"><Crest club={first.team} size="xl" /><p><span>{t('competitions.leader')}</span> <strong><Link to={href.side(first.team)}>{first.team.name}</Link></strong> <span>{t('dash.points', { points: first.points, played: first.played })}</span></p></div>;
}

function Table({ d, mine }: { d: Standings; mine: Set<string> }) {
  const { i18n } = useUi();
  const { t } = i18n;
  return (
    <>
      {d.edition.championTeamId ? <Champion d={d} /> : <Leader d={d} />}
      {d.matchesWithoutScore > 0 && <Notice kind="info"><p>{t('competitions.withoutScore', { n: d.matchesWithoutScore })}</p></Notice>}
      {d.table?.every((r) => r.position === null) && <p className="hint">{t('competitions.alphabetical')}</p>}
      {d.table && <LeagueTable rows={d.table} mine={mine} zones={d.zones} />}
      {d.waitingFor && <Notice kind="info"><p>{t('competitions.waitingFor', { stage: i18n.code('stage', d.waitingFor) })}</p></Notice>}
      {d.stages?.filter((s) => s.kind === 'groups').map((s) => <Groups key={s.key} stage={s} mine={mine} only={d.stages!.length === 1} />)}
      {[...(d.table ?? []), ...(d.stages ?? []).flatMap((s) => s.groups.flat())].some((r) => r.position !== null && r.byLot) && <p className="hint">* {t('table.byLot')}</p>}
      {d.annual && <Panel title={t('competitions.annual')}><LeagueTable rows={d.annual.table} mine={mine} zones={d.annual.zones} /></Panel>}
      {d.bracket && (d.bracket.length ? <Bracket mine={mine} ties={d.bracket} total={d.rounds} stages={d.stages} champion={d.edition.championTeamId} /> : d.stages ? null : <Empty title={t('competitions.noBracket')}><p>{t('competitions.noBracketHint')}</p></Empty>)}
    </>
  );
}

export function EditionPage({ editionId, view }: { editionId: string; view: EditionView }) {
  const { i18n } = useUi();
  const { t } = i18n;
  const mine = new Set(useMe().clubs.map((c) => c.id));
  const query = useQuery('getStandings', { params: { editionId } }, WORLD_REFRESH);
  return (
    <Loaded query={query}>{(d) => (
      <>
        <PageTitle scene sub={<p className="lede">{i18n.code('category', d.edition.competition.category)}, {seasonName(d.edition)}, {t(`competitions.state.${d.edition.state}`)}</p>}>{d.edition.competition.name}</PageTitle>
        <nav className="tabs" aria-label={d.edition.competition.name}><ul>{(['table', 'games', 'leaders'] as const).map((v) => <li key={v}><Link to={href.edition(editionId, v)} aria-current={v === view ? 'page' : undefined}>{t(`champs.view.${v === 'table' && d.edition.competition.format === 'cup' ? 'bracket' : v}`)}</Link></li>)}</ul></nav>
        {view === 'games' ? <EditionGames editionId={editionId} format={d.edition.competition.format} /> : view === 'leaders' ? <EditionLeaders editionId={editionId} /> : <Table d={d} mine={mine} />}
      </>
    )}</Loaded>
  );
}
