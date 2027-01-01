import { useEffect, useState } from 'react';
import type { Routes } from '../api/v1.gen.ts';
import { Link, navigate, useUi } from '../app/context.tsx';
import { useAction, useQuery } from '../app/data.ts';
import { addDays } from '../app/game.ts';
import { useWorlds } from '../app/worlds.tsx';
import { WORLD_REFRESH, useMe, type MyClub } from '../app/me.tsx';
import { useNickname, useShownName } from '../app/nickname.tsx';
import { href, type Section, type TeamSection } from '../app/paths.ts';
import { ClubColours } from '../ui/club.tsx';
import { Button, Confirm, Empty, Loaded, PageTitle, Panel } from '../ui/kit.tsx';
import { AcademySection } from './academy.tsx';
import { CompetitionsSection } from './competitions.tsx';
import { ContractsSection } from './contracts.tsx';
import { BoardPanel } from './board.tsx';
import { CrewPanel } from './crew.tsx';
import { DailySection } from './daily.tsx';
import { DayNews } from './day-report.tsx';
import { ContractAsks, EndingContracts, Headlines, LoanAsks, MiniTable, PreAsks, Pulse, RoomAsks, PledgeAsks, StayOffers } from './dashboard.tsx';
import { FinanceSection } from './finance.tsx';
import { FixtureList, FixturesSection, NextOf, ended, nextGame } from './fixtures.tsx';
import { HistorySection } from './history.tsx';
import { SummarySection } from './summary.tsx';
import { LineupSection } from './lineup.tsx';
import { MembersPanel } from './members.tsx';
import { NewsSection } from './news.tsx';
import { WorldClock } from './pace.tsx';
import { SquadSection } from './squad.tsx';
import { Teams } from './teams.tsx';
import { StadiumSection } from './stadium.tsx';
import { TrainingSection } from './training.tsx';
import { PendingOffers, TransfersSection } from './transfers.tsx';

type Club = Routes['getClub']['response'];
/** O que cada tela pede. Sem a permissão, ela nem aparece no menu; o servidor recusa de qualquer forma. */
const NEEDS: Partial<Record<Section, string>> = { squad: 'squad.view', lineup: 'squad.view', daily: 'squad.view', training: 'squad.view', academy: 'squad.view', finance: 'finance.view', transfers: 'transfers.view', contracts: 'contracts.view' };
export const canOpen = (mine: MyClub | undefined, s: Section): boolean => { const need = NEEDS[s]; return !need || (mine?.permissions.includes(need) ?? false); };

const SPAN = 90, SHOWN = 5;
function Matches({ club }: { club: Club }) {
  const { i18n: { t } } = useUi();
  const today = club.currentDay, params = { clubId: club.id };
  // No dia corrente há jogos já encerrados e outros por jogar: cada um vai para a sua lista.
  const next = useQuery('getClubFixtures', { params, query: { from: today, limit: '100' } }, WORLD_REFRESH);
  const past = useQuery('getClubFixtures', { params, query: { from: addDays(today, -SPAN), to: today, limit: '100' } }, WORLD_REFRESH);
  const games = next.data?.fixtures.filter((f) => !ended(f)), featured = nextGame(games);
  // O principal vem primeiro; a base joga muito mais vezes e encheria a lista sozinha.
  const main = games?.filter((f) => f.category === 'men_first') ?? [], first = main.length ? main : games ?? [];
  /** O que está em cena, acima, não se repete. */
  const ahead = first.filter((f) => f !== featured || first.length === 1).slice(0, SHOWN), others = main.length ? games!.filter((f) => f.category !== 'men_first').slice(0, SHOWN) : [];
  return (
    <>
      <Panel title={t('club.next')}><Loaded query={next}>{() => (<>{ahead.length ? <FixtureList fixtures={ahead} us={club.name} /> : <p className="hint">{t('club.noNext')}</p>}{others.length > 0 && <details><summary>{t('club.youthNext')}</summary><FixtureList fixtures={others} us={club.name} /></details>}</>)}</Loaded></Panel>
      <Panel title={t('club.recent')}><Loaded query={past}>{({ fixtures }) => { const played = fixtures.filter(ended).slice(-SHOWN).reverse(); return played.length ? <FixtureList fixtures={played} us={club.name} /> : <p className="hint">{t('club.noRecent', { n: SPAN })}</p>; }}</Loaded></Panel>
    </>
  );
}

