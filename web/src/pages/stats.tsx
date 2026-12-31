import { useState, type ReactNode } from 'react';
import { band, each, leader, settled, share, type PlayerStats, type TeamMan, type Totals } from '../app/stats.ts';
import { Link, useUi } from '../app/context.tsx';
import { useQuery } from '../app/data.ts';
import { POSITIONS } from '../app/game.ts';
import { WORLD_REFRESH } from '../app/me.tsx';
import { href } from '../app/paths.ts';
import { Jersey } from '../ui/athlete.tsx';
import { ClubName, Position, useClubLook } from '../ui/club.tsx';
import { Empty, Loaded, Panel, Select, SortHead, TableWrap } from '../ui/kit.tsx';
import '../ui/stats.css';

function useFormat() {
  const { i18n } = useUi();
  const one = new Intl.NumberFormat(i18n.locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  return { one: (n: number | null) => (n === null ? '–' : one.format(n)), whole: (n: number | null) => (n === null ? '–' : i18n.number(n)), part: (n: number | null) => (n === null ? '–' : i18n.percent(n)) };
}
function Rating({ value }: { value: number | null }) {
  const { one } = useFormat();
  return <span className="rating" data-band={band(value)}>{one(value)}</span>;
}

function Season({ s, keeper }: { s: Totals; keeper: boolean }) {
  const { i18n: { t } } = useUi();
  const { one, whole, part } = useFormat();
  const tile = (key: string, name: string, value: ReactNode, hint?: string) => <div key={key} data-key={key}><dt>{name}</dt><dd>{value}</dd>{hint && <dd className="hint">{hint}</dd>}</div>;
  const some = s.measured < s.matches ? t('stats.inMatches', { n: s.measured }) : undefined, counted = s.measured ? some : undefined, mean = (n: number | null) => one(each(n, s.measured));
  // Totais do ano inteiro de um lado; do outro, médias só dos jogos medidos. Juntos, os números não fechariam.
  const totals: [string, string][] = [
    [t('stats.minutes'), whole(s.minutes)], [t('stats.yellows'), whole(s.yellows)], [t('stats.reds'), whole(s.reds)], ...(s.ownGoals ? [[t('stats.ownGoals'), whole(s.ownGoals)]] as [string, string][] : []),
    // Gol de goleiro é raro: só aparece quando houve, e no fim.
    ...(keeper && (s.goals || s.assists) ? [[t('stats.goals'), whole(s.goals)], [t('stats.assists'), whole(s.assists)]] as [string, string][] : []),
  ];
  const means: [string, string][] = [
    ...(keeper ? [[t('stats.saves'), mean(s.saves)]] as [string, string][] : [[t('stats.shots'), mean(s.shots)], [t('stats.onTarget'), part(share(s.shotsOnTarget, s.shots))]] as [string, string][]),
    [t('stats.passes'), mean(s.passesCompleted)], [t('stats.passing'), part(share(s.passesCompleted, s.passes))],
    [t('stats.tackles'), mean(s.tacklesWon)], [t('stats.interceptions'), mean(s.interceptions)], [t('stats.fouls'), mean(s.fouls)],
    [t('stats.distance'), s.distanceM === null ? '–' : t('stats.km', { n: mean(s.distanceM / 1000) })],
  ];
  const list = (rows: [string, string][]) => <dl className="counts">{rows.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>;
  return (
    <>
      <dl className="tiles">
        {tile('matches', t('stats.matches'), whole(s.matches), t('stats.starts', { n: s.starts }))}
        {keeper ? <>{tile('clean', t('stats.cleanSheets'), whole(s.cleanSheets), counted)}{tile('conceded', t('stats.conceded'), whole(s.conceded), counted)}</> : <>{tile('goals', t('stats.goals'), whole(s.goals))}{tile('assists', t('stats.assists'), whole(s.assists))}</>}
        {tile('rating', t('stats.rating'), one(s.rating), counted)}
      </dl>
      {list(totals)}
      {s.measured ? <section className="career-part"><h3>{t('stats.perMatch')}</h3>{some && <p className="hint">{t('stats.measured', { n: s.measured, of: s.matches })}</p>}{list(means)}</section> : s.matches > 0 && <p className="hint">{t('stats.unmeasured')}</p>}
    </>
  );
}

function Lines({ lines }: { lines: PlayerStats['seasons'][number]['lines'] }) {
  const { i18n } = useUi();
  const { t } = i18n;
  // A equipe só se repete em cada linha quando ele jogou em mais de uma.
  const clubs = new Set(lines.map((x) => x.team.clubId)).size > 1, teams = new Set(lines.map((x) => x.category)).size > 1;
  return (
    <TableWrap><table>
      <thead><tr><th scope="col">{t('stats.competition')}</th>{(['matches', 'goals', 'assists', 'rating'] as const).map((k) => <th key={k} scope="col" className="num"><abbr title={t(`stats.${k}`)}>{t(`stats.short.${k}`)}</abbr></th>)}</tr></thead>
      <tbody>{lines.map((x) => (
        <tr key={`${x.team.teamId}-${x.competition?.id}-${x.competition?.season}`}>
          <th scope="row">{x.competition?.name ?? t('stats.friendly')}{teams && <span className="hint"> {i18n.code('category', x.category)}</span>}{clubs && <ClubName club={x.team} />}</th>
          <td className="num">{i18n.number(x.matches)}</td><td className="num">{i18n.number(x.goals)}</td><td className="num">{i18n.number(x.assists)}</td><td className="num"><Rating value={x.rating} /></td>
        </tr>
      ))}</tbody>
    </table></TableWrap>
  );
}

/** Os últimos jogos, do mais antigo ao mais novo no gráfico e do mais novo ao mais antigo na lista. */
const SHORT = 5;
function Form({ matches }: { matches: PlayerStats['matches'] }) {
  const { i18n } = useUi();
  const { t } = i18n, [all, showAll] = useState(false);
  // Com uma ou duas notas o gráfico não mostra fase nenhuma.
  const line = matches.filter((m) => m.rating !== null).length > 2;
  const did = (m: PlayerStats['matches'][number]) => [t('stats.min', { n: m.minutes }), ...(m.starter ? [] : [t('stats.fromBench')]), ...(m.goals ? [t('stats.nGoals', { n: m.goals })] : []), ...(m.ownGoals ? [t('stats.nOwnGoals', { n: m.ownGoals })] : []), ...(m.assists ? [t('stats.nAssists', { n: m.assists })] : []), ...(m.yellow ? [t('stats.yellow')] : []), ...(m.red ? [t('stats.red')] : [])].join(', ');
  return (
    <Panel title={t('stats.last')}>
      {line && <><p className="hint">{t('stats.formHint')}</p>
      <div className="form-line" aria-hidden="true">{[...matches].reverse().map((m) => <i key={m.matchId} data-band={band(m.rating)} style={m.rating === null ? undefined : { height: `${Math.max(4, ((m.rating - 3) / 7) * 100)}%` }} />)}</div></>}
      <ul className="played">{(all ? matches : matches.slice(0, SHORT)).map((m) => (
        <li key={m.matchId}>
          <Link to={href.match(m.matchId)}><ClubName club={m.opponent} /></Link>
          <span className="played-score">{m.score ? `${m.score.own}–${m.score.opponent}` : '–'}</span>
          <Rating value={m.rating} />
          <span className="hint">{i18n.day(m.day)}, {t(m.home ? 'stats.home' : 'stats.away')}. {did(m)}</span>
        </li>
      ))}</ul>
      {matches.length > SHORT && !all && <div className="actions"><button type="button" className="btn plain" onClick={() => showAll(true)}>{t('app.more')}</button></div>}
      <p className="hint">{t('stats.ratingHint')}</p>
    </Panel>
  );
}

/** O que o atleta fez em campo neste mundo: por ano, por competição e jogo a jogo. */
export function Stats({ playerId, keeper }: { playerId: string; keeper: boolean }) {
  const { i18n: { t } } = useUi();
  const query = useQuery('getPlayerStats', { params: { playerId } }, WORLD_REFRESH), [year, pick] = useState('');
  return (
    <Loaded query={query}>{(d) => {
      const s = d.seasons.find((x) => String(x.year) === year) ?? d.seasons[0];
      return (
        <>
          <Panel title={s ? t('stats.title', { year: s.year }) : t('stats.titleNone')}>
            {!s ? <p className="hint">{t('stats.none')}</p> : <>
              {d.seasons.length > 1 && <Select label={t('stats.season')} value={String(s.year)} options={d.seasons.map((x) => [String(x.year), String(x.year)] as const)} onChange={pick} />}
              <Season s={s.total} keeper={keeper} />
              <Lines lines={s.lines} />
            </>}
          </Panel>
          {d.matches.length > 0 && <Form matches={d.matches} />}
        </>
      );
    }}</Loaded>
  );
}

const COLUMNS = ['rating', 'matches', 'minutes', 'goals', 'assists', 'shots', 'passing', 'tackles', 'interceptions', 'saves', 'cleanSheets', 'yellows', 'reds'] as const;
type Column = (typeof COLUMNS)[number];
/** Contados só nos jogos medidos: entram como média por jogo. */
const MEANS: readonly Column[] = ['shots', 'tackles', 'interceptions', 'saves'];
const value = (p: TeamMan, by: Column): number | null => (by === 'passing' ? share(p.passesCompleted, p.passes) : MEANS.includes(by) ? each(by === 'tackles' ? p.tacklesWon : p[by], p.measured) : p[by]);

/** O elenco inteiro lado a lado, com quem lidera em gols, assistências e nota. */
export function TeamStats({ teamId, shown }: { teamId: string; /** Os que passam nos filtros da tela do elenco. */ shown: ReadonlySet<string> }) {
  const { i18n } = useUi();
  const { t } = i18n;
  const { one, whole, part } = useFormat();
  const query = useQuery('getTeamStats', { params: { teamId } }, WORLD_REFRESH), club = useClubLook(), [sort, setSort] = useState<{ by: Column | 'name' | 'position'; down: boolean }>({ by: 'minutes', down: true });
  return (
    <Loaded query={query}>{(d) => {
      if (!d.players.some((p) => p.matches > 0)) return <Empty title={t('stats.teamNone', { year: d.year })}><p>{t('stats.teamNoneHint')}</p></Empty>;
      const key = (p: TeamMan) => (sort.by === 'name' ? p.name : sort.by === 'position' ? POSITIONS.indexOf(p.position as (typeof POSITIONS)[number]) : value(p, sort.by));
      const list = d.players.filter((p) => shown.has(p.playerId)).map((p) => [p, key(p)] as const).sort(([p, a], [q, b]) => {
        if (a === null || b === null) return a === b ? p.name.localeCompare(q.name, i18n.locale) : a === null ? 1 : -1;
        return (sort.down ? -1 : 1) * (typeof a === 'string' ? a.localeCompare(String(b), i18n.locale) : a - Number(b)) || p.name.localeCompare(q.name, i18n.locale);
      });
      const best = ([['goals', leader(d.players, (p) => p.goals)], ['assists', leader(d.players, (p) => p.assists)], ['rating', leader(settled(d.players), (p) => p.rating)]] as const).filter(([, p]) => p);
      const name = (c: Column) => (MEANS.includes(c) ? t('stats.each', { what: t(`stats.${c}`) }) : t(`stats.${c}`));
      const show = (p: TeamMan, c: Column) => (c === 'rating' ? <Rating value={p.rating} /> : c === 'passing' ? part(value(p, c)) : MEANS.includes(c) ? one(value(p, c)) : whole(value(p, c)));
      const head = (by: Column | 'name' | 'position', text: string, title?: string) => <SortHead key={by} by={by} num={by !== 'name' && by !== 'position'} sort={sort.by === by ? sort : { by: sort.by, down: by !== 'name' && by !== 'position' }} onSort={setSort} {...(title ? { title } : {})}>{text}</SortHead>;
      return (
        <>
          <ul className="leaders">{best.map(([k, p]) => <li key={k}><Jersey id={p!.playerId} name={p!.name} club={club} keeper={p!.position === 'GK'} /><span>{t(`stats.best.${k}`)}</span><strong>{k === 'rating' ? one(p!.rating) : whole(p![k])}</strong><Link to={href.player(p!.playerId)}>{p!.name}</Link></li>)}</ul>
          <TableWrap><table className="squad">
            <caption className="sr">{t('stats.teamTitle', { year: d.year })}</caption>
            <thead><tr>{head('name', t('squad.name'))}{COLUMNS.map((c) => head(c, t(`stats.short.${c}`), name(c)))}</tr></thead>
            <tbody>{list.map(([p]) => <tr key={p.playerId}><th scope="row"><Link to={href.player(p.playerId)}>{p.name}</Link> <Position code={p.position} /></th>{COLUMNS.map((c) => <td key={c} className="num">{show(p, c)}</td>)}</tr>)}</tbody>
          </table></TableWrap>
          <p className="hint">{t('stats.legend', { list: COLUMNS.map((c) => `${t(`stats.short.${c}`)}: ${name(c).toLocaleLowerCase(i18n.locale)}`).join('; ') })}{d.players.some((p) => p.measured < p.matches) && ` ${t('stats.partial')}`}</p>
        </>
      );
    }}</Loaded>
  );
}
