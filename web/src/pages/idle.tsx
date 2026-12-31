import { Link, useUi } from '../app/context.tsx';
import { useQuery } from '../app/data.ts';
import { OFF_SEASON, addDays, monthlyCash } from '../app/game.ts';
import { WORLD_REFRESH, type MyClub } from '../app/me.tsx';
import { href } from '../app/paths.ts';
import { Panel } from '../ui/kit.tsx';

/** A partir de quantos dias sem jogo vale avisar. */
const GAP = 30;

/** O buraco no calendário do time principal: até quando, o que o clube perde ou sobra nesse tempo e o que dá para fazer. */
export function NoGames({ club, teamId }: { club: MyClub; teamId: string }) {
  const games = useQuery('getClubFixtures', { params: { clubId: club.id }, query: { from: club.currentDay, limit: '1', teamId } }, WORLD_REFRESH).data;
  const next = games?.fixtures[0];
  if (!games || (next && next.day <= addDays(club.currentDay, GAP))) return null;
  return <Gap club={club} until={next?.day} />;
}

function Gap({ club, until }: { club: MyClub; until: string | undefined }) {
  const { i18n } = useUi();
  const { t } = i18n;
  // Quem não pode ver as contas recebe a recusa do servidor, e o quadro fica sem os números.
  const books = useQuery('getClubFinance', { params: { clubId: club.id }, query: { limit: '100' } }, WORLD_REFRESH).data;
  const m = books ? monthlyCash(books.transactions, club.currentDay, OFF_SEASON) : null;
  const cash = books?.accounts.find((a) => a.code === 'cash')?.balanceCents;
  // O que se repete: sem prêmios, vendas, rescisões, bilheteria e shows.
  const regular = m ? m.in - m.out - m.once : null;
  // Estimativa: arredondada, para não parecer conta exata.
  const short = (cents: bigint) => i18n.compact(Number(cents) / 100);
  return (
    <Panel title={until ? t('idle.until', { day: i18n.day(until) }) : t('idle.none', { year: club.currentDay.slice(0, 4) })}>
      {regular !== null && <p>{regular < 0n ? t('idle.losing', { value: short(-regular) }) : t('idle.covered', { value: short(regular) })}</p>}
      {regular !== null && regular < 0n && cash !== undefined && BigInt(cash) > 0n && <p>{t('idle.lasts', { cash: short(BigInt(cash)), months: String(BigInt(cash) / -regular) })}</p>}
      <p className="hint">{t('idle.options')}</p>
      <div className="actions">
        <Link className="btn" to={href.club(club.id, 'contracts')}>{t('idle.squad')}</Link>
        <Link className="btn" to={href.club(club.id, 'transfers')}>{t('idle.market')}</Link>
      </div>
    </Panel>
  );
}