function Claim({ club, reload }: { club: Club; reload: () => Promise<void> }) {
  const { i18n: { t, day }, say } = useUi();
  const { reloadClubs } = useMe();
  const [asking, ask] = useState(false);
  const { busy, error, run, clear } = useAction();
  const nick = useNickname({ required: false });
  const close = () => { ask(false); clear(); };
  const confirm = async () => {
    if (await run(async (call) => { await nick.save(call); await call('claimClub', { params: { clubId: club.id } }); await Promise.all([reloadClubs(), reload()]); })) { ask(false); say(t('claim.done', { club: club.name })); navigate(href.home()); }
  };
  return (
    <>
      {club.claimFrom && <p>{t('claim.wait', { day: day(club.claimFrom) })}</p>}
      <div className="actions"><Button kind="primary" disabled={club.claimFrom !== null} onClick={() => ask(true)}>{t('claim.action')}</Button></div>
      {asking && <Confirm title={t('claim.title', { club: club.name })} action={t('claim.confirm')} busy={busy} off={!nick.ready} error={error} onConfirm={() => void confirm()} onClose={close}><p>{t('claim.explain')}</p>{nick.field}</Confirm>}
    </>
  );
}

/** O elenco de um clube que não é o meu: é por ele que se chega ao atleta para fazer uma proposta. */
function Roster({ teams }: { teams: Club['teams'] }) {
  const teamId = teams.find((x) => x.category === 'men_first')?.id;
  return teamId ? <Players teamId={teamId} /> : null;
}
function Players({ teamId }: { teamId: string }) {
  const { i18n } = useUi();
  const { t } = i18n;
  const query = useQuery('getTeamStats', { params: { teamId } }, WORLD_REFRESH);
  return (
    <Panel title={t('section.squad')}>
      <Loaded query={query}>{(d) => (
        <ul className="club-roster">{d.players.map((p) => <li key={p.playerId}><Link to={href.player(p.playerId)}>{p.name}</Link><span className="hint">{i18n.code('position', p.position)}</span></li>)}</ul>
      )}</Loaded>
    </Panel>
  );
}

function Release({ club }: { club: Club }) {
  const { i18n: { t }, say } = useUi();
  const { reloadClubs } = useMe();
  const [asking, ask] = useState(false);
  const { busy, error, run, clear } = useAction();
  const confirm = async () => {
    if (await run(async (call) => { await call('releaseClub', { params: { clubId: club.id } }); await reloadClubs(); })) { say(t('release.done', { club: club.name })); navigate(href.home()); }
  };
  return (
    <Panel title={t('release.title')}>
      <p>{t('release.explain')}</p>
      <div className="actions"><Button kind="danger" onClick={() => ask(true)}>{t('release.action')}</Button></div>
      {asking && <Confirm danger title={t('release.ask', { club: club.name })} action={t('release.confirm')} busy={busy} error={error} onConfirm={() => void confirm()} onClose={() => { ask(false); clear(); }}><p>{t('release.explain')}</p></Confirm>}
    </Panel>
  );
}

/** Num mundo com amigos, diz quem comanda o clube e se a pessoa está conectada. */
function Taken({ clubId }: { clubId: string }) {
  const { i18n: { t } } = useUi();
  const shown = useShownName();
  const owner = useWorlds().data?.worlds.flatMap((w) => w.members).find((m) => m.club?.id === clubId);
  return <p>{owner ? <span className={`presence ${owner.status}`}><i aria-hidden="true" />{t('club.takenBy', { name: shown(owner.handle), status: t(`presence.${owner.status}`) })}</span> : t('club.taken')}</p>;
}

function Overview({ club, mine, reload }: { club: Club; mine: MyClub | undefined; reload: () => Promise<void> }) {
  return (
    <>
      {!mine && (club.control === 'ai' ? <Claim club={club} reload={reload} /> : <Taken clubId={club.id} />)}
      {mine?.permissions.includes('lineup.edit') && <DayNews club={club} />}
      {/* Do que vence antes para o que só informa; com três ou mais, viram uma lista só. */}
      <div className="asks">
        {mine?.permissions.includes('transfers.negotiate') && <PendingOffers clubId={club.id} club={club.name} />}
        {canOpen(mine, 'contracts') && <ContractAsks club={club} />}
        {canOpen(mine, 'daily') && <RoomAsks club={club} />}
        {canOpen(mine, 'daily') && <PledgeAsks club={club} />}
        {canOpen(mine, 'daily') && <StayOffers club={club} />}
        {canOpen(mine, 'contracts') && <><LoanAsks club={club} /><PreAsks club={club} /><EndingContracts club={club} /></>}
      </div>
      <Pulse club={club} permissions={mine?.permissions ?? []} />
      {mine?.permissions.includes('squad.view') && <BoardPanel clubId={club.id} />}
      {!mine && <Roster teams={club.teams} />}
      <NextOf club={club} />
      <div className="dash"><div className="stack"><Matches club={club} /></div><div className="stack"><MiniTable club={club} /><Headlines club={club} /></div></div>
      {canOpen(mine, 'squad') && <Teams clubId={club.id} teams={club.teams} />}
      {club.pace && <WorldClock pace={club.pace} today={club.currentDay} />}
      {mine && <MembersPanel clubId={club.id} club={club.name} />}
      {mine?.roles.includes('owner') && <Release club={club} />}
    </>
  );
}

