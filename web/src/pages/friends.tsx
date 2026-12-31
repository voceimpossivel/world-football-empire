import type { Routes } from '../api/v1.gen.ts';
import { Link, useUi } from '../app/context.tsx';
import { useQuery } from '../app/data.ts';
import { addDays } from '../app/game.ts';
import { WORLD_REFRESH, type MyClub } from '../app/me.tsx';
import { href } from '../app/paths.ts';
import { useWorlds } from '../app/worlds.tsx';
import { Notice } from '../ui/kit.tsx';

type Negotiation = Routes['getTransfers']['response']['negotiations'][number];
/** Clube de amigo → nome de quem o comanda. */
type Friends = ReadonlyMap<string, string>;
/** Jogo contra amigo aparece com esta antecedência; resposta dele fica à vista por estes dias do mundo. */
const AHEAD = 45, KEEP = 3;

/** O que o amigo fez, ou vai fazer, que mexe com o meu clube. Proposta que espera por mim já tem aviso próprio. */
export function FriendNews({ club }: { club: Pick<MyClub, 'id' | 'universeId' | 'name' | 'currentDay' | 'permissions'> }) {
  const world = useWorlds().data?.worlds.find((w) => w.universeId === club.universeId);
  const friends: Friends = new Map(world?.members.flatMap((m) => (!m.you && m.club?.owner ? [[m.club.id, m.handle] as const] : [])) ?? []);
  if (!friends.size) return null;
  return <><NextMeeting club={club} friends={friends} />{club.permissions.includes('transfers.negotiate') && <Answers clubId={club.id} today={club.currentDay} friends={friends} />}</>;
}

function NextMeeting({ club, friends }: { club: { id: string; name: string; currentDay: string }; friends: Friends }) {
  const { i18n: { t, day } } = useUi();
  const d = useQuery('getClubFixtures', { params: { clubId: club.id }, query: { from: club.currentDay, to: addDays(club.currentDay, AHEAD), limit: '100' } }, WORLD_REFRESH).data;
  const f = d?.fixtures.filter((x) => friends.has(x.opponent.clubId) && x.match?.status !== 'completed').sort((a, b) => a.day.localeCompare(b.day))[0];
  if (!f) return null;
  const says = { club: club.name, friend: friends.get(f.opponent.clubId)!, rival: f.opponent.name, day: day(f.day) };
  return <Notice kind="info"><p>{t(f.day === club.currentDay ? 'friends.matchToday' : 'friends.match', says)} <Link to={href.club(club.id, 'fixtures')}>{t('friends.seeFixtures')}</Link></p></Notice>;
}

/** O que dizer de uma negociação que o outro lado encerrou; nada, se fui eu ou se foi o prazo. */
function answered(n: Negotiation): 'friends.accepted' | 'friends.rejected' | 'friends.playerRejected' | 'friends.withdrawn' | null {
  const last = n.history.findLast((h) => h.side !== 'system' && (h.kind === 'accept' || h.kind === 'reject' || h.kind === 'withdraw') && h.side !== 'player');
  if (n.state === 'completed') return last && last.side !== n.role ? 'friends.accepted' : null;
  if (n.state === 'rejected') return n.history.at(-1)?.side === 'player' ? 'friends.playerRejected' : last && last.side !== n.role ? 'friends.rejected' : null;
  return n.state === 'withdrawn' && n.role === 'seller' ? 'friends.withdrawn' : null;
}

function Answers({ clubId, today, friends }: { clubId: string; today: string; friends: Friends }) {
  const { i18n } = useUi();
  const { t } = i18n;
  const d = useQuery('getTransfers', { params: { clubId }, query: { state: 'closed', limit: '20' } }, WORLD_REFRESH).data;
  const news = d?.negotiations.flatMap((n) => {
    const friend = friends.get(n.counterpart.clubId), key = answered(n);
    return friend && key && n.closedOn && n.closedOn >= addDays(today, -KEEP) ? [{ n, friend, key }] : [];
  }) ?? [];
  return <>{news.map(({ n, friend, key }) => <Notice key={n.id} kind="info"><p>{t(key, { friend, player: n.player.name, value: i18n.price(n.feeCents) })} <Link to={href.club(clubId, 'transfers')}>{t('transfers.see')}</Link></p></Notice>)}</>;
}
