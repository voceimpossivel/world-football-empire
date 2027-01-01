import { Link, useUi } from '../app/context.tsx';
import { useQuery } from '../app/data.ts';
import { WORLD_REFRESH } from '../app/me.tsx';
import { href } from '../app/paths.ts';
import type { Routes } from '../api/v1.gen.ts';
import { useState } from 'react';
import { Empty, Icon, Loaded, Panel, Select } from '../ui/kit.tsx';
import '../ui/summary.css';
import { SeasonReview } from './season-review.tsx';

type Summary = Routes['getSeasonSummary']['response'];
type Campaign = Summary['competitions'][number];

/** Onde o clube terminou. Sem resultado que o servidor conheça, não se inventa um. */
function Verdict({ c }: { c: Campaign }) {
  const { i18n } = useUi();
  const { t } = i18n, out = c.eliminated;
  // Em que fase caiu: o nome da fase quando há, senão a rodada.
  const stage = out?.stage && out.stage !== 'liga' ? i18n.code('stage', out.stage) : null, round = out?.round ?? c.lastRound;
  const where = stage ?? (round === 1 ? t('summary.firstRound') : round !== null ? t('summary.round', { n: round }) : null);
  // Quem sobe pelo playoff sem perder o confronto não foi "eliminado" nele: vale o lugar na tabela.
  const wentUp = c.outcome === 'promoted' && !out?.by && c.position !== null;
  const text = c.champion ? t('summary.champion') : wentUp ? t('summary.place', { n: c.position!, total: c.teams }) : out?.stage === 'final' && c.position === null ? t('competitions.cup.runnerUp') : c.position !== null && !out ? t('summary.place', { n: c.position, total: c.teams })
    : c.state !== 'finished' && !out ? t('summary.running') : where === null ? t('summary.played') : out?.by ? t('summary.outBy', { club: out.by.name, where }) : t('summary.out', { where });
  return <strong className="verdict" data-champion={c.champion || undefined}>{text}{c.outcome && `, ${t(`summary.${c.outcome}`)}`}</strong>;
}

type Move = Summary['left'][number] | Summary['arrived'][number];
const LOANS: readonly Move['reason'][] = ['loaned', 'loan_end', 'loan', 'loan_return'];
/** Saídas e chegadas de vez, sem os empréstimos: é a mesma conta no Início e na página. */
export const moves = <T extends Move>(list: readonly T[]) => list.filter((m) => !LOANS.includes(m.reason));
/** Quem chegou ao elenco: a nova geração do sub-15 nasce no clube e não conta como chegada. */
const arrivals = (list: Summary['arrived']) => moves(list).filter((m) => m.category !== 'men_u15');

function Names({ list, fees }: { list: readonly Move[]; fees: ReadonlyMap<string, string> }) {
  const { i18n } = useUi();
  const { t } = i18n;
  // Quanto custou: o valor da negociação na compra; sem custo quando veio livre ou da base.
  const cost = (m: Move) => (m.reason === 'bought' ? (fees.has(m.playerId) ? t('summary.cost', { value: i18n.money(fees.get(m.playerId)!) }) : null) : m.reason === 'free' || m.reason === 'promoted' ? t('summary.noCost') : null);
  return (
    <ul className="campaigns">{list.map((m) => (
      <li key={`${m.playerId}-${m.reason}-${m.day}`}>
        <Link to={href.player(m.playerId)}>{m.name}</Link>
        <span className="hint">{i18n.code('position', m.position)}{m.category !== 'men_first' && `, ${i18n.code('category', m.category)}`}. {t(`summary.reason.${m.reason}`)}{m.otherClub && `: ${m.otherClub.name}`}, {i18n.day(m.day)}{cost(m) && `. ${cost(m)}`}</span>
      </li>
    ))}</ul>
  );
}

