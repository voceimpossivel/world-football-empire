import { useState, type ReactNode } from 'react';
import type { Routes } from '../api/v1.gen.ts';
import { ADVICE, LADDER, type Advice, YOUTH, gap, mean, levelOf, nextStep, prospects, SENIOR_AGE, type Prospect, type Step, type Team } from '../app/academy.ts';
import { Link, useUi } from '../app/context.tsx';
import { ApiError } from '../api/client.ts';
import { refreshAll, useAction, useQuery } from '../app/data.ts';
import { POSITIONS, addDays, formOf } from '../app/game.ts';
import { WORLD_REFRESH, type MyClub } from '../app/me.tsx';
import { href } from '../app/paths.ts';
import { Jersey } from '../ui/athlete.tsx';
import { Position, useClubLook } from '../ui/club.tsx';
import { Fold } from '../ui/fold.tsx';
import { freshBand } from '../ui/fresh.tsx';
import { Button, Confirm, Empty, Filters, Loaded, Notice, Panel, Select } from '../ui/kit.tsx';
import { Counsel, Reach } from '../ui/reach.tsx';
import { FamilyPanel } from './families.tsx';
import { Score } from './fixtures.tsx';
import { GroundPanel } from './ground.tsx';
import { InvestmentPanel } from './investment.tsx';
import { Release, Renew } from './contracts.tsx';
import { LOAN_AGE, LendDialog, LoanRequests, LoansPanel } from './loans.tsx';
import { MoveButton, targets } from './move.tsx';
import { PendingMove, hasPendingMove } from '../ui/pending-move.tsx';
import { TryoutsPanel } from './tryouts.tsx';
import '../ui/academy.css';

type Club = Routes['getClub']['response'];
type Contracts = Routes['getClubContracts']['response'];
/** Para decidir o conselho na própria ficha: só quem pode mexer em contratos recebe. */
interface Deals { data: Contracts; reload: () => Promise<void> }
type Order = 'advice' | 'potential' | 'ready' | 'level' | 'young' | 'ends';
const ORDERS: readonly Order[] = ['advice', 'potential', 'ready', 'level', 'young', 'ends'];
const rank = (x: Prospect): number => (x.notes?.advice ? ADVICE.indexOf(x.notes.advice.action) : ADVICE.length), hope = (x: Prospect): number => (x.notes?.estimate ? x.notes.estimate.low + x.notes.estimate.high : -1);
const compare: Record<Order, (a: Prospect, b: Prospect) => number> = {
  advice: (a, b) => rank(a) - rank(b) || hope(b) - hope(a),
  potential: (a, b) => hope(b) - hope(a),
  ready: (a, b) => gap(a) - gap(b) || 0,
  level: (a, b) => (b.level ?? -1) - (a.level ?? -1),
  young: (a, b) => b.p.birthDate.localeCompare(a.p.birthDate),
  ends: (a, b) => (a.p.contract?.endsOn ?? '').localeCompare(b.p.contract?.endsOn ?? ''),
};

type Sizes = Routes['getAcademy']['response']['teams'];
/** Os degraus que o clube tem, da equipe mais nova ao profissional, com os dois mais fortes de cada um. Tocar em um degrau mostra só ele. */
function Ladder({ clubId, teams, sizes, shown, show }: { clubId: string; teams: readonly Team[]; sizes: Sizes; shown: string; show: (c: string) => void }) {
  const { i18n } = useUi();
  const { t } = i18n;
  const club = useClubLook();
  return (
    <ol className="ladder">{LADDER.map((c: Step) => {
      const team = teams.find((x) => x.category === c);
      if (!team) return null;
      const size = sizes.find((s) => s.category === c);
      const rank = [...team.players].sort((a, b) => (levelOf(b) ?? -1) - (levelOf(a) ?? -1)).slice(0, 2), level = mean(team.players.map(levelOf).filter((n) => n !== null));
      const inside = (
        <>
          <span className="ladder-kit" aria-hidden="true">{rank.map((p) => <Jersey key={p.id} id={p.id} name={p.name} club={club} keeper={p.position === 'GK'} />)}</span>
          <strong>{i18n.code('academy.step', c)}</strong>
          <span>{size ? t('academy.countOf', { n: size.size, of: size.maximum }) : t('academy.count', { n: team.players.length })}</span>
          {level !== null && <span>{t('academy.meanLevel', { n: Math.round(level) })}</span>}
        </>
      );
      return <li key={c} data-step={c}>{YOUTH.includes(c) ? <button type="button" aria-pressed={shown === c} onClick={() => show(shown === c ? '' : c)}>{inside}</button> : <Link to={href.team(clubId, 'squad', team.id)}>{inside}</Link>}</li>;
    })}</ol>
  );
}

