import { balance } from '../modules/finance/contract.ts';
import { listedOf, listedReasonOf } from '../modules/transfers/contract.ts';
import { inShortTx, type Db, type Tx } from '../platform/db.ts';
import { audit } from '../platform/audit.ts';
import { AppError } from '../platform/errors.ts';
import { clubControl, clubHeads } from '../modules/clubs/contract.ts';
import { lockClubRoles, permissionsOf } from '../modules/permissions/contract.ts';
import { playersOn } from '../modules/players/contract.ts';
import { lockUniverse } from '../modules/world/contract.ts';
import { advance, approachesOf, closeDoor, clubNegotiations, currentWindow, doorsOf, leviesOf, movesOf, closeStakeOffer, openStakeOffer, recordStakeOffer, stakeOffersOf, type StakeOffer, negotiation, sellOnsOf, preContractsFor, propose, scheduleReply, spokeFor, talkedOn, type Negotiation, type OpenWindow, type Terms, nextRound, talksOf, savePlan, plansOf, pendingOfClub, CASH_PLAN, type Plan, type Talk } from '../modules/transfers/contract.ts';
import type { Category, Position } from './universe/generate.ts';
import { dealStake, stakeOptions, stakeValue, type Option as StakeOption, type StakeAction } from './world/stakes.ts';
import { askPerson, firstPayment, planOf, priceToday, todayWorth, contractEnd, marketClubs, marketPlayers, obstacle, openMarket, payrollCeiling, profilesOf, reply, settle, wageCeiling, type Market, type Obstacle } from './world/market.ts';
import { cashFor, feeRange, releaseClause, guideFee, agentAnswer, agentFee, agentWage, askMargin, TALKS, sellOnWorth, MARKET, sound, unfit, wageRate, type MarketPlayer, sighted, leastBid } from './world/market-rules.ts';
import { ending, nextTurn, seekingOn } from './world/pre-contracts.ts';
import { compareText } from './world/season-plan.ts';
import { mustSee, snapshot } from './reads.ts';
import { sortedPage, usualPage } from './search-order.ts';

const shift = (day: string, n: number): string => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

async function viewer(tx: Tx, userId: string, clubId: string): Promise<{ universeId: string; day: string; name: string; canNegotiate: boolean }> {
  const c = (await clubHeads(tx, [clubId]))[0];
  if (!c) throw new AppError('club_not_found');
  await mustSee(tx, userId, c.universeId, 'club_not_found');
  const can = await permissionsOf(tx, userId, clubId);
  if (!can.includes('transfers.view')) throw new AppError('forbidden');
  return { universeId: c.universeId, day: c.currentDay, name: c.name, canNegotiate: can.includes('transfers.negotiate') };
}

/**
 * Entre duas pessoas, o que o atleta diria hoje ao comprador, antes de os clubes perderem tempo acertando um preço. É a conta da busca do mercado.
 * Só conversa aberta entre clubes de pessoas, com o atleta ainda no vendedor: a IA responde sozinha quando o dia fecha.
 */
async function athletes(tx: Tx, day: string, list: readonly Negotiation[]) {
  const found = new Map<string, ReturnType<typeof sound> & { margin: number }>(), open = list.filter((n) => n.state === 'open');
  if (!open.length) return found;
  const universeId = (await clubHeads(tx, [open[0]!.buyerClubId]))[0]!.universeId;
  const clubs = await marketClubs(tx, universeId, false), both = open.filter((n) => clubs.get(n.buyerClubId)?.control === 'human' && clubs.get(n.sellerClubId)?.control === 'human');
  if (!both.length) return found;
  const all = await marketPlayers(tx, universeId, day, null, [...new Set(both.map((n) => n.sellerClubId))]);
  const { seed } = (await tx.query<{ seed: string }>('SELECT seed::text seed FROM world.universe WHERE id = $1', [universeId])).rows[0]!;
  const most = Number(await wageCeiling(tx, universeId, day)), year = Number(day.slice(0, 4));
  for (const n of both) {
    const p = all.find((x) => x.id === n.playerId && x.clubId === n.sellerClubId);
    if (p) found.set(n.id, { ...sound(seed, year, p, clubs.get(p.clubId)!, all.filter((x) => x.clubId === p.clubId && x.position === p.position), clubs.get(n.buyerClubId)!, most), margin: askMargin(seed, year, p.key) });
  }
  return found;
}

