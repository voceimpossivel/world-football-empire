import { useState, type ReactNode } from 'react';
import { Link, useUi } from '../app/context.tsx';
import { risky } from '../app/daily.ts';
import { useNow, useQuery } from '../app/data.ts';
import { RentAsks } from './stadium.tsx';
import { WORLD_REFRESH, type MyClub } from '../app/me.tsx';
import { href } from '../app/paths.ts';
import { useWorlds } from '../app/worlds.tsx';
import { Button, Icon, Panel, type IconName } from '../ui/kit.tsx';
import { UnfitHome } from '../ui/unfit.tsx';
import { ContractAsks, EndingContracts, LoanAsks, PreAsks, RoomAsks, PledgeAsks, StayOffers } from './dashboard.tsx';
import type { Fixture } from './fixtures.tsx';
import { TurnTask } from './summary.tsx';
import { DoneDeals, PendingOffers } from './transfers.tsx';

/** Moral abaixo disto pede uma conversa: o mesmo corte dos avisos do Dia a dia. */
const SAD = -.15;
const daysBetween = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000);

/** `step`: a tarefa que também é um dos primeiros passos; com o quadro na tela, ela não se repete aqui. */
function Task({ to, icon, title, hint, urgent, step }: { to: string; icon: IconName; title: string; hint: string; urgent?: boolean; step?: boolean }) {
  return <li data-urgent={urgent || undefined} data-first={step || undefined}><Link to={to}><Icon name={icon} /><span><strong>{title}</strong><span className="hint">{hint}</span></span></Link></li>;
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
  return <Task to={href.club(club.id, 'lineup')} icon="lineup" urgent={out > 0 || days <= 0} step={staff && !out && !until} title={title} hint={until ? `${hint} ${until}` : hint} />;
}