/** O conselho vira botão: renovar, emprestar ou dispensar sem sair da lista. */
function Decide({ clubId, x, deals, reload }: { clubId: string; x: Prospect; deals: Deals; reload: () => Promise<unknown> }) {
  const { i18n: { t } } = useUi();
  const [asking, ask] = useState(false);
  const c = deals.data.contracts.find((y) => y.player.id === x.p.id), what = x.notes?.advice?.action, after = async () => { await Promise.all([deals.reload(), reload()]); };
  if (!c || c.loanedFrom || c.will === 'gone' || c.startsOn > deals.data.currentDay) return null;
  const kind = what === 'renew' ? 'renew' : what === 'loan' && c.player.age >= LOAN_AGE ? 'lend' : what === 'release' && c.severanceCents !== null ? 'release' : null;
  if (!kind) return null;
  return (
    <>
      <Button kind="primary" aria-label={kind === 'renew' && c.player.age < SENIOR_AGE ? `${t('formation.renew')}: ${c.player.name}` : t(`contracts.${kind}One`, { player: c.player.name })} onClick={() => ask(true)}>{t(kind === 'renew' && c.player.age < SENIOR_AGE ? 'formation.renew' : `contracts.${kind}`)}</Button>
      {asking && kind === 'renew' && <Renew clubId={clubId} c={c} today={deals.data.currentDay} reload={after as () => Promise<void>} onClose={() => ask(false)} />}
      {asking && kind === 'lend' && <LendDialog clubId={clubId} who={{ id: c.player.id, name: c.player.name, contractId: c.contractId }} onDone={after} onClose={() => ask(false)} />}
      {asking && kind === 'release' && <Release clubId={clubId} c={c} reload={after as () => Promise<void>} onClose={() => ask(false)} />}
    </>
  );
}

/** O que decide fica à vista; o resto abre, para caber mais gente na tela do celular. */
function Card({ club, today, x, mine, sizes, reload, deals }: { deals: Deals | undefined; club: Club; sizes: Sizes; today: string; x: Prospect; mine: MyClub | undefined; reload: () => Promise<unknown> }) {
  const { i18n } = useUi();
  const { t } = i18n;
  const look = useClubLook(), { p, notes: n } = x, to = targets(mine, club.teams, x.category), above = sizes.find((s) => s.category === nextStep(x.category));
  return (
    <Fold name={p.name} head={
      <div className="prospect-who">
        <Jersey id={p.id} name={p.name} club={look} keeper={p.position === 'GK'} />
        <div><h3><Link to={href.player(p.id)}>{p.name}</Link></h3><p><Position code={p.position} /> {t('academy.who', { age: p.age, team: i18n.code('academy.step', x.category) })}</p></div>
      </div>}
      line={<>
        {x.level !== null && <strong>{t('academy.levelNow', { n: Math.round(x.level) })}</strong>}
        {n?.estimate && x.level !== null && n.estimate.high > x.level && <span>{t('academy.canReach', { low: Math.max(n.estimate.low, Math.round(x.level)), high: n.estimate.high })}</span>}
        {p.condition !== null && <span data-band={freshBand(p.condition)}>{t('squad.condition')} {i18n.percent(p.condition)}</span>}
      </>}
      flags={[
        p.injury && { kind: 'injury', text: t('squad.flag.injury') },
        n?.advice && n.advice.action !== 'keep' && { kind: 'advice', text: t(`academy.filter.${n.advice.action}`) },
        p.contract?.endsOn.startsWith(today.slice(0, 4)) && { kind: 'ending', text: t('squad.flag.ending') },
      ]}>
      {n && <Counsel notes={n} />}
      <Reach level={x.level} range={n?.estimate ?? null} bar={x.bar} brief />
      {p.injury && <p className="hint out">{t(p.injury.expectedTo < today ? 'injury.late' : 'injury.out', { type: i18n.code('injury.type', p.injury.type), from: i18n.day(p.injury.expectedFrom), to: i18n.day(p.injury.expectedTo) })}</p>}
      <div className="prospect-end">
        <details>
          <summary>{t('academy.more')}<span className="sr">: {p.name}</span></summary>
          {x.bar !== null && <p className="prospect-say">{t('academy.firstMean', { n: Math.round(x.bar) })}.</p>}
          {x.rivals > 0 && x.level !== null && (x.passed > 0 || !n) && <p className="prospect-say">{x.passed === 0 ? t('academy.passedNone', { position: i18n.code('position', p.position).toLocaleLowerCase(i18n.locale) }) : t('academy.passed', { n: x.passed, of: x.rivals, position: i18n.code('position', p.position).toLocaleLowerCase(i18n.locale) })}</p>}
          {n && <dl className="prospect-facts">
            <div><dt>{t('academy.minutes')}</dt><dd>{i18n.number(n.season.minutes)}{n.season.first.minutes > 0 && <span className="hint"> {t('academy.minutesFirst', { n: i18n.number(n.season.first.minutes) })}</span>}</dd></div>
            <div><dt>{t('academy.growth')}</dt><dd>{n.growth === null ? '–' : i18n.signed(n.growth)}</dd></div>
            {n.lastDayInCategory && <div><dt>{t('academy.ageLimit', { team: i18n.code('academy.step', x.category) })}</dt><dd>{n.lastDayInCategory.slice(0, 4) === today.slice(0, 4) ? t('academy.thisYear') : n.lastDayInCategory.slice(0, 4)}</dd></div>}
          </dl>}
          <p className="hint">{p.contract ? t('academy.contract', { day: i18n.day(p.contract.endsOn) }) : t('squad.noContract')}</p>
        </details>
        {deals && <Decide clubId={club.id} x={x} deals={deals} reload={reload} />}
        <PendingMove playerId={p.id} today={club.currentDay} />
        {nextStep(x.category) && !hasPendingMove(p.id, club.currentDay) && <MoveButton clubId={club.id} who={{ id: p.id, name: p.name, teamId: x.teamId, category: x.category, age: p.age, birthDate: p.birthDate }} to={to} full={above !== undefined && above.size >= above.maximum} onDone={reload} />}
      </div>
    </Fold>
  );
}

