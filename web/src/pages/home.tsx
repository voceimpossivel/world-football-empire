import { Link, useUi } from '../app/context.tsx';
import { useMe } from '../app/me.tsx';
import { href } from '../app/paths.ts';
import { Empty, Icon, PageTitle } from '../ui/kit.tsx';

export function HomePage() {
  const { i18n } = useUi();
  const { t } = i18n;
  const { clubs } = useMe();
  return (
    <>
      <PageTitle>{t('home.title')}</PageTitle>
      {!clubs.length && <Empty title={t('home.empty')}><p>{t('home.emptyHint')}</p></Empty>}
      <ul className="clubs">
        {clubs.map((c) => (
          <li key={c.id}><Link to={href.club(c.id)}><Icon name="club" /><span><strong>{c.name}</strong><span>{c.roles.map((r) => i18n.code('role', r)).join(', ')}</span><span>{i18n.day(c.currentDay)}</span></span></Link></li>
        ))}
      </ul>
      <p><Link to={href.universes()}>{clubs.length ? t('home.others') : t('home.choose')}</Link></p>
    </>
  );
}
