import { useState } from 'react';
import { pledgeSays } from './dressing-room.tsx';
import type { Routes } from '../api/v1.gen.ts';
import { Link, useUi } from '../app/context.tsx';
import { useQuery } from '../app/data.ts';
import type { ClubLook } from '../app/identity.ts';
import { addDays, around, formOf, mainLeague, meanCondition, tableOf } from '../app/game.ts';
import { WORLD_REFRESH } from '../app/me.tsx';
import { href } from '../app/paths.ts';
import { useWorlds } from '../app/worlds.tsx';
import { ClubName } from '../ui/club.tsx';
import { Button, Notice, Panel, StandingHeads, TableWrap } from '../ui/kit.tsx';
import { Morale, moraleBand } from '../ui/morale.tsx';
import { Legend, useZones } from '../ui/zones.tsx';
import { Renew } from './contracts.tsx';
import type { Fixture } from './fixtures.tsx';

/** O mínimo que a tela inicial e a do clube têm em comum. */
export type DashClub = ClubLook & { id: string; universeId: string; currentDay: string };
const SPAN = 90, FORM = 5, NEWS = 3, WARN = 184, URGENT = 60, NAMED = 4;

export const useCompetitions = (clubId: string) => useQuery('getClubCompetitions', { params: { clubId }, query: {} }, WORLD_REFRESH).data?.competitions;

/** Últimos resultados da equipe, do mais antigo ao mais novo. A letra diz o mesmo que a cor. */
export function Form({ fixtures }: { fixtures: Fixture[] }) {
  const { i18n: { t } } = useUi();
  return <ol className="form">{fixtures.map((f) => { const is = formOf(f)!, s = f.match!.score!; return (
    <li key={f.id} data-is={is} title={`${t(`fixtures.${is}`)}, ${f.opponent.name}, ${s.home}–${s.away}`}><span aria-hidden="true">{t(`form.${is}`)}</span><span className="sr">{t(`fixtures.${is}`)}, {f.opponent.name}, {s.home}–{s.away}</span></li>
  ); })}</ol>;
}

function CashTile({ clubId }: { clubId: string }) {
  const { i18n } = useUi();
  const d = useQuery('getClubFinance', { params: { clubId }, query: { limit: '1' } }, WORLD_REFRESH).data, cash = d?.accounts.find((a) => a.code === 'cash');
  return d && cash ? <div><dt>{i18n.t('dash.cash')}</dt><dd><Link to={href.club(clubId, 'finance')}>{i18n.compact(Number(cash.balanceCents) / 100)}</Link></dd><dd className="hint">{i18n.t(`dash.health.${d.health.status}`)}</dd></div> : null;
}

function SquadTile({ clubId, teamId }: { clubId: string; teamId: string }) {
  const { i18n } = useUi();
  const { t } = i18n;
  const d = useQuery('getSquad', { params: { teamId } }, WORLD_REFRESH).data;
  if (!d) return null;
  const mean = meanCondition(d.players), spirits = d.players.flatMap((p) => (p.morale === null ? [] : [p.morale])), spirit = spirits.length ? spirits.reduce((n, m) => n + m, 0) / spirits.length : null, sad = spirits.filter((m) => /low|down/.test(moraleBand(m))).length, hurt = d.players.filter((p) => p.injury).length, banned = d.players.filter((p) => p.cards.some((c) => c.suspended.length)).length;
  return (
    <>
      <div><dt>{t('teams.condition')}</dt><dd>{mean === null ? '–' : <Link to={href.team(clubId, 'training', teamId)}>{i18n.percent(mean)}</Link>}</dd><dd className="hint">{t('dash.players', { n: d.players.length })}</dd></div>
      {spirit !== null && <div><dt>{t('squad.morale')}</dt><dd className="spirit"><Morale value={spirit} /></dd><dd className="hint">{t('dash.sad', { n: sad })}</dd></div>}
      <div><dt>{t('dash.out')}</dt><dd><Link to={href.team(clubId, 'squad', teamId)}>{d.players.filter((p) => p.injury || p.cards.some((c) => c.suspended.length)).length}</Link></dd><dd className="hint">{t('dash.outOf', { hurt, banned })}</dd></div>
    </>
  );
}