const PAGE = 12;
function List({ club, all, mine, sizes, shown, reload, deals }: { deals?: Deals | undefined; club: Club; sizes: Sizes; all: readonly Prospect[]; mine: MyClub | undefined; shown: string; reload: () => Promise<unknown> }) {
  const { i18n } = useUi();
  const { t } = i18n;
  const [order, setOrder] = useState<Order>('advice'), [position, setPosition] = useState(''), [advice, setAdvice] = useState<Advice | ''>(''), [many, setMany] = useState(PAGE);
  // O número ao lado de cada conselho conta com os outros filtros.
  const among = all.filter((x) => (!shown || x.category === shown) && (!position || x.p.position === position)), says = (a: Advice) => among.filter((x) => x.notes?.advice?.action === a).length;
  const list = among.filter((x) => !advice || x.notes?.advice?.action === advice).sort((a, b) => compare[order](a, b) || a.p.name.localeCompare(b.p.name, i18n.locale));
  return (
    <Panel title={t('academy.talents')} aside={<p className="hint" role="status">{t('squad.count', { n: list.length, total: all.length })}</p>}>
      <p>{t('academy.minutesRule')}</p>
      {ADVICE.some((a) => a !== 'keep' && says(a) > 0) && (
        <div className="decide" role="group" aria-label={t('academy.decide')}>
          <p>{t('academy.decide')}</p>
          <span className="hint">{t('academy.filterHint')}</span>
          {ADVICE.filter((a) => a !== 'keep' && says(a) > 0).map((a) => <button key={a} type="button" aria-pressed={advice === a} onClick={() => { setAdvice(advice === a ? '' : a); setMany(PAGE); }}><strong>{says(a)}</strong> {t(`academy.filter.${a}`)}</button>)}
        </div>
      )}
      <Filters active={[t(`academy.order.${order}`), advice && t(`academy.filter.${advice}`), position && i18n.code('position', position)]}>
        <Select label={t('academy.order')} value={order} options={ORDERS.map((o) => [o, t(`academy.order.${o}`)] as const)} onChange={setOrder} />
        <Select label={t('academy.filter')} value={advice} options={[['', t('academy.filter.all')], ...ADVICE.filter((a) => a === advice || says(a) > 0).map((a) => [a, t('academy.filter.count', { what: t(`academy.filter.${a}`), n: says(a) })] as const)]} onChange={setAdvice} />
        <Select label={t('squad.position')} value={position} options={[['', t('squad.allPositions')], ...POSITIONS.map((p) => [p, i18n.code('position', p)] as const)]} onChange={setPosition} />
      </Filters>
      {!list.length ? <Empty title={t('academy.nobody')}><p>{t('academy.nobodyHint')}</p></Empty> : <><p className="reach-first">{t('academy.barKey')}</p><ul className="prospects">{list.slice(0, many).map((x) => <Card key={x.p.id} deals={deals} club={club} today={club.currentDay} x={x} mine={mine} sizes={sizes} reload={reload} />)}</ul></>}
      {list.length > many && <div className="actions"><button type="button" className="btn plain" onClick={() => setMany(many + PAGE)}>{t('app.more')}</button></div>}
    </Panel>
  );
}

