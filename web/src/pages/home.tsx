import { Link, useUi } from '../app/context.tsx';
import { roleText, useMe } from '../app/me.tsx';
import { href } from '../app/paths.ts';
import { Empty, Icon, PageTitle } from '../ui/kit.tsx';

export function HomePage() {
  const { i18n: { t } } = useUi();
  const { clubs } = useMe();
  return (
    <>
      <PageTitle>{t('home.title')}</PageTitle>
      {!clubs.length && <Empty title={t('home.empty')}><p>{t('home.emptyHint')}</p></Empty>}
      <ul className="clubs">
        {clubs.map((c) => (
          <li key={c.clubId}><Link to={href.club(c.clubId)}><Icon name="club" /><span><strong>{t('home.club', { id: c.clubId })}</strong><span>{c.roles.map((r) => roleText(t, r)).join(', ')}</span></span></Link></li>
        ))}
      </ul>
    </>
  );
}
