import type { Db, Tx } from '../../platform/db.ts';

/**
 * Os três contratos: a parte fixa da receita de patrocínio e o bônus, em frações do valor de um ano. Os números são escolha do projeto:
 * o de meta passa o fixo para quem cumpre a meta mais de 43% das vezes; o de título, para quem é campeão mais de 30%.
 */
export const SPONSOR_PLANS = { safe: { fixed: 1, bonus: 0 }, goal: { fixed: .85, bonus: .35 }, title: { fixed: .7, bonus: 1 } } as const;
export type SponsorPlan = keyof typeof SPONSOR_PLANS;

export interface SponsorDeal { clubId: string; year: number; plan: SponsorPlan; need: number; bonusCents: bigint; chosenOn: string; won: boolean | null }

/** Os contratos dos clubes; open: só os que ainda esperam o fim da liga. */
export async function sponsorDeals(db: Db | Tx, clubIds: readonly string[], f: { year?: number; open?: boolean } = {}): Promise<SponsorDeal[]> {
  return (await db.query<SponsorDeal>(
    `SELECT club_id "clubId", year, plan, need, bonus_cents "bonusCents", chosen_on::text "chosenOn", won FROM finance.sponsor_deal
     WHERE club_id = ANY($1::bigint[]) AND ($2::int IS NULL OR year = $2) AND (NOT $3 OR won IS NULL) ORDER BY club_id, year`, [clubIds, f.year ?? null, f.open ?? false])).rows
    .map((r) => ({ ...r, bonusCents: BigInt(r.bonusCents) }));
}

export async function insertSponsorDeal(tx: Tx, d: Omit<SponsorDeal, 'won'>): Promise<boolean> {
  return (await tx.query(`INSERT INTO finance.sponsor_deal (club_id, year, plan, need, bonus_cents, chosen_on) VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT DO NOTHING`,
    [d.clubId, d.year, d.plan, d.need, String(d.bonusCents), d.chosenOn])).rowCount === 1;
}

export async function settleSponsorDeal(tx: Tx, clubId: string, year: number, won: boolean): Promise<void> {
  await tx.query('UPDATE finance.sponsor_deal SET won = $3 WHERE club_id = $1 AND year = $2', [clubId, year, won]);
}
