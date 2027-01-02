import { useState } from 'react';
import type { Routes } from '../api/v1.gen.ts';
import { ApiError } from '../api/client.ts';
import { SENIOR_AGE } from '../app/academy.ts';
import { Link, useUi } from '../app/context.tsx';
import { useAction, useQuery } from '../app/data.ts';
import { WORLD_REFRESH } from '../app/me.tsx';
import { href } from '../app/paths.ts';
import { Jersey } from '../ui/athlete.tsx';
import { LOAN_AGE, LendDialog, LoanRequests, LoansPanel } from './loans.tsx';
import { useClubLook } from '../ui/club.tsx';
import { Button, Check, Confirm, Empty, Failure, Loaded, Notice, Panel, Select, TableWrap } from '../ui/kit.tsx';
import { Deal } from './deal.tsx';
import { PreContractDeals } from './pre-contracts.tsx';

/** O menor elenco principal que o jogo permite: abaixo disto ninguém sai (SQUAD no servidor). */
const SQUAD_MIN = 20;
type Contracts = Routes['getClubContracts']['response'];
type Contract = Contracts['contracts'][number];
type Team = { id: string; category: string };
type Doing = { what: 'renew' | 'lend' | 'release' | 'move'; c: Contract };

export function Release({ clubId, c, reload, onClose }: { clubId: string; c: Contract; reload: () => Promise<void>; onClose: () => void }) {
  const { i18n, say } = useUi();
  const { t } = i18n;
  const { busy, error, run } = useAction();
  const confirm = async () => {
    const ok = await run(async (call) => {
      // A multa mudou, ou alguém renovou antes: relê para a pessoa decidir com o valor certo.
      try { await call('releasePlayer', { params: { clubId, playerId: c.player.id }, body: { contractId: c.contractId, severanceCents: c.severanceCents! } }); }
      catch (e) { if (e instanceof ApiError && e.code === 'version_conflict') await reload(); throw e; }
      await reload();
    });
    if (ok) { say(t('contracts.released', { player: c.player.name })); onClose(); }
  };
  return (
    <Confirm danger title={t('contracts.releaseTitle', { player: c.player.name })} action={t('contracts.release')} busy={busy} error={error} onConfirm={() => void confirm()} onClose={onClose}>
      <p>{t('contracts.releaseText', { value: i18n.price(c.severanceCents!) })}</p>{c.injured && <p>{t('contracts.releaseInjured')}</p>}
    </Confirm>
  );
}

export function Renew({ clubId, c, today, reload, onClose, sell }: { clubId: string; c: Contract; today: string; reload: () => Promise<void>; onClose: () => void; sell?: () => void }) {
  const { i18n, say } = useUi();
  const { t } = i18n, close = () => { onClose(); void reload(); };
  return (
    <Deal {...(sell && { sell: () => { onClose(); sell(); } })} title={t(c.player.age < SENIOR_AGE ? 'formation.renewTitle' : 'contracts.renewTitle', { player: c.player.name })} wage={c.wageCentsMonth} seasons={Math.min(5, Number(c.endsOn.slice(0, 4)) - Number(today.slice(0, 4)) + 2)} offersLeft={c.offersLeft} payroll={{ clubId, replaces: c.wageCentsMonth }} onClose={close}
      extra={<p className="hint">{t('contracts.renewHint', { day: i18n.day(c.endsOn) })}</p>}
      opening={c.renewal && Number(c.renewal.wageCentsMonth) < Number(c.wageCentsMonth) ? <p className="hint">{t('contracts.renewLess')}</p> : null}
      send={(call, terms) => call('renewContract', { params: { clubId, playerId: c.player.id }, body: { contractId: c.contractId, ...terms } })}
      onSigned={(a) => { say(t('contracts.renewed', { player: c.player.name, day: i18n.day(a.contractEndsOn) })); close(); }} />
  );
}

