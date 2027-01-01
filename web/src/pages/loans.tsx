import { Fold } from '../ui/fold.tsx';
import { useState, type ReactNode } from 'react';
import { ApiError, type FailureCode } from '../api/client.ts';
import type { Routes } from '../api/v1.gen.ts';
import { Link, useUi } from '../app/context.tsx';
import { useAction, useQuery } from '../app/data.ts';
import { useMe, WORLD_REFRESH } from '../app/me.tsx';
import { href } from '../app/paths.ts';
import { Jersey } from '../ui/athlete.tsx';
import { ClubName, Position, useClubLook } from '../ui/club.tsx';
import { Button, Confirm, Dialog, Empty, Failure, Loaded, Notice, Panel, useErrorText } from '../ui/kit.tsx';
import '../ui/academy.css';

type Options = Routes['getLoanOptions']['response'];
type Loans = Routes['getClubLoans']['response'];
type Loan = Loans['loans'][number];
type Ask = Loans['requests'][number];
/** Antes disso o servidor recusa sempre: o botão nem aparece. */
export const LOAN_AGE = 18;
export interface Lent { id: string; name: string; contractId: string }

function Opens({ clubId }: { clubId: string }) {
  const { i18n } = useUi();
  const d = useQuery('getTransfers', { params: { clubId }, query: { limit: '1' } }).data;
  return d?.window && d.window.opensOn > d.currentDay ? <p>{i18n.t('loan.opensOn', { day: i18n.day(d.window.opensOn) })}</p> : null;
}
function Hosts({ clubId, who, d, reload, onDone, onClose }: { clubId: string; who: Lent; d: Options; reload: () => Promise<void>; onDone: () => Promise<unknown>; onClose: () => void }) {
  const { i18n, say } = useUi();
  const { t } = i18n;
  const text = useErrorText(), [picked, pick] = useState(''), { busy, error, run, clear } = useAction();
  const sees = useMe().clubs.find((c) => c.id === clubId)?.permissions.includes('transfers.view');
  // A lista pode ter mudado com o diálogo aberto: vale sempre a última leitura.
  const host = d.clubs.find((x) => x.club.id === picked);
  if (d.blocked) {
    const why = <Notice kind="info"><p>{text(new ApiError(d.blocked.code as FailureCode, { fields: d.blocked.fields }))}</p></Notice>;
    // Janela fechada no meio do ano: diz quando abre, para a pessoa saber quando voltar.
    return d.blocked.code === 'window_closed' && !d.blocked.fields.includes('season_turn') && sees ? <>{why}<Opens clubId={clubId} /></> : why;
  }
  if (!d.clubs.length) return <Empty title={t('loan.nobody')}><p>{t('loan.nobodyHint')}</p></Empty>;
  const send = async () => {
    const ok = await run(async (call) => {
      // A parte do salário mudou desde a leitura: relê para a pessoa decidir com o valor certo.
      try { await call('lendPlayer', { params: { clubId, playerId: who.id }, body: { contractId: who.contractId, hostClubId: host!.club.id, subsidyCents: host!.subsidyCents } }); }
      catch (e) { if (e instanceof ApiError) await reload(); throw e; }
      await onDone();
    });
    if (ok) { say(t('loan.done', { player: who.name, club: host!.club.name, day: i18n.day(d.startsOn) })); onClose(); }
  };
  return (
    <>
      <p>{t('loan.explain', { from: i18n.day(d.startsOn), to: i18n.day(d.endsOn) })}</p>
      <SquadFloor clubId={clubId} contractId={who.contractId} />
      <fieldset className="hosts"><legend>{t('loan.where')}</legend>{d.clubs.map((x) => (
        <label key={x.club.id}>
          <input type="radio" name="host" value={x.club.id} checked={picked === x.club.id} disabled={!d.canManage} onChange={() => { pick(x.club.id); clear(); }} />
          <span><ClubName club={x.club} /><strong data-role={x.role}>{t(`loan.role.${x.role}`)}</strong><span className="hint">{x.subsidyCents === '0' ? t('loan.free') : t('loan.pays', { value: i18n.money(x.subsidyCents) })}</span></span>
        </label>
      ))}</fieldset>
      <Failure error={error} />
      <p className="hint">{t('loan.recallHint')}{d.clubs.some((x) => x.subsidyCents !== '0') && ` ${t('loan.noRefund')}`}</p>
      {d.canManage && <div className="actions"><Button kind="primary" busy={busy} disabled={!host} onClick={() => void send()}>{host ? t('loan.confirm', { club: host.club.name }) : t('loan.choose')}</Button></div>}
    </>
  );
}