/** O que cada lado pode ver: salário e prazo oferecidos ao atleta, e o que ele pediu, são assunto só do comprador. */
async function views(tx: Tx, clubId: string, day: string, list: readonly Negotiation[]) {
  const answers = await athletes(tx, day, list), talks = await talksOf(tx, list.map((n) => n.id));
  const other = (n: Negotiation) => (n.buyerClubId === clubId ? n.sellerClubId : n.buyerClubId);
  const clubs = new Map((await clubHeads(tx, [...new Set(list.map(other))])).map((c) => [c.id, c]));
  const people = new Map((await playersOn(tx, [...new Set(list.map((n) => n.playerId))], day)).map((p) => [p.id, p]));
  const moves = await movesOf(tx, list.map((n) => n.id)), doors = await doorsOf(tx, clubId, day);
  // Só o clube do computador tem paciência contada.
  const ai = new Set<string>();
  for (const id of new Set(list.filter((n) => n.buyerClubId === clubId && n.state === 'open' && n.awaiting === 'buyer').map((n) => n.sellerClubId))) if ((await clubControl(tx, id))?.control === 'ai') ai.add(id);
  const plans = await plansOf(tx, list.map((n) => n.id));
  const least = (n: Negotiation) => {
    const mine = moves.filter((m) => m.negotiationId === n.id), asked = mine.filter((m) => m.side === 'seller' && m.kind === 'counter'), bid = mine.filter((m) => m.side === 'buyer' && (m.kind === 'offer' || m.kind === 'counter')).at(-1);
    if (talks.has(n.id) || !(ai.has(n.sellerClubId) && n.buyerClubId === clubId && n.state === 'open' && n.awaiting === 'buyer' && asked.length && bid)) return null;
    // A conta é sobre o preço inteiro, com o percentual; o número mostrado é o dinheiro que falta, mantido o percentual que está na mesa.
    const age = people.get(n.playerId)!.age, pct = n.sellOnPct ?? 0;
    const plan = plans.get(n.id) ?? CASH_PLAN, worth = (fee: string | bigint, share: number, profit: boolean) => sellOnWorth(todayWorth(Number(fee), plan), share, age, profit);
    return String(priceToday(cashFor(leastBid(asked.length, worth(n.feeCents, pct, !!n.sellOnProfit), worth(bid.feeCents, bid.sellOnPct, bid.sellOnProfit)), pct, age, n.sellOnProfit), plan));
  };
  return list.map((n) => {
    const buying = n.buyerClubId === clubId, c = clubs.get(other(n))!, p = people.get(n.playerId)!;
    return {
      id: n.id, version: n.version, role: buying ? 'buyer' as const : 'seller' as const, player: { id: p.id, name: p.name, position: p.position, age: p.age, birthDate: p.birthDate },
      counterpart: { clubId: c.id, name: c.name, shortName: c.shortName, colours: c.colours }, state: n.state, awaiting: n.awaiting, feeCents: String(n.feeCents),
      sellOnPct: n.sellOnPct ?? 0, sellOnProfit: !!n.sellOnProfit, wageCentsMonth: buying ? String(n.wageCentsMonth) : null, contractEndsOn: buying ? shift(n.contractUntil, -1) : null, category: n.toCategory,
      /** O vendedor não ouve propostas novas do comprador até este dia. */
      blockedUntil: doors.get(`${n.buyerClubId}/${n.sellerClubId}`) ?? null,
      /** Abaixo disto o clube do computador pode encerrar a conversa. */
      keepTalkingFeeCents: least(n),
      // O salário que o convence é assunto de quem compra; se ele vai ou não, os dois sabem.
      athlete: answers.has(n.id) ? { interest: answers.get(n.id)!.interest, why: answers.get(n.id)!.why, wageCentsMonth: buying ? String(agentWage(answers.get(n.id)!.ask, answers.get(n.id)!.margin)) : null } : null,
      /** Hora real até a qual o clube do computador responde. */
      answeredLater: !!n.answeredLater,
      /** Clubes acertados: a conversa agora é com o atleta e o empresário. O pedido só quem compra vê. */
      talk: talkView(talks.get(n.id), buying, Number(day.slice(0, 4))),
      plan: plans.get(n.id) ?? null,
      replyBy: n.state === 'open' && n.replyAt ? new Date(n.replyAt).toISOString() : null,
      openedOn: n.openedOn, expiresOn: n.expiresOn, closedOn: n.closedOn, closeReason: n.closeReason,
      history: moves.filter((m) => m.negotiationId === n.id).map((m) => ({
        day: m.madeOn, side: m.side, kind: m.kind, feeCents: m.feeCents, sellOnPct: m.sellOnPct, sellOnProfit: m.sellOnProfit, wageCentsMonth: buying ? m.wageCentsMonth : null, reason: m.reason,
      })),
    };
  });
}
const talkView = (t: Talk | undefined, buying: boolean, year: number) => t ? {
  round: t.round, agentPct: TALKS.agentPct,
  currentWageCentsMonth: buying ? t.currentWageCents : null,
  rivals: buying ? t.rivals : 0,
  ask: buying ? { wageCentsMonth: t.askWageCents, seasons: t.askSeasons, signingCents: t.askSigningCents } : null,
  previousAsk: buying && t.prevAskWageCents !== null && t.prevAskUntil !== null ? { wageCentsMonth: t.prevAskWageCents, contractUntil: t.prevAskUntil, contractUntilNow: contractEnd(year, t.askSeasons) } : null,
  signed: buying && t.signingCents !== null ? { signingCents: t.signingCents, agentCents: t.agentCents! } : null,
} : null;
export type NegotiationView = Awaited<ReturnType<typeof views>>[number];

/** O que o clube tem a receber e a pagar em revendas, e o que já entrou ou saiu por elas e pela solidariedade. */
/** Para quem decide uma proposta de fatia: idade, nível que os seus observadores veem e o que a fatia vale, pela mesma conta do preço sugerido. */
async function appraisals(tx: Tx, universeId: string, clubId: string, day: string, offers: readonly StakeOffer[], profit: (o: StakeOffer) => boolean) {
  const out = new Map<string, { age: number; level: { low: number; high: number }; worthCents: string }>();
  if (!offers.length) return out;
  const { seed } = (await tx.query<{ seed: string }>('SELECT seed::text seed FROM world.universe WHERE id = $1', [universeId])).rows[0]!;
  const club = (await marketClubs(tx, universeId, false)).get(clubId)!, all = await marketPlayers(tx, universeId, day, null), year = Number(day.slice(0, 4));
  for (const o of offers) {
    const p = all.find((x) => x.id === o.playerId);
    if (!p) continue;
    const { low, high } = sighted(seed, club, p, year);
    const rate = wageRate(all); // a mesma régua do mercado do dia, de onde sai o preço sugerido
    out.set(o.id, { age: p.age, level: { low, high }, worthCents: String(Math.round(stakeValue({ seed, year, rate }, p, o.pct, profit(o)) / 100_000) * 100_000) });
  }
  return out;
}

