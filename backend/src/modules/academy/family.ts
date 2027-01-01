import type { Db, Tx } from '../../platform/db.ts';

/**
 * Proposta à família de um garoto em formação. As regras de idade, país e indenização são escolhas do jogo inspiradas na Lei Geral do Esporte
 * (art. 99) e no art. 19 do regulamento de transferências da FIFA, ainda não conferidas no texto oficial. Os valores do pacote e os pesos da família são supostos.
 */
export const FAMILY_ITEMS = ['job', 'housing', 'school', 'health'] as const;
export type FamilyItem = (typeof FAMILY_ITEMS)[number];
export const FAMILY = {
  youngest: 14, oldest: 15, professional: 16, adult: 18,
  /** Custo de um ano de cada item, em centavos: emprego para um responsável, moradia perto do centro de treinamento, escola e plano de saúde. */
  yearCents: { job: 2_400_000, housing: 1_800_000, school: 800_000, health: 500_000 } satisfies Record<FamilyItem, number>,
  pull: { job: 1.2, housing: 1, school: .6, health: .4 } satisfies Record<FamilyItem, number>,
  /** Indenização ao clube formador: vezes o que ele paga por mês, por ano de formação, e o teto da lei. */
  months: 20, cap: 200,
  /** Dias que o clube de uma pessoa tem para cuidar da família antes de ela decidir. */
  answerDays: 14,
} as const;

/** O pacote é pago de uma vez, até o garoto fazer 18 anos. */
export const familyCost = (items: readonly FamilyItem[], age: number): bigint =>
  BigInt(items.reduce((n, i) => n + FAMILY.yearCents[i], 0)) * BigInt(Math.max(1, FAMILY.adult - age));
/** Prêmio de concorrência por garoto que se destaca: a partir de `from` (nível visto), cada ponto acima soma `step` da indenização. Escolha do jogo. */
export const PROSPECT = { from: 70, step: 0.1 } as const;
export const premiumOf = (low: number, high: number): number => Math.max(0, (low + high) / 2 - PROSPECT.from) * PROSPECT.step;
/** Indenização ao clube que formou: a da lei (teto de 200 vezes o salário mensal, ou 20 por ano), mais o prêmio do garoto se ele se destaca. */
export const formationDue = (wageCentsMonth: bigint, years: number, premium = 0): bigint => {
  const base = wageCentsMonth * BigInt(Math.min(FAMILY.cap, FAMILY.months * Math.max(1, years)));
  return base + base * BigInt(Math.round(premium * 100)) / 100n;
};

/** Ajuda da família que o clube dá ao garoto (emprego, moradia, escola, saúde) soma à moral dele: cada item em uso, até o teto. Escolha do jogo. */
export const FAMILY_MORALE = { perItem: .03, cap: .12 } as const;
export const familyMorale = (items: readonly FamilyItem[]): number => Math.min(FAMILY_MORALE.cap, new Set(items).size * FAMILY_MORALE.perItem);

export type FamilyReason = 'home' | 'smaller_club' | 'little_playing' | 'current_club_care' | 'rival';
export interface FamilyCase {
  /** Reputação de quem propõe menos a do clube atual. */
  reputationGap: number;
  offered: readonly FamilyItem[]; kept: readonly FamilyItem[];
  /** O item de que esta família mais precisa: vale o dobro. */
  need: FamilyItem;
  /** Nível do garoto menos a mediana da equipe em que ele entraria. */
  edge: number;
  investmentHere: number; investmentThere: number;
  /** Número em torno de zero, próprio deste ano, garoto e clube. */
  mood: number;
}
/** Quanto puxa para o clube novo o pacote oferecido; o item de mais necessidade vale o dobro. */
export const packageValue = (items: readonly FamilyItem[], need: FamilyItem): number => items.reduce((n, i) => n + FAMILY.pull[i] * (i === need ? 2 : 1), 0);
const value = packageValue;
/** Aceita se o que puxa para o clube novo vence o que prende em casa; a recusa diz o que mais pesou. */
export function familyDecides(c: FamilyCase): { accepts: true } | { accepts: false; reason: FamilyReason } {
  const club = c.reputationGap / 10 + .3 * (c.investmentThere - c.investmentHere), playing = Math.max(-1.5, Math.min(.8, c.edge / 8)), care = value(c.kept, c.need), home = 2;
  if (value(c.offered, c.need) + club + playing + c.mood * .7 - care - home > 0) return { accepts: true };
  const against: [FamilyReason, number][] = [['current_club_care', care], ['smaller_club', -club], ['little_playing', -playing]];
  const worst = against.sort((a, b) => b[1] - a[1])[0]!;
  return { accepts: false, reason: worst[1] > .8 ? worst[0] : 'home' };
}

