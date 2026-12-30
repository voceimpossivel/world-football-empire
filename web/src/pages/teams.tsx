import type { ReactNode } from 'react';
import type { Routes } from '../api/v1.gen.ts';
import { Link, useUi } from '../app/context.tsx';
import { useQuery, type Query } from '../app/data.ts';
import { ENDING_DAYS, endingContracts, lineupState, meanCondition } from '../app/game.ts';
import { WORLD_REFRESH } from '../app/me.tsx';
import { href } from '../app/paths.ts';
import { Panel, TableWrap } from '../ui/kit.tsx';

type Team = Routes['getClub']['response']['teams'][number];

function TeamRow({ clubId, team }: { clubId: string; team: Team }) {
  const { i18n } = useUi();
  const { t } = i18n;
  const args = { params: { teamId: team.id } };
  const squad = useQuery('getSquad', args, WORLD_REFRESH), lineup = useQuery('getLineup', args, WORLD_REFRESH);
  // Falha numa célula não esconde o resto da linha.
  const show = <T,>(q: Query<T>, view: (d: T) => ReactNode) => (q.data !== undefined ? view(q.data) : q.error ? t('teams.failed') : '…');
  return (
    <tr role="row">
      <th scope="row" role="rowheader"><Link to={href.team(clubId, 'squad', team.id)}>{i18n.code('category', team.category)}</Link></th>
      <td role="cell" className="num" data-label={t('teams.players')}>{show(squad, (d) => d.players.length)}</td>
      <td role="cell" className="num" data-label={t('teams.condition')}>{show(squad, (d) => { const c = meanCondition(d.players); return c === null ? '–' : i18n.percent(c); })}</td>
      <td role="cell" className="num" data-label={t('teams.ending', { n: ENDING_DAYS })}>{show(squad, (d) => endingContracts(d.players, d.currentDay).length)}</td>
      <td role="cell" className="num" data-label={t('teams.injured')}>{show(squad, (d) => d.players.filter((p) => p.injury).length)}</td>
      <td role="cell" data-label={t('teams.lineup')}>{show(lineup, (d) => { const s = lineupState(d); return <Link to={href.team(clubId, 'lineup', team.id)}>{typeof s === 'number' ? <strong>{t('teams.lineup.problems', { n: s })}</strong> : t(`teams.lineup.${s}`)}</Link>; })}</td>
    </tr>
  );
}

/** Situação de cada equipe do clube, para saber onde agir. */
export function Teams({ clubId, teams }: { clubId: string; teams: readonly Team[] }) {
  const { i18n: { t } } = useUi();
  if (!teams.length) return null;
  return (
    <Panel title={t('club.teams')}>
      <TableWrap><table className="stacked" role="table">
        <thead role="rowgroup"><tr role="row"><th scope="col">{t('teams.team')}</th><th scope="col" className="num">{t('teams.players')}</th><th scope="col" className="num">{t('teams.condition')}</th><th scope="col" className="num">{t('teams.ending', { n: ENDING_DAYS })}</th><th scope="col" className="num">{t('teams.injured')}</th><th scope="col">{t('teams.lineup')}</th></tr></thead>
        <tbody role="rowgroup">{teams.map((x) => <TeamRow key={x.id} clubId={clubId} team={x} />)}</tbody>
      </table></TableWrap>
      <p className="hint">{t('teams.endingHint', { n: ENDING_DAYS })}</p>
    </Panel>
  );
}
