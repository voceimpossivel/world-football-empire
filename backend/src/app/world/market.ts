import { unguarded, type Decide } from './aside.ts';
import { overEverything, type Tx } from '../../platform/db.ts';
import { salesDay } from './listings.ts';
import { publish } from '../../platform/events.ts';
import { syntheticHomes } from '../../modules/infrastructure/contract.ts';
import { ATTRIBUTES, playersOn } from '../../modules/players/contract.ts';
import { offersOf, recordOffer, replaceContract, signContract, signedFreeSince } from '../../modules/contracts/contract.ts';
import { movePlayer, rating } from '../../modules/academy/contract.ts';
import { clubTotals } from '../../modules/matches/contract.ts';
import { balance, lockAccounts, openAccounts, postMany, recoveries } from '../../modules/finance/contract.ts';
import {
  advance, closeDoor, closedDoors, countryWindows, currentWindow, dealsBetween, movedInWindow, movesOf, openNegotiations, freeByClose, lastClose, propose, recordSellOn, recordTransfer, triedSince, openTalk, rivalsFor, CASH_PLAN, overdue, plansOf, recordOwed, savePlan, type Plan, signTalk, talksOf,
  type Negotiation, type OpenWindow, type Reason, type Terms,
} from '../../modules/transfers/contract.ts';
import { CATEGORIES, WAGE_FLOOR, type Category, type Position } from '../universe/generate.ts';
import { financialHealth } from './finance.ts';
import { dues, payDues } from './rights.ts';
import { aiStakes } from './stakes.ts';
import {
  answerOffer, answerPlayer, appraiser, askingPrice, cashFor, guideFee, agentAsk, agentMargin, askMargin, DEFER, presentFactor, SELL_ON, sellOnWorth, releaseClause, AI_PLAN, compareInterest, DEALS, feeRange, firstOffer, limit, lookingToday, MARKET, pickFree, unfit, wageRate, wageRoom, wageScale, wantedSize, type Scale,
  type Buyer, type Interest, type Limit, type MarketClub, type MarketPlayer, type Money, type Seller, type Unfit, shelve, type Shelves,
} from './market-rules.ts';
import { compareText, contractYears, levelOf, seedOf, squadMax, SQUAD } from './season-plan.ts';

/** O mercado no dia corrente, em memória. O que se conclui aqui vale nos elencos e contratos a partir de amanhã. */
export interface Market {
  universeId: string; seed: string; day: string; tomorrow: string; year: number;
  /** A janela em que o clube compra: a do país dele. */
  windowOf: (clubId: string) => OpenWindow;
  clubs: Map<string, MarketClub>; players: Map<string, MarketPlayer>; squads: Map<string, MarketPlayer[]>;
  money: Map<string, Money>; rate: number;
}
const shift = (day: string, n: number): string => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

/** Clubes do universo. lock: ninguém assume nem larga um clube até o fim da transação, então quem decide por ele não muda no meio. */
export async function marketClubs(tx: Tx, universeId: string, lock: boolean): Promise<Map<string, MarketClub>> {
  const { rows } = await tx.query<Omit<MarketClub, 'teams' | 'recovering'>>(
    `SELECT c.id, c.name, c.control, c.reputation, c.profile, c.country_id country, k.confederation_id confederation
     FROM clubs.club c JOIN world.country k ON k.id = c.country_id WHERE c.universe_id = $1 ORDER BY c.id${lock ? ' FOR SHARE OF c' : ''}`, [universeId]);
  const teams = (await tx.query<{ id: string; club: string; category: Category }>('SELECT id, club_id club, category FROM clubs.team WHERE universe_id = $1 AND club_id IS NOT NULL AND closed_on IS NULL AND category = ANY($2) ORDER BY id', [universeId, CATEGORIES])).rows;
  const byClub = new Map(rows.map((c) => [c.id, new Map<Category, string>()]));
  for (const t of teams) byClub.get(t.club)!.set(t.category, t.id);
  const recovering = new Set((await recoveries(tx, rows.map((c) => c.id), { open: true })).map((r) => r.clubId));
  const down = new Set((await tx.query<{ club: string }>(
    `SELECT t.club_id club FROM competitions.final_standing s JOIN competitions.edition e ON e.id = s.edition_id JOIN clubs.team t ON t.id = s.team_id JOIN world.universe u ON u.id = e.universe_id
     WHERE e.universe_id = $1 AND e.category = 'men_first' AND s.outcome = 'relegated' AND left(e.season, 4)::int >= extract(year FROM u.current_day)::int - 1`, [universeId])).rows.map((r) => r.club));
  const plastic = await syntheticHomes(tx, universeId);
  return new Map([...rows].sort((a, b) => compareText(a.name, b.name)).map((c) => [c.id, { ...c, teams: byClub.get(c.id)!, recovering: recovering.has(c.id), relegated: down.has(c.id), synthetic: plastic.has(c.id) }]));
}