const OUTCOMES = ['promoted', 'not_renewed', 'released'] as const;
const TOP = 5;
/** O que a virada do ano fará com a base se ninguém decidir antes. É conta do servidor. */
function YearEnd({ clubId, deals, known }: { clubId: string; deals?: Deals | undefined; /** Nível e estimativa de cada garoto, para saber quem vale a pena. */ known: readonly Prospect[] }) {
  const { i18n } = useUi();
  const { t } = i18n;
  const query = useQuery('getSeasonPreview', { params: { clubId } }, WORLD_REFRESH);
  // Quem sairia se renova daqui mesmo, um atrás do outro, sem procurar a ficha de cada um.
  const [renewing, setRenewing] = useState<string | null>(null);
  const contract = (id: string) => deals?.data.contracts.find((c) => c.player.id === id && !c.loanedFrom && c.will !== 'gone' && c.startsOn <= deals.data.currentDay);
  const asked = renewing === null ? undefined : contract(renewing);
  const prospect = (id: string) => known.find((x) => x.p.id === id), worth = (id: string) => { const x = prospect(id); return x ? hope(x) : -1; };
  return (
    <Panel title={t('academy.yearEnd')}>
      <Loaded query={query}>{(d) => {
        const base = d.players.filter((p) => YOUTH.includes(p.category) && p.outcome !== 'renewed');
        // Quanto a folha passa a pagar para segurar os melhores de quem sairia, pelo pedido de hoje.
        const top = base.filter((p) => p.outcome === 'not_renewed' && contract(p.player.id)?.renewal).sort((a, b) => worth(b.player.id) - worth(a.player.id)).slice(0, TOP);
        const total = top.reduce((sum, p) => sum + BigInt(contract(p.player.id)!.renewal!.wageCentsMonth), 0n);
        const more = total - top.reduce((sum, p) => sum + BigInt(contract(p.player.id)!.wageCentsMonth), 0n);
        return (
          <>
            <p className="hint">{t('academy.yearEndHint', { day: i18n.day(d.turnsOn) })}</p>
            {top.length > 1 && <p><strong>{t('academy.renewTop', { n: top.length, value: i18n.money(String(total)) })}</strong>{more > 0n && ` ${t('academy.renewMore', { value: i18n.money(String(more)) })}`}</p>}
            {!base.length ? <p role="status">{t('academy.yearEndNone')}</p> : <div className="fates">{OUTCOMES.map((o) => {
              const who = base.filter((p) => p.outcome === o).sort((a, b) => worth(b.player.id) - worth(a.player.id));
              return who.length > 0 && (
                <details key={o} open={o === 'not_renewed' && !!deals}><summary><strong>{who.length}</strong> {t(`academy.fate.${o}`)}</summary>
                  <ul>{who.map((p) => <li key={p.player.id}><Link to={href.player(p.player.id)}>{p.player.name}</Link><span className="hint">{i18n.code('position.short', p.player.position)}, {t('transfers.years', { n: p.player.age })}. {p.reason === 'no_human_decision' && o === 'not_renewed' ? '' : i18n.code('preview.reason', p.reason)}{p.toCategory && p.toCategory !== p.category && `: ${i18n.code('academy.step', p.toCategory)}`}</span>{o === 'not_renewed' && (() => { const x = prospect(p.player.id), e = x?.notes?.estimate, c = contract(p.player.id); return (
                      <span className="fate-worth">{x && x.level !== null && <strong>{t('academy.levelNow', { n: Math.round(x.level) })}</strong>}{e && <span>{t('academy.canReach', { low: e.low, high: e.high })}</span>}{c && <span className="hint">{t('academy.earns', { value: i18n.money(c.wageCentsMonth) })}</span>}{c?.renewal && <span>{t('academy.renewalAsk', { value: i18n.money(c.renewal.wageCentsMonth), n: c.renewal.seasons })}</span>}</span>
                    ); })()}{o === 'not_renewed' && contract(p.player.id) && <Button aria-label={t('contracts.renewOne', { player: p.player.name })} onClick={() => setRenewing(p.player.id)}>{t('contracts.renew')}</Button>}</li>)}</ul>
                </details>
              );
            })}</div>}
          </>
        );
      }}</Loaded>
      {asked && <Renew clubId={clubId} c={asked} today={deals!.data.currentDay} reload={async () => { await Promise.all([deals!.reload(), query.reload()]); }} onClose={() => setRenewing(null)} />}
    </Panel>
  );
}

