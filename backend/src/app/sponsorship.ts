import type { Db, Tx } from '../platform/db.ts';
import { audit } from '../platform/audit.ts';
import { AppError } from '../platform/errors.ts';
import { insertSponsorDeal, sponsorDeals, SPONSOR_PLANS, type SponsorPlan } from '../modules/finance/contract.ts';
import { clubControl, clubHeads } from '../modules/clubs/contract.ts';
import { lockClubRoles, permissionsOf } from '../modules/permissions/contract.ts';
import { lockUniverse } from '../modules/world/contract.ts';
import { inShortTx } from '../platform/db.ts';
import { mustSee, snapshot } from './reads.ts';
import { standingOf } from './world/board.ts';
import { sponsorshipYear } from './world/finance.ts';

/** Até quantos jogos de liga da temporada ainda dá para escolher. */
export const SPONSOR_WINDOW = 3;

async function read(tx: Tx, universeId: string, clubId: string, day: string, mayChoose: boolean) {
  const year = Number(day.slice(0, 4)), annual = await sponsorshipYear(tx, universeId, clubId, day);
  const deal = (await sponsorDeals(tx, [clubId])).at(-1) ?? null, current = deal?.year === year ? deal : null;
  const s = await standingOf(tx, clubId, day), open = !current && !!s && s.season === String(year) && s.played < SPONSOR_WINDOW;
  const part = (share: number): bigint => (annual * BigInt(Math.round(share * 100))) / 100n;
  const options = (Object.keys(SPONSOR_PLANS) as SponsorPlan[]).map((plan) => ({
    plan, monthlyCents: String(part(SPONSOR_PLANS[plan].fixed) / 12n), bonusCents: String(part(SPONSOR_PLANS[plan].bonus)), need: plan === 'safe' || !s ? null : plan === 'title' ? 1 : s.target,
  }));
  return {
    clubId, year, canChoose: open && mayChoose, open, options,
    chosen: current ? { plan: current.plan, need: current.plan === 'safe' ? null : current.need, bonusCents: String(current.bonusCents) } : null,
    // O resultado do último contrato que já foi decidido.
    last: deal && deal.won !== null && deal.plan !== 'safe' ? { year: deal.year, won: deal.won, bonusCents: String(deal.bonusCents) } : null,
  };
}

export const sponsorOffers = (db: Db, userId: string, clubId: string) => snapshot(db, async (tx) => {
  const c = (await clubHeads(tx, [clubId]))[0];
  if (!c) throw new AppError('club_not_found');
  await mustSee(tx, userId, c.universeId, 'club_not_found');
  const may = await permissionsOf(tx, userId, clubId);
  if (!may.includes('finance.view')) throw new AppError('forbidden');
  const day = (await tx.query<{ d: string }>('SELECT current_day::text d FROM world.universe WHERE id = $1', [c.universeId])).rows[0]!.d;
  return read(tx, c.universeId, clubId, day, may.includes('finance.post'));
});

export const chooseSponsor = (db: Db, userId: string, clubId: string, plan: SponsorPlan) => inShortTx(db, async (tx) => {
  await lockClubRoles(tx, clubId, 'use');
  const c = await clubControl(tx, clubId);
  if (!c) throw new AppError('club_not_found');
  await mustSee(tx, userId, c.universeId, 'club_not_found');
  if (!(await permissionsOf(tx, userId, clubId)).includes('finance.post')) throw new AppError('forbidden');
  const day = (await lockUniverse(tx, c.universeId)).day, now = await read(tx, c.universeId, clubId, day, true);
  if (!now.canChoose) throw new AppError('sponsor_closed');
  const o = now.options.find((x) => x.plan === plan)!;
  await insertSponsorDeal(tx, { clubId, year: now.year, plan, need: o.need ?? 1, bonusCents: BigInt(o.bonusCents), chosenOn: day });
  await audit(tx, userId, 'finance.sponsor', `club:${clubId}`, { year: now.year, plan });
  return read(tx, c.universeId, clubId, day, true);
});