/** O time principal aparece aberto; a base fica recolhida, para não enterrar quem importa. */
function Side({ title, list, fees }: { title: string; list: readonly Move[]; fees: ReadonlyMap<string, string> }) {
  const { i18n: { t } } = useUi();
  if (!list.length) return null;
  const main = list.filter((m) => m.category === 'men_first'), youth = list.filter((m) => m.category !== 'men_first');
  return (
    <>
      <h4>{title}</h4>
      {main.length > 0 && <><p className="hint">{t('summary.mainTeam', { n: main.length })}</p><Names list={main} fees={fees} /></>}
      {youth.length > 0 && <details><summary>{t('summary.youthTeams', { n: youth.length })}</summary><Names list={youth} fees={fees} /></details>}
    </>
  );
}

function Squad({ s, fees }: { s: Summary; fees: ReadonlyMap<string, string> }) {
  const { i18n: { t } } = useUi();
  const left = moves(s.left), arrived = arrivals(s.arrived), loans = [...s.left, ...s.arrived].filter((m) => LOANS.includes(m.reason));
  if (!left.length && !arrived.length && !loans.length) return null;
  return (
    <section className="career-part">
      <h3>{t('summary.moves')}</h3>
      <Side title={t('summary.left', { n: left.length })} list={left} fees={fees} />
      <Side title={t('summary.arrived', { n: arrived.length })} list={arrived} fees={fees} />
      {loans.length > 0 && <details><summary>{t('summary.loans', { n: loans.length })}</summary><Names list={loans} fees={fees} /></details>}
    </section>
  );
}

/** "6 jogos: 2 vitórias, 0 empates…", com cada palavra no singular quando é um. */
function Record({ c }: { c: Campaign }) {
  const { i18n: { t } } = useUi();
  const count = (n: number, what: 'games' | 'wins' | 'draws' | 'losses') => t(n === 1 ? `summary.${what}.one` : `summary.${what}`, { n });
  return <span className="hint">{t('summary.record', { games: count(c.played, 'games'), wins: count(c.won, 'wins'), draws: count(c.drawn, 'draws'), losses: count(c.lost, 'losses'), for: c.goalsFor, against: c.goalsAgainst })}</span>;
}

function Body({ s, clubId }: { s: Summary; clubId: string }) {
  const deals = useQuery('getTransfers', { params: { clubId }, query: { state: 'closed', limit: '100' } }, WORLD_REFRESH).data;
  const fees = new Map(deals?.negotiations.filter((n) => n.role === 'buyer' && n.state === 'completed').map((n) => [n.player.id, n.feeCents]));
  const { i18n } = useUi();
  const { t } = i18n;
  const leader = (x: Summary['topScorer'], label: string, unit: 'summary.goals' | 'summary.assists') => x && <div><dt>{label}</dt><dd><Link to={href.player(x.playerId)}>{x.name}</Link><span className="hint">{t(unit, { n: x.total })}</span></dd></div>;
  const e = s.expectation;
  return (
    <>
      <ul className="campaigns">{s.competitions.map((c) => (
        <li key={c.editionId}>
          <Link to={href.edition(c.editionId)}>{c.name}</Link>
          <Verdict c={c} />
          <Record c={c} />
        </li>
      ))}</ul>
      {s.qualified && <p><strong>{s.qualified.length ? t('summary.qualified', { list: s.qualified.join(', ') }) : t('summary.notQualified')}</strong></p>}
      <dl className="summary-facts">
        {e && e.met !== null && <div data-met={e.met}><dt>{t('summary.goal')}</dt><dd>{t(e.met ? 'summary.met' : 'summary.missed')}<span className="hint">{t('summary.goalHint', { expected: e.expected, position: e.position! })}</span></dd></div>}
        {leader(s.topScorer, t('summary.topScorer'), 'summary.goals')}
        {leader(s.topAssist, t('summary.topAssist'), 'summary.assists')}
        {s.prizes && <div><dt>{t('summary.prizes')}</dt><dd>{i18n.money(s.prizes.totalCents)}{/* Com um prêmio só, o valor já está em cima: repeti-lo não diz nada. */s.prizes.items.map((p) => <span key={`${p.day}${p.description}`} className="hint">{p.description}{s.prizes!.items.length > 1 && `: ${i18n.money(p.cents)}`}</span>)}</dd></div>}
      </dl>
      <Squad s={s} fees={fees} />
      {s.next && (
        <section className="career-part">
          <h3>{t('summary.next', { season: s.next.season })}</h3>
          {s.next.competitions.length ? <ul className="campaigns">{s.next.competitions.map((c) => <li key={c.name}><span>{c.name}</span>{c.firstGameOn && <span className="hint">{t('summary.firstGame', { day: i18n.day(c.firstGameOn) })}</span>}</li>)}</ul>
            : <p className="hint">{s.next.startsOn ? t('summary.nextFrom', { day: i18n.day(s.next.startsOn) }) : t('summary.nextUnknown')}</p>}
        </section>
      )}
    </>
  );
}