export type FamilyOutcome = 'pending' | 'accepted' | 'refused' | 'kept' | 'lapsed';
export interface FamilyOffer {
  id: string; playerId: string; clubId: string; fromClubId: string; madeOn: string; decideOn: string; season: number; items: FamilyItem[];
  outcome: FamilyOutcome; reason: FamilyReason | null; compensationCents: string; benefitsCents: string;
}
const COLUMNS = `id, player_id "playerId", club_id "clubId", from_club_id "fromClubId", made_on::text "madeOn", decide_on::text "decideOn", season, items, outcome, reason,
  compensation_cents::text "compensationCents", benefits_cents::text "benefitsCents"`;

export async function addFamilyOffer(tx: Tx, universeId: string, o: Omit<FamilyOffer, 'id'>): Promise<string> {
  return (await tx.query<{ id: string }>(
    `INSERT INTO academy.family_offer (universe_id, player_id, club_id, from_club_id, made_on, decide_on, season, items, outcome, reason, compensation_cents, benefits_cents)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING id`,
    [universeId, o.playerId, o.clubId, o.fromClubId, o.madeOn, o.decideOn, o.season, o.items, o.outcome, o.reason, o.compensationCents, o.benefitsCents])).rows[0]!.id;
}
export async function closeFamilyOffer(tx: Tx, id: string, outcome: Exclude<FamilyOutcome, 'pending' | 'kept'>, reason: FamilyReason | null, paid: { compensationCents: string; benefitsCents: string }): Promise<void> {
  await tx.query('UPDATE academy.family_offer SET outcome = $2, reason = $3, compensation_cents = $4, benefits_cents = $5 WHERE id = $1', [id, outcome, reason, paid.compensationCents, paid.benefitsCents]);
}
/** Garotos com proposta aberta (pessoa ou IA) e o dia em que a família responde. Um rival que entra agora espera essa mesma data. */
export async function pendingDecisions(tx: Tx, universeId: string): Promise<Map<string, string>> {
  const { rows } = await tx.query<{ p: string; d: string }>(`SELECT player_id p, min(decide_on)::text d FROM academy.family_offer WHERE universe_id = $1 AND outcome = 'pending' GROUP BY player_id`, [universeId]);
  return new Map(rows.map((r) => [r.p, r.d]));
}
/** Junta mais itens a uma proposta ainda aberta, e soma o custo do que entrou. */
export async function raiseFamilyOffer(tx: Tx, id: string, items: readonly FamilyItem[], benefitsCents: string): Promise<void> {
  await tx.query('UPDATE academy.family_offer SET items = $2, benefits_cents = $3 WHERE id = $1', [id, items, benefitsCents]);
}
/** Quantos outros clubes já propuseram a este garoto na temporada. */
export async function rivalsOf(db: Db | Tx, playerId: string, season: number, clubId: string): Promise<number> {
  return (await db.query<{ n: number }>('SELECT count(DISTINCT club_id)::int n FROM academy.family_offer WHERE player_id = $1 AND season = $2 AND club_id <> $3', [playerId, season, clubId])).rows[0]!.n;
}
export async function dueFamilyOffers(tx: Tx, universeId: string, day: string): Promise<FamilyOffer[]> {
  return (await tx.query<FamilyOffer>(`SELECT ${COLUMNS} FROM academy.family_offer WHERE universe_id = $1 AND outcome = 'pending' AND decide_on <= $2::date ORDER BY decide_on, made_on, id`, [universeId, day])).rows;
}
/** O que o clube propôs e o que propuseram aos garotos dele, da mais nova para a mais antiga. */
export async function familyOffersOf(db: Db | Tx, clubId: string, since: number): Promise<FamilyOffer[]> {
  return (await db.query<FamilyOffer>(`SELECT ${COLUMNS} FROM academy.family_offer WHERE (club_id = $1 OR from_club_id = $1) AND season >= $2 ORDER BY made_on DESC, id DESC`, [clubId, since])).rows;
}
/** O que o clube atual já dá à família de cada garoto. */
export async function familyCare(tx: Db | Tx, playerIds: readonly string[]): Promise<Map<string, { clubId: string; items: FamilyItem[] }>> {
  const { rows } = await tx.query<{ p: string; clubId: string; items: FamilyItem[] }>(
    `SELECT DISTINCT ON (player_id) player_id p, club_id "clubId", items FROM academy.family_offer WHERE player_id = ANY($1) AND outcome IN ('kept', 'accepted') ORDER BY player_id, made_on DESC, id DESC`, [playerIds]);
  return new Map(rows.map((r) => [r.p, r]));
}
/** Há quantos anos civis cada garoto está no clube, contando o atual. */
export async function formationYears(tx: Tx, clubId: string, playerIds: readonly string[], day: string): Promise<Map<string, number>> {
  const { rows } = await tx.query<{ p: string; years: number }>(
    `SELECT s.player_id p, extract(year FROM $3::date)::int - extract(year FROM min(lower(s.period)))::int + 1 years
     FROM academy.squad_member s JOIN clubs.team t ON t.id = s.team_id WHERE t.club_id = $1 AND s.player_id = ANY($2) GROUP BY s.player_id`, [clubId, playerIds, day]);
  return new Map(rows.map((r) => [r.p, r.years]));
}
