import type { Tx } from '../../platform/db.ts';
import { lockAccounts, openAccounts, postMany } from '../../modules/finance/contract.ts';
import { closeSellOn, recordSellOn, recordStake, sellOnsFor, stakedSince, type SellOn } from '../../modules/transfers/contract.ts';
import { Rng } from '../universe/rng.ts';
import { buyerOf, study, type Market } from './market.ts';
import { observe, purse, resaleOdds, SELL_ON, value, type MarketClub, type MarketPlayer } from './market-rules.ts';
import { compareText, seedOf } from './season-plan.ts';

/**
 * Fatias dos direitos econômicos: só entre clubes, sobre o valor todo da próxima venda. O preço é o que a fatia deve render: valor de mercado vezes a
 * chance de revenda pela idade. Quem vende ao computador leva um pouco menos, quem compra dele paga um pouco mais: ir e voltar nunca dá lucro.
 * most: soma máxima em mãos de outros. Tudo é escolha nossa, sem fonte de fora.
 */
export const STAKES = { shares: [10, 20, 30] as const, most: 50, maxAge: 30, bid: .9, ask: 1.2, aiChance: .04, aiShare: 20 } as const;
export type StakeAction = 'sell' | 'buy_back' | 'buy' | 'sell_back';
export type Refusal = 'not_for_sale' | 'no_buyer' | 'no_cash' | 'friend' | 'done_this_season' | 'limit';
export interface Option { action: StakeAction; pct: number; priceCents: bigint; /** O outro clube; nulo se ninguém quer. */ clubId: string | null; refusal: Refusal | null; /** A cláusula que se desfaz. */ sellOnId?: string }

const thousands = (cents: number): bigint => BigInt(Math.max(100_000, Math.round(cents / 100_000) * 100_000));
/** Quanto a fatia vale aos olhos de um observador que não é clube nenhum. A cláusula sobre o lucro vale a metade. */
export function stakeValue(m: Pick<Market, 'seed' | 'year' | 'rate'>, p: MarketPlayer, pct: number, profit = false): number {
  const { low, high } = observe(m.seed, { name: '', country: p.country }, p, m.year);
  return value(m.rate, (low + high) / 2, p.seasonAge, p.position) * resaleOdds(p.seasonAge) * pct / 100 * (profit ? .5 : 1);
}
/** O que o clube tem para gastar numa fatia: o mesmo bolso de uma contratação. */
const pocket = (m: Market, id: string): number => Math.min(purse(buyerOf(m, id)), m.money.get(id)!.cash);
/** Clube do computador que compraria esta fatia hoje: com bolso, de preferência do mesmo país; a ordem sai da semente do mundo. */
async function backer(tx: Tx, m: Market, p: MarketPlayer, owner: string, price: bigint): Promise<string | null> {
  const order = (c: MarketClub): number => seedOf(m.seed, `stake-${m.day}`, `${p.key}/${c.name}`);
  const home = m.clubs.get(owner)!.country;
  const few = [...m.clubs.values()].filter((c) => c.control === 'ai' && c.id !== owner && !c.recovering && ['buyer', 'investor', 'traditional'].includes(c.profile))
    .sort((a, b) => Number(b.country === home) - Number(a.country === home) || order(a) - order(b) || compareText(a.name, b.name)).slice(0, 12);
  await study(tx, m, few.map((c) => c.id));
  return few.find((c) => pocket(m, c.id) >= Number(price))?.id ?? null;
}

/** O que o clube pode fazer hoje com as fatias deste atleta. */
export async function stakeOptions(tx: Tx, m: Market, clubId: string, playerId: string): Promise<Option[]> {
  const p = m.players.get(playerId);
  if (!p) return [];
  const owner = p.clubId;
  // Quem acabou de mudar de clube só divide o passe depois de o contrato novo valer.
  const settled = (await tx.query('SELECT 1 FROM contracts.contract WHERE player_id = $1 AND club_id = $2 AND period @> $3::date', [playerId, owner, m.day])).rowCount === 1;
  if (!settled) return [];
  const live = await sellOnsFor(tx, playerId, owner), taken = live.reduce((n, s) => n + s.pct, 0);
  const done = await stakedSince(tx, playerId, m.year);
  await study(tx, m, [...new Set([clubId, owner, ...live.map((s) => s.creditorClubId)])]);
  const friend = (id: string): boolean => m.clubs.get(id)!.control === 'human';
  const closed = (o: Option, refusal: Refusal | null): Option => ({ ...o, refusal: done ? 'done_this_season' : refusal });
  const out: Option[] = [];
  const back = async (action: 'buy_back' | 'sell_back', s: SellOn) => {
    const other = action === 'buy_back' ? s.creditorClubId : owner;
    const priceCents = thousands(stakeValue(m, p, s.pct, s.baseCents !== null) * (action === 'buy_back' ? STAKES.ask : STAKES.bid));
    const payer = action === 'buy_back' ? clubId : owner;
    out.push(closed({ action, pct: s.pct, priceCents, clubId: other, refusal: null, sellOnId: s.id },
      friend(other) ? 'friend' : (action === 'buy_back' ? m.money.get(payer)!.cash : pocket(m, payer)) < Number(priceCents) ? 'no_cash' : null));
  };
  if (owner === clubId) {
    for (const s of live) await back('buy_back', s);
    if (p.seasonAge <= STAKES.maxAge) for (const pct of STAKES.shares) {
      const priceCents = thousands(stakeValue(m, p, pct) * STAKES.bid);
      const buyer = taken + pct > STAKES.most || done ? null : await backer(tx, m, p, owner, priceCents);
      out.push(closed({ action: 'sell', pct, priceCents, clubId: buyer, refusal: null }, taken + pct > STAKES.most ? 'limit' : buyer ? null : 'no_buyer'));
    }
    return out;
  }
  for (const s of live.filter((x) => x.creditorClubId === clubId)) await back('sell_back', s);
  if (p.seasonAge <= STAKES.maxAge) for (const pct of STAKES.shares) {
    const priceCents = thousands(stakeValue(m, p, pct) * STAKES.ask), o = m.clubs.get(owner)!;
    out.push(closed({ action: 'buy', pct, priceCents, clubId: owner, refusal: null },
      friend(owner) ? 'friend' : taken + pct > STAKES.most ? 'limit' : !(o.recovering || SELL_ON.keeps.includes(o.profile)) ? 'not_for_sale' : m.money.get(clubId)!.cash < Number(priceCents) ? 'no_cash' : null));
  }
  return out;
}