async function rights(tx: Tx, universeId: string, clubId: string, day: string) {
  const live = await sellOnsOf(tx, clubId), done = await leviesOf(tx, clubId, 20), offers = await stakeOffersOf(tx, clubId), owed = await pendingOfClub(tx, clubId);
  const clubs = new Map((await clubHeads(tx, [...new Set([...live.flatMap((s) => [s.debtorClubId, s.creditorClubId]), ...done.flatMap((l) => [l.payerClubId, l.receiverClubId]), ...offers.flatMap((o) => [o.fromClubId, o.toClubId]), ...owed.flatMap((o) => [o.payerClubId, o.receiverClubId])])])).map((c) => [c.id, c.name]));
  const people = new Map((await playersOn(tx, [...new Set([...live, ...done, ...offers, ...owed].map((x) => x.playerId))], day)).map((p) => [p.id, p.name]));
  const clauses = (mine: 'creditorClubId' | 'debtorClubId', other: 'creditorClubId' | 'debtorClubId') => live.filter((s) => s[mine] === clubId)
    .map((s) => ({ playerId: s.playerId, player: people.get(s.playerId)!, club: clubs.get(s[other])!, pct: s.pct, profit: s.baseCents !== null, since: s.createdOn }));
  // Recompra ou devolução de uma cláusula sobre o lucro vale o que a cláusula vale.
  const profit = (o: StakeOffer) => (o.action === 'buy_back' || o.action === 'sell_back') && live.some((s) => s.playerId === o.playerId && s.baseCents !== null && [s.creditorClubId, s.debtorClubId].every((c) => c === o.fromClubId || c === o.toClubId));
  const seen = await appraisals(tx, universeId, clubId, day, offers, profit);
  return {
    offers: offers.map((o) => ({ ...(seen.get(o.id) ?? { age: null, level: null, worthCents: null }), id: o.id, playerId: o.playerId, player: people.get(o.playerId)!, received: o.toClubId === clubId, club: clubs.get(o.toClubId === clubId ? o.fromClubId : o.toClubId)!, action: o.action, pct: o.pct, priceCents: o.priceCents })),
    /** Parcelas e bônus que ainda não foram pagos. */
    owed: owed.map((o) => ({ playerId: o.playerId, player: people.get(o.playerId)!, club: clubs.get(o.receiverClubId === clubId ? o.payerClubId : o.receiverClubId)!, amountCents: o.amountCents, received: o.receiverClubId === clubId, dueOn: o.dueOn, games: o.games, played: o.played })),
    receivable: clauses('creditorClubId', 'debtorClubId'), payable: clauses('debtorClubId', 'creditorClubId'),
    paid: done.map((l) => ({ day: l.madeOn, kind: l.kind, playerId: l.playerId, player: people.get(l.playerId)!, club: clubs.get(l.receiverClubId === clubId ? l.payerClubId : l.receiverClubId)!, amountCents: l.amountCents, received: l.receiverClubId === clubId })),
  };
}
export const listNegotiations = (db: Db, userId: string, clubId: string, page: { state?: 'open' | 'closed' | undefined; cursor?: string | undefined; limit: number }) => snapshot(db, async (tx) => {
  const me = await viewer(tx, userId, clubId);
  const rows = await clubNegotiations(tx, clubId, { open: page.state && page.state === 'open', before: page.cursor, limit: page.limit + 1 });
  const list = rows.slice(0, page.limit);
  return {
    currentDay: me.day, window: await currentWindow(tx, me.universeId, me.day, clubId), canNegotiate: me.canNegotiate, rights: await rights(tx, me.universeId, clubId, me.day),
    negotiations: await views(tx, clubId, me.day, list), nextCursor: rows.length > list.length ? list.at(-1)!.id : null,
  };
});

type Check = (tx: Tx, universeId: string) => Promise<void>;
/**
 * O que dá para recusar sem travar nada é recusado antes: clube, cargo, janela e o que o pedido cita. Depois trava, nesta ordem, os cargos do clube e
 * o universo, e confere tudo de novo: a pessoa decide antes ou depois do fechamento do dia, nunca no meio.
 */
async function act<T>(db: Db, userId: string, clubId: string, negotiationId: string | null, exists: Check, work: (tx: Tx, m: Market) => Promise<T>): Promise<T> {
  // Vale a janela de quem compra, que numa resposta pode ser o outro clube, de outro país.
  const buyer = async (tx: Tx): Promise<string> => (negotiationId === null ? clubId : (await negotiation(tx, negotiationId))?.buyerClubId ?? clubId);
  await snapshot(db, async (tx) => {
    const me = await viewer(tx, userId, clubId);
    if (!me.canNegotiate) throw new AppError('forbidden');
    if (!(await currentWindow(tx, me.universeId, me.day, await buyer(tx)))?.open) throw new AppError('window_closed');
    await exists(tx, me.universeId);
  });
  return inShortTx(db, async (tx) => {
    await lockClubRoles(tx, clubId, 'use');
    const c = await clubControl(tx, clubId);
    if (!c) throw new AppError('club_not_found');
    if (!(await permissionsOf(tx, userId, clubId)).includes('transfers.negotiate')) throw new AppError('forbidden');
    const u = await lockUniverse(tx, c.universeId), common = await currentWindow(tx, u.id, u.day);
    if (!common || !(await currentWindow(tx, u.id, u.day, await buyer(tx)))!.open) throw new AppError('window_closed');
    await exists(tx, u.id); // na espera, outra pessoa pode ter respondido
    return work(tx, await openMarket(tx, u, common));
  });
}

