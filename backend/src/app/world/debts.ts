import type { Tx } from '../../platform/db.ts';
import { publishMany, type NewEvent } from '../../platform/events.ts';
import { endRecovery, interestInDistress, recoveries, startRecovery, type Recovery } from '../../modules/finance/contract.ts';
import { dealState, newDeal, RECOVERY } from './economy.ts';

/** Meses desde o ano zero: a conta de prazos não depende de quantos dias o mês tem. */
const month = (day: string): number => Number(day.slice(0, 4)) * 12 + Number(day.slice(5, 7)) - 1;
const lastDay = (n: number): string => new Date(Date.UTC(Math.floor(n / 12), n % 12 + 1, 0)).toISOString().slice(0, 10);
export const monthsBetween = (from: string, to: string): number => month(to) - month(from);

/** Primeiro fechamento em que um clube em aperto pode entrar em acordo, se as contas continuarem em atraso. */
export function recoveryDay(distressSince: string, past: readonly Recovery[]): string {
  const broken = past.findLast((r) => r.outcome === 'broken');
  return lastDay(Math.max(month(distressSince) + RECOVERY.afterMonths, broken ? month(broken.endedOn!) + RECOVERY.waitMonths : 0));
}
/** Atraso a partir do qual há acordo: um mês da receita que ampara o crédito. */
export const recoveryThreshold = (base: bigint): bigint => base / 12n;

/** Um clube depois de fechado o mês. since é o início do aperto, contando o que começou hoje; base, a receita que ampara crédito e folha. */
export interface MonthEnd { clubId: string; loans: bigint; payables: bigint; settlement: bigint; base: bigint; before: string | null; /** Tinha acordo em curso antes do fechamento. */ inDeal: boolean }

/** Encerra, rompe e abre acordos, e avisa de quem entrou em aperto, de quem saiu e de quem está a caminho de um acordo. Mesmas regras para todos os clubes. */
export async function reviewDebts(tx: Tx, universeId: string, day: string, clubs: readonly MonthEnd[]): Promise<void> {
  const watched = clubs.filter((c) => c.before || c.payables > 0n || c.inDeal);
  if (!watched.length) return;
  const ids = watched.map((c) => c.clubId), all = await recoveries(tx, ids), interest = await interestInDistress(tx, ids), events: NewEvent[] = [];
  const tell = (what: string, clubId: string, since: string, data: Record<string, unknown>) =>
    events.push({ type: `finance.${what}`, version: 1, source: 'finance', universeId, dedupeKey: `${what}:${clubId}:${since}`, data: { clubId, since, ...data } });
  for (const c of watched) {
    const past = all.filter((r) => r.clubId === c.clubId), open = past.find((r) => !r.endedOn);
    const state = open && dealState(open, monthsBetween(open.since, day), c.settlement);
    if (open && state !== 'running') await endRecovery(tx, universeId, open, day, c.settlement);
    const since = c.before ?? (c.payables > 0n || state === 'broken' ? day : null);
    if (!since) continue;
    if (!c.before) tell('distress_started', c.clubId, since, { arrearsCents: String(state === 'broken' ? c.payables + c.settlement : c.payables) });
    if (state === 'broken') continue;
    if (!c.payables) { tell('distress_ended', c.clubId, since, { until: day }); continue; }
    if (open) continue;
    const from = recoveryDay(since, past), left = monthsBetween(day, from), heavy = c.payables > recoveryThreshold(c.base);
    if (left <= 0 && heavy) {
      const again = past.some((r) => r.discount > 0n && monthsBetween(r.since, day) < RECOVERY.discountEveryYears * 12);
      const deal = newDeal({ cash: 0n, loans: c.loans, payables: c.payables }, c.base, interest.get(c.clubId) ?? 0n, again);
      await startRecovery(tx, { universeId, clubId: c.clubId, distressSince: since, on: day, ...deal });
      tell('distress_ended', c.clubId, since, { until: day });
    } else if (left <= RECOVERY.warnMonths && heavy) tell('recovery_warning', c.clubId, since, { expectedOn: from, arrearsCents: String(c.payables) });
  }
  await publishMany(tx, events);
}