function Move({ clubId, c, teams, reload, onClose }: { clubId: string; c: Contract; teams: Team[]; reload: () => Promise<void>; onClose: () => void }) {
  const { i18n, say } = useUi();
  const { t } = i18n;
  const from = teams.find((x) => x.category === c.category)!, options = teams.filter((x) => x !== from && x.category.startsWith('men_'));
  const [to, setTo] = useState(options[0]!.id);
  const { busy, error, run } = useAction();
  const confirm = async () => {
    let lineup = false;
    const ok = await run(async (call) => { lineup = (await call('movePlayer', { params: { clubId, playerId: c.player.id }, body: { fromTeamId: from.id, toTeamId: to } })).inSavedLineup; await reload(); });
    if (ok) { say(t(lineup ? 'contracts.movedLineup' : 'contracts.moved', { player: c.player.name })); onClose(); }
  };
  return (
    <Confirm title={t('contracts.moveTitle', { player: c.player.name })} action={t('contracts.move')} busy={busy} error={error} onConfirm={() => void confirm()} onClose={onClose}>
      <p>{t('contracts.moveText')}</p>
      <Select label={t('transfers.team')} value={to} options={options.map((x) => [x.id, i18n.code('category', x.category)] as const)} onChange={setTo} />
    </Confirm>
  );
}

/** Por que ele pode sair: o que pesa no clube e quem o quer lá fora. Vazio quando nada pesa. */
export function useWhyLeave() {
  const { i18n } = useUi(), { t } = i18n;
  return (c: Contract): string => [
    c.gripes.length ? t('contracts.gripes', { list: i18n.names(c.gripes.map((g) => t(`gripe.${g}`))) }) : '',
    c.suitors.length ? t('contracts.suitors', { list: i18n.names(c.suitors.map((s) => s.name)) }) : '',
  ].filter(Boolean).join(' ');
}

/** Como o atleta vê uma renovação e quem o procura. Quem está bem não ocupa espaço na linha. */
function Will({ c }: { c: Contract }) {
  const { i18n } = useUi();
  const { t } = i18n;
  if (c.will === 'gone' && c.nextClub) return <p className="will" data-will="gone">{t('contracts.will.gone', { club: c.nextClub.name })}</p>;
  const open = c.will === 'hesitant' || c.will === 'refuses';
  if (!open && !c.suitors.length) return null;
  return (
    <div className="will" data-will={open ? c.will! : 'courted'}>
      {open && (
        <details>
          <summary>{t(c.will === 'refuses' ? 'contracts.risk.refuses' : 'contracts.risk.hesitant')}</summary>
          {c.gripes.length > 0 && <span className="hint">{t('contracts.gripes', { list: i18n.names(c.gripes.map((g) => t(`gripe.${g}`))) })} </span>}
          <span className="hint">{t(c.will === 'refuses' ? 'contracts.will.refuses' : 'contracts.will.hesitant', { reason: i18n.code('deal.reason', c.willReason!) })} {c.keepWageCentsMonth ? t('why.cover', { value: i18n.money(c.keepWageCentsMonth) }) : t(`why.keep.${c.willReason as 'ambition' | 'unhappy'}`)}</span>
        </details>
      )}
      {c.suitors.map((s) => <span key={s.clubId}> {t('contracts.will.suitor', { club: s.name, day: i18n.day(s.decidesOn) })}</span>)}
    </div>
  );
}

/** A recusa de um elenco inteiro tem poucos motivos: cada um dito uma vez, com quem e o que fazer. */
/** O que o dono pode fazer além de renovar: prometer lugar no time a quem joga pouco, e reforço a quem cobra um time melhor. */
function Answers({ clubId, teamId, c, done }: { clubId: string; teamId: string | null; c: Contract; done: () => Promise<unknown> }) {
  const { i18n } = useUi();
  const { t } = i18n, action = useAction();
  const run = (label: string, send: Parameters<typeof action.run>[0]) => (
    <Button disabled={action.busy} aria-label={`${label}: ${c.player.name}`} onClick={() => void action.run(async (call) => { await send(call); await done(); })}>{label}</Button>
  );
  return (
    <>
      {c.reinforcement && c.reinforcement !== 'can' && <span className="why">{t(`contracts.signing.${c.reinforcement}`)}</span>}
      {(c.canPromisePlace || c.reinforcement === 'can') && (
        <span className="actions">
          {c.canPromisePlace && teamId && run(t('contracts.promisePlace'), (call) => call('putSquadRole', { params: { teamId, playerId: c.player.id }, body: { role: 'regular' } }))}
          {c.reinforcement === 'can' && run(t('contracts.promiseSigning'), (call) => call('promiseSigning', { params: { clubId, playerId: c.player.id } }))}
        </span>
      )}
      {!!action.error && <Failure error={action.error} />}
    </>
  );
}