/** O que importa saber antes de decidir qualquer coisa. Cada número é uma leitura da API; o que não chegou não aparece. */
export function Pulse({ club, permissions = [] }: { club: DashClub; permissions?: readonly string[] }) {
  const { i18n: { t } } = useUi();
  const league = mainLeague(useCompetitions(club.id));
  const today = club.currentDay;
  const past = useQuery('getClubFixtures', { params: { clubId: club.id }, query: { from: addDays(today, -SPAN), to: today, limit: '100', ...(league && { teamId: league.teamId }) } }, WORLD_REFRESH).data;
  const played = league ? (past?.fixtures.filter((f) => formOf(f)) ?? []).slice(-FORM) : [];
  if (!league) return null;
  return (
    <dl className="pulse">
      <div><dt>{league.edition.competition.name}</dt><dd><Link to={href.edition(league.edition.id)}>{league.league!.position === null ? '–' : t('dash.place', { n: league.league!.position })}</Link></dd><dd className="hint">{t('dash.points', { points: league.league!.points, played: league.league!.played })}</dd></div>
      <div><dt>{t('dash.form')}</dt><dd>{played.length ? <Form fixtures={played} /> : '–'}</dd><dd className="hint">{played.length ? t('dash.formHint') : t(league.league!.played > 0 ? 'dash.formOld' : 'competitions.noResults')}</dd></div>
      {permissions.includes('squad.view') && <SquadTile clubId={club.id} teamId={league.teamId} />}
      {permissions.includes('finance.view') && <CashTile clubId={club.id} />}
    </dl>
  );
}

/** O pedaço da tabela em volta do clube, com o caminho para a tabela inteira. */
export function MiniTable({ club }: { club: DashClub }) {
  const league = mainLeague(useCompetitions(club.id));
  return league ? <Slice editionId={league.edition.id} name={league.edition.competition.name} teamId={league.teamId} /> : null;
}
/** Em que faixa a equipe está hoje e a quantos pontos fica da de cima e da de baixo. Antes do primeiro jogo não há o que dizer. */
function Race({ table, teamId, known, at }: { table: NonNullable<ReturnType<typeof tableOf>>; teamId: string } & ReturnType<typeof useZones>) {
  const { i18n: { t } } = useUi();
  const own = table.find((r) => r.team.teamId === teamId);
  if (!own || own.position === null || !own.played || !known.length) return null;
  const mine = at(own.position), here = own.position;
  const bad = (z: (typeof known)[number]) => z.tone === 'down' || z.tone === 'risk';
  const fixed = known.filter((z) => z.best === null && z.worst === null);
  // A faixa boa mais próxima acima; a ruim mais próxima abaixo, só para quem está fora dela.
  const above = fixed.filter((z) => !bad(z) && z.to < here).sort((a, b) => b.to - a.to)[0];
  const below = mine.some(bad) ? undefined : fixed.filter((z) => bad(z) && z.from > here).sort((a, b) => a.from - b.from)[0];
  const points = (position: number) => table.find((r) => r.position === position)?.points;
  const up = above && points(above.to), down = below && points(below.from);
  return (
    <div className="race">
      <p><strong>{mine.length ? t('race.in', { n: here, zone: mine.map((z) => z.name).join(', ') }) : t('race.out', { n: here })}</strong></p>
      {above && up !== undefined && <p>{t('race.above', { n: up - own.points, at: above.to, zone: above.name })}</p>}
      {below && down !== undefined && <p>{t('race.below', { n: own.points - down, at: below.from, zone: below.name })}</p>}
    </div>
  );
}
function Slice({ editionId, name, teamId }: { editionId: string; name: string; teamId: string }) {
  const { i18n: { t } } = useUi();
  const d = useQuery('getStandings', { params: { editionId } }, WORLD_REFRESH).data;
  const table = tableOf(d, teamId);
  // Faixas da tabela única, ou da fase em cujo grupo a equipe está.
  const { known, at } = useZones(d?.table ? d.zones : d?.stages?.find((s) => s.groups.includes(table!))?.zones);
  if (!table?.length) return null;
  return (
    <Panel title={name} aside={<Link to={href.edition(editionId)}>{t('dash.fullTable')}</Link>}>
      <TableWrap><table className="league mini">
        <thead><tr><th scope="col" className="num">{t('table.position')}</th><th scope="col">{t('club.club')}</th><StandingHeads of={['played', 'points']} /></tr></thead>
        <tbody>{around(table, (r) => r.team.teamId === teamId, 5).map((r) => (
          <tr key={r.team.teamId} className={r.team.teamId === teamId ? 'mine' : undefined} data-tone={at(r.position)[0]?.tone}><td className="num">{r.position ?? '–'}</td><th scope="row"><Link to={href.side(r.team)}><ClubName club={r.team} /></Link></th><td className="num">{r.played}</td><td className="num strong">{r.points}</td></tr>
        ))}</tbody>
      </table></TableWrap>
      <Race table={table} teamId={teamId} known={known} at={at} />
      <Legend zones={known} />
    </Panel>
  );
}

