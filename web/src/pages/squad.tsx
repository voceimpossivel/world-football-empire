import type { Routes } from '../api/v1.gen.ts';
import { useEffect, useState } from 'react';
import { Link, useUi } from '../app/context.tsx';
import { levelOf } from '../app/academy.ts';
import { useAction, useQuery } from '../app/data.ts';
import { ATTRIBUTES, POSITIONS, type SquadPlayer } from '../app/game.ts';
import { WORLD_REFRESH, useMe } from '../app/me.tsx';
import { href } from '../app/paths.ts';
import { CalledUp, useCallUps } from './nations.tsx';
import { Face } from '../ui/athlete.tsx';
import { Position, useClubLook } from '../ui/club.tsx';
import { Morale } from '../ui/morale.tsx';
import { TeamStats } from './stats.tsx';
import { Depth } from '../ui/depth.tsx';
import { Fresh, freshBand } from '../ui/fresh.tsx';
import { ForSale } from '../ui/for-sale.tsx';
import { CompareWith } from '../ui/compare.tsx';
import { Renew } from './contracts.tsx';
import { Button, Notice, Bar, Empty, Field, Filters, Loaded, Panel, Select, SortHead, TableWrap, Failure } from '../ui/kit.tsx';

type View = 'attributes' | 'contracts' | 'stats';
const plain = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

/** Valor de ordenação. Falta de dado vai sempre para o fim. */
function sortValue(p: SquadPlayer, by: string): string | number | bigint | null {
  switch (by) {
    case 'name': return p.name;
    case 'position': return POSITIONS.indexOf(p.position);
    case 'level': return levelOf(p);
    case 'condition': return p.condition;
    case 'morale': return p.morale;
    case 'age': return p.birthDate;
    case 'ends': return p.contract?.endsOn ?? null;
    case 'wage': return p.contract?.wageCentsMonth == null ? null : BigInt(p.contract.wageCentsMonth);
    default: return p.attributes?.[by as (typeof ATTRIBUTES)[number]] ?? null;
  }
}
export function sorted(players: readonly SquadPlayer[], { by, down }: { by: string; down: boolean }, locale: string): SquadPlayer[] {
  // Mais velho nasceu antes: a idade ordena pelo nascimento, ao contrário.
  const way = (down ? -1 : 1) * (by === 'age' ? -1 : 1);
  // Dentro da posição, o melhor vem primeiro, para qualquer lado que a posição esteja ordenada.
  const best = (p: SquadPlayer, q: SquadPlayer) => (by === 'position' ? (levelOf(q) ?? 0) - (levelOf(p) ?? 0) : 0);
  return players.map((p) => [p, sortValue(p, by)] as const).sort(([p, a], [q, b]) => {
    if (a === null || b === null) return a === b ? 0 : a === null ? 1 : -1;
    return way * (typeof a === 'string' && typeof b === 'string' ? a.localeCompare(b, locale) : a < b ? -1 : a > b ? 1 : 0) || best(p, q) || p.name.localeCompare(q.name, locale);
  }).map(([p]) => p);
}