/** Atletas com contrato e elenco no mesmo clube amanhã, já contando as transferências de hoje. Quem tem outro contrato assinado para depois fica fora. clubId: só os deste clube, ou destes. */
export async function marketPlayers(tx: Tx, universeId: string, day: string, position: Position | null = null, clubId: string | readonly string[] | null = null): Promise<MarketPlayer[]> {
  const read = () => tx.query<{ id: string; name: string; birth: string; age: number; position: Position; country: string; confederation: string | null; clubId: string; wage: string; until: string; category: Category } & Record<(typeof ATTRIBUTES)[number], number>>(
    `SELECT p.id, p.full_name name, p.birth_date::text birth, extract(year FROM age($2::date, p.birth_date))::int age, p.position, p.country_id country, k.confederation_id confederation,
       c.club_id "clubId", c.wage_cents_month::text wage, upper(c.period)::text "until", t.category, ${ATTRIBUTES.map((a) => `h.${a}`).join(', ')}
     FROM contracts.contract c JOIN players.player p ON p.id = c.player_id JOIN world.country k ON k.id = p.country_id
     JOIN academy.squad_member s ON s.player_id = p.id AND s.period @> $2::date + 1 JOIN clubs.team t ON t.id = s.team_id AND t.club_id = c.club_id AND t.category = ANY($3)
     JOIN LATERAL (SELECT * FROM players.attribute_history h WHERE h.player_id = p.id AND h.effective_on <= $2::date ORDER BY h.effective_on DESC LIMIT 1) h ON true
     WHERE c.universe_id = $1 AND c.period @> $2::date + 1 AND (p.retired_on IS NULL OR p.retired_on > $2::date) AND p.gender = 'men' AND ($4::text IS NULL OR p.position = $4) AND ($5::bigint[] IS NULL OR c.club_id = ANY($5))
       AND NOT EXISTS (SELECT 1 FROM contracts.contract x WHERE x.player_id = p.id AND lower(x.period) > $2::date + 1)`, [universeId, day, CATEGORIES, position, typeof clubId === 'string' ? [clubId] : clubId]);
  // O mundo inteiro cruza por tabelas; um clube, pelos índices.
  const { rows } = await (clubId === null ? overEverything(tx, read) : read());
  const open = [await currentWindow(tx, universeId, day), ...(await countryWindows(tx, universeId, day)).values()].filter((w) => w?.open);
  const moved = open.length ? await movedInWindow(tx, universeId, Number(day.slice(0, 4)), [...new Set(open.map((w) => w!.code))]) : new Set<string>(), year = Number(day.slice(0, 4));
  // Quem chegou livre nesta janela também não troca de clube outra vez nela.
  if (open.length) for (const id of await signedFreeSince(tx, universeId, open.map((w) => w!.opensOn).sort()[0]!)) moved.add(id);
  const out = new Map<string, MarketPlayer>();
  for (const r of rows) {
    // Inscrito em duas equipes: conta a mais alta.
    const known = out.get(r.id);
    if (known && CATEGORIES.indexOf(known.category) <= CATEGORIES.indexOf(r.category)) continue;
    out.set(r.id, {
      id: r.id, key: `${r.name}|${r.birth}`, name: r.name, age: r.age, seasonAge: year - Number(r.birth.slice(0, 4)), position: r.position, country: r.country, confederation: r.confederation,
      level: levelOf(r, r.position), shown: rating(r, r.position === 'GK'), potential: null, clubId: r.clubId, category: r.category, wage: Number(r.wage), until: r.until, moved: moved.has(r.id),
    });
  }
  return [...out.values()].sort((a, b) => compareText(a.key, b.key));
}

/** Atletas sem contrato nem elenco amanhã nem depois. clubId é o do último clube, ou vazio; category é provisória. released: dispensado nesta temporada. */
export async function freePlayers(tx: Tx, universeId: string, day: string, only: { position?: Position; playerId?: string }): Promise<(MarketPlayer & { released: boolean; freeSince: string | null })[]> {
  const { rows } = await tx.query<{ id: string; name: string; birth: string; age: number; position: Position; country: string; confederation: string | null; last: string | null; released: boolean; freeSince: string | null } & Record<(typeof ATTRIBUTES)[number], number>>(
    `SELECT p.id, p.full_name name, p.birth_date::text birth, extract(year FROM age($2::date, p.birth_date))::int age, p.position, p.country_id country, k.confederation_id confederation,
       (SELECT c.club_id FROM contracts.contract c WHERE c.player_id = p.id ORDER BY c.period DESC LIMIT 1) "last",
       (SELECT max(upper(c.period))::text FROM contracts.contract c WHERE c.player_id = p.id) "freeSince",
       EXISTS (SELECT 1 FROM contracts.release r WHERE r.player_id = p.id AND r.released_on >= date_trunc('year', $2::date)::date) released, ${ATTRIBUTES.map((a) => `h.${a}`).join(', ')}
     FROM players.player p JOIN world.country k ON k.id = p.country_id
     JOIN LATERAL (SELECT * FROM players.attribute_history h WHERE h.player_id = p.id AND h.effective_on <= $2::date ORDER BY h.effective_on DESC LIMIT 1) h ON true
     WHERE p.universe_id = $1 AND p.gender = 'men' AND NOT p.outside AND (p.retired_on IS NULL OR p.retired_on > $2::date + 1) AND ($3::text IS NULL OR p.position = $3) AND ($4::bigint IS NULL OR p.id = $4)
       AND NOT EXISTS (SELECT 1 FROM contracts.contract c WHERE c.player_id = p.id AND upper(c.period) > $2::date + 1)
       AND NOT EXISTS (SELECT 1 FROM academy.squad_member s WHERE s.player_id = p.id AND (upper_inf(s.period) OR upper(s.period) > $2::date + 1))`, [universeId, day, only.position ?? null, only.playerId ?? null]);
  const year = Number(day.slice(0, 4));
  return rows.map((r) => ({
    id: r.id, key: `${r.name}|${r.birth}`, name: r.name, age: r.age, seasonAge: year - Number(r.birth.slice(0, 4)), position: r.position, country: r.country, confederation: r.confederation,
    level: levelOf(r, r.position), shown: rating(r, r.position === 'GK'), potential: null, clubId: r.last ?? '', category: 'men_first' as const, wage: 0, until: day, moved: false, released: r.released, freeSince: r.freeSince,
  })).sort((a, b) => compareText(a.key, b.key));
}

/** Fotografia do mercado. Exige o universo travado por quem chama: a partir daqui só esta transação mexe em elencos, contratos e caixa dos clubes. */
export async function openMarket(tx: Tx, u: { id: string; day: string; seed: string }, common: OpenWindow, clubs?: Map<string, MarketClub>): Promise<Market> {
  const all = await marketPlayers(tx, u.id, u.day), byClub = clubs ?? await marketClubs(tx, u.id, true), own = await countryWindows(tx, u.id, u.day);
  const squads = new Map([...byClub.keys()].map((id) => [id, [] as MarketPlayer[]]));
  for (const p of all) squads.get(p.clubId)!.push(p);
  return {
    universeId: u.id, seed: u.seed, day: u.day, tomorrow: shift(u.day, 1), year: Number(u.day.slice(0, 4)), windowOf: (id) => own.get(byClub.get(id)!.country) ?? common,
    clubs: byClub, players: new Map(all.map((p) => [p.id, p])), squads, money: new Map(), rate: wageRate(all),
  };
}

