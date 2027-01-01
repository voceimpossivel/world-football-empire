import type { Tx } from '../platform/db.ts';
import { balances, earned, recoveries } from '../modules/finance/contract.ts';
import { monthlyWages } from '../modules/contracts/contract.ts';
import { installmentTotals, talkingWages } from '../modules/transfers/contract.ts';
import { monthsBetween, recoveryDay, recoveryThreshold } from './world/debts.ts';
import { RECOVERY, RULES, scheduled } from './world/economy.ts';
import { financialHealth } from './world/finance.ts';

/** A folha já comprometida: a de amanhã, com quem se contratou hoje, mais os atletas em conversa com o preço acertado. */
export async function committedWages(tx: Tx, clubId: string, today: string): Promise<bigint> {
  const tomorrow = new Date(Date.parse(`${today}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
  return ((await monthlyWages(tx, [clubId], tomorrow)).get(clubId) ?? 0n) + (await talkingWages(tx, clubId));
}

/** Situação financeira do clube, com o plano em curso ou o aviso do que vem. As contas são as mesmas do fechamento do mês. */
export async function clubHealth(tx: Tx, clubId: string, today: string) {
  const all = await recoveries(tx, [clubId]), h = (await financialHealth(tx, [clubId])).get(clubId)!, deal = h.recovery;
  const pastAgreements = all.filter((r) => r.endedOn).reverse().map((r) => ({ startedOn: r.since, endedOn: r.endedOn!, outcome: r.outcome!, discountCents: String(r.discount) }));
  // O mês corrente ainda não fechou: a última parcela que venceu é a do mês passado.
  const closed = deal ? Math.max(0, monthsBetween(deal.since, today) - 1) : 0, max = (a: bigint, b: bigint) => (a > b ? a : b);
  // Venda de atleta e desconto de dívida ficam fora, como na base: não se repetem todo ano.
  const codes = (await balances(tx, clubId)).filter((a) => a.kind === 'revenue' && a.code !== 'player_sales' && a.code !== 'debt_relief').map((a) => a.code);
  const sinceJanuary = -[...(await earned(tx, clubId, `${today.slice(0, 4)}-01-01`, codes)).values()].reduce((a, b) => a + b, 0n);
  return {
    expectedRevenueCentsYear: String(h.baseCents), revenueStillDueCents: String(max(0n, h.baseCents - sinceJanuary)),
    status: deal ? 'agreement' as const : h.distressSince ? 'distress' as const : 'normal' as const,
    installments: await installmentTotals(tx, clubId, `${today.slice(0, 4)}-12-31`, new Date(Date.parse(`${today}T00:00:00Z`) + 365 * 86_400_000).toISOString().slice(0, 10)),
    wagesCentsMonth: String(await committedWages(tx, clubId, today)), sustainableWagesCentsMonth: String(h.suggestedPayrollCents),
    distress: h.distressSince ? {
      since: h.distressSince, arrearsCents: String(h.payablesCents), interestBp: Number(RULES.arrearsBp),
      agreementFrom: deal ? null : recoveryDay(h.distressSince, all), agreementAboveCents: String(recoveryThreshold(h.baseCents)),
    } : null,
    agreement: deal ? {
      startedOn: deal.since, endsOn: deal.dueOn, loansCents: String(deal.loans), arrearsCents: String(deal.arrears), discountCents: String(deal.discount), totalCents: String(deal.total),
      graceMonths: deal.graceMonths, installments: deal.months, installmentCents: String(deal.total / BigInt(deal.months)), interestBp: Number(deal.interestBp),
      remainingCents: String(h.settlementCents), dueNextCents: String(max(0n, h.settlementCents - scheduled(deal, closed + 1))),
      overdueCents: String(max(0n, h.settlementCents - scheduled(deal, closed))), breaksAboveCents: String(BigInt(RECOVERY.tolerance) * deal.total / BigInt(deal.months)),
      canBuyPlayers: false, canBorrow: false,
    } : null,
    pastAgreements,
  };
}
