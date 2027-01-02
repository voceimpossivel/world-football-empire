import { Fragment, useState, type FormEvent, type ReactNode } from 'react';
import { Link, useUi } from '../app/context.tsx';
import { useAction, useQuery } from '../app/data.ts';
import { addDays, formOf, mainLeague, meanCondition, seasonName, strongest } from '../app/game.ts';
import { WORLD_REFRESH, useMe, type MyClub } from '../app/me.tsx';
import { href, type Section } from '../app/paths.ts';
import { Who } from '../app/time.tsx';
import { autoHandle, useNickname } from '../app/nickname.tsx';
import { useWaitingWorlds, useWorlds } from '../app/worlds.tsx';
import { Jersey } from '../ui/athlete.tsx';
import { Crest, colours } from '../ui/club.tsx';
import { CountrySelect, DivisionPicker, homeCountry, useDivisions } from '../ui/divisions.tsx';
import { Button, Dialog, Failure, Icon, Notice, PageTitle, type IconName } from '../ui/kit.tsx';
import { canOpen } from './club.tsx';
import { DayNews, DecisionStrip } from './day-report.tsx';
import { Headlines, MiniTable, useCompetitions } from './dashboard.tsx';
import { NEXT_SEARCH, NextUp, nextGame, type Fixture } from './fixtures.tsx';
import { MyInvites } from './members.tsx';
import { ScoutNotices } from '../ui/scout.tsx';
import { SeasonCard } from './summary.tsx';
import { CareerPanel } from './board.tsx';
import { Guide, Today } from './today.tsx';

const SPAN = 60;

/** Uma porta do menu. O número é uma leitura do servidor; sem ele, a porta diz o que há dentro. */
function Tile({ club, section, icon = section as IconName, value, children }: { club: MyClub; section: Section; icon?: IconName; value?: ReactNode; children?: ReactNode }) {
  const { i18n: { t } } = useUi();
  return <li data-of={section}><Link to={href.club(club.id, section)}><span className="tile-name"><Icon name={icon} />{t(`section.${section}`)}</span>{value !== undefined && <strong className={typeof value === 'string' && /^\p{L}{7,}/u.test(value) ? 'word' : undefined}>{value}</strong>}{children && <span className="tile-say">{children}</span>}</Link></li>;
}

function TeamTiles({ club, teamId }: { club: MyClub; teamId: string | undefined }) {
  return teamId ? <TeamNumbers club={club} teamId={teamId} /> : <><Tile club={club} section="lineup" /><Tile club={club} section="squad" /><Tile club={club} section="training" /></>;
}
function TeamNumbers({ club, teamId }: { club: MyClub; teamId: string }) {
  const { i18n } = useUi();
  const { t } = i18n;
  const players = useQuery('getSquad', { params: { teamId } }, WORLD_REFRESH).data?.players, mean = players && meanCondition(players);
  const plan = useQuery('getTraining', { params: { teamId } }, WORLD_REFRESH).data?.current;
  const hurt = players?.filter((p) => p.injury).length ?? 0, banned = players?.filter((p) => p.cards.some((c) => c.suspended.length)).length ?? 0;
  return (
    <>
      <Tile club={club} section="lineup" value={typeof mean === 'number' ? i18n.percent(mean) : undefined}>{t('menu.lineup')}</Tile>
      <Tile club={club} section="squad" value={players?.length}>{players && (hurt || banned ? t('dash.outOf', { hurt, banned }) : t('menu.players'))}</Tile>
      <Tile club={club} section="training" value={plan && t(`training.focus.${plan.focus}`)}>{plan ? t('menu.intensity', { n: plan.intensity }) : t('menu.training')}</Tile>
    </>
  );
}
/** O próximo adversário já está em cena logo acima: a porta dos jogos conta como foi o último. */
function FixturesTile({ club, teamId, next }: { club: MyClub; teamId: string; next: Fixture | undefined }) {
  const { i18n: { t, dayParts } } = useUi();
  const d = useQuery('getClubFixtures', { params: { clubId: club.id }, query: { from: addDays(club.currentDay, -SPAN), to: club.currentDay, limit: '100', teamId } }, WORLD_REFRESH).data;
  const last = d?.fixtures.filter((f) => formOf(f)).at(-1), is = last && formOf(last), score = last?.match?.score;
  if (last && is && score) return <Tile club={club} section="fixtures" value={`${score.home}–${score.away}`}>{`${t(`fixtures.${is}`)}, ${last.opponent.name} (${t(`fixtures.${last.venue}`)})`}</Tile>;
  const [, date, month] = next ? dayParts(next.day) : [];
  return <Tile club={club} section="fixtures" value={next && `${date} ${month}`}>{next?.opponent.name}</Tile>;
}
/** Quantos do principal ficam sem contrato até o fim do ano do mundo. */
function ContractsTile({ club, teamId }: { club: MyClub; teamId: string }) {
  const { i18n: { t } } = useUi();
  const d = useQuery('getSquad', { params: { teamId } }, WORLD_REFRESH).data, year = d?.currentDay.slice(0, 4);
  return <Tile club={club} section="contracts" value={d?.players.filter((p) => p.contract && p.contract.endsOn.slice(0, 4) === year).length}>{t(d ? 'menu.ending' : 'menu.contracts')}</Tile>;
}
function MarketTile({ club }: { club: MyClub }) {
  const { i18n: { t, day } } = useUi();
  const w = useQuery('getTransfers', { params: { clubId: club.id }, query: { state: 'open', limit: '1' } }, WORLD_REFRESH).data?.window;
  return <Tile club={club} section="transfers" value={w ? t(w.open ? 'menu.open' : 'menu.closed') : undefined}>{w && t(w.open ? 'menu.closesOn' : 'menu.opensOn', { day: day(w.open ? w.closesOn : w.opensOn) })}</Tile>;
}
function MoneyTile({ club }: { club: MyClub }) {
  const { i18n } = useUi();
  const d = useQuery('getClubFinance', { params: { clubId: club.id }, query: { limit: '1' } }, WORLD_REFRESH).data, cash = d?.accounts.find((a) => a.code === 'cash');
  return <Tile club={club} section="finance" value={cash && i18n.compact(Number(cash.balanceCents) / 100)}>{d && i18n.t(`dash.health.${d.health.status}`)}</Tile>;
}