/** A página do ano: a última temporada que o servidor resume. */
export function SummarySection({ clubId, teamId }: { clubId: string; /** O time principal, quando o clube é meu. */ teamId?: string | undefined }) {
  const { i18n: { t } } = useUi();
  const [picked, pick] = useState('');
  const query = useQuery('getSeasonSummary', { params: { clubId }, query: picked ? { season: picked } : {} }, WORLD_REFRESH);
  // O estadual abre o ano em janeiro: sem a escolha, o resumo que acabou de fechar sumiria no primeiro jogo.
  const past = useQuery('getClubHistory', { params: { clubId } }, WORLD_REFRESH).data?.seasons ?? [];
  return (
    <Loaded query={query}>{(s) => {
      if (s.season === null || !s.competitions.length) return <Empty title={t('summary.empty')}><p>{t('summary.emptyHint')}</p></Empty>;
      const seasons = [...new Set([s.season, ...past.filter((x) => x.competitions.length).map((x) => x.season)])].sort().reverse();
      return (
        <Panel title={t('summary.title', { season: s.season })}>
          {seasons.length > 1 && <Select label={t('history.season')} value={s.season} options={seasons.map((x) => [x, x] as const)} onChange={pick} />}
          {!s.over && <p className="hint">{t('summary.soFar')}</p>}<Body s={s} clubId={clubId} />
          {teamId && <SeasonReview teamId={teamId} season={s.season} />}
        </Panel>
      );
    }}</Loaded>
  );
}

/** No Início, só quando a temporada acabou: é o momento de olhar para o ano. */
export function SeasonCard({ clubId, club }: { clubId: string; /** Com mais de um clube, o título diz de qual é. */ club?: string }) {
  const { i18n: { t } } = useUi();
  const s = useQuery('getSeasonSummary', { params: { clubId } }, WORLD_REFRESH).data;
  if (!s?.over || s.season === null || !s.competitions.length) return null;
  const title = t('summary.title', { season: s.season });
  return <Panel title={club ? `${title}: ${club}` : title}><Body s={s} clubId={clubId} /><p><Link className="btn plain" to={href.club(clubId, 'summary')}>{t('summary.open')}</Link></p></Panel>;
}

/** Na primeira semana do ano, quem saiu e chegou na virada: os contratos acabam sem ninguém na frente da tela. */
export function TurnTask({ clubId, today }: { clubId: string; today: string }) {
  const { i18n: { t } } = useUi();
  const s = useQuery('getSeasonSummary', { params: { clubId } }, WORLD_REFRESH).data;
  if (!s || today.slice(5) > '01-07') return null;
  const since = `${Number(today.slice(0, 4)) - 1}-12-31`, left = moves(s.left), arrived = arrivals(s.arrived);
  // Só na virada de fato: alguém saiu ou chegou nela. Os números são os do ano, iguais aos da página.
  if (![...left, ...arrived].some((m) => m.day >= since)) return null;
  return <li data-urgent={left.length > 0 || undefined}><Link to={href.club(clubId, 'summary')}><Icon name="squad" /><span><strong>{t('today.turn', { left: left.length, arrived: arrived.length })}</strong><span className="hint">{t('today.turnHint')}</span></span></Link></li>;
}