/**
 * Quem sai sem render nada na virada do ano, se ninguém decidir: titulares primeiro, cada um com o que pesa e a renovação a um toque. Nos últimos
 * sessenta dias o aviso muda de tom. A lista é do servidor, com o elenco de hoje; antes do meio do ano ainda é cedo para avisar.
 */
export function EndingContracts({ club }: { club: DashClub }) {
  const { i18n } = useUi(), { t, day, names } = i18n;
  const d = useQuery('getSeasonPreview', { params: { clubId: club.id } }, WORLD_REFRESH).data;
  const query = useQuery('getClubContracts', { params: { clubId: club.id } }, WORLD_REFRESH), [renewing, setRenewing] = useState<string | null>(null);
  const c = query.data;
  if (!d?.canManage || !c || d.currentDay < addDays(d.turnsOn, -WARN)) return null;
  const going = c.contracts.filter((x) => x.endsThisSeason && !x.loanedFrom && x.will !== 'gone' && x.category === 'men_first')
    .sort((a, b) => Number(b.starter) - Number(a.starter) || Number(b.wageCentsMonth) - Number(a.wageCentsMonth));
  // Para completar o mínimo, o clube renova sozinho na virada quem ninguém decidiu: a pessoa sabe antes.
  const kept = d.players.filter((p) => p.outcome === 'renewed' && p.reason === 'minimum_squad' && p.category === 'men_first').map((p) => p.player.name);
  if (!going.length && !kept.length) return null;
  const alone = kept.length ? <p>{t('dash.autoRenew', { day: day(d.turnsOn), names: names(kept.length > NAMED ? [...kept.slice(0, NAMED), t('dash.more', { n: kept.length - NAMED })] : kept) })} <Link to={href.club(club.id, 'contracts')}>{t('dash.autoRenewGo')}</Link></p> : null;
  if (!going.length) return <Notice kind="info">{alone}</Notice>;
  const urgent = d.currentDay >= addDays(d.turnsOn, -URGENT), at = going.find((x) => x.contractId === renewing);
  return (
    <Notice kind={urgent ? 'error' : 'info'}>
      <p>{t(urgent ? 'dash.endingUrgent' : 'dash.ending', { club: club.name, day: day(d.turnsOn), n: going.length })}</p>
      <ul className="ending">{going.slice(0, NAMED).map((x) => (
        <li key={x.contractId}>
          <p><strong>{x.player.name}</strong>{x.starter && ` (${t('dash.starter')})`}. {x.will === 'refuses' ? `${t('contracts.risk.refuses')}.` : x.renewal && `${t('academy.renewalAsk', { value: i18n.money(x.renewal.wageCentsMonth), n: x.renewal.seasons })}.`}{x.gripes.length > 0 && ` ${t('contracts.gripes', { list: names(x.gripes.map((g) => t(`gripe.${g}`))) })}`}</p>
          {x.renewal && x.startsOn <= d.currentDay && <Button aria-label={t('contracts.renewOne', { player: x.player.name })} onClick={() => setRenewing(x.contractId)}>{t('contracts.renew')}</Button>}
        </li>
      ))}</ul>
      <p><Link to={href.club(club.id, 'contracts')}>{going.length > NAMED ? t('dash.endingAll', { n: going.length }) : t('dash.endingSee')}</Link></p>
      {alone}
      {at && <Renew clubId={club.id} c={at} today={d.currentDay} reload={query.reload} onClose={() => setRenewing(null)} />}
    </Notice>
  );
}