/** Situação financeira e opinião dos donos sobre o potencial, só de quem vai decidir hoje. */
export async function study(tx: Tx, m: Market, clubIds: Iterable<string>): Promise<void> {
  const ids = [...new Set(clubIds)].filter((id) => !m.money.has(id));
  if (!ids.length) return;
  for (const [id, h] of await financialHealth(tx, ids)) m.money.set(id, {
    cash: Number(h.cashCents), loans: Number(h.loansCents), payables: Number(h.payablesCents), payroll: Number(h.payrollCents), suggested: Number(h.suggestedPayrollCents),
  });
  const { rows } = await tx.query<{ p: string; c: string; mid: number }>(
    `SELECT DISTINCT ON (player_id, club_id) player_id p, club_id c, ((low + high) / 2.0)::float8 mid FROM academy.potential_estimate
     WHERE club_id = ANY($1) AND estimated_on BETWEEN $2::date - 400 AND $2::date ORDER BY player_id, club_id, estimated_on DESC`, [ids, m.day]);
  for (const r of rows) { const p = m.players.get(r.p); if (p?.clubId === r.c) p.potential = r.mid; }
}

export const buyerOf = (m: Market, id: string): Buyer => ({ club: m.clubs.get(id)!, squad: m.squads.get(id)!, money: m.money.get(id)!, rate: m.rate, seed: m.seed, year: m.year });
const sellerOf = (m: Market, id: string): Seller => ({ ...buyerOf(m, id), day: m.day });

export type Obstacle = Limit | Unfit | 'no_cash' | 'recovering' | 'player_gone' | 'payroll' | 'wage' | 'price' | 'pair';
/** O que impede a transferência agora, pelas regras que valem para todos os clubes, de pessoa ou não. */
/** O que a oferta vale hoje para quem vende: parcelas descontadas e meio bônus. */
export const todayWorth = (feeCents: number, plan: Plan): number => Math.round(feeCents * presentFactor(plan.installments) + DEFER.bonus * Number(plan.bonusCents));
/** O contrário de todayWorth: quanto pôr na mesa para a oferta valer isto hoje, nas mesmas parcelas e com o mesmo bônus. */
export const priceToday = (worth: number, plan: Plan): number => (plan.installments === 1 && !plan.bonusGames ? worth
  : Math.max(100_000, Math.ceil((worth - DEFER.bonus * Number(plan.bonusCents)) / presentFactor(plan.installments) / 100_000) * 100_000));
/** Parte sem centavos, que o jogo não usa: arredonda para baixo, e a última parcela fecha a conta. */
const part = (total: bigint, times: bigint): bigint => (total / times / 100n) * 100n;
export const firstPayment = (fee: bigint, installments: number): bigint => (installments === 1 ? fee : part(fee, BigInt(installments)));
/** O mesmo dia, anos depois; 29 de fevereiro vira 28. */
const yearsLater = (day: string, years: number): string => `${Number(day.slice(0, 4)) + years}${day.slice(4) === '-02-29' ? '-02-28' : day.slice(4)}`;
export const planOf = async (tx: Tx, negotiationId: string): Promise<Plan> => (await plansOf(tx, [negotiationId])).get(negotiationId) ?? CASH_PLAN;
/** A multa deste atleta no clube dele. Só clube do computador: de uma pessoa ninguém leva atleta sem o sim dela. */
export function clauseOf(m: Pick<Market, 'clubs' | 'players' | 'seed' | 'year'>, p: MarketPlayer): number | null {
  const seller = m.clubs.get(p.clubId)!;
  if (seller.control !== 'ai') return null;
  return releaseClause(p.wage, guideFee(wageRate([...m.players.values()].filter((x) => x.position === p.position)), m.seed, seller, p, m.year));
}
/** A oferta paga a multa: uma pessoa comprando, à vista, o valor inteiro ou mais, sem parte de revenda. O vendedor não pode recusar nem pedir mais. */
export function paysClause(m: Market, n: { playerId: string; buyerClubId: string; feeCents: bigint; sellOnPct?: number }, plan: Plan): boolean {
  const p = m.players.get(n.playerId), clause = p ? clauseOf(m, p) : null;
  return clause !== null && m.clubs.get(n.buyerClubId)!.control === 'human' && plan.installments === 1 && !n.sellOnPct && n.feeCents >= BigInt(clause);
}
export async function obstacle(tx: Tx, m: Market, n: { playerId: string; sellerClubId: string; buyerClubId: string; toCategory: string; feeCents: bigint; wageCentsMonth: bigint; sellOnPct?: number; sellOnProfit?: boolean; id?: string; plan?: Plan }): Promise<Obstacle | null> {
  const plan = n.plan ?? (n.id ? await planOf(tx, n.id) : CASH_PLAN);
  const p = m.players.get(n.playerId), seller = m.clubs.get(n.sellerClubId)!, buyer = m.clubs.get(n.buyerClubId)!;
  if (!p || p.clubId !== n.sellerClubId) return 'player_gone';
  const found = unfit(p, seller.country, buyer.country) ?? limit(p, m.squads.get(seller.id)!, m.squads.get(buyer.id)!, n.toCategory as Category, squadMax(n.toCategory as Category, buyer.control));
  if (found) return found;
  if (buyer.recovering) return 'recovering';
  await lockAccounts(tx, [buyer.id]);
  // Conta em atraso primeiro: comprar com ela aberta seria gastar o dinheiro dos outros.
  if ((await balance(tx, buyer.id, 'cash')) < n.feeCents / BigInt(plan.installments) || (await balance(tx, buyer.id, 'payables')) < 0n || (await overdue(tx, buyer.id, m.day))) return 'no_cash';
  if (buyer.control === 'human' && seller.control === 'human' && (await dealsBetween(tx, seller.id, buyer.id, m.year, m.windowOf(buyer.id).code)) >= MARKET.dealsPerPair) return 'pair';
  if (buyer.control === 'ai') return null; // a IA paga o que avalia e conta a folga da folha antes de oferecer
  const { min, max } = feeRange(m.rate, m.seed, p, m.year, seller.control);
  // O percentual da próxima venda conta como parte do preço: sem isso, um amigo levaria um craque por quase nada.
  const total = sellOnWorth(todayWorth(Number(n.feeCents), plan), n.sellOnPct ?? 0, p.seasonAge, n.sellOnProfit);
  if (total < min || (total > max && !(paysClause(m, n, plan) && n.feeCents === BigInt(clauseOf(m, p)!)))) return 'price';
  // A folha é a de amanhã, com o que já se fechou hoje.
  const payroll = m.squads.get(buyer.id)!.reduce((sum, x) => sum + BigInt(x.wage), 0n);
  if (payroll + n.wageCentsMonth > (await payrollCeiling(tx, buyer.id))) return 'payroll';
  return n.wageCentsMonth > (await wageCeiling(tx, m.universeId, m.day)) ? 'wage' : null;
}
/**
 * Maior salário que uma pessoa pode oferecer neste mundo, seja quem for o atleta: não conta nada sobre ele, e só mudaria se um décimo dos
 * profissionais mudasse junto. Fica bem acima do que o atleta mais caro pede; a folha do clube costuma parar antes.
 */