/** O obstáculo como erro para quem tentou. */
async function refuse(tx: Tx, m: Market, playerId: string, o: Obstacle): Promise<never> {
  if (o === 'price') {
    const p = m.players.get(playerId)!, { min, max } = feeRange(m.rate, m.seed, p, m.year, m.clubs.get(p.clubId)!.control);
    throw new AppError('price_out_of_range', ['feeCents', `minimum:${min}`, `maximum:${max}`]);
  }
  if (o === 'payroll') throw new AppError('payroll_limit', ['wageCentsMonth']);
  if (o === 'wage') throw new AppError('wage_limit', ['wageCentsMonth', `maximum:${await wageCeiling(tx, m.universeId, m.day)}`]);
  if (o === 'pair') throw new AppError('pair_limit', [`maximum:${MARKET.dealsPerPair}`]);
  if (o === 'no_cash') throw new AppError('insufficient_funds');
  if (o === 'recovering') throw new AppError('insufficient_funds', ['debt_agreement']);
  if (o.includes('.')) throw new AppError('squad_limit', [o]);
  throw new AppError('player_not_transferable', [o]);
}
function until(m: Market, playerId: string, seasons: number): string {
  if (m.players.get(playerId)!.age < 18 && seasons > MARKET.maxSeasonsMinor) throw new AppError('invalid_request', ['seasons']);
  return contractEnd(m.year, seasons);
}

/** O clube do computador ofereceu menos da metade do valor de referência: recusada, a porta se fecha sozinha, como quando é a pessoa que ofende. */
async function insulting(tx: Tx, m: Market, n: Negotiation): Promise<boolean> {
  const buyer = m.clubs.get(n.buyerClubId)!, p = m.players.get(n.playerId);
  if (!p || buyer.control !== 'ai') return false;
  const rate = wageRate([...m.players.values()].filter((x) => x.position === p.position));
  return sellOnWorth(todayWorth(Number(n.feeCents), await planOf(tx, n.id)), n.sellOnPct ?? 0, p.seasonAge, n.sellOnProfit) < MARKET.insult * guideFee(rate, m.seed, m.clubs.get(n.sellerClubId)!, p, m.year);
}

export interface NewProposal { playerId: string; feeCents: string; wageCentsMonth: string; /** Parte da próxima venda que fica com o vendedor. */ sellOnPct?: number | undefined; sellOnProfit?: boolean | undefined; /** Anos civis de contrato, contando o atual. */ seasons: number; category: Category; /** Em quantas vezes o preço é pago. */ installments?: number | undefined; bonusCents?: string | undefined; bonusGames?: number | undefined }
/** Propõe em nome do clube. Clube da IA responde na hora; clube de pessoa, quando ela quiser ou o prazo vencer. */
export const proposeTransfer = (db: Db, userId: string, clubId: string, p: NewProposal): Promise<NegotiationView> => act(db, userId, clubId, null, async (tx, universeId) => {
  if (!(await tx.query('SELECT 1 FROM players.player WHERE id = $1 AND universe_id = $2', [p.playerId, universeId])).rowCount) throw new AppError('player_not_found');
}, async (tx, m) => {
  const target = m.players.get(p.playerId);
  if (!target) throw new AppError('player_not_transferable', ['no_contract']);
  if (target.clubId === clubId) throw new AppError('player_not_transferable', ['own_player']);
  const reopens = (await doorsOf(tx, clubId, m.day)).get(`${clubId}/${target.clubId}`);
  if (reopens) throw new AppError('offers_blocked', [`until:${reopens}`]);
  if (await talkedOn(tx, p.playerId, clubId, m.day)) throw new AppError('talked_today');
  const deal = { playerId: p.playerId, sellerClubId: target.clubId, buyerClubId: clubId, toCategory: p.category, feeCents: BigInt(p.feeCents), wageCentsMonth: BigInt(p.wageCentsMonth), sellOnPct: p.sellOnPct ?? 0, sellOnProfit: !!p.sellOnProfit };
  const plan: Plan = { installments: p.installments ?? 1, bonusCents: p.bonusGames ? p.bonusCents ?? '0' : '0', bonusGames: p.bonusCents ? p.bonusGames ?? 0 : 0 };
  const blocked = await obstacle(tx, m, { ...deal, plan });
  if (blocked) await refuse(tx, m, p.playerId, blocked);
  const end = shift(m.day, MARKET.answerDays), window = m.windowOf(clubId);
  // Entre pessoas a proposta espera a resposta até a janela fechar; ninguém responde no lugar de ninguém.
  const person = m.clubs.get(target.clubId)!.control === 'human';
  const n = await propose(tx, {
    ...deal, universeId: m.universeId, windowCode: window.code, openedOn: m.day, expiresOn: !person && end < window.closesOn ? end : window.closesOn, control: 'human', actor: userId,
    contractUntil: until(m, p.playerId, p.seasons),
  });
  await savePlan(tx, m.universeId, n.id, plan);
  await askPerson(tx, m, n);
  await audit(tx, userId, 'transfers.propose', `negotiation:${n.id}`, { clubId, playerId: p.playerId, feeCents: p.feeCents });
  return (await views(tx, clubId, m.day, [await answerSoon(tx, m, n)]))[0]!;
});