/** O servidor recusa quem deixaria a equipe abaixo do mínimo: dito antes de confirmar, com os dois números. */
export function SquadFloor({ clubId, contractId }: { clubId: string; contractId: string }) {
  const { i18n: { t } } = useUi();
  const squad = useQuery('getClubContracts', { params: { clubId } }).data, floors = useQuery('getSeasonPreview', { params: { clubId } }).data;
  const me = squad?.contracts.find((c) => c.contractId === contractId), floor = floors?.teams.find((x) => x.category === me?.category);
  if (!squad || !me || !floor || me.loanedFrom) return null;
  const own = squad.contracts.filter((c) => c.category === me.category && !c.loanedFrom && c.startsOn <= squad.currentDay);
  // Quantos goleiros a equipe exige: a regra é a mesma do servidor, que só o número de atletas publica.
  const keepers = own.filter((c) => c.player.position === 'GK').length;
  if (own.length <= floor.minimum) return <Notice kind="info"><p>{t('floor.squad', { min: floor.minimum, n: own.length })}</p></Notice>;
  if (me.player.position === 'GK' && keepers <= KEEPERS) return <Notice kind="info"><p>{t('floor.keepers', { min: KEEPERS, n: keepers })}</p></Notice>;
  return null;
}
const KEEPERS = 2;


/** Clubes que receberiam o atleta, com o papel e a parte do salário que cada um deixa para o dono. */
export function LendDialog({ clubId, who, onDone, onClose }: { clubId: string; who: Lent; onDone: () => Promise<unknown>; onClose: () => void }) {
  const { i18n: { t } } = useUi();
  const query = useQuery('getLoanOptions', { params: { clubId, playerId: who.id } });
  return <Dialog title={t('loan.title', { player: who.name })} onClose={onClose}><Loaded query={query}>{(d) => <Hosts clubId={clubId} who={who} d={d} reload={query.reload} onDone={onDone} onClose={onClose} />}</Loaded></Dialog>;
}
export function LendButton({ clubId, who, onDone }: { clubId: string; who: Lent; onDone: () => Promise<unknown> }) {
  const { i18n: { t } } = useUi();
  const [open, set] = useState(false);
  return <><Button onClick={() => set(true)}>{t('loan.action')}</Button>{open && <LendDialog clubId={clubId} who={who} onDone={onDone} onClose={() => set(false)} />}</>;
}

function Recall({ clubId, x, onDone, onClose }: { clubId: string; x: Loan; onDone: () => Promise<unknown>; onClose: () => void }) {
  const { i18n, say } = useUi();
  const { t } = i18n;
  const { busy, error, run } = useAction();
  const confirm = async () => {
    if (await run(async (call) => { await call('recallPlayer', { params: { clubId, playerId: x.player.id }, body: { loanId: x.loanId } }); await onDone(); })) { say(t('loan.recalled', { player: x.player.name })); onClose(); }
  };
  return <Confirm title={t('loan.recallTitle', { player: x.player.name })} action={t('loan.recall')} busy={busy} error={error} onConfirm={() => void confirm()} onClose={onClose}><p>{t('loan.recallText')}</p><p>{t('loan.recallWage', { value: i18n.price(x.wageCentsMonth) })}{x.recall && x.recall.forfeitCents !== '0' && ` ${t('loan.recallLost', { value: i18n.price(x.recall.forfeitCents) })}`}</p></Confirm>;
}