export async function wageCeiling(tx: Tx, universeId: string, day: string): Promise<bigint> {
  const { rows } = await tx.query<{ w: string | null }>(
    `SELECT percentile_disc(.9) WITHIN GROUP (ORDER BY c.wage_cents_month)::text w FROM contracts.contract c JOIN academy.squad_member s ON s.player_id = c.player_id AND s.period @> $2::date
     JOIN clubs.team t ON t.id = s.team_id AND t.club_id = c.club_id WHERE c.universe_id = $1 AND c.period @> $2::date AND t.category = 'men_first'`, [universeId, day]);
  const top = BigInt(rows[0]!.w ?? 0), least = BigInt(WAGE_FLOOR.men_first * 100);
  return (top > least ? top : least) * BigInt(MARKET.wageCeiling);
}
/**
 * Folha mensal até a qual uma pessoa ainda assume salário novo. Conta em atraso não derruba ninguém: sem este teto, ela contrataria todo mundo a
 * qualquer salário. Em acordo de dívida vale só o que as contas sustentam.
 * Na temporada em que caiu de divisão, o teto é o que o clube sustenta com a receita nova; quem já gasta mais mantém a folha, sem aumentar.
 */
export const payrollCeiling = async (tx: Tx, clubId: string): Promise<bigint> => (await payrollLimit(tx, clubId)).limit;

/** O teto e, quando a queda de divisão o baixou, quanto ele seria sem ela: é o que a tela precisa para explicar. */
export async function payrollLimit(tx: Tx, clubId: string): Promise<{ limit: bigint; beforeRelegation: bigint | null }> {
  const h = (await financialHealth(tx, [clubId])).get(clubId)!, typical = h.projectedRevenueCents * BigInt(MARKET.humanPayrollPct) / 1200n;
  const usual = h.recovery || h.suggestedPayrollCents > typical ? h.suggestedPayrollCents : typical;
  const held = h.payrollCents > h.suggestedPayrollCents ? h.payrollCents : h.suggestedPayrollCents;
  if (h.recovery || held >= usual || !await relegated(tx, clubId)) return { limit: usual, beforeRelegation: null };
  return { limit: held, beforeRelegation: usual };
}

/** A liga nacional do profissional nesta temporada é de divisão mais baixa que a da anterior. Estadual não conta. */
const relegated = async (tx: Tx, clubId: string): Promise<boolean> => (await tx.query<{ down: boolean | null }>(
  `WITH s AS (SELECT e.season::int season, min(k.tier) tier FROM clubs.team t JOIN competitions.entry n ON n.team_id = t.id JOIN competitions.edition e ON e.id = n.edition_id
     JOIN competitions.competition k ON k.id = e.competition_id JOIN world.universe u ON u.id = k.universe_id
     WHERE t.club_id = $1 AND t.category = 'men_first' AND k.region IS NULL AND k.tier IS NOT NULL AND e.season::int >= extract(year FROM u.current_day)::int - 1
       AND e.season::int <= extract(year FROM u.current_day)::int GROUP BY 1)
   SELECT (SELECT tier FROM s ORDER BY season DESC LIMIT 1) > (SELECT tier FROM s ORDER BY season LIMIT 1) down`, [clubId])).rows[0]!.down === true;

const CLOSES: Record<Obstacle, Reason> = {
  no_cash: 'no_cash', recovering: 'no_cash', payroll: 'payroll_limit', wage: 'payroll_limit', pair: 'window_closed', price: 'fee_too_high', player_gone: 'player_gone', moved_this_window: 'player_gone', under_16: 'player_gone', foreign_minor: 'player_gone',
  'seller.minimum': 'squad_minimum', 'seller.goalkeepers': 'squad_minimum', 'buyer.maximum': 'squad_full', 'buyer.over_age': 'squad_full', 'buyer.under_age': 'squad_full',
};

/**
 * Os clubes se acertaram: o atleta responde e, se aceita, tudo muda de lado nesta transação: dinheiro hoje, contrato e elenco amanhã.
 * O que não puder ser cumprido cancela a negociação, com o motivo, sem mexer em mais nada.
 */