/** As manchetes estão logo abaixo: a porta diz só de quando é a última. */
function NewsTile({ club }: { club: MyClub }) {
  const { i18n: { t, locale, dayParts } } = useUi();
  const last = useQuery('getClubNews', { params: { clubId: club.id }, query: { locale, limit: '1' } }, WORLD_REFRESH).data?.news[0];
  const [, date, month] = last ? dayParts(last.day) : [];
  return <Tile club={club} section="news" value={last && `${date} ${month}`}>{t('menu.news')}</Tile>;
}
function HistoryTile({ club }: { club: MyClub }) {
  const { i18n: { t } } = useUi();
  const a = useQuery('getClubAbout', { params: { clubId: club.id } }).data, year = a?.foundedYear ?? a?.foundedOn?.slice(0, 4);
  return <Tile club={club} section="history" value={year}>{t('menu.history')}</Tile>;
}

/** O menu do jogo: o próximo jogo em cena e uma porta para cada parte do clube. */
function ClubMenu({ club, several, guide }: { club: MyClub; several: boolean; /** O ciclo do jogo aparece uma vez, logo depois das pendências do primeiro clube. */ guide: boolean }) {
  const { i18n } = useUi();
  const { t } = i18n;
  const next = nextGame(useQuery('getClubFixtures', { params: { clubId: club.id }, query: { from: club.currentDay, limit: NEXT_SEARCH } }, WORLD_REFRESH).data?.fixtures);
  const league = mainLeague(useCompetitions(club.id));
  const top = <>{next && <NextUp club={club} f={next} />}<SeasonCard clubId={club.id} {...(several && { club: club.name })} /></>;
  return (
    <section className="stack" aria-label={club.name} style={colours(club)}>
      {guide ? <Guide club={club} teamId={league?.teamId}>{top}</Guide> : top}
      <Today club={club} teamId={league?.teamId} next={next} several={several} />
      <ul className="doors" aria-label={`${t('menu.label')}: ${club.name}`}>
        {canOpen(club, 'lineup') && <TeamTiles club={club} teamId={league?.teamId} />}
        {league ? <FixturesTile club={club} teamId={league.teamId} next={next} /> : <Tile club={club} section="fixtures">{next?.opponent.name}</Tile>}
        <Tile club={club} section="competitions" value={league && (league.league!.position === null ? seasonName(league.edition) : t('dash.place', { n: league.league!.position }))}>{league?.edition.competition.name}</Tile>
        {canOpen(club, 'transfers') && <MarketTile club={club} />}
        {canOpen(club, 'finance') && <MoneyTile club={club} />}
        {canOpen(club, 'contracts') && (league ? <ContractsTile club={club} teamId={league.teamId} /> : <Tile club={club} section="contracts">{t('menu.contracts')}</Tile>)}
        <NewsTile club={club} />
        <HistoryTile club={club} />
      </ul>
      <div className="dash even"><MiniTable club={club} /><Headlines club={club} /></div>
    </section>
  );
}