/** A oferta de uma pessoa ao atleta: ele assina, pede de novo ou encerra. Salário, luvas e comissão precisam caber no clube. */
async function offerTerms(tx: Tx, m: Market, n: Negotiation, talking: Talk, userId: string, a: Extract<Answer, { action: 'terms' }>): Promise<Negotiation> {
  const offer = { wageCents: Number(a.wageCentsMonth), seasons: a.seasons, signingCents: Number(a.signingCents) }, extra = BigInt(a.signingCents) + BigInt(agentFee(offer));
  const terms = { ...n, wageCentsMonth: BigInt(a.wageCentsMonth), contractUntil: until(m, n.playerId, a.seasons) };
  const blocked = await obstacle(tx, m, terms);
  if (blocked && ['payroll', 'wage', 'no_cash', 'recovering'].includes(blocked)) await refuse(tx, m, n.playerId, blocked);
  if ((await balance(tx, n.buyerClubId, 'cash')) < firstPayment(n.feeCents, (await planOf(tx, n.id)).installments) + extra) throw new AppError('insufficient_funds');
  const asked = await advance(tx, n, m.day, { kind: 'counter', side: 'buyer', control: 'human', actor: userId, terms });
  const ask = { wageCents: Number(talking.askWageCents), seasons: talking.askSeasons, signingCents: Number(talking.askSigningCents) };
  const answer = agentAnswer(talking.round, Number(talking.floorWageCents), ask, offer);
  if (answer.kind === 'accept') return settle(tx, m, asked, { signingCents: BigInt(a.signingCents), agentCents: BigInt(agentFee(offer)), contractUntil: terms.contractUntil });
  if (answer.kind === 'reject') return advance(tx, asked, m.day, { kind: 'reject', side: 'player', reason: 'wage', wageCentsMonth: BigInt(ask.wageCents) });
  await nextRound(tx, n.id, answer.ask, { wageCents: talking.askWageCents, until: until(m, n.playerId, talking.askSeasons) });
  return advance(tx, asked, m.day, { kind: 'counter', side: 'player', terms: { ...asked, wageCentsMonth: BigInt(answer.ask.wageCents), contractUntil: until(m, n.playerId, answer.ask.seasons) } });
}

/** O clube do computador responde em alguns minutos (ou na hora, sem prazo configurado); o de uma pessoa, quando ela quiser. */
async function answerSoon(tx: Tx, m: Market, n: Negotiation): Promise<Negotiation> {
  const side = n.awaiting === 'seller' ? n.sellerClubId : n.buyerClubId;
  if (n.state !== 'open' || m.clubs.get(side)!.control === 'human' || !(await scheduleReply(tx, n))) return reply(tx, m, n);
  return (await negotiation(tx, n.id))!;
}

export type Answer = { version: number } & (
  /** block: quem vende, ao recusar, deixa de ouvir este comprador por um tempo. */
  | { action: 'accept' | 'reject' | 'withdraw'; block?: boolean | undefined }
  /** Salário e duração são do comprador: o vendedor só fala do preço. */
  /** sellOnPct ausente: fica o que está na mesa. Os dois lados podem mudá-lo. */
  | { action: 'counter'; feeCents: string; wageCentsMonth?: string | undefined; seasons?: number | undefined; sellOnPct?: number | undefined; sellOnProfit?: boolean | undefined }
  /** Oferta ao atleta e ao empresário, depois do acerto entre os clubes. */
  | { action: 'terms'; wageCentsMonth: string; seasons: number; signingCents: string });
/**
 * Responde em nome do clube. version é a que a pessoa leu: se a outra parte falou antes, version_conflict e nada muda.
 * No aceite o atleta responde na hora, e a transferência inteira acontece, ou não, nesta mesma transação.
 */
export const answerTransfer = (db: Db, userId: string, clubId: string, negotiationId: string, a: Answer): Promise<NegotiationView> => act(db, userId, clubId, negotiationId, async (tx) => {
  const n = await negotiation(tx, negotiationId);
  if (!n || ![n.buyerClubId, n.sellerClubId].includes(clubId)) throw new AppError('negotiation_not_found');
  if (n.state !== 'open') throw new AppError('negotiation_closed');
  if (n.version !== a.version) throw new AppError('version_conflict');
  if (await spokeFor(tx, n.id, userId, n.buyerClubId === clubId ? 'seller' : 'buyer')) throw new AppError('both_sides');
}, async (tx, m) => {
  const n = (await negotiation(tx, negotiationId))!;
  const side = n.buyerClubId === clubId ? 'buyer' : 'seller', by = { side, control: 'human', actor: userId } as const;
  let after: Negotiation;
  const block = (a.action === 'accept' || a.action === 'reject' || a.action === 'withdraw') && !!a.block;
  const talking = (await talksOf(tx, [n.id])).get(n.id);
  if (block && (side !== 'seller' || a.action !== 'reject')) throw new AppError('invalid_request', ['block']);
  if (a.action === 'withdraw') {
    if (side !== 'buyer') throw new AppError('invalid_request', ['action']);
    after = await advance(tx, n, m.day, { kind: 'withdraw', side, control: 'human', actor: userId });
  } else {
    if (n.awaiting !== side) throw new AppError('not_your_turn');
    // Com o valor acertado, só resta o contrato com o atleta (ou desistir).
    if (!!talking !== (a.action === 'terms')) throw new AppError('invalid_request', ['action']);
    if (a.action === 'terms') after = await offerTerms(tx, m, n, talking!, userId, a);
    else if (a.action === 'reject') {
      after = await advance(tx, n, m.day, { kind: 'reject', ...by, reason: 'human_decision' });
      if (block || await insulting(tx, m, n)) await closeDoor(tx, { universeId: m.universeId, sellerClubId: clubId, buyerClubId: n.buyerClubId, negotiationId: n.id, on: m.day, reopensOn: shift(m.day, MARKET.doorDays) });
    }
    else {
      const wrong = side === 'seller' && a.action === 'counter' ? (['wageCentsMonth', 'seasons'] as const).filter((k) => a[k] !== undefined) : [];
      if (wrong.length) throw new AppError('invalid_request', wrong);
      const terms: Terms = a.action !== 'counter' ? n : {
        feeCents: BigInt(a.feeCents), wageCentsMonth: a.wageCentsMonth === undefined ? n.wageCentsMonth : BigInt(a.wageCentsMonth),
        contractUntil: a.seasons === undefined || !m.players.has(n.playerId) ? n.contractUntil : until(m, n.playerId, a.seasons),
        sellOnPct: a.sellOnPct ?? n.sellOnPct ?? 0, sellOnProfit: a.sellOnProfit ?? !!n.sellOnProfit,
      };
      // O que a própria pessoa pode consertar volta como erro, com a conversa ainda aberta; o que é do outro lado, settle resolve.
      const blocked = await obstacle(tx, m, { ...n, ...terms });
      if (blocked && (blocked === 'price' || blocked === 'pair' || (blocked === 'no_cash' || blocked === 'payroll' || blocked === 'wage' || blocked === 'recovering' ? side === 'buyer' : blocked.startsWith(`${side}.`)))) await refuse(tx, m, n.playerId, blocked);
      if (a.action === 'counter') {
        await askPerson(tx, m, after = await advance(tx, n, m.day, { kind: 'counter', ...by, terms }));
        after = await answerSoon(tx, m, after);
      }
      else after = await settle(tx, m, await advance(tx, n, m.day, { kind: 'accept', ...by }));
    }
  }
  await audit(tx, userId, `transfers.${a.action}`, `negotiation:${n.id}`, { clubId, state: after.state, feeCents: String(after.feeCents) });
  return (await views(tx, clubId, m.day, [after]))[0]!;
});