/** Onde joga, quanto jogou e evoluiu lá, até quando fica e, quando dá, o botão de chamar de volta. */
function LoanFacts({ x, d, onRecall }: { x: Loan; d: Loans; onRecall: (x: Loan) => void }) {
  const { i18n } = useUi();
  const { t } = i18n;
  // O dia em que pode voltar conta o de amanhã; sem janela aberta, o servidor recusa.
  const can = d.canManage && !x.recalled && x.recall !== null && !x.recall.blocked;
  const why = d.canManage && !x.recalled ? x.recall?.blocked?.code : undefined;
  const months = x.months.filter((m) => m.games > 0 || m.matches > 0).reverse().slice(0, 3);
  return (
    <>
      <p className="loan-at"><ClubName club={x.host} /> <span className="hint">{t(`loan.role.${x.role}`)}</span></p>
      <dl className="prospect-facts">
        <div><dt>{t('loan.minutes')}</dt><dd>{i18n.number(x.minutes)} <span className="hint">{t('loan.matches', { n: x.matches })}</span></dd></div>
        <div><dt>{t('development.level')}</dt><dd>{i18n.number(Math.round(x.level))}</dd></div>
        <div><dt>{t('loan.growth')}</dt><dd>{i18n.signed(x.growth)}</dd></div>
      </dl>
      {x.injured && <p className="hint out">{t('injury.injured')}</p>}
      {x.warning && <p className="loan-warning" role="status">{t(`loan.warning.${x.warning}`)}</p>}
      {months.length > 0 && <ul className="loan-months" aria-label={t('loan.months')}>{months.map((m) => (
        <li key={m.month}><strong>{i18n.month(m.month.length === 7 ? `${m.month}-01` : m.month)}</strong> <span>{t('loan.monthPlayed', { matches: m.matches, games: m.games, minutes: i18n.number(m.minutes) })}{m.rating !== null && `, ${t('loan.monthRating', { n: i18n.number(Math.round(m.rating * 10) / 10) })}`}, {t('loan.monthGrowth', { n: i18n.signed(m.growth) })}</span></li>
      ))}</ul>}
      <div className="prospect-end">
        <p className="hint">{x.state === 'agreed' ? t('loan.starts', { day: i18n.day(x.startsOn) }) : x.state === 'ended' ? t('loan.ended', { day: i18n.day(x.endsOn) }) : x.recalled ? t('loan.recalled', { player: x.player.name }) : t('loan.until', { day: i18n.day(x.endsOn) })}{why && ` ${why === 'too_soon' ? t('loan.recallFrom', { day: i18n.day(x.recallFrom) }) : why === 'squad_limit' ? t('loan.recallFull') : t('loan.recallWindow')}`}</p>
        {can && <Button aria-label={`${t('loan.recall')}: ${x.player.name}`} onClick={() => onRecall(x)}>{t('loan.recall')}</Button>}
      </div>
    </>
  );
}

/** Na página do atleta: se é meu e está emprestado, diz isso no lugar de oferecer proposta pelo próprio atleta. */
export function OwnLoan({ clubId, playerId, onChange, children }: { clubId: string; playerId: string; onChange: () => Promise<unknown>; children?: ReactNode }) {
  const { i18n: { t } } = useUi();
  const query = useQuery('getClubLoans', { params: { clubId } }, WORLD_REFRESH), [back, bring] = useState<Loan | null>(null), d = query.data;
  if (!d) return query.error ? <>{children}</> : null;
  const x = d.loans.find((l) => l.player.id === playerId && l.state !== 'ended');
  if (!x) return <>{children}</>;
  const done = async () => { await Promise.all([query.reload(), onChange()]); };
  return <Panel title={t('loan.own')}><div className="own-loan"><LoanFacts x={x} d={d} onRecall={bring} /></div>{back && <Recall clubId={clubId} x={back} onDone={done} onClose={() => bring(null)} />}</Panel>;
}

function Answer({ clubId, x, yes, onDone, onClose }: { clubId: string; x: Ask; yes: boolean; onDone: () => Promise<unknown>; onClose: () => void }) {
  const { i18n, say } = useUi();
  const { t } = i18n;
  const { busy, error, run } = useAction(), who = { player: x.player.name, club: x.host.name };
  const confirm = async () => {
    const params = { clubId, playerId: x.player.id };
    const ok = await run(async (call) => {
      // Recusado pelo servidor, o pedido pode ter vencido ou mudado: relê a lista por trás do diálogo.
      try { await (yes ? call('lendPlayer', { params, body: { contractId: x.contractId, hostClubId: x.host.id, subsidyCents: x.subsidyCents } }) : call('declineLoan', { params, body: { requestId: x.requestId } })); }
      catch (e) { if (e instanceof ApiError) await onDone(); throw e; }
      await onDone();
    });
    if (ok) { say(yes ? t('loan.done', { ...who, day: i18n.day(x.startsOn) }) : t('loan.declined', who)); onClose(); }
  };
  return (
    <Confirm title={t(yes ? 'loan.acceptTitle' : 'loan.declineTitle', who)} action={t(yes ? 'loan.accept' : 'loan.decline')} busy={busy} error={error} onConfirm={() => void confirm()} onClose={onClose}>
      {yes ? <><p>{t('loan.explain', { from: i18n.day(x.startsOn), to: i18n.day(x.endsOn) })}</p>{x.subsidyCents !== '0' && <p>{t('loan.pays', { value: i18n.money(x.subsidyCents) })} {t('loan.noRefund')}</p>}<p>{t('loan.recallHint')}</p></> : <p>{t('loan.declineText')}</p>}
    </Confirm>
  );
}