/** O clube em cena, com a campanha na liga. O cargo só aparece a quem não é o dono. */
function OnStage({ club: c }: { club: MyClub }) {
  const { i18n } = useUi();
  const { t } = i18n;
  const league = mainLeague(useCompetitions(c.id)), at = league?.league?.position ?? null;
  const [, date, month] = i18n.dayParts(c.currentDay);
  const place = league && at !== null ? ` · ${t('dash.place', { n: at })}` : '';
  const line2 = league ? `${league.edition.competition.name}${place}` : t('home.preseason');
  return (
    <Link to={href.club(c.id)} className="on-stage">
      <Crest club={c} size="l" />
      <span>
        <strong>{c.name}</strong>
        <span className="on-stage-line">{c.worldName} · {t(c.people === 1 ? 'home.person' : 'home.people', { n: c.people })}</span>
        <span className="on-stage-line">{line2} · {date} {month}</span>
      </span>
      <span className="on-stage-go">{t('time.enter')}</span>
    </Link>
  );
}

/** Os três atletas de linha mais fortes, cada um na sua posição: é o time da pessoa que abre o jogo, e não uma cena qualquer. */
function Stars({ club }: { club: MyClub }) {
  const teamId = mainLeague(useCompetitions(club.id))?.teamId;
  return teamId ? <StarsOf club={club} teamId={teamId} /> : null;
}
function StarsOf({ club, teamId }: { club: MyClub; teamId: string }) {
  const { i18n: { t } } = useUi();
  const players = useQuery('getSquad', { params: { teamId } }, WORLD_REFRESH).data?.players ?? [];
  const [first, second, third] = strongest(players);
  if (!first || !second || !third) return null;
  return <ul className="stars" aria-label={t('menu.stars')}>{[second, first, third].map((p) => <li key={p.id}><Link to={href.player(p.id)}><Jersey id={p.id} name={p.name} club={club} keeper={false} large /><span>{p.name}</span></Link></li>)}</ul>;
}

/** Cabem todos os clubes de uma divisão: a Série D tem 96. Sem divisões, ficam à mostra os mais fortes. */
const WALL = 100, TOP = 12;
/** Primeiro acesso: os clubes à mostra, em vez de um aviso de tela vazia. */
function Wall() {
  // O mundo com mais países é o do jogo; os demais costumam ser de teste.
  // O mundo da própria pessoa vem antes de todos: ela acabou de criá-lo ou de entrar nele.
  const universe = useQuery('getUniverses', {}).data?.universes.toSorted((a, b) => Number(b.access !== 'official') - Number(a.access !== 'official') || b.countries.length - a.countries.length)[0];
  return universe ? <Free universeId={universe.id} countries={universe.countries} /> : null;
}
function Free({ universeId, countries }: { universeId: string; countries: readonly { id: string; code: string; name: string; continent: string | null; clubs: number }[] }) {
  const { i18n: { t, locale } } = useUi();
  // O servidor entrega os clubes por país, em páginas: sem escolher um, só o primeiro apareceria.
  const [country, setCountry] = useState(homeCountry(countries, locale));
  const divisions = useDivisions(universeId, countries.find((c) => c.id === country)), { tier } = divisions;
  return (
    <section className="stack" aria-label={t('menu.choose')}>
      <div><h2>{t('menu.choose')}</h2><p className="lede">{t('menu.strongest')}</p></div>
      {countries.filter((c) => c.clubs).length > 1 && <div className="filters"><CountrySelect countries={countries} value={country} onChange={setCountry} /></div>}
      <DivisionPicker divisions={divisions} />
      {tier !== undefined && <FreeClubs key={`${country}-${tier}`} universeId={universeId} country={country} tier={tier} />}
    </section>
  );
}
function FreeClubs({ universeId, country, tier }: { universeId: string; country: string; tier: number | null }) {
  const { i18n: { t } } = useUi();
  const free = useQuery('getUniverseClubs', { params: { universeId }, query: { limit: String(WALL), ...(country && { country }), ...(tier !== null && { tier: String(tier) }) } }).data?.clubs.filter((c) => c.control === 'ai').sort((a, b) => b.reputation - a.reputation).slice(0, tier === null ? TOP : WALL);
  return (
    <>
      {free?.length === 0 && <p className="hint">{t('menu.noneFree')}</p>}
      <ul className="wall">{(free ?? []).map((c) => <li key={c.id} style={colours(c)}><Link to={href.club(c.id)}><Crest club={c} size="xl" /><strong>{c.name}</strong><span>{c.division?.name ?? c.country.name}</span></Link></li>)}</ul>
    </>
  );
}

/**
 * Quem já joga e ainda não tem nome recebe o pedido na próxima entrada; fechando, o lembrete fica no Início até escolher.
 */
