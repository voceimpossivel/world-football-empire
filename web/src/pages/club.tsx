import { Link, useUi } from '../app/context.tsx';
import { useQuery } from '../app/data.ts';
import { roleText, useMe } from '../app/me.tsx';
import { Empty, Loaded, PageTitle, Panel } from '../ui/kit.tsx';

const REFRESH = 20_000;
const MISSING = ['squad', 'fixtures', 'youth', 'finance'] as const;

function Staff({ clubId }: { clubId: string }) {
  const { i18n: { t } } = useUi();
  const { profile } = useMe();
  const presence = useQuery('getClubPresence', { clubId }, REFRESH);
  return (
    <Panel title={t('club.staff')}>
      <Loaded query={presence}>{({ members }) => (
        <div className="table-wrap"><table>
          <thead><tr><th scope="col">{t('club.member')}</th><th scope="col">{t('club.status')}</th></tr></thead>
          <tbody>{members.map((m) => (
            <tr key={m.userId}>
              <th scope="row">{m.userId === profile.id ? <>{profile.handle} <span className="hint">({t('club.you')})</span></> : t('club.staffMember', { id: m.userId })}</th>
              <td><span className={`presence ${m.status}`}><i aria-hidden="true" />{t(`presence.${m.status}`)}</span></td>
            </tr>
          ))}</tbody>
        </table></div>
      )}</Loaded>
    </Panel>
  );
}

export function ClubPage({ clubId }: { clubId: string }) {
  const { i18n: { t } } = useUi();
  const mine = useMe().clubs.find((c) => c.clubId === clubId);
  const title = t('home.club', { id: clubId });
  if (!mine) return <><PageTitle>{title}</PageTitle><p>{t('club.none')}</p><p><Link to="/">{t('notFound.back')}</Link></p></>;
  return (
    <>
      <PageTitle sub={<p className="lede">{t('club.role')}: {mine.roles.map((r) => roleText(t, r)).join(', ')}</p>}>{title}</PageTitle>
      <Staff clubId={clubId} />
      <Empty title={t('club.missing')}>
        <p>{t('club.missingHint')}</p>
        <ul>{MISSING.map((k) => <li key={k}>{t(`club.missing.${k}`)}</li>)}</ul>
      </Empty>
    </>
  );
}