/** O que o clube pode fazer hoje com as fatias do passe deste atleta. */
export const playerStakes = (db: Db, userId: string, clubId: string, playerId: string) => inShortTx(db, async (tx) => {
  const me = await viewer(tx, userId, clubId), window = await currentWindow(tx, me.universeId, me.day, clubId);
  if (!(await tx.query('SELECT 1 FROM players.player WHERE id = $1 AND universe_id = $2', [playerId, me.universeId])).rowCount) throw new AppError('player_not_found');
  const options = window?.open && me.canNegotiate ? await stakeOptions(tx, await openMarket(tx, await lockUniverse(tx, me.universeId), (await currentWindow(tx, me.universeId, me.day))!), clubId, playerId) : [];
  const ids = [...new Set(options.flatMap((o) => (o.clubId ? [o.clubId] : [])))];
  const names = new Map((await clubHeads(tx, ids)).map((c) => [c.id, c.name]));
  // De onde vem cada interesse: o perfil do clube e se é do mesmo país do seu.
  const all = await marketClubs(tx, me.universeId, false), home = all.get(clubId)!.country;
  const why = (id: string) => { const c = all.get(id)!; return { profile: c.control === 'human' ? null : c.profile, sameCountry: c.country === home }; };
  return {
    window, canNegotiate: me.canNegotiate,
    options: options.map((o) => ({ action: o.action, pct: o.pct, priceCents: String(o.priceCents), club: o.clubId ? names.get(o.clubId)! : null, refusal: o.refusal,
      source: o.clubId ? why(o.clubId) : null, propose: o.propose ? { minCents: String(o.propose.minCents), maxCents: String(o.propose.maxCents) } : null })),
  };
});
export interface NewStake { action: StakeAction; pct: number; /** O preço que a pessoa viu, ou, numa proposta a outra pessoa, o que ela oferece ou pede. */ priceCents: string; club: string }
/** Com o computador fecha na hora, pelo preço e com o clube mostrados; se algo mudou, version_conflict e nada acontece. Com uma pessoa vira proposta, que ela aceita ou recusa. */
export const dealPlayerStake = (db: Db, userId: string, clubId: string, playerId: string, s: NewStake) => act(db, userId, clubId, null, async (tx, universeId) => {
  if (!(await tx.query('SELECT 1 FROM players.player WHERE id = $1 AND universe_id = $2', [playerId, universeId])).rowCount) throw new AppError('player_not_found');
}, async (tx, m) => {
  const names = async (id: string) => (await clubHeads(tx, [id]))[0]!.name, price = BigInt(s.priceCents);
  let chosen: StakeOption | null = null;
  for (const o of await stakeOptions(tx, m, clubId, playerId)) if (o.action === s.action && o.pct === s.pct && !o.refusal && (o.propose ? true : o.priceCents === price) && await names(o.clubId!) === s.club) { chosen = o; break; }
  if (!chosen) throw new AppError('version_conflict');
  const { propose: range } = chosen;
  if (range && (price < range.minCents || price > range.maxCents)) throw new AppError('price_out_of_range', ['priceCents', `minimum:${range.minCents}`, `maximum:${range.maxCents}`]);
  if (range) {
    // Fica pendente até a resposta ou o fim da janela: a que fechar primeiro, das duas.
    const closes = await Promise.all([clubId, chosen.clubId!].map(async (id) => (await currentWindow(tx, m.universeId, m.day, id))!));
    if (closes.some((w) => !w.open)) throw new AppError('window_closed');
    const expires = closes.map((w) => w.closesOn).sort()[0]!;
    await recordStakeOffer(tx, { universeId: m.universeId, playerId, fromClubId: clubId, toClubId: chosen.clubId!, action: s.action, pct: s.pct, priceCents: price, on: m.day, expiresOn: expires });
  } else await dealStake(tx, m, clubId, playerId, chosen);
  await audit(tx, userId, `transfers.stake_${range ? 'offer_' : ''}${s.action}`, `player:${playerId}`, { clubId, pct: s.pct, priceCents: s.priceCents });
  return { ok: true as const, proposed: !!range };
});

