import type { Routes } from '../api/v1.gen.ts';
import { useUi } from '../app/context.tsx';
import { Notice, Panel } from '../ui/kit.tsx';

type Health = Routes['getClubFinance']['response']['health'];

/** Pontos-base ao ano, como o servidor manda: 1200 é 12%. */
const rate = (bp: number) => bp / 10_000;

function Facts({ rows }: { rows: readonly (readonly [string, string])[] }) {
  return <dl className="facts">{rows.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>;
}

/** Situação financeira segundo as regras do servidor: folha que cabe no clube, aviso de atraso e plano de recuperação. */
/** Na tela de finanças a folha já aparece no alto; ali o painel só traz o que é novo e números curtos. */
export function HealthPanel({ health: h, inFinance = false }: { health: Health; inFinance?: boolean }) {
  const { i18n } = useUi();
  const { t, day, percent } = i18n;
  const money = inFinance ? i18n.short : i18n.money;
  const wageRows: [string, string][] = inFinance ? [] : [[t('health.wages'), money(h.wagesCentsMonth)], [t('health.sustainable'), money(h.sustainableWagesCentsMonth)]];
  const over = BigInt(h.wagesCentsMonth) > BigInt(h.sustainableWagesCentsMonth), a = h.agreement, d = h.distress;
  return (
    <Panel title={t('health.title')}>
      <p><strong>{t(`health.${h.status}`)}</strong></p>
      {d && !a && <Notice kind="error"><p>{t('health.distressHint', { since: day(d.since), arrears: money(d.arrearsCents), rate: percent(rate(d.interestBp)) })}{d.agreementFrom && ` ${t('health.agreementAhead', { day: day(d.agreementFrom), value: money(d.agreementAboveCents) })}`}</p></Notice>}
      {a && <Notice kind={BigInt(a.overdueCents) > 0n ? 'error' : 'info'}><p>{t('health.agreementHint', { from: day(a.startedOn), to: day(a.endsOn) })}{!a.canBuyPlayers && ` ${t('health.noBuying')}`}{!a.canBorrow && ` ${t('health.noLoans')}`}</p></Notice>}
      <Facts rows={[
        ...wageRows,
        ...(a ? [[t('health.total'), money(a.totalCents)], [t('health.discount'), money(a.discountCents)], [t('health.remaining'), money(a.remainingCents)], [t('health.dueNext'), money(a.dueNextCents)], [t('health.overdue'), money(a.overdueCents)],
          [t('health.breaks'), money(a.breaksAboveCents)], [t('health.installments'), t('health.installmentsOf', { n: a.installments, value: money(a.installmentCents) })], [t('health.grace'), t('health.months', { n: a.graceMonths })], [t('health.interest'), percent(rate(a.interestBp))]] as const : []),
      ]} />
      <p className="hint">{t(over ? 'health.over' : 'health.within')}</p>
      {h.pastAgreements.length > 0 && <><h3>{t('health.past')}</h3><ul>{h.pastAgreements.map((p) => <li key={p.startedOn}>{t(`health.${p.outcome}`, { from: day(p.startedOn), to: day(p.endedOn), value: money(p.discountCents) })}</li>)}</ul></>}
    </Panel>
  );
}