/** Pedido de empréstimo tem prazo e ainda não vira notícia: sem este aviso, venceria sem ninguém ver. */
export function LoanAsks({ club }: { club: DashClub }) {
  const { i18n: { t, day, names } } = useUi();
  const d = useQuery('getClubLoans', { params: { clubId: club.id } }, WORLD_REFRESH).data;
  const friends = new Set(useWorlds().data?.worlds.find((w) => w.universeId === club.universeId)?.members.flatMap((m) => (!m.you && m.club ? [m.club.id] : [])));
  // Só de amigo: o que se pega de um clube da inteligência artificial é fechado na hora, pela própria pessoa.
  const came = d?.arrivals.filter((x) => friends.has(x.owner.id)) ?? [];
  const arrived = came.map((x) => <Notice key={x.loanId} kind="info"><p>{t('dash.arrived', { club: club.name, player: x.player.name, owner: x.owner.name, day: day(x.startsOn) })} <Link to={href.player(x.player.id)}>{t('dash.arrivedSee')}</Link></p></Notice>);
  for (const x of d?.refused.filter((r) => friends.has(r.owner.id)) ?? []) arrived.push(<Notice key={`r${x.requestId}`} kind="info"><p>{t(x.expired ? 'dash.askExpired' : 'dash.askDeclined', { club: club.name, player: x.player.name, owner: x.owner.name })}</p></Notice>);
  if (!d?.canManage || !d.requests.length) return <>{arrived}</>;
  const by = d.requests.map((x) => x.answerUntil).sort()[0]!, players = [...new Set(d.requests.map((x) => x.player.name))], more = players.length - NAMED;
  return <>{arrived}<Notice kind="info"><p>{t('dash.asks', { club: club.name, names: names(more > 0 ? [...players.slice(0, NAMED), t('dash.more', { n: more })] : players), day: day(by) })} <Link to={href.club(club.id, 'contracts')}>{t('dash.asksSee')}</Link></p></Notice></>;
}

/** O que no vestiário ainda espera resposta: pedido de aumento, saída pedida e briga. */
export function useRoomAsks(clubId: string): number {
  const d = useQuery('getDressingRoom', { params: { clubId } }, WORLD_REFRESH).data;
  if (!d || (!d.canManage && !d.canLead)) return 0;
  return (d.canManage ? d.raises.filter((r) => r.answerUntil && r.reason !== 'loyal').length : 0) + d.players.filter((p) => p.stage === 'wants_out' && !p.exitPromisedUntil && !p.sidelinedUntil).length + d.quarrels.filter((q) => q.answerUntil).length;
}

/** O vestiário pede resposta com prazo, e o quadro fica no dia a dia do elenco: este aviso diz quantos são e leva até lá. */
export function RoomAsks({ club }: { club: DashClub }) {
  const { i18n: { t } } = useUi(), n = useRoomAsks(club.id);
  return n ? <Notice kind="info"><p>{t('dash.room', { club: club.name, n })} <Link to={`${href.club(club.id, 'daily')}#vestiario`}>{t('dash.roomSee')}</Link></p></Notice> : null;
}

/** Promessa de mais jogos a duas semanas do prazo: como anda, e o caminho para escalar. */
export function PledgeAsks({ club }: { club: DashClub }) {
  const { i18n } = useUi(), { t } = i18n, d = useQuery('getDressingRoom', { params: { clubId: club.id } }, WORLD_REFRESH).data;
  if (!d?.canLead) return null;
  const near = d.players.filter((p) => p.pledge && Date.parse(p.pledge.until) - Date.parse(d.currentDay) <= 14 * 86_400_000);
  return <>{near.map((p) => <Notice key={p.player.id} kind="info"><p>{t('dash.pledge', { player: p.player.name, day: i18n.day(p.pledge!.until) })} {t(pledgeSays(p.pledge!), { ...p.pledge!, miss: p.pledge!.need - p.pledge!.played })} <Link to={href.club(club.id, 'lineup')}>{t('dash.pledgeSee')}</Link></p></Notice>)}</>;
}

/** Boa notícia, sem cobrança: quem se ofereceu para ficar. Não entra no número do menu. */
export function StayOffers({ club }: { club: DashClub }) {
  const { i18n } = useUi(), { t } = i18n, d = useQuery('getDressingRoom', { params: { clubId: club.id } }, WORLD_REFRESH).data;
  const who = d?.canManage ? d.raises.filter((r) => r.reason === 'loyal' && r.answerUntil).map((r) => r.player.name) : [];
  return who.length ? <Notice kind="info"><p>{t('dash.stay', { names: i18n.names(who) })} <Link to={href.club(club.id, 'daily')}>{t('dash.staySee')}</Link></p></Notice> : null;
}