const offerFor = async (tx: Tx, clubId: string, offerId: string, side: 'fromClubId' | 'toClubId'): Promise<StakeOffer> => {
  const o = await openStakeOffer(tx, offerId);
  if (!o || o[side] !== clubId) throw new AppError('negotiation_not_found');
  return o;
};
/** Quem recebeu aceita ou recusa; quem propôs retira. Aceitar confere tudo de novo e move o dinheiro ao preço proposto. */
export const answerStakeOffer = async (db: Db, userId: string, clubId: string, offerId: string, action: 'accept' | 'reject' | 'withdraw') => {
  const side = action === 'withdraw' ? 'fromClubId' : 'toClubId';
  if (action !== 'accept') return inShortTx(db, async (tx) => {
    await lockClubRoles(tx, clubId, 'use');
    const c = await clubControl(tx, clubId);
    if (!c) throw new AppError('club_not_found');
    if (!(await permissionsOf(tx, userId, clubId)).includes('transfers.negotiate')) throw new AppError('forbidden');
    const u = await lockUniverse(tx, c.universeId), o = await offerFor(tx, clubId, offerId, side);
    await closeStakeOffer(tx, o.id, action === 'reject' ? 'rejected' : 'withdrawn', u.day);
    await audit(tx, userId, `transfers.stake_offer_${action}`, `player:${o.playerId}`, { clubId });
    return { ok: true as const };
  });
  return act(db, userId, clubId, null, async (tx) => { await offerFor(tx, clubId, offerId, side); }, async (tx, m) => {
    const o = await offerFor(tx, clubId, offerId, side);
    if (!(await currentWindow(tx, m.universeId, m.day, o.fromClubId))?.open) throw new AppError('window_closed');
    // As regras de quem propôs, como o mundo está agora; o preço é o que foi proposto.
    const still = (await stakeOptions(tx, m, o.fromClubId, o.playerId)).find((x) => x.action === o.action && x.pct === o.pct && x.clubId === clubId && x.propose);
    if (!still || (still.refusal && still.refusal !== 'no_cash')) throw new AppError('version_conflict');
    const price = BigInt(o.priceCents), payer = o.action === 'sell' || o.action === 'sell_back' ? o.toClubId : o.fromClubId;
    if (m.money.get(payer)!.cash < Number(price)) throw new AppError('insufficient_funds');
    await dealStake(tx, m, o.fromClubId, o.playerId, { ...still, priceCents: price });
    await closeStakeOffer(tx, o.id, 'accepted', m.day);
    await audit(tx, userId, 'transfers.stake_offer_accept', `player:${o.playerId}`, { clubId, pct: o.pct, priceCents: o.priceCents });
    return { ok: true as const };
  });
};

/** Sem acento e sem maiúscula: "joao" acha "João". */
const plain = (s: string): string => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

export interface TargetFilter { position?: Position | undefined; name?: string | undefined; club?: string | undefined; country?: string | undefined; minAge?: number | undefined; maxAge?: number | undefined; minLevel?: number | undefined; maxFeeCents?: number | undefined; maxWageCentsMonth?: number | undefined; cursor?: { rank: number; sum: number; id: string } | undefined; limit: number; sort?: 'level' | 'value' | 'wage' | 'age' | undefined; direction?: 'asc' | 'desc' | undefined; after?: string | undefined }
/** Régua de mercado de um atleta vista por um clube: a mesma conta do guideFeeCents da busca. Nulo: sem contrato. */
export async function marketValueOf(tx: Tx, universeId: string, day: string, clubId: string, playerId: string, position: Position): Promise<string | null> {
  const all = await marketPlayers(tx, universeId, day, position), p = all.find((x) => x.id === playerId);
  if (!p) return null;
  const { seed } = (await tx.query<{ seed: string }>('SELECT seed::text seed FROM world.universe WHERE id = $1', [universeId])).rows[0]!;
  const club = (await marketClubs(tx, universeId, false)).get(clubId)!;
  return String(guideFee(wageRate(all), seed, club, p, Number(day.slice(0, 4))));
}

/**
 * Atletas de outros clubes que podem ser procurados, por posição, por trecho do nome ou por clube (ao menos um dos três): primeiro quem viria e cabe na folha, e em cada parte do melhor ao pior aos olhos deste clube.
 * Nada aqui é o nível verdadeiro: é a faixa que os observadores do clube enxergam, a mesma que a IA usaria. O salário é o que o atleta pediria a este
 * clube, arredondado. Atributos, potencial, salário atual e contrato dos outros não aparecem.
 */