function AtRisk({ clubId, teamId, list, today, renew, reload }: { clubId: string; teamId: string | null; list: Contract[]; today: string; renew: ((c: Contract) => void) | null; reload: () => Promise<unknown> }) {
  const { i18n } = useUi();
  const { t } = i18n, why = useWhyLeave();
  const groups = new Map<string, Contract[]>();
  // Quem sai antes vem primeiro, e a recusa antes da dúvida.
  for (const c of [...list].sort((a, b) => Number(b.will === 'refuses') - Number(a.will === 'refuses') || a.endsOn.localeCompare(b.endsOn))) {
    const key = c.willReason!;
    groups.set(key, [...groups.get(key) ?? [], c]);
  }
  const name = (c: Contract) => <Link key={c.contractId} to={href.player(c.player.id)}>{c.player.name}</Link>;
  return (
    <Panel title={t('contracts.risk.title', { n: list.length })}>
      <div className="risk">
        {(() => {
          const leaving = list.filter((c) => c.endsThisSeason).sort((a, b) => a.endsOn.localeCompare(b.endsOn));
          return !leaving.length ? <p><strong>{t('contracts.risk.noneNow')}</strong></p> : (
            <section className="urgent">
              <h3>{t('contracts.risk.now', { n: leaving.length })}</h3>
              <ul>{leaving.map((c) => (
                <li key={c.contractId}><span>{name(c)} <span className="hint">{t(c.will === 'refuses' ? 'contracts.risk.refuses' : 'contracts.risk.hesitant')}, {i18n.day(c.endsOn)}{c.will !== 'refuses' && c.renewal && `. ${t('academy.renewalAsk', { value: i18n.money(c.renewal.wageCentsMonth), n: c.renewal.seasons })}`}</span>{why(c) && <span className="why">{why(c)}</span>}<Answers clubId={clubId} teamId={teamId} c={c} done={reload} /></span>
                  {renew && c.startsOn <= today && <Button aria-label={t('contracts.renewOne', { player: c.player.name })} onClick={() => renew(c)}>{t('contracts.renew')}</Button>}</li>
              ))}</ul>
            </section>
          );
        })()}
        {[...groups].map(([key, players]) => {
        const first = players[0]!, reason = first.willReason!, later = players.filter((c) => !c.endsThisSeason);
        return (
          <section key={key}>
            <h3>{t(first.will === 'refuses' ? 'contracts.will.refuses' : 'contracts.will.hesitant', { reason: i18n.code('deal.reason', reason) })}</h3>
            {first.will === 'refuses' && players.some((c) => c.will === 'hesitant') && <p>{t('contracts.risk.plusHesitant', { refuse: players.filter((c) => c.will === 'refuses').length, n: players.filter((c) => c.will === 'hesitant').length })}</p>}
            {reason !== 'outside_offer' && <p className="hint">{t(`why.keep.${reason as 'ambition' | 'unhappy'}`)}</p>}
            {reason === 'outside_offer' ? <ul>{later.map((c) => (
              <li key={c.contractId}>{name(c)} {c.keepWageCentsMonth && <span className="hint">{t('why.cover', { value: i18n.money(c.keepWageCentsMonth) })}</span>}
                {renew && c.startsOn <= today && <Button aria-label={t('contracts.renewOne', { player: c.player.name })} onClick={() => renew(c)}>{t('contracts.renew')}</Button>}</li>
            ))}</ul> : <>
              {later.length > 0 && <details><summary>{t('contracts.risk.later', { n: later.length })}</summary><p className="names">{later.map(name)}</p></details>}
            </>}
            {reason === 'unhappy' && <div className="actions"><Link className="btn" to={href.club(clubId, 'daily')}>{t('contracts.risk.talk')}</Link></div>}
          </section>
        );
      })}</div>
    </Panel>
  );
}