const ASKED = 'wfe.nameAsked';
function NameAsk() {
  const { i18n: { t } } = useUi();
  const { profile, clubs } = useMe();
  const worlds = useWorlds().data?.worlds;
  if (!worlds || !(worlds.length || clubs.length) || !autoHandle(profile.handle)) return null;
  // No solo não há quem veja o nome: um lembrete basta, sem caixa por cima da primeira tela.
  const solo = worlds.length > 0 && worlds.every((w) => w.mode === 'solo');
  return (
    <>
      <Notice kind="info"><p>{t(solo ? 'home.noNameSolo' : 'home.noName')} <Link to={href.account()}>{t('home.chooseName')}</Link></p></Notice>
      {!solo && <NameDialog />}
    </>
  );
}
function NameDialog() {
  const { i18n: { t } } = useUi();
  const [open, show] = useState(() => sessionStorage.getItem(ASKED) === null);
  const nick = useNickname();
  const { busy, error, run } = useAction();
  if (!open) return null;
  const close = () => { sessionStorage.setItem(ASKED, '1'); show(false); };
  const save = (e: FormEvent) => { e.preventDefault(); if (nick.ready) void run(nick.save).then((ok) => { if (ok) close(); }); };
  return (
    <Dialog title={t('home.chooseName')} onClose={close}>
      <form className="stack" onSubmit={save}>
        {nick.field}
        <Failure error={error} />
        <div className="actions"><Button type="submit" kind="primary" busy={busy} disabled={!nick.ready}>{t('app.save')}</Button></div>
      </form>
    </Dialog>
  );
}

export function HomePage() {
  const { i18n } = useUi();
  const { t } = i18n;
  const { clubs } = useMe();
  // Quem entrou num mundo de amigos e ainda não tem clube nele precisa ver onde está e quem está lá, mesmo tendo clube em outro mundo.
  const waiting = useWaitingWorlds();
  // Recém-chegado a um mundo de amigos: a primeira tela é só o mundo, quem está nele e o botão de escolher o clube.
  const [first] = waiting;
  const home = (
    <>
      <div className={`stage night art${clubs.length === 1 ? ' own' : ''}`} style={clubs[0] && colours(clubs[0])}>
        <PageTitle>{t('home.title')}</PageTitle>
        {clubs.length ? (
          <ul className="clubs">{clubs.map((c) => (
            <li key={c.id}><OnStage club={c} /></li>
          ))}</ul>
        ) : (
          <div className="stage-empty"><p className="stage-title">{t('home.empty')}</p><p>{t('home.emptyHint')}</p><p className="actions"><Link className="btn primary" to={href.newWorld('solo')}>{t('home.solo')}</Link> <Link className="btn plain" to={href.newWorld('shared')}>{t('home.shared')}</Link> <Link className="btn plain" to={href.universes()}>{t('home.choose')}</Link></p></div>
        )}
        {clubs.length === 1 && <Stars club={clubs[0]!} />}
      </div>
      <NameAsk />
      <MyInvites />
      <CareerPanel />
      <ScoutNotices />
      {clubs.filter((c) => c.permissions.includes('lineup.edit')).map((c) => <DayNews key={c.id} club={c} />)}
      {clubs.map((c, i) => <ClubMenu key={c.id} club={c} several={clubs.length > 1} guide={i === 0} />)}
      {clubs.length ? <p><Link to={href.universes()}>{t('home.others')}</Link> · <Link to={href.worlds()}>{t('worlds.title')}</Link></p> : <Wall />}
    </>
  );
  if (!first) return home;
  return (
    <>
      {waiting.map((w, i) => (
        <Fragment key={w.universeId}>
          <div className="stage night art">
            {i === 0 ? <PageTitle>{w.name}</PageTitle> : <h2>{w.name}</h2>}
            <div className="stage-empty"><p>{t('home.emptyIn', { world: w.name })}</p><p className="actions"><Link className="btn primary big" to={href.universe(w.universeId)}>{t('home.choose')}</Link></p></div>
          </div>
          <Who w={w} />
        </Fragment>
      ))}
      <MyInvites />
      <CareerPanel />
      {clubs.length > 0 && <details className="elsewhere"><summary>{t('home.elsewhere')}</summary>{home}</details>}
    </>
  );
}

/** A linha de decisões do clube mostrado, logo abaixo da faixa ao vivo (o mesmo clube que o Início mostra). */
export function HomeDecisions() {
  const { clubs } = useMe();
  const lastId = localStorage.getItem('wfe.lastClub');
  const shown = clubs.find((c) => c.id === lastId) ?? clubs[0];
  return shown && shown.permissions.includes('lineup.edit') ? <DecisionStrip club={shown} /> : null;
}