function TeamTabs({ club, section, teamId }: { club: Club; section: TeamSection; teamId: string }) {
  const { i18n } = useUi();
  if (club.teams.length < 2) return null;
  return <nav className="tabs" aria-label={i18n.t('club.teams')}><ul>{club.teams.map((x) => <li key={x.id}><Link to={href.team(club.id, section, x.id)} aria-current={x.id === teamId ? 'page' : undefined}>{i18n.code('category', x.category)}</Link></li>)}</ul></nav>;
}

export function ClubPage({ clubId, section, teamId }: { clubId: string; section: Section; teamId: string | null }) {
  const shown = useShownName();
  const { i18n } = useUi();
  const { t } = i18n;
  const mine = useMe().clubs.find((c) => c.id === clubId);
  const query = useQuery('getClub', { params: { clubId } }, WORLD_REFRESH);
  // Assumir ou deixar o clube em outro aparelho muda o que esta tela pode mostrar.
  const { reload } = query;
  useEffect(() => { void reload(); }, [mine?.roles.join(), reload]);
  return (
    <Loaded query={query}>{(club) => {
      const team = teamId ?? club.teams[0]?.id;
      const page: TeamSection | null = section === 'squad' || section === 'lineup' || section === 'daily' || section === 'training' ? section : null;
      // Endereço montado à mão com a equipe de outro clube.
      const stray = teamId !== null && !club.teams.some((x) => x.id === teamId);
      const where = `${club.country.name}. ${t('club.today', { day: i18n.day(club.currentDay) })}`;
      return (
        <ClubColours club={club}>
          <PageTitle club={club} small={section !== 'overview'} sub={<><p className="lede">{section === 'overview' ? `${where}${mine ? ` ${t('club.role')}: ${mine.roles.map((r) => i18n.code('role', r)).join(', ')}.` : ''}` : `${club.name}. ${t('club.today', { day: i18n.day(club.currentDay) })}`}</p>{section === 'overview' && club.manager !== null && <p className="lede">{t('club.manager', { name: shown(club.manager) })}</p>}{section === 'overview' && club.coach && <p className="lede">{t('club.coach', { name: club.coach.name, style: i18n.code('style', club.coach.style) })}</p>}</>}>{section === 'overview' ? club.name : t(`section.${section}`)}</PageTitle>
          {section === 'overview' && <Overview club={club} mine={mine} reload={reload} />}
          {section === 'fixtures' && <FixturesSection club={club} />}
          {section === 'competitions' && <CompetitionsSection club={club} />}
          {section === 'news' && <NewsSection clubId={clubId} universeId={club.universeId} today={club.currentDay} />}
          {section === 'stadium' && <StadiumSection clubId={clubId} />}
          {section === 'summary' && <SummarySection clubId={clubId} teamId={mine ? club.teams.find((x) => x.category === 'men_first')?.id : undefined} />}
          {section === 'history' && <HistorySection clubId={clubId} today={club.currentDay} staff={!!mine} />}
          {!canOpen(mine, section) ? <Empty title={t('club.closed')}><p>{t(mine ? 'club.closedRole' : 'club.none')}</p></Empty> : (
            <>
              {section === 'academy' && <AcademySection club={club} mine={mine} />}
              {section === 'transfers' && <TransfersSection clubId={clubId} countryId={club.country.id} universeId={club.universeId} />}
              {section === 'contracts' && <ContractsSection clubId={clubId} teams={club.teams} canMove={mine?.permissions.includes('squad.move') ?? false} />}
              {section === 'finance' && <FinanceSection clubId={clubId} today={club.currentDay} />}
              {page && stray && <Empty title={t('notFound.title')}><p><Link to={href.club(clubId, section)}>{t('club.backToTeams')}</Link></p></Empty>}
              {page && !stray && (!team ? <Empty title={t('club.noTeams')}><p>{t('club.noTeamsHint')}</p></Empty> : (
                <>
                  <TeamTabs club={club} section={page} teamId={team} />
                  {section === 'squad' && <SquadSection key={team} clubId={clubId} teamId={team} />}
                  {section === 'lineup' && <LineupSection key={team} clubId={clubId} teamId={team} deadline={club.pace?.lineups ?? null} />}
                  {section === 'daily' && <DailySection key={team} teamId={team} />}
                  {section === 'training' && <><TrainingSection key={team} teamId={team} />{mine && <CrewPanel clubId={clubId} today={club.currentDay} />}</>}
                </>
              ))}
            </>
          )}
        </ClubColours>
      );
    }}</Loaded>
  );
}