/** Clubes que pediram um atleta meu. Sem pedido, não ocupa a tela. */
export function LoanRequests({ clubId, onChange }: { clubId: string; onChange?: () => Promise<unknown> }) {
  const { i18n } = useUi();
  const { t } = i18n;
  const look = useClubLook(), query = useQuery('getClubLoans', { params: { clubId } }, WORLD_REFRESH), [answer, set] = useState<{ x: Ask; yes: boolean } | null>(null), d = query.data;
  const done = async () => { await Promise.all([query.reload(), onChange?.()]); };
  if (!d?.requests.length && !answer) return null;
  return (
    <Panel title={t('loan.requests')}>
      <ul className="prospects">{d?.requests.map((x) => (
        <li key={x.requestId} className="prospect">
          <div className="prospect-who">
            <Jersey id={x.player.id} name={x.player.name} club={look} keeper={x.player.position === 'GK'} />
            <div><h3><Link to={href.player(x.player.id)}>{x.player.name}</Link></h3><p><Position code={x.player.position} /> {t('academy.who', { age: x.player.age, team: i18n.code('academy.step', x.category) })}</p></div>
          </div>
          <p className="loan-at"><ClubName club={x.host} /> <span className="hint">{t(`loan.role.${x.role}`)}</span></p>
          <p className="prospect-say">{t('loan.wants', { from: i18n.day(x.startsOn), to: i18n.day(x.endsOn) })} {x.subsidyCents === '0' ? t('loan.free') : `${t('loan.saves', { value: i18n.money(x.hostPaysCentsMonth) })} ${t('loan.pays', { value: i18n.money(x.subsidyCents) })}`}</p>
          <p className="hint">{t('loan.answerBy', { day: i18n.day(x.answerUntil) })}</p>
          {d.canManage && <div className="actions"><Button kind="primary" aria-label={`${t('loan.accept')}: ${x.player.name}, ${x.host.name}`} onClick={() => set({ x, yes: true })}>{t('loan.accept')}</Button><Button aria-label={`${t('loan.decline')}: ${x.player.name}, ${x.host.name}`} onClick={() => set({ x, yes: false })}>{t('loan.decline')}</Button></div>}
        </li>
      ))}</ul>
      {answer && <Answer clubId={clubId} x={answer.x} yes={answer.yes} onDone={done} onClose={() => set(null)} />}
    </Panel>
  );
}

/** Quem está emprestado neste ano, quanto joga e quanto evoluiu lá fora. */
export function LoansPanel({ clubId, onChange, quiet }: { clubId: string; onChange?: () => Promise<unknown>; /** Sem empréstimos no ano, não ocupa a tela. */ quiet?: boolean }) {
  const { i18n } = useUi();
  const { t } = i18n;
  const look = useClubLook(), query = useQuery('getClubLoans', { params: { clubId } }, WORLD_REFRESH), [back, bring] = useState<Loan | null>(null);
  if (quiet && !query.data?.loans.length) return null;
  const done = async () => { await Promise.all([query.reload(), onChange?.()]); };
  return (
    <Panel title={t('loan.panel')}>
      <Loaded query={query}>{(d) => (!d.loans.length ? <Empty title={t('loan.none')}><p>{t('loan.noneHint')}</p></Empty> : (
        <ul className="prospects">{d.loans.map((x) => {
          return (
            <Fold key={x.loanId} name={x.player.name} head={
              <div className="prospect-who">
                <Jersey id={x.player.id} name={x.player.name} club={x.state === 'running' ? x.host : look} keeper={x.player.position === 'GK'} />
                <div><h3><Link to={href.player(x.player.id)}>{x.player.name}</Link></h3><p><Position code={x.player.position} /> {t('academy.who', { age: x.player.age, team: i18n.code('academy.step', x.category) })}</p></div>
              </div>}
              line={<><strong>{t('academy.levelNow', { n: Math.round(x.level) })}</strong><span>{x.host.name}</span><span>{t('loan.line', { matches: x.matches, minutes: i18n.number(x.minutes) })}</span></>}
              flags={[x.injured && { kind: 'injury', text: t('squad.flag.injury') }, x.warning && { kind: 'warning', text: t(`loan.flag.${x.warning}`) }]}>
              <LoanFacts x={x} d={d} onRecall={bring} />
            </Fold>
          );
        })}</ul>
      ))}</Loaded>
      {back && <Recall clubId={clubId} x={back} onDone={done} onClose={() => bring(null)} />}
    </Panel>
  );
}
