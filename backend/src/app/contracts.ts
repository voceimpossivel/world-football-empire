import { inShortTx, type Db, type Tx } from '../platform/db.ts';
import { audit } from '../platform/audit.ts';
import { AppError } from '../platform/errors.ts';
import { publish } from '../platform/events.ts';
import { leaveSquads, movePlayer } from '../modules/academy/contract.ts';
import { clubControl, clubHeads, teamHead } from '../modules/clubs/contract.ts';
import { clubDeals, dealOn, monthlyWages, offersOf, recordOffer, releaseOf, releasePlayer, replaceContract, signContract, type Deal, type Offer } from '../modules/contracts/contract.ts';
import { balance, lockAccounts, openAccounts, postTransaction, recoveries } from '../modules/finance/contract.ts';
import { preferredLineups } from '../modules/matches/contract.ts';
import { injuriesOn } from '../modules/medical/contract.ts';
import { lockClubRoles, permissionsOf } from '../modules/permissions/contract.ts';
import { playersOn } from '../modules/players/contract.ts';
import { promisesOf, unrestOf, raisesOf, openRaise, RAISE } from '../modules/squad/contract.ts';
import { mayPromisePlace } from '../modules/squad/place.ts';
import { PROMISED } from './world/lineup.ts';
import { approachesOf, currentWindow, freeByClose, lastClose, hostedBy, preContractsFor, type Approach , listedOf, recordListing } from '../modules/transfers/contract.ts';
import { lockUniverse } from '../modules/world/contract.ts';
import { CATEGORIES, type Category, type Position } from './universe/generate.ts';
import { committedWages } from './club-health.ts';
import { contractEnd, freePlayers, marketClubs, marketPlayers, payrollCeiling, payrollLimit, profilesOf, wageCeiling } from './world/market.ts';
import { LAST_YEAR, PRE_CONTRACT, stance, type LastYear, type Stance } from './world/ambition.ts';
import { lastYearOf } from './world/dispute.ts';
import { promiseSigning, REINFORCEMENT, reinforcementBar, reinforcementsOf } from './world/reinforcement.ts';
import { moraleIn, nextTurn } from './world/pre-contracts.ts';
import { answerDeal, answerFree, DEALS, freeFloor, wageScale, limit, MARKET, observe, pullOf, severance, unfit, usualWage, type DealAnswer, type Limit, type MarketClub, type MarketPlayer, sighted } from './world/market-rules.ts';
import { compareText, MAX_AGE, mayRetire, planSeason, PRO_AGE, SQUAD, type Kind, type Reason, squadMax } from './world/season-plan.ts';
import { load } from './world/season.ts';
import { mustSee, snapshot } from './reads.ts';
import { sortedPage, usualPage } from './search-order.ts';

/**
 * Contratos e elencos decididos por uma pessoa. Tudo o que se decide hoje vale a partir de amanhã, como nas transferências: as partidas de hoje já
 * têm escalação. No dia 31/12 nada é aceito: é a virada que refaz contratos e elencos.
 */