/** Fecha o negócio de uma opção sem recusa: dinheiro hoje, e a cláusula nasce ou se desfaz. */
export async function dealStake(tx: Tx, m: Market, clubId: string, playerId: string, o: Option): Promise<void> {
  const p = m.players.get(playerId)!, owner = p.clubId;
  const holder = o.action === 'sell' || o.action === 'buy_back' ? o.clubId! : clubId, selling = o.action === 'sell' || o.action === 'buy';
  // Vendendo a fatia, o outro clube paga ao dono; recomprando, o dono paga a ele.
  const [payer, receiver] = selling ? [holder, owner] : [owner, holder];
  const ids = [owner, holder].sort((a, b) => a.length - b.length || compareText(a, b));
  await openAccounts(tx, ids);
  await lockAccounts(tx, ids);
  const names = new Map(ids.map((id) => [id, m.clubs.get(id)!.name]));
  const what = `${selling ? 'Fatia' : 'Recompra de fatia'} de ${o.pct}% do passe: ${p.name}`, idempotencyKey = `stake:${m.year}:${p.key}`;
  const [paid, received] = await postMany(tx, [
    { clubId: payer, worldDay: m.day, description: `${what}, ao ${names.get(receiver)}`, idempotencyKey, entries: [{ account: 'player_purchases', cents: o.priceCents }, { account: 'cash', cents: -o.priceCents }] },
    { clubId: receiver, worldDay: m.day, description: `${what}, do ${names.get(payer)}`, idempotencyKey, entries: [{ account: 'cash', cents: o.priceCents }, { account: 'player_sales', cents: -o.priceCents }] },
  ]);
  if (paid!.replayed || received!.replayed) throw new Error(`stake ${idempotencyKey} was already paid`);
  const stakeId = await recordStake(tx, { universeId: m.universeId, playerId, ownerClubId: owner, holderClubId: holder, kind: selling ? 'sold' : 'returned', pct: o.pct, priceCents: o.priceCents, season: m.year, on: m.day,
    ownerTransactionId: (payer === owner ? paid : received)!.id, holderTransactionId: (payer === holder ? paid : received)!.id });
  if (selling) await recordSellOn(tx, { universeId: m.universeId, playerId, debtorClubId: owner, creditorClubId: holder, pct: o.pct, stakeId, on: m.day });
  else await closeSellOn(tx, m.universeId, o.sellOnId!, stakeId);
  for (const [id, sign] of [[payer, -1], [receiver, 1]] as const) { const x = m.money.get(id); if (x) x.cash += sign * Number(o.priceCents); }
}

/** Entre clubes do computador: quem vive de formar e está com pouco caixa vende, de vez em quando, uma fatia do melhor jovem. */
export async function aiStakes(tx: Tx, m: Market, looking: readonly MarketClub[]): Promise<number> {
  let made = 0;
  for (const c of [...looking].sort((a, b) => compareText(a.name, b.name))) {
    if (!SELL_ON.keeps.includes(c.profile) || !new Rng(`${m.seed}/stake/${m.day}/${c.name}`).chance(STAKES.aiChance)) continue;
    await study(tx, m, [c.id]);
    const money = m.money.get(c.id)!;
    if (!c.recovering && money.cash >= 4 * money.payroll) continue;
    const young = (m.squads.get(c.id) ?? []).filter((p) => p.category === 'men_first' && p.age >= 18 && p.seasonAge <= SELL_ON.maxAge && !p.moved).sort((a, b) => b.level - a.level || compareText(a.key, b.key))[0];
    if (!young) continue;
    const o = (await stakeOptions(tx, m, c.id, young.id)).find((x) => x.action === 'sell' && x.pct === STAKES.aiShare && !x.refusal);
    if (o) { await dealStake(tx, m, c.id, young.id, o); made++; }
  }
  return made;
}