export const transferTargets = (db: Db, userId: string, clubId: string, f: TargetFilter) => snapshot(db, async (tx) => {
  // Sem nenhum dos três, a busca seria o mundo inteiro.
  if (!f.position && !f.name && !f.club) throw new AppError('invalid_request', ['position']);
  const me = await viewer(tx, userId, clubId), window = await currentWindow(tx, me.universeId, me.day, clubId), year = Number(me.day.slice(0, 4));
  const { seed } = (await tx.query<{ seed: string }>('SELECT seed::text seed FROM world.universe WHERE id = $1', [me.universeId])).rows[0]!;
  const clubs = await marketClubs(tx, me.universeId, false), club = clubs.get(clubId)!, all = await marketPlayers(tx, me.universeId, me.day, f.position ?? null);
  // A régua e a concorrência no elenco do dono são sempre por posição.
  const squads = new Map<string, MarketPlayer[]>(), byPosition = new Map<Position, MarketPlayer[]>(), wanted = f.name ? plain(f.name) : null;
  const add = <K,>(map: Map<K, MarketPlayer[]>, key: K, p: MarketPlayer) => { const list = map.get(key); if (list) list.push(p); else map.set(key, [p]); };
  for (const p of all) { add(squads, `${p.clubId}:${p.position}`, p); add(byPosition, p.position, p); }
  const rates = new Map([...byPosition].map(([position, players]) => [position, wageRate(players)]));
  // As mesmas contas de quem confere a proposta: teto de salário do mundo e folga na folha.
  const most = Number(await wageCeiling(tx, me.universeId, me.day)), payroll = (await marketPlayers(tx, me.universeId, me.day, null, clubId)).reduce((n, p) => n + BigInt(p.wage), 0n);
  const room = Number(await payrollCeiling(tx, clubId) - payroll);
  // Quem está nos últimos meses de contrato também pode ser contratado sem transferência, direto do resultado da busca.
  const can = await permissionsOf(tx, userId, clubId), seeking = seekingOn(me.day) && can.includes('contracts.manage') && !club.recovering;
  const taken = new Set(seeking ? (await preContractsFor(tx, me.universeId, nextTurn(me.day))).map((x) => x.playerId) : []);
  const asked = new Set(seeking ? (await approachesOf(tx, me.universeId, year, clubId)).filter((a) => a.toClubId === clubId && a.outcome === 'listening').map((a) => a.playerId) : []);
  const before = (p: MarketPlayer, why: string | null) => (!seeking || taken.has(p.id) || !ending(p, me.day) ? null : asked.has(p.id) ? 'waiting' as const : why === 'ambition' ? null : 'offer' as const);
  const found = all.flatMap((p) => {
    if (p.clubId === clubId || p.age < (f.minAge ?? 0) || p.age > (f.maxAge ?? 99) || (f.country && p.country !== f.country) || (f.club && p.clubId !== f.club) || (wanted && !plain(p.name).includes(wanted)) || unfit(p, clubs.get(p.clubId)!.country, club.country)) return [];
    const { low, high } = sighted(seed, club, p, year), sum = low + high;
    if (sum < 2 * (f.minLevel ?? 0)) return [];
    const stance = sound(seed, year, p, clubs.get(p.clubId)!, squads.get(`${p.clubId}:${p.position}`)!, club, most), { interest, why } = stance, ask = agentWage(stance.ask, askMargin(seed, year, p.key)), fits = ask <= room, rank = interest === 'likely' && fits ? 0 : 1;
    if (ask > (f.maxWageCentsMonth ?? Infinity)) return [];
    if (f.cursor && (rank < f.cursor.rank || (rank === f.cursor.rank && (sum > f.cursor.sum || (sum === f.cursor.sum && BigInt(p.id) <= BigInt(f.cursor.id)))))) return [];
    // Só uma régua de mercado, tirada da mesma estimativa: o clube dono pede o que quiser.
    const guide = guideFee(rates.get(p.position)!, seed, club, p, year);
    return guide > (f.maxFeeCents ?? Infinity) ? [] : [{ p, low, high, sum, guide, ask, interest, why, fits, rank }];
  });
  const { page, nextCursor } = f.sort
    ? sortedPage(found, { ...f, cursor: f.after }, { level: (x) => x.sum, value: (x) => x.guide, wage: (x) => x.ask, age: (x) => x.p.age }, (x) => x.p.id)
    : usualPage(found.sort((a, b) => a.rank - b.rank || b.sum - a.sum || a.p.id.length - b.p.id.length || compareText(a.p.id, b.p.id)), f.limit, (x) => `${x.rank}_${x.sum}_${x.p.id}`);
  const ids = page.map((x) => x.p.id), doors = await doorsOf(tx, clubId, me.day);
  const profiles = await profilesOf(tx, ids, me.day);
  const heads = new Map((await clubHeads(tx, [...new Set(page.map((x) => x.p.clubId))])).map((c) => [c.id, c]));
  const listed = await listedReasonOf(tx, [...new Set(page.map((x) => x.p.clubId))]);
  return {
    currentDay: me.day, window: window satisfies OpenWindow | null,
    players: page.map(({ p, low, high, guide, ask, interest, why, fits }) => {
      const c = heads.get(p.clubId)!;
      return {
        id: p.id, name: p.name, birthDate: p.key.slice(p.key.lastIndexOf('|') + 1), age: p.age, position: p.position, countryId: p.country, category: p.category, club: { id: c.id, name: c.name, shortName: c.shortName, colours: c.colours }, level: { low, high },
        guideFeeCents: String(guide), guideWageCentsMonth: String(ask), interest, why, fitsPayroll: fits, preContract: before(p, why),
        blockedUntil: doors.get(`${clubId}/${p.clubId}`) ?? null,
        listed: listed.get(p.clubId)?.has(p.id) ?? false, listedWhy: listed.get(p.clubId)?.get(p.id) ?? null,
        releaseClauseCents: clubs.get(p.clubId)!.control === 'ai' ? String(releaseClause(p.wage, guideFee(rates.get(p.position)!, seed, clubs.get(p.clubId)!, p, year))) : null,
        ...profiles.get(p.id)!,
      };
    }),
    nextCursor,
  };
});
