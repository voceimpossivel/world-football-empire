import type { Tx } from '../../platform/db.ts';
import { lockAccounts, openAccounts, postMany } from '../../modules/finance/contract.ts';
import { startWorks, worksOf, type NewWork } from '../../modules/infrastructure/contract.ts';
import { draw } from './economy.ts';
import { economy, financialHealth } from './finance.ts';
import { affordableWork, expansion, perSeatCost, STADIUM, wantedUpgrade, wantedWork, type Evolution } from './stadium-rules.ts';
import { shift } from './stadiums.ts';

/** Jogos em casa num ano comum, por clube: os da liga em que está, contados no calendário (há liga de turno único e liga em grupos), e uns três de copa. */
export async function homeGamesOf(tx: Tx, clubs: readonly { id: string; editionId: string | null }[]): Promise<(clubId: string) => number> {
  const { rows } = await tx.query<{ club: string; n: number }>(
    `SELECT t.club_id club, count(*)::int n FROM calendar.fixture f JOIN clubs.team t ON t.id = f.home_team_id WHERE f.edition_id = ANY($1) AND t.club_id = ANY($2) GROUP BY 1`,
    [[...new Set(clubs.flatMap((c) => c.editionId ?? []))], clubs.map((c) => c.id)]);
  const games = new Map(rows.map((r) => [r.club, r.n]));
  return (clubId) => (games.get(clubId) ?? 0) + 3;
}

const WHAT: Record<Evolution['kind'], (p: Evolution) => string> = {
  expand: (p) => `mais ${p.seats.toLocaleString('pt-BR')} lugares`, sectors: () => 'nova divisão dos lugares', services: () => 'bares, lojas e estacionamento',
  pitch: (p) => (p.surface === 'synthetic' ? 'gramado sintético' : 'gramado natural'), drainage: () => 'drenagem do campo',
};
/** Paga à vista e começa hoje. O dinheiro vira patrimônio do clube, na conta do estádio, e não despesa. Quem chama trancou as contas e conferiu o caixa. */
export async function payAndStart(tx: Tx, universeId: string, day: string, works: readonly { clubId: string; stadiumId: string; stadium: string; plan: Evolution }[]): Promise<void> {
  if (!works.length) return;
  const paid = await postMany(tx, works.map((w) => ({
    clubId: w.clubId, worldDay: day, description: `Obra em ${w.stadium}: ${WHAT[w.plan.kind](w.plan)}`, idempotencyKey: `work:${day}:${w.plan.kind}`,
    entries: [{ account: 'stadium', cents: w.plan.costCents }, { account: 'cash', cents: -w.plan.costCents }],
  })));
  if (paid.some((p) => p.replayed)) throw new Error(`stadium work of ${day} was already paid`);
  await startWorks(tx, universeId, day, works.map((w): NewWork => ({ stadiumId: w.stadiumId, clubId: w.clubId, kind: w.plan.kind, seats: w.plan.seats, closedSeats: w.plan.closedSeats, closed: w.plan.closed, sectors: w.plan.sectors, surface: w.plan.surface, level: w.plan.level, costCents: String(w.plan.costCents), readyOn: shift(day, w.plan.days) })));
}

/** No último dia do mês, depois das contas: clube da IA dono do estádio amplia a casa pequena para a torcida, ou melhora serviços e drenagem, com o dinheiro que sobra. */
export async function aiWorks(tx: Tx, u: { id: string; seed: string }, day: string): Promise<void> {
  const { clubs, grounds: g } = await economy(tx, u.id, day, false), busy = new Set((await worksOf(tx, u.id)).map((w) => w.stadiumId)), ideas = [];
  const thinking = [];
  for (const h of g.homes.values()) {
    const c = clubs.get(h.clubId)!;
    if (h.control === 'ai' && h.tenure === 'owner' && !busy.has(h.stadiumId) && c.capacity && draw(`${u.seed}:obra:${day}:${c.name}`) < STADIUM.workChance) thinking.push({ c, stadium: g.stadiums.get(h.stadiumId)! });
  }
  const games = await homeGamesOf(tx, thinking.map((x) => x.c));
  for (const { c, stadium } of thinking) {
    if (busy.has(stadium.id)) continue;
    const seats = wantedWork(c, games(c.id));
    busy.add(stadium.id);
    ideas.push({ c, stadium, seats });
  }
  if (!ideas.length) return;
  const ids = ideas.map((i) => i.c.id);
  await openAccounts(tx, ids);
  await lockAccounts(tx, ids);
  const health = await financialHealth(tx, ids);
  await payAndStart(tx, u.id, day, ideas.flatMap(({ c, stadium, seats }) => {
    const f = health.get(c.id)!, base = Number(f.baseCents);
    // Empréstimo antigo quase todo clube tem; conta em atraso, acordo ou empréstimo pesado vem antes de obra.
    if (f.recovery || f.payablesCents || f.settlementCents || Number(f.loansCents) > base * STADIUM.workLoans) return [];
    const spare = Number(f.cashCents) - base * STADIUM.workReserve;
    const perSeat = perSeatCost(c, games(c.id));
    const most = seats ? affordableWork(c.capacity!, seats, c.market, spare, perSeat) : 0;
    const plan = most ? expansion(c.capacity!, most, c.market, perSeat) : wantedUpgrade(c, games(c.id), stadium.drainage, spare);
    return plan ? [{ clubId: c.id, stadiumId: stadium.id, stadium: stadium.name, plan }] : [];
  }));
}