/** O que o jogo faria na virada com o que ninguém decidiu. É conta do servidor, com o elenco de hoje. */
function Preview({ clubId }: { clubId: string }) {
  const { i18n } = useUi();
  const { t } = i18n;
  // Recolhido: é uma linha por atleta, e no celular escondia o resto da tela.
  const [opened, openIt] = useState(false);
  if (!opened) return <Panel title={t('preview.title')}><p className="hint">{t('preview.closed')}</p><div className="actions"><Button onClick={() => openIt(true)}>{t('preview.open')}</Button></div></Panel>;
  return <Outcomes clubId={clubId} />;
}

function Outcomes({ clubId }: { clubId: string }) {
  const { i18n } = useUi();
  const { t } = i18n;
  const [shown, show] = useState<'leaving' | 'all'>('leaving');
  const query = useQuery('getSeasonPreview', { params: { clubId } }, WORLD_REFRESH);
  return (
    <Panel title={t('preview.title')}>
      <Loaded query={query}>{(d) => {
        const players = d.players.filter((p) => shown === 'all' || p.outcome !== 'renewed'), short = d.teams.filter((x) => x.missing > 0);
        return (
          <>
            <p className="hint">{t('preview.hint', { day: i18n.day(d.turnsOn) })}</p>
            {short.length > 0 && <Notice kind="info"><p>{t('preview.missing', { teams: short.map((x) => `${i18n.code('category', x.category)}: ${x.missing}`).join('; ') })}</p></Notice>}
            <div className="filters"><Select label={t('preview.show')} value={shown} options={[['leaving', t('preview.leaving')], ['all', t('preview.all')]] as const} onChange={show} /></div>
            {!players.length ? <p role="status">{t('preview.none')}</p> : (
              <TableWrap><table className="stacked slim" role="table">
                <thead role="rowgroup"><tr role="row"><th scope="col">{t('squad.name')}</th><th scope="col">{t('club.team')}</th><th scope="col">{t('preview.outcome')}</th><th scope="col">{t('preview.reason')}</th><th scope="col">{t('preview.contract')}</th></tr></thead>
                <tbody role="rowgroup">{players.map((p) => (
                  <tr key={p.player.id} role="row">
                    <th scope="row" role="rowheader"><Link to={href.player(p.player.id)}>{p.player.name}</Link> <span className="hint">{i18n.code('position.short', p.player.position)}, {t('transfers.years', { n: p.player.age })}</span></th>
                    <td role="cell" data-label={t('club.team')}>{i18n.code('category', p.category)}</td>
                    <td role="cell" data-label={t('preview.outcome')}>{i18n.code('preview.outcome', p.outcome)}{p.toCategory && p.toCategory !== p.category && ` (${i18n.code('category', p.toCategory)})`}{p.mayRetire && <span className="hint"> {t('preview.mayRetire')}</span>}</td>
                    <td role="cell" data-label={t('preview.reason')}>{i18n.code('preview.reason', p.reason)}</td>
                    <td role="cell" data-label={t('preview.contract')}>{p.contract ? `${t('transfers.contractUntil', { day: i18n.day(p.contract.endsOn) })}, ${i18n.money(p.contract.wageCentsMonth)}` : '–'}</td>
                  </tr>
                ))}</tbody>
              </table></TableWrap>
            )}
          </>
        );
      }}</Loaded>
    </Panel>
  );
}

