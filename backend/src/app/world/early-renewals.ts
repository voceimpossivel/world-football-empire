import type { Tx } from '../../platform/db.ts';
import { offersOf, recordOffer, replaceContract } from '../../modules/contracts/contract.ts';
import { currentWindow } from '../../modules/transfers/contract.ts';
import { Rng } from '../universe/rng.ts';
import { contractEnd, marketClubs, openMarket, study } from './market.ts';
import { answerDeal, DEALS, earlyRenewal, STYLE, usualWage } from './market-rules.ts';
import { ending } from './pre-contracts.ts';
import { compareText, contractYears } from './season-plan.ts';

/**
 * Do outono ao começo do inverno, antes de os outros clubes poderem procurá-los, o clube da IA renova com os titulares em último ano de contrato que
 * aceitam ficar. Um por semana, no máximo. Quem não quer renovar fica à venda (`leaving`, em market-rules.ts): vender agora vale mais que perder de graça.
 */
export const EARLY = { opens: '03-01', closes: '06-30', weekly: .4 } as const;

export async function renewalDay(tx: Tx, u: { id: string; day: string; seed: string }): Promise<number> {
  const md = u.day.slice(5), year = Number(u.day.slice(0, 4));
  if (new Date(`${u.day}T00:00:00Z`).getUTCDay() !== 1 || md < EARLY.opens || md > EARLY.closes) return 0;
  const window = await currentWindow(tx, u.id, u.day);
  if (!window) return 0;
  const clubs = await marketClubs(tx, u.id, true);
  const deciding = [...clubs.values()].filter((c) => c.control === 'ai' && !c.recovering && c.teams.has('men_first') && new Rng(`${u.seed}/renews/${u.day}/${c.name}`).chance(EARLY.weekly));
  if (!deciding.length) return 0;
  const m = await openMarket(tx, u, window, clubs), able = deciding.filter((c) => m.squads.get(c.id)!.some((p) => p.category === 'men_first' && ending(p, u.day)));
  await study(tx, m, able.map((c) => c.id));
  let done = 0;
  for (const club of able.sort((a, b) => compareText(a.name, b.name))) {
    const squad = m.squads.get(club.id)!, money = m.money.get(club.id)!;
    if (money.payables > 0) continue;
    const p = earlyRenewal({ club, squad, money, rate: m.rate, seed: m.seed, year }, squad.filter((x) => x.category === 'men_first' && ending(x, u.day)));
    if (!p) continue;
    const short = ['conservative', 'indebted'].includes(club.profile) ? 1 : 0, years = Math.max(1, new Rng(`${u.seed}/renewal/${year}/${club.name}:${p.key}`).int(...contractYears('men_first', p.seasonAge + 1)) - short);
    const usual = usualWage(squad, 'men_first', p.level, p.seasonAge), offer = Math.round(usual / 1000) * 1000, a = answerDeal(m.seed, year, p, club, squad, club, usual, offer, years);
    const wage = a.ok ? offer : a.asks?.wage ?? Infinity;
    // A folha só cresce até onde o clube aguenta; quem não cabe espera a virada, como antes.
    if (wage > 1.15 * offer || money.payroll - p.wage + wage > Math.max(money.payroll, money.suggested)) continue;
    const old = (await tx.query<{ id: string }>('SELECT id FROM contracts.contract WHERE player_id = $1 AND club_id = $2 AND period @> $3::date AND lower(period) < $3::date', [p.id, club.id, m.tomorrow])).rows[0];
    const past = (await offersOf(tx, club.id, [p.id], u.day)).filter((o) => o.kind === 'renewal');
    if (!old || past.length >= DEALS.offersPerMonth || past.some((o) => o.outcome === 'accepted')) continue;
    const until = contractEnd(year + 1, years), wageCentsMonth = String(wage);
    await recordOffer(tx, {
      universeId: u.id, clubId: club.id, playerId: p.id, kind: 'renewal', madeOn: u.day, attempt: past.length + 1, contractId: old.id, category: 'men_first',
      oldWageCentsMonth: String(p.wage), wageCentsMonth, contractUntil: until, outcome: 'accepted', reason: null, askedWageCentsMonth: null, askedUntil: null,
    });
    await replaceContract(tx, { universeId: u.id, playerId: p.id, from: club.id, to: club.id, on: m.tomorrow, until, wageCentsMonth });
    done++;
  }
  return done;
}
