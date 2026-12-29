import { Link, useUi } from '../app/context.tsx';
import { useMe } from '../app/me.tsx';
import { href } from '../app/paths.ts';
import { Crest } from '../ui/club.tsx';
import { identityOf } from '../app/identity.ts';
import { Empty, PageTitle } from '../ui/kit.tsx';
import { NextOf } from './fixtures.tsx';
import { MyInvites } from './members.tsx';
import { PendingOffers } from './transfers.tsx';

export function HomePage() {
  const { i18n } = useUi();
  const { t } = i18n;
  const { clubs } = useMe();
  return (
    <>
      <PageTitle>{t('home.title')}</PageTitle>
      <MyInvites />
      {clubs.filter((c) => c.permissions.includes('transfers.negotiate')).map((c) => <PendingOffers key={c.id} clubId={c.id} club={c.name} />)}
      {!clubs.length && <Empty title={t('home.empty')}><p>{t('home.emptyHint')}</p></Empty>}
      <ul className="clubs">
        {clubs.map((c) => (
          <li key={c.id}><Link to={href.club(c.id)} style={{ '--main': identityOf(c.name).main, '--second': identityOf(c.name).second } as object}><Crest club={c.name} size="xl" /><span><strong>{c.name}</strong><span>{c.roles.map((r) => i18n.code('role', r)).join(', ')}</span><span>{i18n.day(c.currentDay)}</span></span></Link></li>
        ))}
      </ul>
      {clubs.map((c) => <NextOf key={c.id} club={c} />)}
      <p><Link to={href.universes()}>{clubs.length ? t('home.others') : t('home.choose')}</Link></p>
    </>
  );
}