function SquadTasks({ club, teamId }: { club: MyClub; teamId: string }) {
  const { i18n: { t } } = useUi();
  const life = useQuery('getSquadLife', { params: { teamId } }, WORLD_REFRESH).data, plan = useQuery('getTraining', { params: { teamId } }, WORLD_REFRESH).data;
  const hurt = life?.players.filter(risky).length ?? 0, sad = life?.players.filter((p) => p.morale !== null && p.morale < SAD).length ?? 0;
  return (
    <>
      {plan?.canEdit && plan.next.source === 'default' && <Task to={href.club(club.id, 'training')} icon="training" step title={t('today.training')} hint={t('today.trainingHint')} />}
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
  // Enquanto o dia é calculado o servidor recusa as decisões: a lista volta quando ele vira.
  const locked = useWorlds().data?.worlds.find((w) => w.universeId === club.universeId)?.closing?.locked ?? false;
  const may = (p: string) => club.permissions.includes(p);
  if (locked) return null;
  return (
    <>
    {/* Titular que não pode jogar vem antes de tudo, com a troca num toque. */}
    {teamId && may('squad.view') && <UnfitHome teamId={teamId} />}
    <Panel title={several ? `${t('today.title')}: ${club.name}` : t('today.title')}>
      <div className="asks">
        {may('transfers.negotiate') && <PendingOffers clubId={club.id} club={club.name} />}
        {may('stadium.manage') && <RentAsks clubId={club.id} club={club.name} />}
        {may('transfers.view') && <DoneDeals clubId={club.id} club={club.name} universeId={club.universeId} />}
        {may('contracts.view') && <ContractAsks club={club} />}
        {may('squad.view') && <RoomAsks club={club} />}
        {may('squad.view') && <PledgeAsks club={club} />}
        {may('squad.view') && <StayOffers club={club} />}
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
    </>
  );
}

const KEY = 'wfe.guide';
const FIRST = [['squad', 'squad'], ['lineup', 'lineup'], ['training', 'training'], ['box', 'home'], ['play', 'fixtures']] as const;
const STEPS = [['lineup', 'lineup'], ['training', 'training'], ['fixtures', 'fixtures'], ['daily', 'daily'], ['transfers', 'transfers']] as const;

/** O ciclo do jogo em cinco passos, para consultar depois do começo. */
function Cycle({ club }: { club: MyClub }) {
  const { i18n: { t } } = useUi();
  const [open, setOpen] = useState(false);
  if (!open) return <div className="actions"><Button onClick={() => setOpen(true)}>{t('guide.title')}</Button></div>;
  return (
    <Panel title={t('guide.title')}>
      <p>{t('guide.intro')}</p>
      <ol className="guide">{STEPS.map(([step, section]) => <li key={step}><Link to={href.club(club.id, section)}><strong>{t(`guide.${step}`)}</strong></Link><span className="hint">{t(`guide.${step}Hint`)}</span></li>)}</ol>
      <div className="actions"><Button kind="primary" onClick={() => setOpen(false)}>{t('guide.done')}</Button></div>
    </Panel>
  );
}

/** Os primeiros passos de quem acabou de assumir: cada um se marca quando feito, e o quadro some com os quatro. */
function FirstSteps({ club, teamId, onHide, children }: { club: MyClub; teamId: string; onHide: () => void; children: ReactNode }) {
  const world = useWorlds().data?.worlds.find((w) => w.universeId === club.universeId);
  // O jeito de chegar ao dia do jogo depende do mundo: à mão no solo e entre amigos, pelo relógio no online.
  const playHint = `first.playHint.${world?.matchToday ? 'today' : world?.mode ?? 'online'}` as const;
  const { i18n: { t } } = useUi();
  // O dia em que a pessoa chegou: partida jogada antes disso não é dela.
  const [since] = useState(() => {
    const kept = localStorage.getItem(`${KEY}.since.${club.id}`);
    if (!kept) localStorage.setItem(`${KEY}.since.${club.id}`, club.currentDay);
    return kept ?? club.currentDay;
  });
  const lineup = useQuery('getLineup', { params: { teamId } }, WORLD_REFRESH).data, plan = useQuery('getTraining', { params: { teamId } }, WORLD_REFRESH).data;
  const games = useQuery('getClubFixtures', { params: { clubId: club.id }, query: { from: since, to: club.currentDay, limit: '100', teamId } }, WORLD_REFRESH).data;
  // Passo feito continua feito: o plano de treino vale por uma semana, e sem a marca o passo "desfazia" na seguinte.
  const was = (step: string) => localStorage.getItem(`${KEY}.${step}.${club.id}`) !== null;
  const done = {
    squad: was('squad'),
    lineup: was('lineup') || (lineup?.version ?? 0) > 0,
    training: was('training') || (plan !== undefined && [plan.current.source, plan.next.source].includes('plan')),
    box: was('box'),
    play: was('play') || (games?.fixtures.some((f) => f.match?.status === 'completed') ?? false),
  };
  for (const [step, ok] of Object.entries(done)) if (ok && !was(step)) localStorage.setItem(`${KEY}.${step}.${club.id}`, '1');
  const ready = lineup !== undefined && plan !== undefined && games !== undefined;
  if (!ready) return children;
  if (Object.values(done).every(Boolean)) return <>{children}<Cycle club={club} /></>;
  const next = FIRST.find(([step]) => !done[step])![0];
  // Enquanto faltar passo, o quadro vem antes do próximo jogo.
  return (
    <>
    <Panel title={t('first.title')}>
      <p>{t('first.intro', { done: Object.values(done).filter(Boolean).length, total: FIRST.length })}</p>
      <ol className="guide first">{FIRST.map(([step, section]) => (
        <li key={step} data-done={done[step] || undefined} data-next={step === next || undefined}>
          <Link to={section === 'home' ? href.home() : href.club(club.id, section)} onClick={step === 'box' ? () => localStorage.setItem(`${KEY}.box.${club.id}`, '1') : undefined}><strong>{t(`first.${step}`)}</strong></Link>{done[step] && <span className="tick">{t('first.done')}</span>}
          {!done[step] && <span className="hint">{t(step === 'play' ? playHint : `first.${step}Hint`)}</span>}
        </li>
      ))}</ol>
      <div className="actions"><Button onClick={onHide}>{t('first.hide')}</Button></div>
    </Panel>
    {children}
    </>
  );
}

export function Guide({ club, teamId, children }: { club: MyClub; teamId: string | undefined; children: ReactNode }) {
  const [hidden, setHidden] = useState(() => localStorage.getItem(KEY) === 'done');
  if (!teamId) return children;
  return hidden ? <>{children}<Cycle club={club} /></> : <FirstSteps club={club} teamId={teamId} onHide={() => { localStorage.setItem(KEY, 'done'); setHidden(true); }}>{children}</FirstSteps>;
}