/** Dois atletas lado a lado. A diferença é do primeiro para o segundo. */
function Compare({ players }: { players: readonly SquadPlayer[] }) {
  const { i18n } = useUi();
  const { t } = i18n;
  const [ids, setIds] = useState<readonly [string, string]>(['', '']);
  const known = sorted(players.filter((p) => p.attributes), { by: 'name', down: false }, i18n.locale);
  if (known.length < 2) return null;
  const [a, b] = ids.map((id) => known.find((p) => p.id === id));
  const choose = (i: 0 | 1) => (
    <Select label={t(i ? 'compare.second' : 'compare.first')} value={ids[i] && known.some((p) => p.id === ids[i]) ? ids[i] : ''} onChange={(id) => setIds(i ? [ids[0], id] : [id, ids[1]])}
      options={[['', t('compare.choose')], ...known.filter((p) => p.id !== ids[i ? 0 : 1]).map((p) => [p.id, `${p.name}, ${i18n.code('position.short', p.position)}`] as const)]} />
  );
  const cell = (v: number, share = v) => <td className="with-bar"><span className="num">{share === v ? v : i18n.percent(v)}</span><Bar value={share} /></td>;
  return (
    <Panel title={t('compare.title')}>
      <div className="filters">{choose(0)}{choose(1)}</div>
      {a?.attributes && b?.attributes ? (
        <TableWrap><table className="compare">
          <thead><tr><th scope="col">{t('player.attribute')}</th>{[a, b].map((p) => <th key={p.id} scope="col"><Link to={href.player(p.id)}>{p.name}</Link></th>)}<th scope="col" className="num">{t('compare.difference')}</th></tr></thead>
          <tbody>
            <tr><th scope="row">{t('squad.age')}</th><td className="with-bar"><span className="num">{a.age}</span></td><td className="with-bar"><span className="num">{b.age}</span></td><td className="num">{i18n.signed(a.age - b.age)}</td></tr>
            {a.condition !== null && b.condition !== null && <tr><th scope="row">{t('squad.condition')}</th>{cell(a.condition, a.condition * 100)}{cell(b.condition, b.condition * 100)}<td className="num">{i18n.signed(Math.round(a.condition * 100) - Math.round(b.condition * 100))}</td></tr>}
            {ATTRIBUTES.map((k) => <tr key={k}><th scope="row">{t(`attribute.${k}`)}</th>{cell(a.attributes![k])}{cell(b.attributes![k])}<td className="num">{i18n.signed(a.attributes![k] - b.attributes![k])}</td></tr>)}
          </tbody>
        </table></TableWrap>
      ) : <p className="hint">{t('compare.hint')}</p>}
    </Panel>
  );
}

type Sold = { data: Routes['getClubContracts']['response']; reload: () => Promise<unknown> };
function Sales({ clubId, onData }: { clubId: string; onData: (s: Sold) => void }) {
  const { data, reload } = useQuery('getClubContracts', { params: { clubId } }, WORLD_REFRESH);
  useEffect(() => { if (data) onData({ data, reload }); }, [data, reload, onData]);
  return null;
}

type Deals = Routes['getTransfers']['response']['negotiations'];
function Proposals({ clubId, onData }: { clubId: string; onData: (d: Deals) => void }) {
  const { data } = useQuery('getTransfers', { params: { clubId }, query: { state: 'open', limit: '100' } }, WORLD_REFRESH);
  useEffect(() => { if (data) onData(data.negotiations); }, [data, onData]);
  return null;
}

/** Contratos do elenco que acabam neste ano, no alto, com a renovação a um toque. Sem permissão de ver contratos, nada. */
function Expiring({ clubId, players }: { clubId: string; players: readonly SquadPlayer[] }) {
  const { i18n: { t, day } } = useUi();
  const query = useQuery('getClubContracts', { params: { clubId } }, WORLD_REFRESH), [renewing, setRenewing] = useState<string | null>(null);
  const [all, setAll] = useState(false);
  const d = query.data;
  if (!d) return null;
  const here = new Set(players.map((p) => p.id)), renewed = new Set(d.contracts.filter((c) => c.startsOn > d.currentDay).map((c) => c.player.id));
  const ending = d.contracts.filter((c) => c.endsThisSeason && !c.loanedFrom && !c.nextClub && c.will !== 'gone' && c.startsOn <= d.currentDay && here.has(c.player.id) && !renewed.has(c.player.id))
    .sort((a, b) => Number(b.wageCentsMonth) - Number(a.wageCentsMonth));
  if (!ending.length) return null;
  const at = ending.find((c) => c.contractId === renewing);
  return (
    <Notice kind="info">
      <p><strong>{t('squad.expiring', { n: ending.length })}</strong></p>
      <ul className="expiring">{(all ? ending : ending.slice(0, 3)).map((c) => (
        <li key={c.contractId}>
          <span><Link to={href.player(c.player.id)}>{c.player.name}</Link> <span className="hint">{t('squad.expiresOn', { day: day(c.endsOn) })}</span></span>
          {d.canManage && <Button aria-label={t('contracts.renewOne', { player: c.player.name })} onClick={() => setRenewing(c.contractId)}>{t('squad.renew')}</Button>}
        </li>
      ))}</ul>
      {ending.length > 3 && <Button kind="quiet" onClick={() => setAll(!all)}>{t(all ? 'squad.expiringLess' : 'squad.expiringAll')}</Button>}
      {at && <Renew clubId={clubId} c={at} today={d.currentDay} reload={query.reload} onClose={() => setRenewing(null)} />}
    </Notice>
  );
}