export async function settle(tx: Tx, m: Market, n: Negotiation, agreed?: { signingCents: bigint; agentCents: bigint; contractUntil: string }): Promise<Negotiation> {
  // Uma pessoa ainda senta com o atleta e o empresário: os clubes acertarem o valor não assina o contrato.
  if (!agreed && m.clubs.get(n.buyerClubId)!.control === 'human' && !(await talksOf(tx, [n.id])).has(n.id)) return talk(tx, m, n);
  const blocked = await obstacle(tx, m, n);
  if (blocked) return advance(tx, n, m.day, { kind: 'cancel', side: 'system', reason: CLOSES[blocked] });
  const p = m.players.get(n.playerId)!, seller = m.clubs.get(n.sellerClubId)!, buyer = m.clubs.get(n.buyerClubId)!;
  const answer = agreed ? { ok: true } as const : answerPlayer(m.seed, m.year, p, seller, m.squads.get(seller.id)!, buyer, Number(n.wageCentsMonth));
  let wage = n.wageCentsMonth;
  if (!answer.ok && answer.reason === 'wage' && buyer.control === 'ai' && answer.minimum <= MARKET.wageStretch * Number(wage)) {
    // O clube da IA melhora o salário na mesma conversa, se a folha dele aguenta; já uma pessoa vê quanto o atleta queria e decide.
    await study(tx, m, [buyer.id]);
    if (answer.minimum <= wageRoom(buyerOf(m, buyer.id), p.position)) wage = BigInt(answer.minimum);
  }
  if (!answer.ok && wage === n.wageCentsMonth) return advance(tx, n, m.day, { kind: 'reject', side: 'player', reason: answer.reason, wageCentsMonth: BigInt(answer.minimum) });

  await openAccounts(tx, [seller.id, buyer.id]);
  await lockAccounts(tx, [seller.id, buyer.id]);
  // Um atleta troca de clube no máximo uma vez por dia: dia, nome e nascimento bastam, e valem em qualquer banco.
  const idempotencyKey = `transfer:${m.day}:${p.key}`, fee = n.feeCents;
  // Com o contrato ainda no vendedor: é o que diz se a cláusula dele segue valendo.
  const owed = await dues(tx, { playerId: p.id, day: m.day, feeCents: fee, sellerClubId: seller.id, buyerClubId: buyer.id });
  // A entrada cobre ao menos o que o vendedor repassa no mesmo dia; o resto vence de ano em ano.
  const plan = await planOf(tx, n.id), levied = owed.reduce((sum, d) => sum + d.cents, 0n);
  const first = firstPayment(fee, plan.installments), whole = ((levied + 99n) / 100n) * 100n, upfront = first > levied ? first : whole < fee ? whole : fee;
  if (plan.installments > 1 && (await balance(tx, buyer.id, 'cash')) < upfront) return advance(tx, n, m.day, { kind: 'cancel', side: 'system', reason: CLOSES.no_cash });
  // O que sobra vence em partes iguais, de ano em ano; a última fecha a conta.
  const times = BigInt(plan.installments - 1), rest = fee - upfront;
  const later = rest > 0n ? Array.from({ length: plan.installments - 1 }, (_, i) => ({ dueOn: yearsLater(m.day, i + 1), cents: i === plan.installments - 2 ? rest - part(rest, times) * (times - 1n) : part(rest, times) })) : [];
  const [sale, purchase] = await postMany(tx, [
    { clubId: seller.id, worldDay: m.day, description: `Venda de ${p.name} ao ${buyer.name}`, idempotencyKey, entries: [{ account: 'cash', cents: upfront }, { account: 'player_sales', cents: -upfront }] },
    { clubId: buyer.id, worldDay: m.day, description: `Compra de ${p.name} do ${seller.name}`, idempotencyKey, entries: [{ account: 'player_purchases', cents: upfront }, { account: 'cash', cents: -upfront }] },
  ]);
  if (sale!.replayed || purchase!.replayed) throw new Error(`transfer ${idempotencyKey} was already paid`);
  const old = await replaceContract(tx, { universeId: m.universeId, playerId: p.id, from: seller.id, to: buyer.id, on: m.tomorrow, until: agreed?.contractUntil ?? n.contractUntil, wageCentsMonth: String(wage) });
  if (!old) throw new Error(`player ${p.id} has no contract to replace`);
  await movePlayer(tx, { universeId: m.universeId, playerId: p.id, teamId: buyer.teams.get(n.toCategory as Category)!, on: m.tomorrow });
  const done = await advance(tx, n, m.day, { kind: 'accept', side: 'player', wageCentsMonth: wage, ...(agreed && { contractUntil: agreed.contractUntil }) });
  if (agreed) {
    const extra = agreed.signingCents + agreed.agentCents;
    const [signing] = extra ? await postMany(tx, [{ clubId: buyer.id, worldDay: m.day, description: `Luvas e comissão de ${p.name}`, idempotencyKey: `signing:${m.day}:${p.key}`, entries: [{ account: 'player_purchases', cents: extra }, { account: 'cash', cents: -extra }] }]) : [null];
    await signTalk(tx, n.id, agreed.signingCents, agreed.agentCents, signing?.id ?? null);
    const money = m.money.get(buyer.id); if (money) money.cash -= Number(extra);
  }
  const debt = { universeId: m.universeId, negotiationId: n.id, playerId: p.id, payerClubId: buyer.id, receiverClubId: seller.id, agreedOn: m.day };
  await recordOwed(tx, [...later.map((x) => ({ ...debt, amountCents: x.cents, dueOn: x.dueOn, games: null })),
    ...(plan.bonusGames ? [{ ...debt, amountCents: BigInt(plan.bonusCents), dueOn: null, games: plan.bonusGames }] : [])]);
  // Antes de registrar a venda: depois dela, a cláusula que o vendedor devia já conta como cumprida.
  const paid = await payDues(tx, { universeId: m.universeId, day: m.day, negotiationId: n.id, player: p, feeCents: fee, sellerClubId: seller.id, buyerClubId: buyer.id }, owed);
  await recordTransfer(tx, done, m.day, { fromCategory: p.category, ...old, saleTransactionId: sale!.id, purchaseTransactionId: purchase!.id });
  if (n.sellOnPct) await recordSellOn(tx, { universeId: m.universeId, playerId: p.id, debtorClubId: buyer.id, creditorClubId: seller.id, pct: n.sellOnPct, negotiationId: n.id, baseCents: n.sellOnProfit ? fee : null, on: m.day });
  for (const d of paid) { const x = m.money.get(d.clubId), from = m.money.get(seller.id); if (x) x.cash += Number(d.cents); if (from) from.cash -= Number(d.cents); }

  m.squads.set(seller.id, m.squads.get(seller.id)!.filter((x) => x !== p));
  m.squads.get(buyer.id)!.push(p);
  for (const [id, sign, change] of [[seller.id, 1, -p.wage], [buyer.id, -1, Number(wage)]] as const) { const x = m.money.get(id); if (x) { x.cash += sign * Number(upfront); x.payroll += change; } }
  Object.assign(p, { clubId: buyer.id, category: n.toCategory, wage: Number(wage), until: done.contractUntil, potential: null, moved: true });
  return done;
}

/** Abre a conversa com o atleta. Quem não viria por salário nenhum diz não aqui. */
/** Por quantos dias a proposta de outro clube ainda conta como disputa na mesa do empresário. */
const RIVALS_DAYS = 60;
async function talk(tx: Tx, m: Market, n: Negotiation): Promise<Negotiation> {
  const blocked = await obstacle(tx, m, n);
  if (blocked) return advance(tx, n, m.day, { kind: 'cancel', side: 'system', reason: CLOSES[blocked] });
  const p = m.players.get(n.playerId)!, seller = m.clubs.get(n.sellerClubId)!, a = answerPlayer(m.seed, m.year, p, seller, m.squads.get(seller.id)!, m.clubs.get(n.buyerClubId)!, 0);
  if (!a.ok && a.reason === 'ambition') return advance(tx, n, m.day, { kind: 'reject', side: 'player', reason: a.reason, wageCentsMonth: n.wageCentsMonth });
  const minimum = a.ok ? Number(n.wageCentsMonth) : a.minimum;
  const rivals = await rivalsFor(tx, p.id, n.buyerClubId, shift(m.day, -RIVALS_DAYS));
  const first = agentAsk(minimum, p.seasonAge, p.until <= contractEnd(m.year, 1), contractYears(n.toCategory as Category, p.seasonAge),
    agentMargin(m.clubs.get(n.buyerClubId)!.reputation, rivals, askMargin(m.seed, m.year, p.key)), rivals);
  // Quem já propôs mais do que ele pediria não o vê pedir menos.
  const ask = { ...first, wageCents: Math.max(first.wageCents, Number(n.wageCentsMonth)) };
  await openTalk(tx, m.universeId, n.id, ask, minimum, p.wage, rivals);
  const next = await advance(tx, n, m.day, { kind: 'counter', side: 'player', terms: { ...n, wageCentsMonth: BigInt(ask.wageCents), contractUntil: contractEnd(m.year, ask.seasons) } });
  await askPerson(tx, m, next);
  return next;
}