const DAY = 86_400_000;
const shift = (day: string, n: number): string => new Date(Date.parse(`${day}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10);
const daysBetween = (from: string, to: string): number => Math.round((Date.parse(to) - Date.parse(from)) / DAY);
const yearOf = (day: string): number => Number(day.slice(0, 4));

export interface Desk {
  tx: Tx; universeId: string; seed: string; day: string; tomorrow: string; year: number; club: MarketClub; clubs: Map<string, MarketClub>; can: string[];
  /** Quem é do clube amanhã, com o que já se decidiu hoje. */
  squad: MarketPlayer[];
}
/**
 * Clube, cargo, dia e atleta são conferidos antes de travar qualquer coisa. Depois trava, nesta ordem, os cargos do clube e o universo, e confere de
 * novo: a pessoa decide antes ou depois do fechamento do dia, nunca no meio, e um clube de cada vez.
 */
export const act = async <T>(db: Db, userId: string, clubId: string, playerId: string, allowed: (can: string[]) => boolean, work: (d: Desk) => Promise<T>): Promise<T> => {
  await snapshot(db, async (tx) => {
    const c = (await clubHeads(tx, [clubId]))[0];
    if (!c) throw new AppError('club_not_found');
    await mustSee(tx, userId, c.universeId, 'club_not_found');
    if (!allowed(await permissionsOf(tx, userId, clubId))) throw new AppError('forbidden');
    if (c.currentDay.endsWith('-12-31')) throw new AppError('window_closed', ['season_turn']);
    if (!(await tx.query('SELECT 1 FROM players.player WHERE id = $1 AND universe_id = $2', [playerId, c.universeId])).rowCount) throw new AppError('player_not_found');
  });
  return inShortTx(db, async (tx) => {
    await lockClubRoles(tx, clubId, 'use');
    const c = await clubControl(tx, clubId);
    if (!c) throw new AppError('club_not_found');
    const can = await permissionsOf(tx, userId, clubId);
    if (!allowed(can)) throw new AppError('forbidden');
    const u = await lockUniverse(tx, c.universeId);
    if (u.day.endsWith('-12-31')) throw new AppError('window_closed', ['season_turn']);
    const clubs = await marketClubs(tx, u.id, false);
    return work({ tx, universeId: u.id, seed: u.seed, day: u.day, tomorrow: shift(u.day, 1), year: yearOf(u.day), club: clubs.get(clubId)!, clubs, can, squad: await marketPlayers(tx, u.id, u.day, null, clubId) });
  });
};
export const manages = (can: string[]): boolean => can.includes('contracts.manage');

const PLACES: Record<Limit, string> = { 'seller.minimum': 'from.minimum', 'seller.goalkeepers': 'from.goalkeepers', 'buyer.maximum': 'to.maximum', 'buyer.over_age': 'to.over_age', 'buyer.under_age': 'to.under_age' };
/** O atleta do clube e o contrato que ele tem hoje e amanhã. contractId é o que a pessoa leu: se mudou, version_conflict. */
export async function own(d: Desk, playerId: string, contractId: string): Promise<{ p: MarketPlayer; deal: Deal }> {
  const deal = await dealOn(d.tx, playerId, d.tomorrow);
  if (!deal || deal.clubId !== d.club.id) {
    if (!(await d.tx.query('SELECT 1 FROM players.player WHERE id = $1 AND universe_id = $2', [playerId, d.universeId])).rowCount) throw new AppError('player_not_found');
    const now = await dealOn(d.tx, playerId, d.day);
    throw now?.id === contractId && now.clubId === d.club.id ? new AppError('version_conflict') : new AppError('player_not_transferable', ['no_contract']);
  }
  if (deal.id !== contractId) throw new AppError('version_conflict');
  // Chegou ou renovou hoje: o contrato só começa amanhã, e não se refaz o que nem começou.
  if (deal.startsOn > d.day) throw new AppError('player_not_transferable', ['not_started']);
  const p = d.squad.find((x) => x.id === playerId);
  // Já assinou com outro clube para o ano que vem: joga aqui até o fim do contrato, e nada mais se decide sobre ele.
  // O emprestado também não está no elenco de mercado de quem o recebe: só o pré-contrato daqui diz que ele já saiu.
  if (!p) throw new AppError('player_not_transferable', [(await preContractsFor(d.tx, d.universeId, nextTurn(d.day), d.club.id)).some((x) => x.playerId === playerId && x.fromClubId === d.club.id) ? 'pre_contract' : 'no_contract']);
  return { p, deal };
}

// ===== propostas ao atleta =====
export interface DealTerms { wageCentsMonth: string; /** Anos civis de contrato, contando o atual. */ seasons: number }
const offerView = (o: Offer, contractId: string | null, replayed: boolean, reasons: RenewalReason[] = [], levers: Lever[] = []) => ({
  playerId: o.playerId, kind: o.kind, outcome: o.outcome, reason: o.reason, reasons, levers, category: o.category, wageCentsMonth: o.wageCentsMonth, contractEndsOn: shift(o.contractUntil, -1),
  // asks: o que ele assinaria hoje. Nulo quando, por ora, ele não assinaria nada.
  asks: o.askedWageCentsMonth && o.askedUntil ? { wageCentsMonth: o.askedWageCentsMonth, seasons: yearOf(o.askedUntil) - yearOf(o.madeOn), contractEndsOn: shift(o.askedUntil, -1) } : null,
  contractId, offersLeft: DEALS.offersPerMonth - o.attempt, replayed,
});
export type OfferView = ReturnType<typeof offerView>;

/** Folha de amanhã com o salário novo no lugar do antigo. Quem não aumenta a folha não esbarra no teto. */
export async function affordable(d: Desk, before: bigint, after: bigint): Promise<void> {
  if (after <= before) return;
  const total = (await monthlyWages(d.tx, [d.club.id], d.tomorrow)).get(d.club.id) ?? 0n;
  if (total - before + after > (await payrollCeiling(d.tx, d.club.id))) throw new AppError('payroll_limit', ['wageCentsMonth']);
  const most = await wageCeiling(d.tx, d.universeId, d.day);
  if (after > most) throw new AppError('wage_limit', ['wageCentsMonth', `maximum:${most}`]);
}
const nextMonth = (day: string): string => `${shift(`${day.slice(0, 7)}-28`, 4).slice(0, 7)}-01`;

type Draft = Pick<Offer, 'playerId' | 'kind' | 'contractId' | 'category' | 'oldWageCentsMonth' | 'wageCentsMonth' | 'contractUntil'>;
/** A mesma proposta repetida devolve a mesma resposta, sem gastar outra tentativa. */
async function repeated(d: Desk, o: Draft): Promise<{ past: Offer[]; same: Offer | undefined }> {
  const past = (await offersOf(d.tx, d.club.id, [o.playerId], d.day)).filter((x) => x.kind === o.kind);
  const same = past.find((x) => x.contractId === o.contractId && x.category === o.category && x.wageCentsMonth === o.wageCentsMonth && x.contractUntil === o.contractUntil && (x.madeOn === d.day || x.outcome === 'accepted'));
  return { past, same };
}
async function answer(d: Desk, userId: string, o: Draft, past: readonly Offer[], a: DealAnswer): Promise<Offer> {
  if (past.length >= DEALS.offersPerMonth) throw new AppError('offer_limit', [`retry_on:${nextMonth(d.day)}`]);
  const asks = a.ok ? null : a.asks, renewal = o.kind === 'renewal' ? 1 : 0;
  const offer: Offer = {
    ...o, universeId: d.universeId, clubId: d.club.id, madeOn: d.day, attempt: past.length + 1, outcome: a.ok ? 'accepted' : 'refused', reason: a.ok ? null : a.reason,
    askedWageCentsMonth: asks && String(asks.wage), askedUntil: asks && contractEnd(d.year, asks.years + renewal),
  };
  await recordOffer(d.tx, offer);
  await audit(d.tx, userId, `contracts.${o.kind === 'renewal' ? 'renew' : 'sign'}`, `player:${o.playerId}`, { clubId: d.club.id, wageCentsMonth: o.wageCentsMonth, contractUntil: o.contractUntil, outcome: offer.outcome, ...(offer.reason ? { reason: offer.reason } : {}) });
  return offer;
}

/** Contente, ele pede um pouco menos para ficar; insatisfeito, mais. Lesionado conta como no normal. */
const moraleOf = async (d: Desk, p: MarketPlayer): Promise<number> => (await moraleIn(d.tx, d.club, [p], d.day)).get(p.id)!;

/** A vontade de ficar, somando as propostas de fora que ele ainda estuda. */
interface Will { will: Stance['will']; reason: NonNullable<Stance['reason']> | 'outside_offer' | null; /** O maior salário que lhe ofereceram. */ rival: number; /** A disputa do último ano. */ dispute?: LastYear | undefined }
/** A promessa de reforço foi quebrada e ele ainda está em disputa do último ano. */
const promiseBroken = (m: Pick<Will, 'dispute'>): boolean => !!m.dispute && m.dispute.state !== 'calm' && m.dispute.gripes.includes('promise');

function willOf(d: Pick<Desk, 'seed' | 'day' | 'club' | 'clubs' | 'squad'>, p: MarketPlayer, morale: number, approaches: readonly Approach[], out: boolean, dispute?: LastYear): Will {
  const year = yearOf(d.day), own: Stance = out ? { will: 'refuses', reason: 'unhappy' } : stance(d.seed, year, p, d.club, morale);
  const mine = ((): Stance => {
    if (own.will === 'refuses' || !dispute || dispute.state === 'calm') return own;
    if (dispute.gripes.includes('promise')) return { will: 'refuses', reason: 'unhappy' };
    const reason = dispute.gripes.includes('unhappy') || dispute.gripes.includes('bench') ? 'unhappy' as const : 'ambition' as const;
    return { will: dispute.state === 'leaves' ? 'refuses' : 'hesitant', reason };
  })();
  const offers = approaches.filter((a) => a.playerId === p.id && a.fromClubId === d.club.id && a.outcome === 'listening' && a.decidesOn! >= d.day)
    .map((a) => ({ wage: Number(a.wageCentsMonth), pull: pullOf(d.seed, year, p, d.club, d.squad, d.clubs.get(a.toClubId)!, Number(a.wageCentsMonth), morale) }));
  const rival = Math.max(0, ...offers.map((o) => o.wage)), tempted = Math.max(-Infinity, ...offers.map((o) => o.pull));
  if (mine.will === 'refuses') return { ...mine, rival, dispute };
  return tempted > PRE_CONTRACT.tempting ? { will: 'refuses', reason: 'outside_offer', rival, dispute } : tempted > 0 ? { will: 'hesitant', reason: 'outside_offer', rival, dispute } : { ...mine, rival, dispute };
}

/** O menor salário que cobre a proposta de fora. */
const toKeep = (rival: number): number => Math.ceil(rival * PRE_CONTRACT.match / 1000) * 1000;

/** A partir de que idade ele é veterano na renovação (goleiro dura mais), e quantas temporadas além da atual aceita. */
const VETERAN = { age: 32, keeper: 35, seasons: 1 } as const;

/** O que ele responde a uma renovação de `seasons` temporadas (contando a atual) por `wage`. Só conta: não grava nem gasta proposta. */
function renewalAnswer(d: Pick<Desk, 'seed' | 'year' | 'club' | 'squad'>, p: MarketPlayer, deal: { until: string }, mood: Will, morale: number, usual: number, wage: number, seasons: number): DealAnswer {
  // Proposta de fora se cobre com dinheiro; o resto da recusa, não.
  if (mood.will === 'refuses' && !(mood.reason === 'outside_offer' && wage >= toKeep(mood.rival))) return { ok: false, reason: mood.reason!, asks: null };
  // Promessa quebrada não se renova pelo mesmo salário: só com aumento claro (20% ou mais).
  if (promiseBroken(mood) && wage < p.wage * 1.2) return { ok: false, reason: 'unhappy', asks: null };
  // Veterano em queda pede contrato curto e não pede aumento: só uma proposta de fora sobe o preço dele.
  const veteran = p.seasonAge >= (p.position === 'GK' ? VETERAN.keeper : VETERAN.age), fair = Math.max(usual, (usual + p.wage) / 2);
  const base = Math.max((veteran ? Math.min(fair, p.wage) : fair) * (1 - DEALS.morale * morale) * (mood.dispute?.state === 'demands' ? LAST_YEAR.raise : 1), mood.rival);
  const longest = veteran ? VETERAN.seasons : (p.age < 18 ? MARKET.maxSeasonsMinor : MARKET.maxSeasons) - 1;
  const a = answerDeal(d.seed, d.year, p, d.club, d.squad, d.club, base, wage, seasons - 1, Math.max(0, yearOf(deal.until) - d.year - 1), longest);
  // Garoto não renova ganhando menos do que já recebe, mesmo que o comum para o nível dele seja menos.
  if (p.age >= 18) return a;
  if (a.ok) return wage >= p.wage ? a : { ok: false, reason: 'wage', asks: { wage: p.wage, years: seasons - 1 } };
  return a.asks ? { ...a, asks: { ...a.asks, wage: Math.max(a.asks.wage, p.wage) } } : a;
}

/**
 * O menor pedido que ele assinaria hoje, na duração mais longa que aceita. Null quando não renovaria por dinheiro nenhum, ou quando o contrato
 * já vai até onde ele aceita.
 */
function renewalTerms(d: Pick<Desk, 'seed' | 'year' | 'club' | 'squad'>, p: MarketPlayer, deal: { until: string }, mood: Will, morale: number): { wageCentsMonth: string; seasons: number } | null {
  const usual = usualWage(d.squad, p.category, p.level, p.seasonAge), cover = mood.will === 'refuses' && mood.reason === 'outside_offer' ? toKeep(mood.rival) : 0;
  // Pedir temporadas demais com salário nenhum faz ele dizer a duração e o valor.
  const a = renewalAnswer(d, p, deal, mood, morale, usual, cover, MARKET.maxSeasons + 2);
  return a.ok || !a.asks ? null : { wageCentsMonth: String(Math.max(a.asks.wage, cover)), seasons: a.asks.years + 1 };
}

/** Contrato novo no lugar do atual, a partir de amanhã. Precisa ir além do que ele já tem. */
export const renewContract = async (db: Db, userId: string, clubId: string, playerId: string, r: DealTerms & { contractId: string }): Promise<OfferView> => {
  const out = await renewDeal(db, userId, clubId, playerId, r);
  if (out.outcome !== 'refused') return out;
  // As promessas que o jogo já faz, com a mesma regra da tela de contratos: titular (canPromisePlace) e aumento (pedido de aumento aberto).
  const extra: Lever[] = [];
  const cc = await clubContracts(db, userId, clubId) as unknown as { contracts: { player: { id: string }; canPromisePlace: boolean }[] };
  if (cc.contracts.find((c) => c.player.id === playerId)?.canPromisePlace) extra.push('place_promise');
  const today = (await db.query<{ d: string }>('SELECT u.current_day::text d FROM clubs.club c JOIN world.universe u ON u.id = c.universe_id WHERE c.id = $1', [clubId])).rows[0]!.d;
  if ((await raisesOf(db, [clubId], today, RAISE.answer)).some((x) => x.playerId === playerId && openRaise(x))) extra.push('raise_promise');
  return { ...out, levers: [...out.levers, ...extra] };
};
const renewDeal = (db: Db, userId: string, clubId: string, playerId: string, r: DealTerms & { contractId: string }): Promise<OfferView> => act(db, userId, clubId, playerId, manages, async (d) => {
  const draft = { playerId, kind: 'renewal' as const, contractId: r.contractId, wageCentsMonth: r.wageCentsMonth, contractUntil: contractEnd(d.year, r.seasons) };
  const known = (await offersOf(d.tx, clubId, [playerId], d.day)).find((x) => x.kind === 'renewal' && x.outcome === 'accepted' && x.contractId === r.contractId);
  if (known) {
    if (known.wageCentsMonth !== draft.wageCentsMonth || known.contractUntil !== draft.contractUntil) throw new AppError('version_conflict');
    return offerView(known, (await dealOn(d.tx, playerId, d.tomorrow))?.id ?? null, true);
  }
  const { p, deal } = await own(d, playerId, r.contractId), minor = p.age < 18;
  if (draft.contractUntil <= deal.until || (minor && r.seasons > MARKET.maxSeasonsMinor)) throw new AppError('invalid_request', ['seasons']);
  const o: Draft = { ...draft, category: p.category, oldWageCentsMonth: deal.wageCentsMonth }, { past, same } = await repeated(d, o);
  if (same) return offerView(same, null, true);
  await affordable(d, BigInt(deal.wageCentsMonth), BigInt(r.wageCentsMonth));
  // Quem ganha mais do que rende hoje aceita metade da diferença: na virada ele só teria o salário usual.
  const usual = usualWage(d.squad, p.category, p.level, p.seasonAge), morale = await moraleOf(d, p);
  const mood = willOf(d, p, morale, await approachesOf(d.tx, d.universeId, d.year, clubId), (await unrestOf(d.tx, [clubId], d.day)).some((x) => x.playerId === playerId && x.stage === 'wants_out'),
    (await lastYearOf(d.tx, d, d.club, d.squad, d.clubs)).get(playerId));
  const a = renewalAnswer(d, p, deal, mood, morale, usual, Number(r.wageCentsMonth), r.seasons);
  const offer = await answer(d, userId, o, past, a);
  if (a.ok && !(await replaceContract(d.tx, { universeId: d.universeId, playerId, from: clubId, to: clubId, on: d.tomorrow, until: o.contractUntil, wageCentsMonth: o.wageCentsMonth }))) throw new AppError('version_conflict');
  // Todos os motivos reais da recusa, do mais pesado ao mais leve. Ambição manda mesmo quando o salário também falta.
  const reasons: RenewalReason[] = [];
  if (!a.ok) {
    if (mood.will !== 'stays' && mood.reason === 'ambition') reasons.push('ambition');
    if (a.reason === 'wage' || (a.asks && Number(r.wageCentsMonth) < a.asks.wage)) reasons.push('wage');
    if ((await unrestOf(d.tx, [clubId], d.day)).some((x) => x.playerId === playerId && x.causes.includes('minutes'))) reasons.push('minutes');
  }
  // O que mudaria a resposta, com o que o jogo já tem: o salário mínimo que ele aceita, e contrato mais curto quando o motivo é ambição (ele fica menos tempo e volta a ser pedido mais tarde).
  const levers: Lever[] = [];
  if (!a.ok && a.asks) levers.push('wage');
  if (!a.ok && reasons.includes('ambition')) levers.push('shorter_contract');
  return offerView(offer, a.ok ? (await dealOn(d.tx, playerId, d.tomorrow))!.id : null, false, reasons, levers);
});
export type Lever = 'wage' | 'shorter_contract' | 'place_promise' | 'raise_promise';
export type RenewalReason = 'ambition' | 'wage' | 'minutes';

/** Contrata quem está sem clube, na janela aberta. Dois clubes ao mesmo tempo: o universo é travado, e o segundo já o encontra com contrato. */
export const signFreeAgent = (db: Db, userId: string, clubId: string, s: DealTerms & { playerId: string; category: Category }): Promise<OfferView> => act(db, userId, clubId, s.playerId, manages, async (d) => {
  const o: Draft = { playerId: s.playerId, kind: 'free_agent', contractId: null, category: s.category, oldWageCentsMonth: '0', wageCentsMonth: s.wageCentsMonth, contractUntil: contractEnd(d.year, s.seasons) };
  const { past, same } = await repeated(d, o), deal = await dealOn(d.tx, s.playerId, d.tomorrow);
  if (same && (same.outcome === 'refused' || deal?.clubId === clubId)) return offerView(same, same.outcome === 'accepted' ? deal!.id : null, true);
  const window = await currentWindow(d.tx, d.universeId, d.day, clubId), closed = await lastClose(d.tx, d.universeId, d.day, clubId);
  if (!window) throw new AppError('window_closed');
  if (deal) throw new AppError('player_not_transferable', [deal.clubId === clubId ? 'own_player' : 'has_contract']);
  const found = (await freePlayers(d.tx, d.universeId, d.day, { playerId: s.playerId }))[0];
  if (!found) {
    const known = (await d.tx.query<{ retired: boolean }>('SELECT retired_on IS NOT NULL retired FROM players.player WHERE id = $1 AND universe_id = $2', [s.playerId, d.universeId])).rows[0];
    throw known ? new AppError('player_not_transferable', [known.retired ? 'retired' : 'has_contract']) : new AppError('player_not_found');
  }
  // Fora da janela só quem já estava livre quando ela fechou.
  if (!window.open && !freeByClose(found.freeSince, closed!)) throw new AppError('window_closed');
  if (found.released) throw new AppError('player_not_transferable', ['released_this_season']);
  const p: MarketPlayer = { ...found, category: s.category }, no = unfit(p, p.country, d.club.country), minor = p.age < 18;
  if (no) throw new AppError('player_not_transferable', [no]);
  if (minor && s.seasons > MARKET.maxSeasonsMinor) throw new AppError('invalid_request', ['seasons']);
  if (!d.club.teams.has(s.category)) throw new AppError('invalid_request', ['category']);
  if (p.seasonAge > MAX_AGE[s.category]) throw new AppError('squad_limit', ['to.over_age']);
  if (s.category === 'men_first' && p.age < PRO_AGE) throw new AppError('squad_limit', ['to.under_age']);
  if (d.squad.filter((x) => x.category === s.category).length >= squadMax(s.category, d.club.control)) throw new AppError('squad_limit', ['to.maximum']);
  if (d.club.recovering) throw new AppError('insufficient_funds', ['debt_agreement']);
  await affordable(d, 0n, BigInt(s.wageCentsMonth));
  // O nível verdadeiro de quem não é do clube é segredo, e o salário pedido o contaria: vale o que um observador neutro vê, como nos limites de preço.
  const { low, high } = observe(d.seed, { name: '', country: p.country }, p, d.year), seen = (low + high) / 2, scale = wageScale(await marketPlayers(d.tx, d.universeId, d.day));
  const a = answerFree(d.seed, d.year, p, d.clubs.get(p.clubId), d.club, scale, usualWage(d.squad, s.category, seen, p.seasonAge), Number(s.wageCentsMonth), s.seasons, minor ? MARKET.maxSeasonsMinor : MARKET.maxSeasons);
  const offer = await answer(d, userId, o, past, a);
  if (!a.ok) return offerView(offer, null, false);
  const id = await signContract(d.tx, { universeId: d.universeId, clubId, playerId: p.id, on: d.tomorrow, until: o.contractUntil, wageCentsMonth: o.wageCentsMonth });
  await movePlayer(d.tx, { universeId: d.universeId, playerId: p.id, teamId: d.club.teams.get(s.category)!, on: d.tomorrow });
  return offerView(offer, id, false);
});

export interface FreeAgentFilter { position: Position; minAge?: number | undefined; maxAge?: number | undefined; minLevel?: number | undefined; maxWageCentsMonth?: number | undefined; cursor?: { sum: number; id: string } | undefined; limit: number; sort?: 'level' | 'wage' | 'age' | undefined; direction?: 'asc' | 'desc' | undefined; after?: string | undefined }
/** Livres que o clube poderia contratar, do melhor ao pior pelo que os observadores dele enxergam. O salário é só uma régua: quanto o clube costuma pagar por esse nível. */
export const freeAgents = (db: Db, userId: string, clubId: string, f: FreeAgentFilter) => snapshot(db, async (tx) => {
  const c = (await clubHeads(tx, [clubId]))[0];
  if (!c) throw new AppError('club_not_found');
  await mustSee(tx, userId, c.universeId, 'club_not_found');
  const can = await permissionsOf(tx, userId, clubId);
  if (!can.includes('transfers.view')) throw new AppError('forbidden');
  const day = c.currentDay, year = yearOf(day), seed = (await tx.query<{ seed: string }>('SELECT seed::text seed FROM world.universe WHERE id = $1', [c.universeId])).rows[0]!.seed;
  const clubs = await marketClubs(tx, c.universeId, false), club = clubs.get(clubId)!, squad = await marketPlayers(tx, c.universeId, day, null, clubId);
  const window = await currentWindow(tx, c.universeId, day, clubId), closed = await lastClose(tx, c.universeId, day, clubId);
  const scale = wageScale(await marketPlayers(tx, c.universeId, day));
  const found = (await freePlayers(tx, c.universeId, day, { position: f.position })).flatMap((p) => {
    if (p.released || p.age < (f.minAge ?? 0) || p.age > (f.maxAge ?? 99) || unfit(p, p.country, club.country)) return [];
    const { low, high } = sighted(seed, club, p, year), sum = low + high, priced = observe(seed, club, p, year);
    if (sum < 2 * (f.minLevel ?? 0) || (f.cursor && (sum > f.cursor.sum || (sum === f.cursor.sum && BigInt(p.id) <= BigInt(f.cursor.id))))) return [];
    const seen = (priced.low + priced.high) / 2, usual = usualWage(squad, 'men_first', seen, p.seasonAge);
    const guide = Math.ceil(Math.max(Math.round(usual / 1e4) * 1e4, freeFloor(scale, seed, year, p, clubs.get(p.clubId), club)) / 1e4) * 1e4;
    if (guide > (f.maxWageCentsMonth ?? Infinity)) return [];
    // O que ele diria a uma oferta desse salário, pela mesma conta de quando ela chega.
    const a = answerFree(seed, year, p, clubs.get(p.clubId), club, scale, guide, guide, 1);
    const why = a.ok || a.reason === 'length' || a.reason === 'long_contract' ? null : a.reason === 'ambition' ? 'ambition' as const : a.reason === 'club_level' ? 'club_level' as const : null;
    return [{ p, low, high, sum, guide, why, asks: why === 'club_level' && !a.ok ? a.asks?.wage ?? null : null }];
  });
  const { page, nextCursor } = f.sort
    ? sortedPage(found, { ...f, cursor: f.after }, { level: (x) => x.sum, wage: (x) => x.guide, age: (x) => x.p.age }, (x) => x.p.id)
    : usualPage(found.sort((a, b) => b.sum - a.sum || a.p.id.length - b.p.id.length || compareText(a.p.id, b.p.id)), f.limit, (x) => `${x.sum}_${x.p.id}`);
  const profiles = await profilesOf(tx, page.map((x) => x.p.id), day);
  return {
    currentDay: day, window, canSign: can.includes('contracts.manage') && !club.recovering,
    players: page.map(({ p, low, high, guide, why, asks }) => ({
      id: p.id, name: p.name, birthDate: p.key.slice(p.key.lastIndexOf('|') + 1), age: p.age, position: p.position, countryId: p.country, level: { low, high },
      signableNow: window !== null && (window.open || freeByClose(p.freeSince, closed!)),
      guideWageCentsMonth: String(guide), interest: why === 'ambition' ? 'no' as const : why ? 'unlikely' as const : 'likely' as const, why, askWageCentsMonth: asks === null ? null : String(asks), ...profiles.get(p.id)!,
    })),
    nextCursor,
  };
});

// ===== dispensa =====
const cost = (d: { tomorrow: string }, deal: Deal, injured: boolean): bigint => severance(BigInt(deal.wageCentsMonth), daysBetween(d.tomorrow, deal.until), injured);
/** Dispensa a partir de amanhã, com a multa paga hoje. severanceCents é a que a pessoa viu: se o atleta se machucou nesse meio-tempo, ela decide de novo. */
export const dismissPlayer = (db: Db, userId: string, clubId: string, playerId: string, r: { contractId: string; severanceCents: string }) => act(db, userId, clubId, playerId, manages, async (d) => {
  const done = await releaseOf(d.tx, r.contractId);
  const view = (x: { releasedOn: string; severanceCents: string; injured: boolean }, replayed: boolean) => ({ playerId, contractId: r.contractId, releasedOn: x.releasedOn, severanceCents: x.severanceCents, injured: x.injured, replayed });
  if (done && done.clubId === clubId && done.playerId === playerId) return view(done, true);
  const { p, deal } = await own(d, playerId, r.contractId), blocked = limit(p, d.squad, [], p.category);
  if (blocked?.startsWith('seller.')) throw new AppError('squad_limit', [PLACES[blocked]]);
  // Contrato que acaba hoje à noite não tem o que rescindir; own já o recusou por não valer amanhã.
  const injured = (await injuriesOn(d.tx, [playerId], d.tomorrow)).has(playerId), cents = cost(d, deal, injured);
  if (cents > BigInt(r.severanceCents)) throw new AppError('version_conflict', [`severance:${cents}`]);
  await openAccounts(d.tx, [clubId]);
  await lockAccounts(d.tx, [clubId]);
  if ((await balance(d.tx, clubId, 'cash')) < cents) throw new AppError('insufficient_funds');
  const paid = await postTransaction(d.tx, {
    clubId, worldDay: d.day, description: `Rescisão de ${p.name}`, idempotencyKey: `release:${d.day}:${p.key}`, entries: [{ account: 'wages', cents }, { account: 'cash', cents: -cents }],
  });
  if (paid.replayed) throw new Error(`release of player ${playerId} was already paid`);
  await releasePlayer(d.tx, d.universeId, d.day, deal, { category: p.category, injured, severanceCents: cents, transactionId: paid.id });
  await leaveSquads(d.tx, playerId, d.tomorrow);
  await audit(d.tx, userId, 'contracts.release', `player:${playerId}`, { clubId, contractId: deal.id, severanceCents: String(cents), injured });
  return view({ releasedOn: d.day, severanceCents: String(cents), injured }, false);
});

// ===== elencos =====
/** Muda o atleta de equipe a partir de amanhã, com o mesmo contrato. fromTeamId é onde a pessoa o viu. O coordenador da base só mexe entre equipes de base. */
export const reassignPlayer = (db: Db, userId: string, clubId: string, playerId: string, m: { fromTeamId: string; toTeamId: string }) =>
  act(db, userId, clubId, playerId, (can) => can.includes('squad.move') || can.includes('squad.move_youth'), async (d) => {
    if (m.fromTeamId === m.toTeamId) throw new AppError('invalid_request', ['toTeamId']);
    const from = await teamHead(d.tx, m.fromTeamId), to = await teamHead(d.tx, m.toTeamId);
    if (from?.clubId !== clubId || to?.clubId !== clubId) throw new AppError('team_not_found');
    if (!d.can.includes('squad.move') && (from.maxAge === null || to.maxAge === null)) throw new AppError('forbidden');
    const p = d.squad.find((x) => x.id === playerId), target = CATEGORIES.find((c) => d.club.teams.get(c) === to.id);
    if (!p) throw new AppError('player_not_found');
    if (!target) throw new AppError('invalid_request', ['toTeamId']);
    const inLineup = async (): Promise<boolean> => (await preferredLineups(d.tx, [from.id])).some((l) => l.playerIds.includes(playerId));
    const view = async (replayed: boolean) => ({ playerId, teamId: to.id, category: to.category, startsOn: d.tomorrow, inSavedLineup: await inLineup(), replayed });
    if (p.category === target) return view(true);
    if (d.club.teams.get(p.category) !== from.id) throw new AppError('version_conflict');
    const blocked = limit(p, d.squad, d.squad, target, squadMax(target, d.club.control));
    if (blocked) throw new AppError('squad_limit', [PLACES[blocked]]);
    await movePlayer(d.tx, { universeId: d.universeId, playerId, teamId: to.id, on: d.tomorrow });
    // A escalação salva não muda: ela mostra o problema na vaga, e o relógio a preenche até a pessoa decidir.
    await publish(d.tx, { type: 'academy.player_moved', version: 1, source: 'academy', universeId: d.universeId, data: { playerId, clubId, fromTeamId: from.id, toTeamId: to.id, startsOn: d.tomorrow } });
    await audit(d.tx, userId, 'squad.move', `player:${playerId}`, { clubId, fromTeamId: from.id, toTeamId: to.id });
    return view(false);
  });

// ===== leituras =====
async function reader(tx: Tx, userId: string, clubId: string) {
  const c = (await clubHeads(tx, [clubId]))[0];
  if (!c) throw new AppError('club_not_found');
  await mustSee(tx, userId, c.universeId, 'club_not_found');
  const can = await permissionsOf(tx, userId, clubId);
  if (!can.includes('contracts.view')) throw new AppError('forbidden');
  return { universeId: c.universeId, day: c.currentDay, tomorrow: shift(c.currentDay, 1), year: yearOf(c.currentDay), canManage: can.includes('contracts.manage') };
}

/**
 * Quem pode ouvir a promessa de reforço: ela baixaria o tom dele (a recusa de quem é grande demais para o clube não cede a promessa nenhuma),
 * não ouviu outra, e o clube não está com promessas demais em aberto.
 */
const mayPromise = (dispute: LastYear | undefined, signings: ReadonlyMap<string, string>, playerId: string) =>
  !!dispute?.eases?.includes('signing') && !signings.has(playerId) && [...signings.values()].filter((s) => s === 'waiting').length < REINFORCEMENT.open;
/** Se a recusa dele vem de antes do último ano (grande demais, ou infeliz), promessa não muda nada. */
const deaf = (d: Pick<Desk, 'seed' | 'day' | 'club'>, p: MarketPlayer, morale: number): boolean => stance(d.seed, yearOf(d.day), p, d.club, morale).will === 'refuses';

/** O dono se compromete a trazer um titular. Não custa nada hoje; vencido o prazo sem ninguém, quem ouviu a promessa volta pior. Repetir não muda nada. */
export const promiseReinforcement = async (db: Db, userId: string, clubId: string, playerId: string) => {
  await act(db, userId, clubId, playerId, manages, async (d) => {
    const signings = await reinforcementsOf(d.tx, clubId, d.day, d.squad);
    if (signings.get(playerId) === 'waiting') return;
    const dispute = (await lastYearOf(d.tx, d, d.club, d.squad, d.clubs)).get(playerId), p = d.squad.find((x) => x.id === playerId);
    if (!p || !mayPromise(dispute, signings, playerId) || deaf(d, p, await moraleOf(d, p))) throw new AppError('invalid_request', ['promise']);
    await promiseSigning(d.tx, { universeId: d.universeId, clubId, playerId, on: d.day, until: shift(d.day, REINFORCEMENT.days), bar: reinforcementBar(d.squad, playerId) });
    await audit(d.tx, userId, 'squad.signing_promise', `player:${playerId}`, { clubId });
  });
  return clubContracts(db, userId, clubId);
};

/** Contratos do clube a partir de amanhã, com o que custaria encerrar cada um. */
export const clubContracts = (db: Db, userId: string, clubId: string) => snapshot(db, async (tx) => {
  const me = await reader(tx, userId, clubId), deals = await clubDeals(tx, clubId, me.tomorrow), ids = deals.map((x) => x.playerId);
  const people = new Map((await playersOn(tx, ids, me.day)).map((p) => [p.id, p])), hurt = await injuriesOn(tx, ids, me.tomorrow), offers = await offersOf(tx, clubId, ids, me.day);
  const squad = await marketPlayers(tx, me.universeId, me.day, null, clubId), category = new Map(squad.map((p) => [p.id, p.category])), clubs = await marketClubs(tx, me.universeId, false), club = clubs.get(clubId)!;
  // Quem já assinou para o ano que vem segue no elenco, mas fora do mercado: a categoria dele é a do profissional ou a da equipe em que está.
  const gone = new Map((await preContractsFor(tx, me.universeId, nextTurn(me.day), clubId)).filter((x) => x.fromClubId === clubId).map((x) => [x.playerId, x]));
  for (const r of (await tx.query<{ p: string; c: Category }>('SELECT s.player_id p, t.category c FROM academy.squad_member s JOIN clubs.team t ON t.id = s.team_id WHERE t.club_id = $1 AND s.player_id = ANY($2) AND s.period @> $3::date', [clubId, [...gone.keys()], me.tomorrow])).rows) if (!category.has(r.p)) category.set(r.p, r.c);
  const { seed } = (await tx.query<{ seed: string }>('SELECT seed::text seed FROM world.universe WHERE id = $1', [me.universeId])).rows[0]!;
  const men = squad.filter((p) => p.category === 'men_first'), morale = await moraleIn(tx, club, men, me.day), approaches = await approachesOf(tx, me.universeId, me.year, clubId), desk = { seed, day: me.day, club, clubs, squad };
  const leaving = new Set((await unrestOf(tx, [clubId], me.day)).filter((x) => x.stage === 'wants_out').map((x) => x.playerId));
  const listed = (await listedOf(tx, [clubId])).get(clubId);
  const disputes = await lastYearOf(tx, desk, club, squad, clubs), signings = await reinforcementsOf(tx, clubId, me.day, squad);
  const teamId = club.teams.get('men_first') ?? null, lineup = (await permissionsOf(tx, userId, clubId)).includes('lineup.edit');
  // Ordem de cada um no posto, pelo nível: quem disputa o lugar de verdade é um dos primeiros do seu posto.
  // Melhor nível do posto: prometer vaga só vale a quem chega perto dele, senão a promessa não se cumpre com escalação automática.
  const topAt = new Map(men.map((p) => [p.position, Math.max(...men.filter((q) => q.position === p.position).map((q) => q.level))] as const));
  const levelOk = (id: string) => { const p = men.find((q) => q.id === id); return !!p && p.level >= PROMISED.slack * (topAt.get(p.position) ?? 0); };
  const rankAtPosition = new Map(men.flatMap((p) => men.filter((q) => q.position === p.position).sort((a, b) => b.level - a.level).map((q, i) => [q.id, i + 1] as const)));
  const placed = new Set(teamId ? (await promisesOf(tx, [teamId], me.day)).filter((x) => x.role === 'key' || x.role === 'regular').map((x) => x.playerId) : []);
  const starters = new Set([...men].sort((a, b) => b.level - a.level).slice(0, LAST_YEAR.starters).map((p) => p.id));
  const wills = new Map(men.map((p) => [p.id, willOf(desk, p, morale.get(p.id)!, approaches, leaving.has(p.id), disputes.get(p.id))]));
  const stubborn = new Set(men.filter((p) => deaf(desk, p, morale.get(p.id)!)).map((p) => p.id));
  const suitors = (id: string) => (gone.has(id) ? [] : approaches.filter((a) => a.playerId === id && a.fromClubId === clubId && a.outcome === 'listening' && a.decidesOn! >= me.day)
    .map((a) => ({ clubId: a.toClubId, name: clubs.get(a.toClubId)!.name, decidesOn: a.decidesOn! })));
  // Quanto ele pediria para renovar, também para a base. Só quem ainda é do clube e decide aqui.
  const own = squad.filter((p) => !gone.has(p.id)), mood = await moraleIn(tx, club, own, me.day), byId = new Map(own.map((p) => [p.id, p]));
  const renewal = (x: { playerId: string; until: string }) => {
    const p = byId.get(x.playerId);
    return p ? renewalTerms({ seed, year: me.year, club, squad }, p, x, willOf(desk, p, mood.get(p.id)!, approaches, leaving.has(p.id), disputes.get(p.id)), mood.get(p.id)!) : null;
  };
  const guests = await hostedBy(tx, clubId, me.day), owners = new Map((await clubHeads(tx, [...new Set(guests.values())])).map((c) => [c.id, { id: c.id, name: c.name, shortName: c.shortName, colours: c.colours }]));
  const total = await committedWages(tx, clubId, me.day), recovering = (await recoveries(tx, [clubId], { open: true })).length > 0, ceiling = await payrollLimit(tx, clubId);
  return {
    currentDay: me.day, canManage: me.canManage, teamId, wagesCentsMonth: String(total), wagesLimitCentsMonth: String(ceiling.limit), debtAgreement: recovering,
    wagesLimitBeforeRelegationCentsMonth: ceiling.beforeRelegation === null ? null : String(ceiling.beforeRelegation),
    contracts: deals.map((x) => {
      const p = people.get(x.playerId)!, injured = hurt.has(x.playerId), started = x.startsOn <= me.day, loanedFrom = owners.get(guests.get(x.playerId) ?? '') ?? null;
      return {
        contractId: x.id, player: { id: p.id, name: p.name, position: p.position, age: p.age }, category: category.get(x.playerId) ?? (loanedFrom && 'men_first' as const), loanedFrom, startsOn: x.startsOn, endsOn: shift(x.until, -1), wageCentsMonth: x.wageCentsMonth,
        endsThisSeason: x.until <= `${me.year + 1}-01-01`, injured, severanceCents: started && !loanedFrom ? String(cost(me, x, injured)) : null,
        // O que ele diria hoje a uma renovação; nulo na base. gone: já assinou com nextClub para o ano que vem.
        will: gone.has(x.playerId) ? 'gone' as const : wills.get(x.playerId)?.will ?? null, willReason: gone.has(x.playerId) ? null : wills.get(x.playerId)?.reason ?? null, suitors: suitors(x.playerId),
        keepWageCentsMonth: !gone.has(x.playerId) && wills.get(x.playerId)?.reason === 'outside_offer' ? String(toKeep(wills.get(x.playerId)!.rival)) : null,
        nextClub: gone.has(x.playerId) ? { clubId: gone.get(x.playerId)!.toClubId, name: clubs.get(gone.get(x.playerId)!.toClubId)!.name } : null,
        renewal: loanedFrom || !me.canManage ? null : renewal(x),
        listed: listed?.has(x.playerId) ?? false, listedOn: listed?.get(x.playerId) ?? null,
        starter: starters.has(x.playerId),
        // O que pesa no último ano, mesmo quando ainda não vira pedido nem recusa: é o que diz à pessoa o que fazer.
        gripes: gone.has(x.playerId) ? [] : disputes.get(x.playerId)?.gripes ?? [],
        reinforcement: gone.has(x.playerId) ? null : signings.get(x.playerId) ?? (me.canManage && !stubborn.has(x.playerId) && mayPromise(disputes.get(x.playerId), signings, x.playerId) ? 'can' as const : null),
        canPromisePlace: lineup && !gone.has(x.playerId) && !placed.has(x.playerId) && !stubborn.has(x.playerId) && !!disputes.get(x.playerId)?.eases?.includes('place')
          && mayPromisePlace(rankAtPosition.get(x.playerId) ?? Infinity, placed.size) && levelOk(x.playerId),
        // Ainda promete, mas a escalação automática não vai cumprir: a tela avisa.
        placeHard: lineup && !gone.has(x.playerId) && !placed.has(x.playerId) && !!disputes.get(x.playerId)?.eases?.includes('place') && mayPromisePlace(rankAtPosition.get(x.playerId) ?? Infinity, placed.size) && !levelOk(x.playerId),
        offersLeft: loanedFrom ? 0 : DEALS.offersPerMonth - offers.filter((o) => o.playerId === x.playerId && o.kind === 'renewal').length,
      };
    }),
  };
});

type Fate = Extract<Kind, 'renewed' | 'not_renewed' | 'released' | 'promoted'>;
/**
 * O que a virada faria se o ano acabasse com o elenco de hoje, pelas mesmas contas dela: quem o jogo renovaria no lugar da pessoa, quem sairia e
 * quem mudaria de equipe pela idade. Só o próprio clube. Não adianta aposentadoria, que é sorteada: mayRetire diz apenas quem tem idade para isso.
 */
export const seasonPreview = (db: Db, userId: string, clubId: string) => snapshot(db, async (tx) => {
  const me = await reader(tx, userId, clubId), last = `${me.year}-12-31`, next = `${me.year + 1}-01-01`, day = me.tomorrow < last ? me.tomorrow : last;
  const { seed } = (await tx.query<{ seed: string }>('SELECT seed::text seed FROM world.universe WHERE id = $1', [me.universeId])).rows[0]!;
  const { clubs, athletes, names, usedNames } = await load(tx, me.universeId, day, next, clubId);
  const { outcomes } = planSeason({ seed, nextYear: me.year + 1, clubs, athletes, names, usedNames, preview: true });
  const people = new Map((await playersOn(tx, athletes.map((a) => a.id), me.day)).map((p) => [p.id, p]));
  const mine = outcomes.map((o) => ({ o, d: o.decisions[0] })), teams = CATEGORIES.filter((c) => clubs[0]?.categories.has(c));
  return {
    currentDay: me.day, turnsOn: last, canManage: me.canManage,
    players: mine.flatMap(({ o, d }) => {
      if (!d) return [];
      const p = people.get(o.athlete.id)!;
      return [{
        player: { id: p.id, name: p.name, position: p.position, age: p.age }, category: d.from!, outcome: d.kind as Fate, reason: d.reason as Reason, toCategory: d.to,
        // Contrato novo que o jogo assinaria; nulo se ele sai ou se o contrato atual continua.
        contract: d.deal && { endsOn: shift(d.deal.until, -1), wageCentsMonth: String(d.deal.wage) }, mayRetire: mayRetire(o.athlete.age, o.athlete.position),
      }];
    }).sort((a, b) => CATEGORIES.indexOf(a.category) - CATEGORIES.indexOf(b.category) || a.player.id.length - b.player.id.length || compareText(a.player.id, b.player.id)),
    teams: teams.map((category) => {
      const stay = outcomes.filter((o) => o.club && o.category === category), keepers = stay.filter((o) => o.athlete.position === 'GK').length, { min, keepers: need } = SQUAD[category], max = squadMax(category, 'human');
      // missing: quantos o jogo ainda traria para a equipe poder jogar: livres, gente da categoria de baixo ou, no sub-17, a nova geração.
      return { category, size: stay.length, goalkeepers: keepers, minimum: min, maximum: max, missing: Math.max(0, min - stay.length, need - keepers) };
    }),
  };
});

/** Pôr ou tirar da lista de venda. Só quem negocia pelo clube, e só atleta que é dele. */
export const listPlayer = (db: Db, userId: string, clubId: string, b: { playerId: string; listed: boolean }) => act(db, userId, clubId, b.playerId, (can) => can.includes('transfers.negotiate'), async (d) => {
  if (!d.squad.some((p) => p.id === b.playerId && p.category === 'men_first')) throw new AppError('player_not_transferable', ['no_contract']);
  await recordListing(d.tx, { universeId: d.universeId, clubId, playerId: b.playerId, on: d.day, listed: b.listed, reason: b.listed ? 'sale' : null });
  await audit(d.tx, userId, 'transfers.listing', `player:${b.playerId}`, { clubId, listed: b.listed });
  return { playerId: b.playerId, listed: b.listed };
});
