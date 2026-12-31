import { useState } from 'react';
import { Link, useUi } from '../app/context.tsx';
import { risky } from '../app/daily.ts';
import { useNow, useQuery } from '../app/data.ts';
import { WORLD_REFRESH, type MyClub } from '../app/me.tsx';
import { href } from '../app/paths.ts';
import { Button, Icon, Panel, type IconName } from '../ui/kit.tsx';
import { ContractAsks, EndingContracts, LoanAsks, PreAsks, RoomAsks } from './dashboard.tsx';
import type { Fixture } from './fixtures.tsx';
import { TurnTask } from './summary.tsx';
import { DoneDeals, PendingOffers } from './transfers.tsx';

/** Moral abaixo disto pede uma conversa: o mesmo corte dos avisos do Dia a dia. */
const SAD = -.15;
const daysBetween = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000);

function Task({ to, icon, title, hint, urgent }: { to: string; icon: IconName; title: string; hint: string; urgent?: boolean }) {
  return <li data-urgent={urgent || undefined}><Link to={to}><Icon name={icon} /><span><strong>{title}</strong><span className="hint">{hint}</span></span></Link></li>;
}

function MatchTask({ club, teamId, next }: { club: MyClub; teamId: string; next: Fixture }) {
  const { i18n } = useUi(), { t } = i18n;
  const d = useQuery('getLineup', { params: { teamId } }, WORLD_REFRESH).data, now = useNow();
  // Com a bola rolando não há o que escalar: o que importa é ver o jogo.
  if (next.match?.status === 'live') return <Task to={href.match(next.match.id)} icon="fixtures" urgent title={t('today.matchLive', { team: next.opponent.name })} hint={t('today.matchLiveHint')} />;
  if (!d) return null;
  const days = daysBetween(club.currentDay, next.day), out = d.starters.filter((p) => p.problem).length, staff = d.updatedAt === null;
  const title = days <= 0 ? t('today.matchToday', { team: next.opponent.name }) : days === 1 ? t('today.matchTomorrow', { team: next.opponent.name }) : t('today.matchIn', { n: days, team: next.opponent.name });
  // Mundo com hora marcada: quem acabou de chegar precisa saber até quando a escalação deste jogo ainda vale.
  const { closeAt, day } = d.deadline ?? {};
  const until = closeAt && day === next.day && Date.parse(closeAt) > now ? t('today.lineupUntil', { at: i18n.at(closeAt, now), left: i18n.left(closeAt, now) }) : '';
  const hint = out ? t('today.lineupOut', { n: out }) : t(staff ? 'today.lineupStaff' : 'today.lineupReady');
  return <Task to={href.club(club.id, 'lineup')} icon="lineup" urgent={out > 0 || days <= 0} title={title} hint={until ? `${hint} ${until}` : hint} />;
}

function SquadTasks({ club, teamId }: { club: MyClub; teamId: string }) {
  const { i18n: { t } } = useUi();
  const life = useQuery('getSquadLife', { params: { teamId } }, WORLD_REFRESH).data, plan = useQuery('getTraining', { params: { teamId } }, WORLD_REFRESH).data;
  const hurt = life?.players.filter(risky).length ?? 0, sad = life?.players.filter((p) => p.morale !== null && p.morale < SAD).length ?? 0;
  return (
    <>
      {plan?.canEdit && plan.next.source === 'default' && <Task to={href.club(club.id, 'training')} icon="training" title={t('today.training')} hint={t('today.trainingHint')} />}
      {hurt > 0 && <Task to={href.club(club.id, 'daily')} icon="alert" urgent title={t('today.risk', { n: hurt })} hint={t('today.riskHint')} />}
      {sad > 0 && <Task to={href.club(club.id, 'daily')} icon="daily" title={t('today.sad', { n: sad })} hint={t('today.sadHint')} />}
    </>
  );
}

function MoneyTask({ club }: { club: MyClub }) {
  const { i18n: { t } } = useUi();
  const d = useQuery('getClubFinance', { params: { clubId: club.id }, query: { limit: '1' } }, WORLD_REFRESH).data;
  if (!d || d.health.status === 'normal') return null;
  return <Task to={href.club(club.id, 'finance')} icon="finance" urgent title={t(`dash.health.${d.health.status}`)} hint={t('today.moneyHint')} />;
}

/** O que a pessoa pode decidir agora neste clube, cada coisa a um toque. O que tem prazo vem primeiro, como aviso. */
export function Today({ club, teamId, next, several }: { club: MyClub; teamId: string | undefined; next: Fixture | undefined; /** Com mais de um clube, o título diz de qual é a lista. */ several: boolean }) {
  const { i18n: { t } } = useUi();
  const may = (p: string) => club.permissions.includes(p);
  return (
    <Panel title={several ? `${t('today.title')}: ${club.name}` : t('today.title')}>
      <div className="asks">
        {may('transfers.negotiate') && <PendingOffers clubId={club.id} club={club.name} />}
        {may('transfers.view') && <DoneDeals clubId={club.id} club={club.name} universeId={club.universeId} />}
        {may('contracts.view') && <ContractAsks club={club} />}
        {may('squad.view') && <RoomAsks club={club} />}
        {may('contracts.view') && <><LoanAsks club={club} /><PreAsks club={club} /><EndingContracts club={club} /></>}
      </div>
      <ul className="todo">
        <TurnTask clubId={club.id} today={club.currentDay} />
        {teamId && may('squad.view') && next && <MatchTask club={club} teamId={teamId} next={next} />}
        {teamId && may('squad.view') && <SquadTasks club={club} teamId={teamId} />}
        {may('finance.view') && <MoneyTask club={club} />}
        {may('transfers.view') && <Task to={href.club(club.id, 'transfers')} icon="transfers" title={t('today.market')} hint={t('today.marketHint')} />}
      </ul>
    </Panel>
  );
}

const KEY = 'wfe.guide';
const STEPS = [['lineup', 'lineup'], ['training', 'training'], ['fixtures', 'fixtures'], ['daily', 'daily'], ['transfers', 'transfers']] as const;

/** O ciclo do jogo em cinco passos, aberto no primeiro acesso deste aparelho e depois a um toque. */
export function Guide({ club }: { club: MyClub }) {
  const { i18n: { t } } = useUi();
  const [open, setOpen] = useState(() => localStorage.getItem(KEY) !== 'done');
  if (!open) return <div className="actions"><Button onClick={() => setOpen(true)}>{t('guide.title')}</Button></div>;
  return (
    <Panel title={t('guide.title')}>
      <p>{t('guide.intro')}</p>
      <ol className="guide">{STEPS.map(([step, section]) => <li key={step}><Link to={href.club(club.id, section)}><strong>{t(`guide.${step}`)}</strong></Link><span className="hint">{t(`guide.${step}Hint`)}</span></li>)}</ol>
      <div className="actions"><Button kind="primary" onClick={() => { localStorage.setItem(KEY, 'done'); setOpen(false); }}>{t('guide.done')}</Button></div>
    </Panel>
  );
}