function useSquads(teams: Club['teams']) {
  const id = (c: Step) => teams.find((x) => x.category === c)?.id;
  // Sem equipe na categoria, repete a leitura de outra: as regras do React pedem o mesmo número de leituras.
  const any = teams[0]!.id, ids = LADDER.map((c) => id(c) ?? any);
  // A escada tem sempre os mesmos degraus, então o número de leituras não muda.
  const all = ids.map((teamId) => useQuery('getSquad', { params: { teamId } }, WORLD_REFRESH)), found = LADDER.flatMap((category, i): Team[] => { const d = all[i]!.data; return id(category) && d ? [{ id: ids[i]!, category, players: d.players }] : []; });
  return { ...all[0]!, data: all.every((q) => q.data) ? found : undefined, error: all.find((q) => q.error)?.error ?? null, reload: async () => { await Promise.all(all.map((q) => q.reload())); } };
}

/** Lê os contratos só para quem pode decidir sobre eles. */
function WithDeals({ clubId, children }: { clubId: string; children: (d: Deals | undefined) => ReactNode }) {
  const query = useQuery('getClubContracts', { params: { clubId } }, WORLD_REFRESH);
  return children(query.data?.canManage ? { data: query.data, reload: query.reload } : undefined);
}

const YOUTH_SPAN = 30, YOUTH_SHOWN = 3;
/** Os garotos jogam por conta própria: aqui aparece o que fizeram desde a última olhada. */
function YouthResults({ clubId, today }: { clubId: string; today: string }) {
  const { i18n } = useUi();
  const { t } = i18n;
  const d = useQuery('getClubFixtures', { params: { clubId }, query: { from: addDays(today, -YOUTH_SPAN), to: today, limit: '100' } }, WORLD_REFRESH).data;
  const last = d?.fixtures.filter((f) => (YOUTH as readonly string[]).includes(f.category) && formOf(f)).slice(-YOUTH_SHOWN).reverse() ?? [];
  return last.length ? (
    <Panel title={t('academy.results')}>
      <ul className="scores by-team">{last.map((f) => { const is = formOf(f)!; return (
        <li key={f.id}><span className="hint">{i18n.code('category', f.category)}, {i18n.day(f.day)}</span><Link to={href.club(f.opponent.clubId)}>{f.opponent.name} ({t(`fixtures.${f.venue}`)})</Link><strong><Score match={f.match} /></strong><span className="outcome" data-is={is}>{t(`fixtures.${is}`)}</span></li>
      ); })}</ul>
    </Panel>
  ) : null;
}

/** Sub-20 recém-criado ainda não tem campeonato: enquanto isso, joga amistosos. */
function Friendlies({ list }: { list: Routes['getAcademy']['response']['friendlies'] }) {
  const { i18n } = useUi();
  const { t } = i18n;
  // Só o próximo fica à vista: a lista inteira empurrava os atletas para fora da tela.
  const next = list.find((f) => !f.score) ?? list.at(-1), rest = list.filter((f) => f !== next);
  if (!next) return null;
  const row = (f: (typeof list)[number]) => {
    const [ours = 0, theirs = 0] = f.score ?? [], is = f.score && (ours > theirs ? 'win' : ours < theirs ? 'loss' : 'draw');
    return <li key={f.day}><span className="hint">{i18n.day(f.day)}</span><span>{f.opponent} ({t(`fixtures.${f.home ? 'home' : 'away'}`)})</span><strong>{f.score ? `${f.score[0]}–${f.score[1]}` : t('academy.toPlay')}</strong>{is && <span className="outcome" data-is={is}>{t(`fixtures.${is}`)}</span>}</li>;
  };
  return (
    <Panel title={t('academy.friendlies')}>
      <ul className="scores by-team">{row(next)}</ul>
      {rest.length > 0 && <details><summary>{t('academy.allFriendlies', { n: list.length })}</summary><ul className="scores by-team">{rest.map(row)}</ul></details>}
    </Panel>
  );
}

