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
    <tr>
      <th scope="row"><Link to={href.team(clubId, 'squad', team.id)}>{i18n.code('category', team.category)}</Link></th>
      <td className="num">{show(squad, (d) => d.players.length)}</td>
      <td className="num">{show(squad, (d) => { const c = meanCondition(d.players); return c === null ? '–' : i18n.percent(c); })}</td>
      <td className="num">{show(squad, (d) => endingContracts(d.players, d.currentDay).length)}</td>
      <td className="num">{show(squad, (d) => d.players.filter((p) => p.injury).length)}</td>
      <td>{show(lineup, (d) => { const s = lineupState(d); return <Link to={href.team(clubId, 'lineup', team.id)}>{typeof s === 'number' ? <strong>{t('teams.lineup.problems', { n: s })}</strong> : t(`teams.lineup.${s}`)}</Link>; })}</td>
    </tr>
  );
}

/** Situação de cada equipe do clube, para saber onde agir. */
export function Teams({ clubId, teams }: { clubId: string; teams: readonly Team[] }) {
  const { i18n: { t } } = useUi();
  if (!teams.length) return null;
  return (
    <Panel title={t('club.teams')}>
      <TableWrap><table>
        <thead><tr><th scope="col">{t('teams.team')}</th><th scope="col" className="num">{t('teams.players')}</th><th scope="col" className="num">{t('teams.condition')}</th><th scope="col" className="num">{t('teams.ending', { n: ENDING_DAYS })}</th><th scope="col" className="num">{t('teams.injured')}</th><th scope="col">{t('teams.lineup')}</th></tr></thead>
        <tbody>{teams.map((x) => <TeamRow key={x.id} clubId={clubId} team={x} />)}</tbody>
      </table></TableWrap>
      <p className="hint">{t('teams.endingHint', { n: ENDING_DAYS })}</p>
    </Panel>
  );
}
