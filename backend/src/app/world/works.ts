import type { Tx } from '../../platform/db.ts';
import { lockAccounts, openAccounts, postMany } from '../../modules/finance/contract.ts';
import { startWorks, worksOf, type NewWork } from '../../modules/infrastructure/contract.ts';
import { draw } from './economy.ts';
import { economy, financialHealth } from './finance.ts';
import { STADIUM, wantedWork, workPlan, type WorkPlan } from './stadium-rules.ts';
import { shift } from './stadiums.ts';

/** Jogos em casa num ano comum: os da liga e uns três de copa. */
export const homeGamesOf = (leagueClubs: number | null): number => (leagueClubs ? leagueClubs - 1 : 0) + 3;

/** Paga à vista e começa hoje. O dinheiro vira patrimônio do clube, na conta do estádio, e não despesa. Quem chama trancou as contas e conferiu o caixa. */
export async function payAndStart(tx: Tx, universeId: string, day: string, works: readonly { clubId: string; stadiumId: string; stadium: string; plan: WorkPlan }[]): Promise<void> {
  if (!works.length) return;
  const paid = await postMany(tx, works.map((w) => ({
    clubId: w.clubId, worldDay: day, description: `Obra em ${w.stadium}: mais ${w.plan.seats.toLocaleString('pt-BR')} lugares`, idempotencyKey: `work:${day}`,
    entries: [{ account: 'stadium', cents: w.plan.costCents }, { account: 'cash', cents: -w.plan.costCents }],
  })));
  if (paid.some((p) => p.replayed)) throw new Error(`stadium work of ${day} was already paid`);
  await startWorks(tx, universeId, day, works.map((w): NewWork => ({ stadiumId: w.stadiumId, clubId: w.clubId, seats: w.plan.seats, closedSeats: w.plan.closedSeats, costCents: String(w.plan.costCents), readyOn: shift(day, w.plan.days) })));
}

/** No último dia do mês, depois das contas: clube da IA dono de estádio pequeno para a torcida amplia a casa com o dinheiro que sobra. */
export async function aiWorks(tx: Tx, u: { id: string; seed: string }, day: string): Promise<void> {
  const { clubs, leagues, grounds: g } = await economy(tx, u.id, day, false), busy = new Set((await worksOf(tx, u.id)).map((w) => w.stadiumId)), ideas = [];
  for (const h of g.homes.values()) {
    const c = clubs.get(h.clubId)!;
    if (h.control !== 'ai' || h.tenure !== 'owner' || busy.has(h.stadiumId) || !c.capacity || draw(`${u.seed}:obra:${day}:${c.name}`) >= STADIUM.workChance) continue;
    const seats = wantedWork(c, homeGamesOf(c.editionId ? leagues.get(c.editionId)!.clubs.length : null));
    if (!seats) continue;
    busy.add(h.stadiumId);
    ideas.push({ clubId: c.id, stadiumId: h.stadiumId, stadium: g.stadiums.get(h.stadiumId)!.name, plan: workPlan(c.capacity, seats, c.market) });
  }
  if (!ideas.length) return;
  const ids = ideas.map((i) => i.clubId);
  await openAccounts(tx, ids);
  await lockAccounts(tx, ids);
  const health = await financialHealth(tx, ids), spare = Math.round(STADIUM.workReserve * 1000);
  await payAndStart(tx, u.id, day, ideas.filter((i) => {
    const f = health.get(i.clubId)!;
    return !f.recovery && f.debtCents === 0n && f.cashCents - i.plan.costCents >= f.baseCents * BigInt(spare) / 1000n;
  }));
}
