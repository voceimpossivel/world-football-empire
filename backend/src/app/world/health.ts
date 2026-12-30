import type { Tx } from '../../platform/db.ts';
import { changeReputations, exactReputations } from '../../modules/clubs/contract.ts';
import { recoveries } from '../../modules/finance/contract.ts';
import { payrollTarget } from './economy.ts';
import { financialHealth } from './finance.ts';
import { shape, turnReputations, type Season } from './reputation.ts';
import { TASTE, type Club } from './season-plan.ts';

/** Classificação final do profissional em cada clube na temporada. */
async function finals(tx: Tx, universeId: string, season: number): Promise<Map<string, Season>> {
  const { rows } = await tx.query<Season & { club: string }>(
    `SELECT t.club_id club, e.id league, c.tier, count(*) OVER (PARTITION BY e.id)::int clubs, s.position, s.outcome FROM competitions.edition e JOIN competitions.competition c ON c.id = e.competition_id
     JOIN competitions.final_standing s ON s.edition_id = e.id JOIN clubs.team t ON t.id = s.team_id
     WHERE e.universe_id = $1 AND e.season = $2 AND e.category = 'men_first' AND e.state = 'finished' AND c.tier IS NOT NULL ORDER BY t.club_id, c.tier DESC`, [universeId, String(season)]);
  return new Map(rows.map(({ club, ...s }) => [club, s]));
}

/** Leva os resultados do ano à reputação de cada clube. Chamar em 31/12, com ligas e dívidas do ano já encerradas e antes de virar a temporada. */
export async function turnReputation(tx: Tx, universeId: string, day: string): Promise<void> {
  const season = Number(day.slice(0, 4)), clubs = await exactReputations(tx, universeId), table = await finals(tx, universeId, season);
  const cups = new Map((await tx.query<{ club: string; n: number }>(
    `SELECT t.club_id club, count(*)::int n FROM competitions.edition e JOIN competitions.competition c ON c.id = e.competition_id JOIN clubs.team t ON t.id = e.champion_team_id
     WHERE e.universe_id = $1 AND e.season = $2 AND e.category = 'men_first' AND e.state = 'finished' AND c.tier IS NULL AND c.region IS NULL AND NOT c.decider AND c.format <> 'league' GROUP BY 1`, [universeId, String(season)])).rows.map((r) => [r.club, r.n]));
  const deals = await recoveries(tx, clubs.map((c) => c.clubId)), inYear = (d: string | null) => d?.startsWith(`${season}-`) ?? false;
  const countries = [...new Set(clubs.map((c) => c.countryId))];
  const changes = turnReputations(clubs.map((c) => ({
    key: c.name, country: c.countryId, before: c.exact, season: table.get(c.clubId) ?? null, cups: cups.get(c.clubId) ?? 0,
    recoveries: deals.filter((d) => d.clubId === c.clubId && inYear(d.since)).length, broken: deals.filter((d) => d.clubId === c.clubId && d.outcome === 'broken' && inYear(d.endedOn)).length,
  })), new Map(countries.map((k) => [k, shape(clubs.filter((c) => c.countryId === k).sort((a, b) => a.first - b.first).map((c) => c.first))])));
  const idOf = new Map(clubs.map((c) => [c.name, c.clubId]));
  await changeReputations(tx, universeId, season, changes.map(({ key, ...c }) => {
    const clubId = idOf.get(key)!, s = table.get(clubId);
    return { ...c, clubId, tier: s?.tier ?? null, position: s?.position ?? null };
  }));
}

/**
 * Quanto a folha que cada clube persegue na temporada nova se afasta da de referência, medida no fim da temporada reference: acompanha o
 * porte, cresce com caixa parado e encolhe até o que cabe em quem deve. No lugar de uma pessoa, o jogo não aumenta folha por ter caixa.
 */
export async function payrollFactors(tx: Tx, universeId: string, day: string, reference: string, clubs: readonly Club[]): Promise<Map<string, number>> {
  const year = Number(day.slice(0, 4)), sizes = new Map((await exactReputations(tx, universeId)).map((r) => [r.clubId, r]));
  const now = await finals(tx, universeId, year), then = reference === day ? now : await finals(tx, universeId, Number(reference.slice(0, 4)));
  const money = await financialHealth(tx, clubs.map((c) => c.id)), out = new Map<string, number>();
  for (const c of clubs) {
    const wages = (c.budget.men_first + c.budget.men_u20 + c.budget.men_u17 + (c.budget.men_u15 ?? 0)) / 100, h = money.get(c.id)!, r = sizes.get(c.id)!, s = now.get(c.id);
    if (!wages) continue;
    const tier = s ? s.tier + (s.outcome === 'relegated' ? 1 : s.outcome === 'promoted' ? -1 : 0) : null;
    const troubled = h.payablesCents > 0n || h.recovery !== null, smaller = s?.outcome === 'relegated' && s.tier === 1 ? .75 : 1;
    const target = payrollTarget(wages, { reputation: r.first / 100, tier: then.get(c.id)?.tier ?? null }, { reputation: r.exact / 100, tier, profile: c.profile }, {
      suggested: Number(h.suggestedPayrollCents) / 100 * smaller, base: Number(h.baseCents) / 100 * smaller, cash: c.control === 'human' ? 0 : Number(h.cashCents) / 100, troubled, careful: c.control === 'ai',
    });
    // Os perfis que aceitam passar da folha não podem fazê-lo devendo.
    out.set(c.id, target / wages / (troubled ? Math.max(1, TASTE[c.profile].payroll) : 1));
  }
  return out;
}