const TABS = ['players', 'loans', 'tryouts', 'families', 'investment'] as const;
function Academy({ club, mine }: { club: Club; mine: MyClub | undefined }) {
  const { i18n: { t } } = useUi();
  const squads = useSquads(club.teams), academy = useQuery('getAcademy', { params: { clubId: club.id } }, WORLD_REFRESH), [shown, show] = useState(''), [tab, open] = useState<(typeof TABS)[number]>('players'), [lent, relend] = useState(0);
  const reload = async () => { await Promise.all([squads.reload(), academy.reload()]); };
  const query = { ...squads, data: squads.data && academy.data && { teams: squads.data, notes: academy.data }, error: squads.error ?? academy.error, reload };
  return (
    <Loaded query={query}>{({ teams, notes }) => (
      <div className="stack">
        <Ladder clubId={club.id} teams={teams} sizes={notes.teams} shown={shown} show={(c) => { show(c); open('players'); }} />
        <div className="segments" role="group" aria-label={t('section.academy')}>{TABS.filter((x) => (x !== 'loans' || mine?.permissions.includes('contracts.view')) && (x !== 'families' || mine?.permissions.includes('academy.scout'))).map((x) => <button key={x} type="button" aria-pressed={tab === x} onClick={() => open(x)}>{t(`academy.tab.${x}`)}</button>)}</div>
        {tab === 'players' && <>
          <p className="hint">{t('academy.invented')}</p>
          <YouthResults clubId={club.id} today={club.currentDay} />
          <Friendlies list={notes.friendlies} />
          {(() => {
            const list = (deals?: Deals) => <List key={shown} deals={deals} club={club} all={prospects(teams, notes.players)} mine={mine} sizes={notes.teams} shown={shown} reload={reload} />;
            return mine?.permissions.includes('contracts.view') ? <WithDeals clubId={club.id}>{list}</WithDeals> : list();
          })()}
          {mine?.permissions.includes('contracts.view') && <WithDeals clubId={club.id}>{(deals) => <YearEnd clubId={club.id} deals={deals} known={prospects(teams, notes.players)} />}</WithDeals>}
        </>}
        {tab === 'loans' && <><LoanRequests clubId={club.id} onChange={() => { relend((n) => n + 1); return reload(); }} /><LoansPanel key={lent} clubId={club.id} onChange={reload} /></>}
        {tab === 'families' && <FamilyPanel clubId={club.id} mine={mine} onChange={reload} />}
        {tab === 'tryouts' && <TryoutsPanel clubId={club.id} onSigned={reload} />}
        {tab === 'investment' && <>
          {notes.ground && <GroundPanel clubId={club.id} ground={notes.ground} canInvest={notes.canInvest} seesCash={mine?.permissions.includes('finance.view') ?? false} reload={academy.reload} />}
          <InvestmentPanel clubId={club.id} investment={notes.investment} canInvest={notes.canInvest} reload={academy.reload} />
          {notes.canInvest && notes.closable && <CloseAcademy clubId={club.id} reload={reload} />}
        </>}
      </div>
    )}</Loaded>
  );
}
/** A base que a pessoa fecha: criar de novo, só no ano seguinte. */
function CloseAcademy({ clubId, reload }: { clubId: string; reload: () => Promise<void> }) {
  const { i18n, say } = useUi();
  const { t } = i18n;
  const { busy, error, run, clear } = useAction();
  const [asking, ask] = useState(false), [until, wait] = useState<string | null>(null);
  const close = async () => {
    let closed = false;
    await run(async (call) => {
      try { await call('closeAcademy', { params: { clubId } }); closed = true; }
      catch (e) {
        // Jogo marcado ou atleta emprestado: o servidor diz a partir de quando dá, e a frase é desta tela.
        const day = e instanceof ApiError && e.code === 'work_limit' ? e.fields.find((f) => f.startsWith('retry_on:'))?.slice(9) : undefined;
        if (!day) throw e;
        wait(day); ask(false);
      }
    });
    if (closed) { say(t('academy.closed')); refreshAll(); await reload(); }
  };
  return (
    <Panel title={t('academy.close')}>
      <p>{t('academy.closeHint')}</p>
      {until && <Notice kind="info"><p>{t('academy.closeBlocked', { day: i18n.day(until) })}</p></Notice>}
      <div className="actions"><Button kind="danger" disabled={until !== null} onClick={() => ask(true)}>{t('academy.close')}</Button></div>
      {asking && <Confirm title={t('academy.close')} action={t('academy.close')} danger busy={busy} error={error} onConfirm={() => void close()} onClose={() => { clear(); ask(false); }}><p>{t('academy.closeConfirm')}</p></Confirm>}
    </Panel>
  );
}