export function SquadSection({ clubId, teamId }: { clubId: string; teamId: string }) {
  const { i18n } = useUi();
  const { t } = i18n;
  // Primeiro dos primeiros passos do Início: ver o elenco.
  useEffect(() => localStorage.setItem(`wfe.guide.squad.${clubId}`, '1'), [clubId]);
  const squad = useQuery('getSquad', { params: { teamId } }, WORLD_REFRESH), club = useClubLook(), away = useCallUps(clubId);
  // Promessas de vaga abertas deste elenco, numa lista só: ninguém abre ficha por ficha.
  const lifePlaces = useQuery('getSquadLife', { params: { teamId } }, WORLD_REFRESH).data?.players.filter((p) => p.role.place && p.role.place.state !== 'kept') ?? [];
  // Jogos e gols vêm das estatísticas; sem elas a coluna fica com traço e o resto da tela segue.
  const played = new Map(useQuery('getTeamStats', { params: { teamId } }, WORLD_REFRESH).data?.players.map((p) => [p.playerId, p]));
  const [view, setView] = useState<View>('attributes');
  // Na visão de contratos, a venda se pede na própria linha. Só lê os contratos quem tem cargo para vê-los.
  const permissions = useMe().clubs.find((c) => c.id === clubId)?.permissions, sees = permissions?.includes('contracts.view');
  const [deals, setDeals] = useState<Deals>([]);
  const offered = new Set(deals.filter((n) => n.role === 'seller' && n.state === 'open').map((n) => n.player.id));
  const [contracts, setContracts] = useState<Sold | null>(null), { say } = useUi(), selling = useAction();
  const sale = new Map(contracts?.data.canManage ? contracts.data.contracts.filter((c) => c.category === 'men_first' && !c.loanedFrom && c.startsOn <= contracts.data.currentDay).map((c) => [c.player.id, c.listed]) : []);
  const sell = async (playerId: string, name: string, listed: boolean) => {
    if (await selling.run(async (call) => { await call('listPlayer', { params: { clubId }, body: { playerId, listed } }); await contracts!.reload(); })) say(t(listed ? 'contracts.listedDone' : 'contracts.unlistedDone', { player: name }));
  };
  const [search, setSearch] = useState('');
  const [position, setPosition] = useState('');
  const [sort, setSort] = useState<{ by: string; down: boolean }>({ by: 'position', down: false });
  // Só no celular: lá os onze atributos ficam recolhidos, e cada atleta abre os seus.
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  const toggle = (id: string) => setOpen((was) => { const next = new Set(was); if (!next.delete(id)) next.add(id); return next; });
  const placesPanel = lifePlaces.length > 0 ? (<Panel title={t('place.openTitle')}><ul className="plain">{lifePlaces.map((p) => {
      const pl = p.role.place!, need = Math.ceil(pl.games / 2), missing = Math.max(0, need - pl.starts);
      const key = pl.state === 'broken' ? 'place.broken' : pl.games === 0 ? 'place.none' : pl.rate < 0.5 && pl.games >= 4 ? 'place.atRisk' : 'place.waiting';
      return <li key={p.playerId}><strong>{p.name}</strong>: {t(key, { starts: pl.starts, games: pl.games, need, missing, until: i18n.day(pl.until) })}</li>;
    })}</ul></Panel>) : null;
  return (
    <>
    {placesPanel}
    <Loaded query={squad}>{({ players, currentDay }) => {
      if (!players.length) return <Empty title={t('squad.empty')}><p>{t('squad.emptyHint')}</p></Empty>;
      const list = sorted(players.filter((p) => plain(p.name).includes(plain(search.trim())) && (!position || p.position === position || p.secondaryPositions.includes(position))), sort, i18n.locale);
      // Números começam do maior: é o que se procura ao clicar.
      const head = (by: string, text: string, title?: string) => <SortHead key={by} by={by} num={!['name', 'position', 'ends', 'morale'].includes(by)} sort={sort.by === by ? sort : { by: sort.by, down: !['name', 'position', 'ends'].includes(by) }} onSort={setSort} {...(title ? { title } : {})}>{text}</SortHead>;
      return (
        <>
          <Depth clubId={clubId} players={players} away={new Set(away.filter((c) => c.from <= currentDay && currentDay <= c.to).map((c) => c.playerId))} />
          <p className="hint">{t('squad.legend')}</p>
          <Filters active={[search.trim(), position && i18n.code('position', position), t(`squad.view.${view}`)]}>
            <Field label={t('squad.search')} type="search" value={search} onChange={(e) => setSearch(e.target.value)} />
            <Select label={t('squad.position')} value={position} options={[['', t('squad.allPositions')], ...POSITIONS.map((p) => [p, i18n.code('position', p)] as const)]} onChange={setPosition} />
            <Select label={t('squad.view')} value={view} options={[['attributes', t('squad.view.attributes')], ['contracts', t('squad.view.contracts')], ['stats', t('squad.view.stats')]]} onChange={setView} />
            {view !== 'stats' && <div className="narrow"><Select label={t('squad.sort')} value={sort.by} onChange={(by) => setSort({ by, down: !['name', 'position', 'ends'].includes(by) })}
              options={[['position', t('squad.position')], ['name', t('squad.name')], ['age', t('squad.age')], ['level', t('squad.level')], ['condition', t('squad.condition')], ['morale', t('squad.morale')], ...(view === 'attributes' ? ATTRIBUTES.map((a) => [a, t(`attribute.${a}`)] as const) : [['ends', t('squad.contractEnds')] as const, ['wage', t('squad.wage')] as const])]} /></div>}
          </Filters>
          <Expiring clubId={clubId} players={players} />
          <CalledUp list={away.filter((c) => players.some((p) => p.id === c.playerId))} />
          <p className="hint" role="status">{t('squad.count', { n: list.length, total: players.length })}</p>
          {sees && view === 'contracts' && <Sales clubId={clubId} onData={setContracts} />}
          <Failure error={selling.error} />
          {permissions?.includes('transfers.view') && <Proposals clubId={clubId} onData={setDeals} />}
          {view === 'stats' ? <TeamStats teamId={teamId} shown={new Set(list.map((p) => p.id))} /> : <TableWrap><table className="squad stacked" role="table">
            <thead role="rowgroup"><tr role="row">
              {head('name', t('squad.name'))}{head('position', t('squad.position'))}{head('age', t('squad.age'))}{head('level', t('squad.level'))}{head('condition', t('squad.condition'))}{head('morale', t('squad.morale'))}<th scope="col" className="num">{t('stats.matches')}</th><th scope="col" className="num">{t('stats.goals')}</th>
              {view === 'attributes' ? ATTRIBUTES.map((a) => head(a, t(`attribute.short.${a}`), t(`attribute.${a}`))) : <>{head('ends', t('squad.contractEnds'))}{head('wage', t('squad.wage'))}<th scope="col">{t('player.foot')}</th>{sale.size > 0 && <th scope="col">{t('sale.column')}</th>}</>}
            </tr></thead>
            <tbody role="rowgroup">{list.map((p) => {
              // No celular a ficha começa fechada: estes avisos dizem o que abrir.
              const booked = p.cards.filter((c) => !c.suspended.length && c.yellows > 0).sort((a, b) => a.limit - a.yellows - (b.limit - b.yellows))[0];
              const flags = [p.injury && 'injury', p.cards.some((c) => c.suspended.length) && 'suspended', booked && 'yellows', p.unregistered.length > 0 && 'unregistered', offered.has(p.id) && 'offer', p.contract?.endsOn.startsWith(currentDay.slice(0, 4)) && 'ending'].filter((x) => !!x) as ('injury' | 'suspended' | 'yellows' | 'unregistered' | 'offer' | 'ending')[];
              return (
              <tr key={p.id} role="row" data-open={open.has(p.id)} onClick={(e) => { if (!(e.target as HTMLElement).closest('a, button, dialog')) toggle(p.id); }}>
                <th scope="row" role="rowheader"><span className="with-shirt"><Face id={p.id} name={p.name} club={club} keeper={p.position === 'GK'} birthDate={p.birthDate} age={p.age} /><Link to={href.player(p.id)}>{p.name}</Link></span><button type="button" className="more-row" aria-expanded={open.has(p.id)} aria-label={t('squad.attributesOf', { name: p.name })} onClick={() => toggle(p.id)} />{p.injury && <span className="hint out">{t(p.injury.expectedTo < currentDay ? 'injury.late' : 'injury.out', { type: i18n.code('injury.type', p.injury.type), from: i18n.day(p.injury.expectedFrom), to: i18n.day(p.injury.expectedTo) })}</span>}{p.cards.map((c) => <span key={c.competition.id} className="hint out">{c.suspended.length ? t('cards.suspended', { competition: c.competition.name, n: c.suspended.length }) : t('cards.yellows', { competition: c.competition.name, n: c.yellows, limit: c.limit })}</span>)}{p.unregistered.map((c) => <span key={c.competition.id} className="hint out">{t(`unregistered.${c.reason}`, { competition: c.competition.name })}</span>)}</th>
                <td role="cell" className="day at brief"><Position code={p.position} />{p.secondaryPositions.length > 0 && <span className="hint"> {p.secondaryPositions.map((x) => i18n.code('position.short', x)).join(', ')}</span>}</td>
                <td role="cell" className="num brief" data-label={t('squad.age')}>{p.age}</td>
                <td role="cell" className="num key level brief" data-label={t('squad.level')}>{p.attributes ? Math.round(levelOf(p)!) : '–'}</td>
                <td role="cell" className="num fresh key brief" data-band={p.condition === null ? undefined : freshBand(p.condition)} data-label={t('squad.condition')}>{p.condition === null ? '–' : <>{i18n.percent(p.condition)}<Fresh value={p.condition} /></>}</td>
                <td role="cell" className={view === 'attributes' ? 'extra' : undefined} data-label={t('squad.morale')}>{p.morale === null ? '–' : <Morale value={p.morale} />}</td>
                <td role="cell" className="num key" data-label={t('stats.matches')}>{played.get(p.id)?.matches ?? '–'}</td>
                <td role="cell" className="num key" data-label={t('stats.goals')}>{played.get(p.id)?.goals ?? '–'}</td>
                {view === 'attributes' ? ATTRIBUTES.map((a) => { const v = p.attributes?.[a]; return <td key={a} role="cell" className="heat" data-sorted={sort.by === a || undefined} data-label={t(`attribute.short.${a}`)} style={{ '--v': v ?? 0 } as object}>{v ?? '–'}</td>; }) : <>
                  <td role="cell" className="day" data-label={t('squad.contractEnds')}>{p.contract ? i18n.day(p.contract.endsOn) : t('squad.noContract')}</td>
                  <td role="cell" className="num" data-label={t('squad.wage')}>{!p.contract ? '–' : p.contract.wageCentsMonth === null ? t('squad.wageHidden') : i18n.money(p.contract.wageCentsMonth)}</td>
                  <td role="cell" data-label={t('player.foot')}>{t(`foot.${p.preferredFoot}`)}</td>
                  {sale.size > 0 && <td role="cell" className="sale-cell">{sale.has(p.id) && <>
                    {sale.get(p.id) && <ForSale clubId={clubId} playerId={p.id} since={contracts!.data.contracts.find((c) => c.player.id === p.id && c.listed)?.listedOn ?? null} today={contracts!.data.currentDay} />}
                    <button type="button" className="btn plain" disabled={selling.busy} aria-label={t(sale.get(p.id) ? 'contracts.unlistOne' : 'contracts.listOne', { player: p.name })} onClick={() => void sell(p.id, p.name, !sale.get(p.id))}>{t(sale.get(p.id) ? 'contracts.unlist' : 'contracts.list')}</button></>}</td>}</>}
                <td role="cell" className="brief flags">{open.has(p.id) ? <CompareWith playerId={p.id} name={p.name} clubId={clubId} short /> : flags.map((f) => <span key={f} data-flag={f}>{f === 'yellows' ? t('squad.flag.yellows', { n: booked!.yellows, limit: booked!.limit }) : t(`squad.flag.${f}`)}</span>)}</td>
              </tr>
              );
            })}</tbody>
          </table></TableWrap>}
          {view !== 'stats' && <p className="hint face-credit">{t('squad.faceCredit')}</p>}
          <Compare players={players} />
        </>
      );
    }}</Loaded>
    </>
  );
}