/** Todo contrato acaba na virada de um ano: seasons conta o ano corrente. */
export const contractEnd = (year: number, seasons: number): string => `${year + seasons}-01-01`;
/** Avisa que uma pessoa tem o que responder. */
export async function askPerson(tx: Tx, m: Market, n: Negotiation): Promise<void> {
  const clubId = n.awaiting === 'seller' ? n.sellerClubId : n.awaiting === 'buyer' ? n.buyerClubId : null;
  if (clubId && m.clubs.get(clubId)!.control === 'human') await publish(tx, {
    type: 'transfers.answer_needed', version: 1, source: 'transfers', universeId: m.universeId, dedupeKey: `answer-needed:${n.id}:${n.version}`, data: { negotiationId: n.id, clubId, expiresOn: n.expiresOn },
  });
}

/** A resposta de um clube da IA. Quem manda no clube é uma pessoa: nada acontece, por mais que o prazo aperte. */
export async function reply(tx: Tx, m: Market, n: Negotiation): Promise<Negotiation> {
  const side = n.awaiting!, id = side === 'seller' ? n.sellerClubId : n.buyerClubId, p = m.players.get(n.playerId);
  if (!p || p.clubId !== n.sellerClubId || p.moved) return advance(tx, n, m.day, { kind: 'cancel', side: 'system', reason: 'player_gone' });
  if (m.clubs.get(id)!.control === 'human') return n;
  await study(tx, m, [id]);
  const by = { side, control: 'ai' } as const, pct = n.sellOnPct ?? 0, profit = !!n.sellOnProfit, worthOf = (cents: number, share: number, onProfit = profit): number => sellOnWorth(cents, share, p.seasonAge, onProfit);
  // O clube do computador compara tudo como preço à vista.
  const plan = await planOf(tx, n.id), today = (cents: number): number => todayWorth(cents, plan);
  const fee = worthOf(today(Number(n.feeCents)), pct);
  const no = (reason: Reason) => advance(tx, n, m.day, { kind: 'reject', ...by, reason });
  const priceFor = (cents: number, share: number): number => priceToday(cashFor(cents, share, p.seasonAge, profit), plan);
  const counter = async (cents: number, share = pct) => { const next = await advance(tx, n, m.day, { kind: 'counter', ...by, terms: { ...n, feeCents: BigInt(priceFor(cents, share)), sellOnPct: share } }); await askPerson(tx, m, next); return next; };
  const yes = async () => settle(tx, m, await advance(tx, n, m.day, { kind: 'accept', ...by }));
  if (side === 'seller') {
    // Antes do preço: um clube no mínimo de atletas não vende ninguém.
    if (limit(p, m.squads.get(id)!, [], p.category)?.startsWith('seller')) return no('squad_minimum');
    const s = sellerOf(m, id), buyer = m.clubs.get(n.buyerClubId)!;
    if (paysClause(m, n, plan)) return yes();
    // Só a pessoa leva a porta na cara: a IA oferece sempre perto do que avalia.
    if (buyer.control === 'human') {
      const rate = wageRate([...m.players.values()].filter((x) => x.position === p.position));
      if (fee < MARKET.insult * Math.min(guideFee(rate, m.seed, buyer, p, m.year), askingPrice(s, p))) {
        await closeDoor(tx, { universeId: m.universeId, sellerClubId: id, buyerClubId: buyer.id, negotiationId: n.id, on: m.day, reopensOn: shift(m.day, MARKET.doorDays) });
        return no('insulting_offer');
      }
    }
    const moves = await movesOf(tx, [n.id]), asked = moves.filter((x) => x.side === 'seller' && x.kind === 'counter'), bids = moves.filter((x) => x.side === 'buyer' && (x.kind === 'offer' || x.kind === 'counter'));
    const full = (x: { feeCents: string; sellOnPct: number; sellOnProfit: boolean }): number => worthOf(today(Number(x.feeCents)), x.sellOnPct, x.sellOnProfit), last = asked.at(-1);
    const a = answerOffer(s, p, fee, asked.length, last ? full(last) : 0, bids.length < 2 || fee > full(bids.at(-2)!));
    // Quem forma e vende jovem costuma guardar parte da revenda em vez de pedir tudo à vista.
    const keeps = !pct && p.seasonAge <= SELL_ON.maxAge && SELL_ON.keeps.includes(s.club.profile) ? SELL_ON.ask : pct;
    return a.kind === 'accept' ? yes() : a.kind === 'reject' ? no(a.reason) : counter(a.fee, keeps);
  }
  const b = buyerOf(m, id), i = appraiser(b)(p, m.clubs.get(n.sellerClubId)!);
  if (!i) return no('no_need');
  if (fee <= i.max * 1.03 && Number(n.feeCents) / plan.installments <= b.money.cash) return yes();
  return n.version > 3 || i.max < .7 * fee ? no('fee_too_high') : counter(i.max);
}

export function aiPlan(feeCents: number, cashCents: number, seasonAge: number): Plan {
  const installments = feeCents > cashCents * AI_PLAN.cashShare ? 3 : 1, young = seasonAge < AI_PLAN.youngUnder;
  if (installments === 1 && !young) return CASH_PLAN;
  return { installments, bonusCents: young ? String(Math.ceil(feeCents * AI_PLAN.bonusShare / 1e7) * 1e7) : '0', bonusGames: young ? AI_PLAN.bonusGames : 0 };
}