/** Se cabe: o custo de um ano perto do que há em caixa hoje. */
function Weight({ clubId, cost }: { clubId: string; cost: string }) {
  const { i18n } = useUi();
  const cash = useQuery('getClubFinance', { params: { clubId }, query: { limit: '1' } }, WORLD_REFRESH).data?.accounts.find((a) => a.code === 'cash')?.balanceCents;
  if (cash === undefined) return null;
  const has = Number(cash);
  return <Notice kind="info"><p>{has > 0 ? i18n.t('academy.openWeight', { cash: i18n.money(cash), share: i18n.percent(Number(cost) / has) }) : i18n.t('academy.openNoCash', { cash: i18n.money(cash) })}</p></Notice>;
}

/** Clube sem base: em vez de tela vazia, o que custa criar uma e o que ela dá. */
function Founding({ club, seesCash }: { club: Club; seesCash: boolean }) {
  const { i18n, say } = useUi();
  const { t } = i18n;
  const query = useQuery('getAcademy', { params: { clubId: club.id } }, WORLD_REFRESH);
  const { busy, error, run, clear } = useAction();
  const [asking, ask] = useState(false);
  return (
    <Loaded query={query}>{({ offer, canInvest, currentDay }) => {
      if (!offer) return <Empty title={t('academy.none')}><p>{t('academy.noneHint')}</p></Empty>;
      const later = offer.availableOn > currentDay;
      const open = async () => {
        if (await run(async (call) => { await call('openAcademy', { params: { clubId: club.id }, body: { costCentsYear: offer.costCentsYear } }); })) { ask(false); say(t('academy.opened')); refreshAll(); }
      };
      return (
        <Panel title={t('academy.open')}>
          <p>{t('academy.noneHint')}</p>
          <dl className="facts">
            <div><dt>{t('academy.openCost')}</dt><dd>{i18n.money(offer.costCentsYear)}</dd></div>
            <div><dt>{t('academy.openWages')}</dt><dd>{i18n.money(offer.wagesCentsYear)}</dd></div>
            <div><dt>{t('academy.openRunning')}</dt><dd>{i18n.money(offer.runningCentsYear)}</dd></div>
          </dl>
          <ul className="gets">
            <li>{t('academy.getsSquad', { n: offer.players })}</li>
            <li>{t('academy.getsTryouts')}</li>
            <li>{t('academy.getsCup')}</li>
          </ul>
          {seesCash && <Weight clubId={club.id} cost={offer.costCentsYear} />}
          {later && <Notice kind="info"><p>{t('academy.openLater', { day: i18n.day(offer.availableOn) })}</p></Notice>}
          {!canInvest && <p className="hint">{t('academy.openNoRight')}</p>}
          <div className="actions"><Button kind="primary" disabled={!canInvest || later} onClick={() => ask(true)}>{t('academy.open')}</Button></div>
          {asking && <Confirm title={t('academy.open')} action={t('academy.open')} busy={busy} error={error} onConfirm={() => void open()} onClose={() => { clear(); ask(false); }}><p>{t('academy.openConfirm', { cost: i18n.money(offer.costCentsYear) })}</p></Confirm>}
        </Panel>
      );
    }}</Loaded>
  );
}

export function AcademySection({ club, mine }: { club: Club; mine: MyClub | undefined }) {
  if (!club.teams.some((x) => YOUTH.includes(x.category))) return <Founding club={club} seesCash={mine?.permissions.includes('finance.view') ?? false} />;
  return <Academy club={club} mine={mine} />;
}
