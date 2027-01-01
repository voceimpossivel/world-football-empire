import type { Tx } from '../../platform/db.ts';
import { publish } from '../../platform/events.ts';
import {
  addFamilyOffer, closeFamilyOffer, packageValue, pendingDecisions, dueFamilyOffers, FAMILY, FAMILY_ITEMS, familyCare, familyCost, familyDecides, familyOffersOf, formationDue, formationYears, premiumOf,
  investmentsOn, movePlayer, USUAL_LEVEL, type FamilyItem, type FamilyOffer, type FamilyReason,
} from '../../modules/academy/contract.ts';
import { replaceContract } from '../../modules/contracts/contract.ts';
import { balance, lockAccounts, openAccounts, postMany } from '../../modules/finance/contract.ts';
import { marketClubs, marketPlayers } from './market.ts';
import { sighted, type MarketClub, type MarketPlayer } from './market-rules.ts';
import { compareText, rngOf, seedOf, SQUAD } from './season-plan.ts';
import { homeOf } from './tryout.ts';

/** As propostas à família: o que vale para a pessoa (../families.ts) vale aqui para os clubes da IA. */
const DAY = 86_400_000;
const shift = (day: string, n: number): string => new Date(Date.parse(`${day}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10);
const yearOf = (day: string): number => Number(day.slice(0, 4));

export interface Move { playerId: string; name: string; key: string; age: number; wage: bigint; from: MarketClub; to: MarketClub }
export const forming = (p: MarketPlayer): boolean => p.age >= FAMILY.youngest && p.age <= FAMILY.oldest && p.category !== 'men_first';
export const needOf = (seed: string, p: MarketPlayer): FamilyItem => FAMILY_ITEMS[seedOf(seed, 'family-need', p.key) % FAMILY_ITEMS.length]!;
const middle = (l: readonly number[]): number => (l.length ? [...l].sort((a, b) => a - b)[Math.floor(l.length / 2)]! : 0);

/** Por que o garoto não pode vir, além da vontade da família; nulo se pode. buyerSquad: o elenco inteiro de quem propõe. */
export function barred(p: MarketPlayer, from: MarketClub, to: MarketClub, fromSquad: readonly MarketPlayer[], buyerSquad: readonly MarketPlayer[]): 'age' | 'foreign_minor' | 'no_team' | 'squad_full' | 'seller_minimum' | null {
  if (!forming(p)) return 'age';
  if (from.country !== to.country) return 'foreign_minor';
  const home = to.teams.has('men_u17') || to.teams.has('men_u20') ? homeOf(to, p.age) : null;
  if (!home || !to.teams.has(home)) return 'no_team';
  if (buyerSquad.filter((x) => x.category === home).length >= SQUAD[home].max) return 'squad_full';
  return fromSquad.filter((x) => x.category === p.category).length <= SQUAD[p.category].min ? 'seller_minimum' : null;
}

/** O que a família responde hoje. */
export async function answerOf(tx: Tx, a: { universeId: string; seed: string; day: string; p: MarketPlayer; from: MarketClub; to: MarketClub; buyerSquad: readonly MarketPlayer[]; items: readonly FamilyItem[] }) {
  const { p, from, to, day, seed } = a, care = (await familyCare(tx, [p.id])).get(p.id), invested = await investmentsOn(tx, a.universeId, day);
  const home = homeOf(to, p.age), r = rngOf(seed, `family-${yearOf(day)}`, `${p.key}/${to.name}`);
  return familyDecides({
    reputationGap: to.reputation - from.reputation, offered: a.items, kept: care?.clubId === from.id ? care.items : [], need: needOf(seed, p),
    edge: p.level - middle(a.buyerSquad.filter((x) => x.category === home).map((x) => x.level)),
    investmentHere: invested.get(from.id) ?? USUAL_LEVEL, investmentThere: invested.get(to.id) ?? USUAL_LEVEL, mood: r.gauss(),
  });
}

/** Paga indenização e pacote e muda o garoto de clube a partir de amanhã, com contrato de três temporadas pelo mesmo valor. Falso se o caixa não dá. */
export async function bring(tx: Tx, universeId: string, day: string, p: MarketPlayer, from: MarketClub, to: MarketClub, compensation: bigint, benefits: bigint): Promise<boolean> {
  await openAccounts(tx, [from.id, to.id]);
  await lockAccounts(tx, [from.id, to.id]);
  if ((await balance(tx, to.id, 'cash')) < compensation + benefits) return false;
  const key = `family:${day}:${p.key}`, tomorrow = shift(day, 1);
  const paid = await postMany(tx, [
    { clubId: from.id, worldDay: day, description: `Indenização pela formação de ${p.name}`, idempotencyKey: key, entries: [{ account: 'cash', cents: compensation }, { account: 'academy', cents: -compensation }] },
    { clubId: to.id, worldDay: day, description: `Indenização e apoio à família de ${p.name}`, idempotencyKey: key, entries: [{ account: 'academy', cents: compensation + benefits }, { account: 'cash', cents: -compensation - benefits }] },
  ]);
  if (paid.some((x) => x.replayed)) throw new Error(`family move ${key} was already paid`);
  if (!await replaceContract(tx, { universeId, playerId: p.id, from: from.id, to: to.id, on: tomorrow, until: `${yearOf(day) + 3}-01-01`, wageCentsMonth: p.wage.toString() })) throw new Error(`player ${p.id} has no contract to replace`);
  await movePlayer(tx, { universeId, playerId: p.id, teamId: to.teams.get(homeOf(to, p.age))!, on: tomorrow });
  await publish(tx, { type: 'academy.family_move', version: 1, source: 'academy', universeId, data: { playerId: p.id, fromClubId: from.id, toClubId: to.id, startsOn: tomorrow } });
  return true;
}

/** Os clubes da IA olham a base dos outros uma vez por ano, numa segunda entre junho e agosto. */
/** Quantos clubes da IA podem disputar o mesmo garoto numa janela: quanto mais ele se destaca, mais propostas chegam (escolha do jogo). */
export const contestants = (p: Pick<MarketPlayer, 'level'>): number => 1 + (p.level >= 72 ? 1 : 0) + (p.level >= 78 ? 1 : 0);
export const AI_FAMILY = { month: 6, weeks: 13, above: 2, cushion: 3n, weaker: 5, investing: 3 } as const;

export async function familyDay(tx: Tx, u: { id: string; seed: string; day: string }): Promise<number> {
  const date = new Date(`${u.day}T00:00:00Z`), week = Math.floor((date.getTime() - Date.UTC(yearOf(u.day), AI_FAMILY.month - 1, 1)) / (7 * DAY));
  const due = await dueFamilyOffers(tx, u.id, u.day), looking = date.getUTCDay() === 1 && week >= 0 && week < AI_FAMILY.weeks;
  if (!due.length && !looking) return 0;
  const clubs = await marketClubs(tx, u.id, false);
  const mine = looking ? [...clubs.values()].filter((c) => c.control === 'ai' && !c.recovering && (c.teams.has('men_u17') || c.teams.has('men_u20')) && seedOf(u.seed, 'family-week', c.name) % AI_FAMILY.weeks === week)
    .sort((a, b) => compareText(a.name, b.name)) : [];
  if (!due.length && !mine.length) return 0;
  const countries = new Set([...mine.map((c) => c.country), ...due.map((o) => clubs.get(o.clubId)!.country)]);
  const squads = new Map<string, MarketPlayer[]>([...clubs.values()].filter((c) => countries.has(c.country) || due.some((o) => o.fromClubId === c.id)).map((c) => [c.id, []]));
  for (const p of await marketPlayers(tx, u.id, u.day, null, [...squads.keys()])) squads.get(p.clubId)!.push(p);
  const gone = new Set<string>();
  let moved = 0;
  /** A família responde, e quem foi aceito muda. */
  const settle = async (p: MarketPlayer, from: MarketClub, to: MarketClub, items: readonly FamilyItem[]): Promise<{ outcome: 'accepted' | 'refused' | 'lapsed'; reason: FamilyReason | null; compensationCents: string; benefitsCents: string }> => {
    const none = { compensationCents: '0', benefitsCents: '0' };
    if (gone.has(p.id) || barred(p, from, to, squads.get(from.id)!, squads.get(to.id)!)) return { outcome: 'lapsed', reason: null, ...none };
    const answer = await answerOf(tx, { universeId: u.id, seed: u.seed, day: u.day, p, from, to, buyerSquad: squads.get(to.id)!, items });
    if (!answer.accepts) return { outcome: 'refused', reason: answer.reason, ...none };
    const seen = sighted(u.seed, to, p, yearOf(u.day));
    const compensation = formationDue(BigInt(p.wage), (await formationYears(tx, from.id, [p.id], u.day)).get(p.id) ?? 1, premiumOf(seen.low, seen.high)), benefits = familyCost(items, p.age);
    if (!await bring(tx, u.id, u.day, p, from, to, compensation, benefits)) return { outcome: 'lapsed', reason: null, ...none };
    gone.add(p.id);
    squads.set(from.id, squads.get(from.id)!.filter((x) => x.id !== p.id));
    squads.get(to.id)!.push({ ...p, clubId: to.id, category: homeOf(to, p.age) });
    moved++;
    return { outcome: 'accepted', reason: null, compensationCents: String(compensation), benefitsCents: String(benefits) };
  };

  // Propostas abertas do mesmo garoto são decididas juntas, pela mesma régua: a família fica com o pacote melhor que aceitar, e os outros perdem para o rival.
  const byPlayer = new Map<string, FamilyOffer[]>();
  for (const o of due) byPlayer.set(o.playerId, [...byPlayer.get(o.playerId) ?? [], o]);
  for (const list of byPlayer.values()) {
    const ranked = list.map((o) => {
      const from = clubs.get(o.fromClubId)!, to = clubs.get(o.clubId)!, p = squads.get(from.id)?.find((x) => x.id === o.playerId);
      return { o, from, to, p, score: p ? packageValue(o.items, needOf(u.seed, p)) + (to.reputation - from.reputation) / 10 : -Infinity };
    }).sort((a, b) => b.score - a.score || compareText(a.o.clubId, b.o.clubId));
    for (const { o, from, to, p } of ranked) {
      const first = p ? await settle(p, from, to, o.items) : { outcome: 'lapsed' as const, reason: null, compensationCents: '0', benefitsCents: '0' };
      const r = first.outcome === 'lapsed' && p && gone.has(p.id) ? { outcome: 'refused' as const, reason: 'rival' as const, compensationCents: '0', benefitsCents: '0' } : first;
      await closeFamilyOffer(tx, o.id, r.outcome, r.reason, r);
    }
  }
  const open = await pendingDecisions(tx, u.id);

  const year = yearOf(u.day), approached = new Map<string, number>();
  /** Propostas de clubes da IA que ainda não foram decididas, por garoto: a família compara os pacotes. */
  const waiting = new Map<string, { p: MarketPlayer; from: MarketClub; to: MarketClub; items: FamilyItem[]; offer: { playerId: string; clubId: string; fromClubId: string; madeOn: string; season: number; items: FamilyItem[] }; score: number }[]>();
  for (const to of mine) {
    const squad = squads.get(to.id)!;
    // Só quem melhora a equipe, de um clube menor do mesmo país. O olheiro vê o nível de hoje, com a mesma margem para todos.
    const bar = (p: MarketPlayer): number => { const mates = squad.filter((x) => x.category === homeOf(to, p.age)); return mates.length ? middle(mates.map((x) => x.level)) + AI_FAMILY.above : Infinity; };
    let best: { p: MarketPlayer; from: MarketClub } | null = null;
    for (const from of clubs.values()) {
      if (from.country !== to.country || from.id === to.id || from.reputation > to.reputation - AI_FAMILY.weaker) continue;
      for (const p of squads.get(from.id)!) {
        if (!forming(p) || (approached.get(p.id) ?? 0) >= contestants(p) || p.level < bar(p) || barred(p, from, to, squads.get(from.id)!, squad)) continue;
        if (!best || p.level > best.p.level || (p.level === best.p.level && compareText(p.key, best.p.key) < 0)) best = { p, from };
      }
    }
    if (!best) continue;
    const { p, from } = best, invested = (await investmentsOn(tx, u.id, u.day)).get(to.id) ?? USUAL_LEVEL;
    const items: FamilyItem[] = invested >= AI_FAMILY.investing ? [...FAMILY_ITEMS] : [needOf(u.seed, p), 'school'].filter((x, i, l): x is FamilyItem => l.indexOf(x) === i);
    const seen = sighted(u.seed, to, p, year);
    const cost = familyCost(items, p.age) + formationDue(BigInt(p.wage), (await formationYears(tx, from.id, [p.id], u.day)).get(p.id) ?? 1, premiumOf(seen.low, seen.high));
    await openAccounts(tx, [to.id]);
    if ((await balance(tx, to.id, 'cash')) < cost * AI_FAMILY.cushion) continue;
    if ((await familyOffersOf(tx, to.id, year)).some((o) => o.playerId === p.id && o.clubId === to.id)) continue;
    approached.set(p.id, (approached.get(p.id) ?? 0) + 1);
    const offer = { playerId: p.id, clubId: to.id, fromClubId: from.id, madeOn: u.day, season: year, items };
    // A pessoa tem duas semanas para cuidar da família antes de perder o garoto. Garoto com proposta aberta: o rival entra nela e espera a mesma data.
    const waitFor = open.get(p.id);
    if (from.control === 'human' || waitFor) await addFamilyOffer(tx, u.id, { ...offer, decideOn: waitFor ?? shift(u.day, FAMILY.answerDays), outcome: 'pending', reason: null, compensationCents: '0', benefitsCents: '0' });
    else {
      const score = packageValue(items, needOf(u.seed, p)) + (to.reputation - from.reputation) / 10;
      waiting.set(p.id, [...waiting.get(p.id) ?? [], { p, from, to, items, offer, score }]);
    }
  }
  // Sem proposta aberta, com mais de um clube da IA na disputa, a família olha o pacote de cada um e decide primeiro pela melhor proposta.
  for (const list of waiting.values()) {
    list.sort((a, b) => b.score - a.score || compareText(a.to.id, b.to.id));
    for (const w of list) await addFamilyOffer(tx, u.id, { ...w.offer, decideOn: u.day, ...await settle(w.p, w.from, w.to, w.items) });
  }
  return moved;
}