/** Abre a conversa do comprador com quem mais lhe interessa, se houver alguém. */
async function shop(tx: Tx, m: Market, club: MarketClub, open: Negotiation[], shelves: Shelves, tried: Set<string>, asked: Map<string, number>, shut: ReadonlyMap<string, string>): Promise<Negotiation | null> {
  const mine = open.filter((n) => n.buyerClubId === club.id && n.state === 'open').length;
  // Elenco cheio não encerra a busca: só o teto do elenco (SQUAD) encerra. O clube que já tem o tamanho que quer olha mercado para melhorar,
  // e o piso de nível por posição (judge) segura as compras que não melhoram o time.
  if (mine >= MARKET.openPerBuyer || m.squads.get(club.id)!.filter((p) => p.category === 'men_first').length + mine >= SQUAD.men_first.max) return null;
  const b = buyerOf(m, club.id), appraise = appraiser(b);
  let best: Interest | null = null;
  for (const p of appraise.within(shelves)) {
    const seller = m.clubs.get(p.clubId)!;
    if (shut.has(`${club.id}/${seller.id}`)) continue;
    if (seller.control === 'human' && (asked.get(seller.id) ?? 0) >= MARKET.openPerHumanSeller) continue;
    const i = appraise(p, seller);
    // O tamanho dos elencos é público: não se procura quem não pode vender.
    if (i && (!best || compareInterest(i, best) < 0) && !tried.has(`${club.id}/${p.id}`) && !limit(p, m.squads.get(seller.id)!, m.squads.get(club.id)!, 'men_first')) best = i;
  }
  if (!best) return null;
  const { fee, seasons, sellOnPct } = firstOffer(b, best), window = m.windowOf(club.id), end = shift(m.day, MARKET.answerDays), p = best.player;
  // De uma pessoa, compra grande para o caixa sai em três vezes, e jovem leva bônus por jogos: à vista, vale o mesmo que ofereceria.
  const plan: Plan = m.clubs.get(p.clubId)!.control === 'human' ? aiPlan(fee, b.money.cash, p.seasonAge) : CASH_PLAN;
  const terms: Terms = { feeCents: BigInt(plan === CASH_PLAN ? fee : priceToday(fee, plan)), wageCentsMonth: BigInt(best.wage), contractUntil: contractEnd(m.year, seasons), sellOnPct };
  const n = await propose(tx, {
    universeId: m.universeId, playerId: p.id, sellerClubId: p.clubId, buyerClubId: club.id, windowCode: window.code, openedOn: m.day,
    expiresOn: end < window.closesOn ? end : window.closesOn, toCategory: 'men_first', control: 'ai', ...terms,
  });
  await savePlan(tx, m.universeId, n.id, plan);
  tried.add(`${club.id}/${p.id}`);
  asked.set(p.clubId, (asked.get(p.clubId) ?? 0) + 1);
  await askPerson(tx, m, n);
  return n;
}

const scales = new WeakMap<Market, Scale>();
/** O clube contrata um atleta livre, se algum serve. Vale a partir de amanhã, e fica no mesmo registro das propostas feitas por pessoas. */
async function signFree(tx: Tx, m: Market, club: MarketClub, free: Map<string, MarketPlayer>): Promise<boolean> {
  let scale = scales.get(m);
  if (!scale) scales.set(m, scale = wageScale(m.players.values()));
  const d = pickFree(buyerOf(m, club.id), free.values(), m.clubs, scale);
  if (!d) return false;
  const p = d.player, until = contractEnd(m.year, d.seasons), wageCentsMonth = String(d.wage);
  // Se uma pessoa dirigia o clube neste mês, as tentativas dela contam no mesmo limite.
  const attempt = (await offersOf(tx, club.id, [p.id], m.day)).filter((o) => o.kind === 'free_agent').length + 1;
  if (attempt > DEALS.offersPerMonth) return false;
  await recordOffer(tx, {
    universeId: m.universeId, clubId: club.id, playerId: p.id, kind: 'free_agent', madeOn: m.day, attempt, contractId: null, category: 'men_first',
    oldWageCentsMonth: '0', wageCentsMonth, contractUntil: until, outcome: 'accepted', reason: null, askedWageCentsMonth: null, askedUntil: null,
  });
  await signContract(tx, { universeId: m.universeId, clubId: club.id, playerId: p.id, on: m.tomorrow, until, wageCentsMonth });
  await movePlayer(tx, { universeId: m.universeId, playerId: p.id, teamId: club.teams.get('men_first')!, on: m.tomorrow });
  free.delete(p.id);
  Object.assign(p, { clubId: club.id, category: 'men_first', wage: d.wage, until, moved: true });
  m.players.set(p.id, p);
  m.squads.get(club.id)!.push(p);
  m.money.get(club.id)!.payroll += d.wage;
  return true;
}

/**
 * Fora das janelas, o clube da IA com o profissional abaixo do mínimo contrata quem já estava livre quando a janela fechou.
 * Sem clube curto, custa só a primeira consulta.
 */
async function coverShort(tx: Tx, u: { id: string; day: string; seed: string }, common: OpenWindow): Promise<number> {
  const short = (await tx.query<{ id: string }>(
    `SELECT c.id FROM clubs.club c JOIN clubs.team t ON t.club_id = c.id AND t.category = 'men_first'
     LEFT JOIN academy.squad_member s ON s.team_id = t.id AND s.period @> $2::date + 1 WHERE c.universe_id = $1 GROUP BY c.id HAVING count(s.player_id) < $3`,
    [u.id, u.day, SQUAD.men_first.min])).rows.map((r) => r.id);
  if (!short.length) return 0;
  const clubs = await marketClubs(tx, u.id, true);
  const buyers = short.flatMap((id) => { const c = clubs.get(id); return c && c.teams.has('men_first') && lookingToday(u.seed, c, u.day) ? [c] : []; });
  if (!buyers.length) return 0;
  const found = (await freePlayers(tx, u.id, u.day, {})).filter((p) => !p.released);
  const order = (c: MarketClub): number => seedOf(u.seed, `market-order-${u.day}`, c.name);
  const m = await openMarket(tx, u, common, clubs);
  await study(tx, m, buyers.map((c) => c.id));
  let signed = 0;
  for (const c of buyers.sort((a, b) => order(a) - order(b))) {
    const closed = await lastClose(tx, u.id, u.day, c.id);
    const free = new Map(found.filter((p) => !m.players.has(p.id) && closed !== null && freeByClose(p.freeSince, closed)).map((p) => [p.id, p as MarketPlayer]));
    if (free.size && await signFree(tx, m, c, free)) signed++;
  }
  return signed;
}

export interface MarketDay { open: boolean; answered: number; offers: number; transfers: number; expired: number; signed: number }
/**
 * O dia do mercado, na transação que fecha o dia do mundo. Primeiro as respostas, depois as conversas novas e por fim os prazos.
 * Fora das janelas custa uma consulta. Nada aqui depende de id: a ordem vem da chave natural e da semente do universo.
 */