export function ContractsSection({ clubId, teams, canMove }: { clubId: string; teams: Team[]; canMove: boolean }) {
  const { i18n } = useUi();
  const { t } = i18n;
  const query = useQuery('getClubContracts', { params: { clubId } }, WORLD_REFRESH);
  const club = useClubLook();
  // Pedido aceito vira empréstimo: o quadro dos emprestados relê ao trocar de chave.
  const [lent, relend] = useState(0);
  const [ending, setEnding] = useState(false);
  // Começa no elenco principal: com a base junto, a lista passa de oitenta atletas.
  const [category, setCategory] = useState(() => teams.find((x) => x.category === 'men_first')?.category ?? '');
  // Só no celular: lá as ações ficam recolhidas, e cada atleta abre as suas.
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  const toggle = (id: string) => setOpen((was) => { const next = new Set(was); if (!next.delete(id)) next.add(id); return next; });
  const [doing, set] = useState<Doing | null>(null);
  const { say } = useUi(), listing = useAction();
  const list = async (c: Contract) => {
    const listed = !c.listed;
    if (await listing.run(async (call) => { await call('listPlayer', { params: { clubId }, body: { playerId: c.player.id, listed } }); await query.reload(); })) say(t(listed ? 'contracts.listedDone' : 'contracts.unlistedDone', { player: c.player.name }));
  };
  return (
    <Loaded query={query}>{(d) => {
      const shown = d.contracts.filter((c) => (!ending || c.endsThisSeason) && (!category || c.category === category));
      // Releu a lista com o diálogo aberto: ele passa a mostrar o contrato de agora.
      const now = doing && d.contracts.find((c) => c.player.id === doing.c.player.id), close = () => set(null), acts = d.canManage || canMove;
      const act = (what: Doing['what'], c: Contract) => <Button key={what} kind="quiet" aria-label={t(`contracts.${what}One`, { player: c.player.name })} onClick={() => set({ what, c })}>{t(`contracts.${what}`)}</Button>;
      const atRisk = d.contracts.filter((c) => !c.loanedFrom && (c.will === 'refuses' || c.will === 'hesitant') && (!category || c.category === category));
      return (
        <div className="stack">
          <LoanRequests clubId={clubId} onChange={() => { relend((n) => n + 1); return query.reload(); }} />
          {atRisk.length > 0 && <AtRisk clubId={clubId} teamId={d.teamId} reload={query.reload} list={atRisk} today={d.currentDay} renew={d.canManage ? (c) => set({ what: 'renew', c }) : null} />}
          <Panel title={t('contracts.wages')}>
            <dl className="facts"><div><dt>{t('contracts.total')}</dt><dd>{i18n.money(d.wagesCentsMonth)}</dd></div><div><dt>{t('contracts.limit')}</dt><dd>{i18n.money(d.wagesLimitCentsMonth)}</dd></div></dl>
            {d.wagesLimitBeforeRelegationCentsMonth !== null && <Notice kind="info"><p>{t('contracts.relegated', { now: i18n.money(d.wagesLimitCentsMonth), before: i18n.money(d.wagesLimitBeforeRelegationCentsMonth) })}</p></Notice>}
            <p className="hint">{t('contracts.limitHint')}{d.debtAgreement && ` ${t('contracts.debt')}`}</p>
          </Panel>
          <PreContractDeals quiet clubId={clubId} />
          <LoansPanel key={lent} quiet clubId={clubId} onChange={query.reload} />
          <Failure error={listing.error} />
          {d.contracts.some((c) => c.listed) && d.contracts.filter((c) => c.category === 'men_first' && !c.loanedFrom).length <= SQUAD_MIN && <Notice kind="info"><p>{t('contracts.atMinimum', { n: SQUAD_MIN })}</p></Notice>}
          <Panel title={t('contracts.title')}>
            <p className="hint">{t('contracts.tomorrow')}</p>
            <div className="filters">
              <Select label={t('club.team')} value={category} options={[['', t('fixtures.allTeams')], ...teams.map((x) => [x.category, i18n.code('category', x.category)] as const)]} onChange={setCategory} />
              <Check label={t('contracts.ending')} checked={ending} onChange={setEnding} />
            </div>
            {!shown.length ? <Empty title={t('contracts.none')}><p>{t('contracts.noneHint')}</p></Empty> : (
              <TableWrap><table className="stacked deals fold" role="table">
                <thead role="rowgroup"><tr role="row"><th scope="col">{t('squad.name')}</th><th scope="col" className="num">{t('squad.age')}</th><th scope="col">{t('contracts.until')}</th><th scope="col" className="num">{t('transfers.wage')}</th>{acts && <th scope="col">{t('members.action')}</th>}</tr></thead>
                <tbody role="rowgroup">{shown.map((c) => {
                  const started = c.startsOn <= d.currentDay;
                  const can = !c.loanedFrom && c.will !== 'gone';
                  const sell = d.canManage && started && c.category === 'men_first' && (
                    <Button key="sell" kind="quiet" disabled={listing.busy} aria-label={t(c.listed ? 'contracts.unlistOne' : 'contracts.listOne', { player: c.player.name })} onClick={() => void list(c)}>{t(c.listed ? 'contracts.unlist' : 'contracts.list')}</Button>);
                  const buttons = !acts || !can ? [] : [sell, d.canManage && started && act('renew', c), d.canManage && started && c.category && c.player.age >= LOAN_AGE && act('lend', c), canMove && c.category && teams.filter((x) => x.category.startsWith('men_')).length > 1 && act('move', c), d.canManage && c.severanceCents !== null && act('release', c)].filter(Boolean);
                  return (
                    <tr key={c.contractId} role="row" data-open={open.has(c.contractId)}>
                      <th scope="row" role="rowheader"><span className="with-shirt"><Jersey id={c.player.id} name={c.player.name} club={club} keeper={c.player.position === 'GK'} /><span><Link to={href.player(c.player.id)}>{c.player.name}</Link> <span className="hint">{i18n.code('position.short', c.player.position)}{!category && c.category && `, ${i18n.code('category', c.category)}`}{c.injured && `, ${t('injury.injured')}`}{c.loanedFrom && `, ${t('contracts.loanedFrom', { club: c.loanedFrom.name })}`}</span><Will c={c} /></span>{c.listed && <span className="hint"> {t('contracts.listed')}</span>}</span></th>
                      <td role="cell" className="num" data-label={t('squad.age')}>{c.player.age}</td>
                      <td role="cell" className="day" data-ending={c.endsOn.slice(0, 4) === d.currentDay.slice(0, 4) || undefined} data-label={t('contracts.until')}>{i18n.day(c.endsOn)}{!started && <span className="hint"> {t('contracts.starts', { day: i18n.day(c.startsOn) })}</span>}</td><td role="cell" className="num" data-label={t('transfers.wage')}>{i18n.money(c.wageCentsMonth)}{Number(d.wagesCentsMonth) > 0 && <span className="hint"> {t('contracts.share', { n: i18n.percent(Number(c.wageCentsMonth) / Number(d.wagesCentsMonth)) })}</span>}
                        {buttons.length > 0 && <button type="button" className="more-row" aria-expanded={open.has(c.contractId)} aria-label={t('contracts.actionsOf', { name: c.player.name })} onClick={() => toggle(c.contractId)} />}</td>
                      {acts && <td role="cell" className="acts"><div className="actions tight">{buttons}</div></td>}
                    </tr>
                  );
                })}</tbody>
              </table></TableWrap>
            )}
          </Panel>
          <Preview clubId={clubId} />
          {now && doing.what === 'renew' && <Renew clubId={clubId} c={now} today={d.currentDay} reload={query.reload} onClose={close} sell={() => void list(now)} />}
          {now && doing.what === 'lend' && <LendDialog clubId={clubId} who={{ id: now.player.id, name: now.player.name, contractId: now.contractId }} onDone={query.reload} onClose={close} />}
          {now && doing.what === 'release' && now.severanceCents !== null && <Release clubId={clubId} c={now} reload={query.reload} onClose={close} />}
          {now && doing.what === 'move' && now.category && <Move clubId={clubId} c={now} teams={teams} reload={query.reload} onClose={close} />}
        </div>
      );
    }}</Loaded>
  );
}
