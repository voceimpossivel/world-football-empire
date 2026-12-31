import type { Routes } from '../api/v1.gen.ts';
import { Link, useUi } from '../app/context.tsx';
import { useQuery } from '../app/data.ts';
import { mainLeague } from '../app/game.ts';
import { WORLD_REFRESH } from '../app/me.tsx';
import { href } from '../app/paths.ts';
import { Panel } from '../ui/kit.tsx';
import '../ui/daily.css';
import { useCompetitions, type DashClub } from './dashboard.tsx';

type Man = Routes['getDayReport']['response']['players'][number];
const SHOWN = 6;

/** O que mudou no elenco desde ontem e por quê: a resposta ao que a pessoa decidiu. */
export function DayNews({ club }: { club: DashClub }) {
  const teamId = mainLeague(useCompetitions(club.id))?.teamId;
  return teamId ? <Report club={club} teamId={teamId} /> : null;
}

function Report({ club, teamId }: { club: DashClub; teamId: string }) {
  const { i18n: { t } } = useUi();
  const d = useQuery('getDayReport', { params: { teamId } }, WORLD_REFRESH).data;
  if (!d || (!d.match && !d.players.length)) return null;
  const rest = d.players.slice(SHOWN);
  return (
    <Panel title={t('day.title')} aside={<Link to={href.team(club.id, 'training', teamId)}>{t('day.decide')}</Link>}>
      {d.match && <p>{t(d.match.goalsFor > d.match.goalsAgainst ? 'day.won' : d.match.goalsFor < d.match.goalsAgainst ? 'day.lost' : 'day.drew', { opponent: d.match.opponent, score: `${d.match.goalsFor}–${d.match.goalsAgainst}` })}</p>}
      {!d.compared && <p className="hint">{t('day.first')}</p>}
      <ul className="day-news">{d.players.slice(0, SHOWN).map((p) => <Line key={p.playerId} p={p} />)}</ul>
      {rest.length > 0 && <details><summary>{t('day.more', { n: rest.length })}</summary><ul className="day-news">{rest.map((p) => <Line key={p.playerId} p={p} />)}</ul></details>}
    </Panel>
  );
}

function Line({ p }: { p: Man }) {
  const { i18n } = useUi();
  const { t } = i18n;
  const facts: string[] = [];
  if (p.injury === 'back') facts.push(t('day.back'));
  if (p.hurt) facts.push(t('injury.out', { type: t(`injury.type.${p.hurt.type}`), from: i18n.day(p.hurt.expectedFrom), to: i18n.day(p.hurt.expectedTo) }));
  if (p.match) {
    facts.push(t('day.played', { minutes: p.match.minutes }));
    if (p.match.goals) facts.push(t('day.goals', { n: p.match.goals }));
    if (p.match.assists) facts.push(t('day.assists', { n: p.match.assists }));
    if (p.match.rating !== null) facts.push(t('day.rating', { rating: i18n.number(p.match.rating) }));
    if (p.match.condition !== null && p.match.condition < .85) facts.push(t('day.tired', { condition: i18n.percent(p.match.condition) }));
  }
  if (p.condition) facts.push(t(p.condition.now < p.condition.before ? 'day.condition.down' : 'day.condition.up', { before: i18n.percent(p.condition.before), now: i18n.percent(p.condition.now) }));
  if (p.morale) {
    const down = p.morale.now < p.morale.before, why = p.morale.why.filter((r) => (down ? r.change < 0 : r.change > 0)).slice(0, 2).map((r) => t(`daily.mood.${r.code}`).toLocaleLowerCase(i18n.locale));
    facts.push(why.length ? t(down ? 'day.morale.down' : 'day.morale.up', { why: i18n.names(why) }) : t(down ? 'day.morale.downPlain' : 'day.morale.upPlain'));
  }
  if (p.gained.length) facts.push(t('day.gained', { list: i18n.names(p.gained.map((g) => `${t(`attribute.${g.attribute as 'pace'}`)} ${g.delta > 0 ? '+' : ''}${g.delta}`)) }));
  const way = p.injury === 'new' || (p.morale && p.morale.now < p.morale.before) || (p.condition && p.condition.now < p.condition.before) ? 'down' : 'up';
  return <li data-way={way}><Link to={href.player(p.playerId)}>{p.name}</Link> <span>{facts.join(' · ')}</span></li>;
}