export async function marketDay(tx: Tx, u: { id: string; day: string; seed: string }, decide: Decide = unguarded): Promise<MarketDay> {
  const out: MarketDay = { open: false, answered: 0, offers: 0, transfers: 0, expired: 0, signed: 0 };
  const common = await currentWindow(tx, u.id, u.day);
  if (!common) return out;
  const own = await countryWindows(tx, u.id, u.day), opened = [common, ...own.values()].filter((w) => w.open).map((w) => w.opensOn);
  if (!opened.length) { out.signed = await coverShort(tx, u, common); return out; }
  out.open = true;
  const clubs = await marketClubs(tx, u.id, true), started = await openNegotiations(tx, u.id);
  const buying = (c: MarketClub): boolean => { const w = own.get(c.country) ?? common; return w.open && u.day <= shift(w.closesOn, -MARKET.quietDays); };
  const looking = [...clubs.values()].filter((c) => buying(c) && lookingToday(u.seed, c, u.day));
  if (!started.length && !looking.length) return out;
  let m = await openMarket(tx, u, common, clubs); const order = (...key: string[]): number => seedOf(u.seed, `market-order-${u.day}`, key.join('/'));
  const nameOf = (id: string): string => clubs.get(id)!.name;

  // Várias ofertas pelo mesmo atleta: o vendedor começa pela maior.
  const people = new Map((await tx.query<{ id: string; key: string }>(`SELECT id, full_name || '|' || birth_date "key" FROM players.player WHERE id = ANY($1)`, [started.map((n) => n.playerId)])).rows.map((r) => [r.id, r.key]));
  const queue = started.map((n) => ({ n, first: order(people.get(n.playerId)!), key: `${people.get(n.playerId)!}/${nameOf(n.buyerClubId)}` }))
    .sort((a, b) => a.first - b.first || (a.n.feeCents === b.n.feeCents ? compareText(a.key, b.key) : a.n.feeCents > b.n.feeCents ? -1 : 1));
  await study(tx, m, [...started.map((n) => (n.awaiting === 'seller' ? n.sellerClubId : n.buyerClubId)), ...looking.map((c) => c.id)]);
  const now: Negotiation[] = [];
  // Desfeita uma decisão, a fotografia do mercado em memória não vale mais.
  // Quem ainda vai procurar reforço entra junto: sem isso, uma resposta que falha derrubava o resto do mercado do dia.
  const reread = async (ids: readonly string[]) => { m = await openMarket(tx, u, common, clubs); await study(tx, m, [...ids, ...looking.map((c) => c.id)]); };
  const sides = started.flatMap((n) => [n.sellerClubId, n.buyerClubId]);
  for (const { n } of queue) {
    // Conversa de pessoa no último dia não é desfeita: venceria por uma falha que não é dela. O dia espera.
    const theirs = [n.sellerClubId, n.buyerClubId].some((id) => clubs.get(id)!.control === 'human'), last = n.expiresOn <= u.day || m.windowOf(n.buyerClubId).closesOn <= u.day;
    let after = n;
    if (!await decide('market_reply', async () => { after = await reply(tx, m, n); }, { skippable: !(theirs && last) })) { after = n; await reread(sides); }
    if (after !== n) out.answered++;
    if (after.state === 'completed') out.transfers++;
    now.push(after);
  }

  if (looking.length) {
    const open = now.length, { offers, transfers, signed } = out;
    if (!await decide('market', async () => {
      const tried = await triedSince(tx, u.id, opened.sort()[0]!), shelves = shelve(m.players.values()), asked = new Map<string, number>(), shut = await closedDoors(tx, u.id, u.day);
      // Só os livres acima da média dos profissionais: com todos, que não custam taxa, as compras quase acabavam. Os outros esperam a virada.
      const pros = [...m.players.values()].filter((p) => p.category === 'men_first'), average = pros.reduce((n, p) => n + p.level, 0) / Math.max(1, pros.length);
      const free = new Map((await freePlayers(tx, u.id, u.day, {})).filter((p) => !p.released && p.level > average).map((p) => [p.id, p as MarketPlayer]));
      for (const n of now) if (n.state === 'open') asked.set(n.sellerClubId, (asked.get(n.sellerClubId) ?? 0) + 1);
      for (const c of looking.map((c) => [c, order(c.name)] as const).sort((a, b) => a[1] - b[1]).map(([c]) => c)) {
        // Quem está sem contrato não custa nada: o clube olha primeiro ali, e no dia em que contrata não procura outro.
        if (free.size && c.teams.has('men_first') && await signFree(tx, m, c, free)) { out.signed++; continue; }
        const n = await shop(tx, m, c, now, shelves, tried, asked, shut);
        if (n) { now.push(n); out.offers++; }
      }
      out.offers += await salesDay(tx, m, u, now, buying, tried, shut);
      await aiStakes(tx, m, looking);
    })) { now.length = open; Object.assign(out, { offers, transfers, signed }); await reread(sides); }
  }
  for (const n of now) if (n.state === 'open') {
    const p = m.players.get(n.playerId), gone = !p || p.clubId !== n.sellerClubId, { closesOn } = m.windowOf(n.buyerClubId);
    if (gone) await advance(tx, n, u.day, { kind: 'cancel', side: 'system', reason: 'player_gone' });
    else if (n.expiresOn <= u.day || closesOn <= u.day) { await advance(tx, n, u.day, { kind: 'expire', side: 'system', reason: closesOn <= u.day ? 'window_closed' : 'deadline' }); out.expired++; }
  }
  return out;
}

export interface MarketProfile { secondaryPositions: string[]; preferredFoot: 'left' | 'right' | 'both'; heightCm: number; year: { matches: number; goals: number; assists: number } }
/** O que as listas do mercado mostram além do nível: posições, pé, altura e os jogos por clube no ano, até hoje. */
export async function profilesOf(tx: Tx, ids: readonly string[], day: string): Promise<Map<string, MarketProfile>> {
  const done = await clubTotals(tx, ids, `${day.slice(0, 4)}-01-01`, day);
  return new Map((await playersOn(tx, [...ids], day)).map((c) => [c.id, {
    secondaryPositions: c.secondaryPositions, preferredFoot: c.preferredFoot as MarketProfile['preferredFoot'], heightCm: c.heightCm, year: done.get(c.id) ?? { matches: 0, goals: 0, assists: 0 },
  }]));
}