/** O mesmo número no menu. Quem lê a tela ouve o que ele conta. */
export function RoomCount({ clubId }: { clubId: string }) {
  const { i18n: { t } } = useUi(), n = useRoomAsks(clubId);
  return n ? <span className="count"><span aria-hidden="true">{n}</span><span className="sr">{t('dash.roomCount', { n })}</span></span> : null;
}

/** A resposta às propostas de pré-contrato do clube: quem ainda pensa, quem assinou e quem não aceitou, por duas semanas. */
export function PreAsks({ club }: { club: DashClub }) {
  const { i18n: { t, day } } = useUi();
  const d = useQuery('getPreContracts', { params: { clubId: club.id } }, WORLD_REFRESH).data;
  const mine = d?.deals.filter((x) => x.direction === 'in' && (x.state !== 'signed' || x.day >= addDays(d.currentDay, -14))) ?? [];
  if (!d || !mine.length) return null;
  return (
    <Notice kind="info">
      {mine.slice(0, NAMED).map((x) => <p key={x.player.id}>{t(`dash.pre.${x.state}`, { player: x.player.name, day: day(x.state === 'signed' ? d.startsOn : x.day) })}{x.why && ` ${t(`pre.why.${x.why}`)}`}</p>)}
      <p><Link to={href.club(club.id, 'transfers')}>{t('transfers.see')}</Link></p>
    </Notice>
  );
}

/** Atleta que outro clube procura, ou que já assinou para o ano que vem. Renovar tem prazo, e o botão abre a renovação aqui mesmo. */
export function ContractAsks({ club }: { club: DashClub }) {
  const { i18n: { t, day } } = useUi();
  const query = useQuery('getClubContracts', { params: { clubId: club.id } }, WORLD_REFRESH), [renewing, setRenewing] = useState<string | null>(null);
  const d = query.data;
  if (!d?.canManage) return null;
  const courted = d.contracts.filter((c) => !c.loanedFrom && c.will !== 'gone' && c.suitors.length), gone = d.contracts.filter((c) => c.nextClub && !c.loanedFrom);
  if (!courted.length && !gone.length) return null;
  const at = courted.find((c) => c.contractId === renewing);
  return (
    <Notice kind="info">
      {courted.slice(0, NAMED).map((c) => (
        <div key={c.contractId}>
          <p>{t('dash.courted', { player: c.player.name, other: c.suitors.map((s) => s.name).join(', '), day: day(c.suitors.map((s) => s.decidesOn).sort()[0]!) })}</p>
          <Button kind="primary" onClick={() => setRenewing(c.contractId)}>{t('dash.renew', { player: c.player.name })}</Button>
        </div>
      ))}
      {gone.slice(0, NAMED).map((c) => <p key={c.contractId}>{t('dash.gone', { player: c.player.name, other: c.nextClub!.name })}</p>)}
      {(courted.length > NAMED || gone.length > NAMED) && <p><Link to={href.club(club.id, 'contracts')}>{t('dash.endingSee')}</Link></p>}
      {at && <Renew clubId={club.id} c={at} today={d.currentDay} reload={query.reload} onClose={() => setRenewing(null)} />}
    </Notice>
  );
}

type Story = Routes['getClubNews']['response']['news'][number];
/** Entre as notícias recentes, as de maior peso primeiro: título antes de atleta fora dos relacionados. Clube que ainda não virou notícia vê as do mundo. */
export function Headlines({ club }: { club: DashClub }) {
  const { i18n: { t, locale, day } } = useUi();
  const query = { locale, limit: String(NEWS * 4) }, best = (l: Story[] | undefined) => l?.toSorted((a, b) => b.importance - a.importance).slice(0, NEWS);
  const own = best(useQuery('getClubNews', { params: { clubId: club.id }, query }, WORLD_REFRESH).data?.news), world = best(useQuery('getUniverseNews', { params: { universeId: club.universeId }, query }, WORLD_REFRESH).data?.news);
  if (!own) return null;
  const news = own.length ? own : world;
  if (!news?.length) return null;
  return (
    <Panel title={t(own.length ? 'section.news' : 'news.fromWorld')} aside={<Link to={href.club(club.id, 'news')}>{t('dash.allNews')}</Link>}>
      <ul className="headlines">{news.map((n) => <li key={n.id}><strong>{n.headline}</strong><span className="hint">{day(n.day)}</span><p>{n.body}</p></li>)}</ul>
    </Panel>
  );
}
