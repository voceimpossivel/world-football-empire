import { Notice } from '../ui/kit.tsx';
import { Link, usePath, useUi } from './context.tsx';
import { useQuery } from './data.ts';
import { addDays } from './game.ts';
import { useMe, type MyClub } from './me.tsx';
import { href } from './paths.ts';

/** Bem abaixo dos 30 s sem sinal de vida em que o servidor passa o time para a inteligência artificial. */
const REFRESH = 10_000;

function ClubLive({ club }: { club: MyClub }) {
  const { i18n: { t } } = useUi();
  const path = usePath();
  // Um dia de folga para cada lado: o dia do mundo que esta tela conhece pode estar atrasado.
  const { data } = useQuery('getClubFixtures', { params: { clubId: club.id }, query: { from: addDays(club.currentDay, -1), to: addDays(club.currentDay, 1), limit: '100' } }, REFRESH);
  return data?.fixtures.filter((f) => f.match?.status === 'live' && path !== href.match(f.match.id)).map((f) => (
    <Notice key={f.id} kind="info"><p>{t('live.now', { club: club.name, opponent: f.opponent.name })} <Link to={href.match(f.match!.id)}>{t('live.go')}</Link></p></Notice>
  ));
}

/** Avisa, em qualquer tela, quem pode comandar uma partida que já começou. */
export function LiveNow() {
  return useMe().clubs.filter((c) => c.permissions.includes('match.command')).map((c) => <ClubLive key={c.id} club={c} />);
}
