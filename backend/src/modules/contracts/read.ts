import type { Db, Tx } from '../../platform/db.ts';

export interface ContractOn { playerId: string; endsOn: string; wageCentsMonth: string }

/** Contratos com ESTE clube no dia; vínculo com outro clube não é informação dele. endsOn é o último dia de vigência. */
export async function contractsOn(db: Db | Tx, clubId: string, playerIds: string[], day: string): Promise<ContractOn[]> {
  const { rows } = await db.query<ContractOn>(
    `SELECT player_id "playerId", (upper(period) - 1)::text "endsOn", wage_cents_month::text "wageCentsMonth"
     FROM contracts.contract WHERE club_id = $1 AND player_id = ANY($2) AND period @> $3::date ORDER BY player_id`, [clubId, playerIds, day]);
  return rows;
}

/**
 * Folha de cada clube entre dois dias do mesmo mês, inclusive: salário mensal proporcional aos dias de vigência sobre os dias do mês.
 * Cada contrato é arredondado para baixo, em centavos. Clube sem contrato no período não aparece.
 */
export async function payroll(db: Db | Tx, clubIds: string[], from: string, to: string): Promise<Map<string, bigint>> {
  const { rows } = await db.query<{ c: string; v: string }>(
    `WITH m AS (SELECT daterange($2::date, $3::date, '[]') span, extract(day FROM date_trunc('month', $2::date) + interval '1 month - 1 day')::int days)
     SELECT club_id c, sum(wage_cents_month * (upper(period * m.span) - lower(period * m.span)) / m.days)::text v
     FROM contracts.contract, m WHERE club_id = ANY($1) AND period && m.span GROUP BY club_id`, [clubIds, from, to]);
  return new Map(rows.map((r) => [r.c, BigInt(r.v)]));
}

/** Soma dos salários mensais cheios dos contratos vigentes no dia. */
export async function monthlyWages(db: Db | Tx, clubIds: string[], day: string): Promise<Map<string, bigint>> {
  const { rows } = await db.query<{ c: string; v: string }>(
    `SELECT club_id c, sum(wage_cents_month)::text v FROM contracts.contract WHERE club_id = ANY($1) AND period @> $2::date GROUP BY club_id`, [clubIds, day]);
  return new Map(rows.map((r) => [r.c, BigInt(r.v)]));
}

/** Clube com que cada atleta tem contrato no dia. Sem contrato, fica fora do resultado. */
export async function employersOn(db: Db | Tx, playerIds: readonly string[], day: string): Promise<Map<string, string>> {
  const { rows } = await db.query<{ p: string; c: string }>(
    'SELECT player_id p, club_id c FROM contracts.contract WHERE player_id = ANY($1) AND period @> $2::date ORDER BY player_id', [playerIds, day]);
  return new Map(rows.map((r) => [r.p, r.c]));
}

export interface Deal { id: string; clubId: string; playerId: string; startsOn: string; /** Fim, exclusivo. */ until: string; wageCentsMonth: string }
const DEAL = `id, club_id "clubId", player_id "playerId", lower(period)::text "startsOn", upper(period)::text "until", wage_cents_month::text "wageCentsMonth"`;
export async function dealOn(tx: Tx, playerId: string, day: string): Promise<Deal | null> {
  return (await tx.query<Deal>(`SELECT ${DEAL} FROM contracts.contract WHERE player_id = $1 AND period @> $2::date`, [playerId, day])).rows[0] ?? null;
}
export async function clubDeals(db: Db | Tx, clubId: string, day: string): Promise<Deal[]> {
  return (await db.query<Deal>(`SELECT ${DEAL} FROM contracts.contract WHERE club_id = $1 AND period @> $2::date ORDER BY player_id`, [clubId, day])).rows;
}

export interface Offer {
  universeId: string; clubId: string; playerId: string; kind: 'renewal' | 'free_agent'; madeOn: string; attempt: number; contractId: string | null; category: string;
  oldWageCentsMonth: string; wageCentsMonth: string; contractUntil: string; outcome: 'accepted' | 'refused'; reason: string | null; askedWageCentsMonth: string | null; askedUntil: string | null;
}
const OFFER = `universe_id "universeId", club_id "clubId", player_id "playerId", kind, made_on::text "madeOn", attempt, contract_id "contractId", category, old_wage_cents_month::text "oldWageCentsMonth",
  wage_cents_month::text "wageCentsMonth", contract_until::text "contractUntil", outcome, reason, asked_wage_cents_month::text "askedWageCentsMonth", asked_until::text "askedUntil"`;
/** Propostas do clube no mês do dia, da mais antiga à mais nova. */
export async function offersOf(db: Db | Tx, clubId: string, playerIds: readonly string[], day: string): Promise<Offer[]> {
  return (await db.query<Offer>(`SELECT ${OFFER} FROM contracts.offer WHERE club_id = $1 AND player_id = ANY($2) AND month = extract(year FROM $3::date) * 100 + extract(month FROM $3::date)
    ORDER BY player_id, kind, attempt`, [clubId, playerIds, day])).rows;
}

/** Quem assinou estando livre, desde o dia dado. */
export async function signedFreeSince(db: Db | Tx, universeId: string, day: string): Promise<string[]> {
  return (await db.query<{ p: string }>(`SELECT player_id p FROM contracts.offer WHERE universe_id = $1 AND made_on >= $2 AND kind = 'free_agent' AND outcome = 'accepted' ORDER BY player_id`, [universeId, day])).rows.map((r) => r.p);
}

export interface Release { contractId: string; clubId: string; playerId: string; releasedOn: string; injured: boolean; severanceCents: string; transactionId: string }
export async function releaseOf(tx: Tx, contractId: string): Promise<Release | null> {
  return (await tx.query<Release>(`SELECT contract_id "contractId", club_id "clubId", player_id "playerId", released_on::text "releasedOn", injured, severance_cents::text "severanceCents", transaction_id "transactionId"
    FROM contracts.release WHERE contract_id = $1`, [contractId])).rows[0] ?? null;
}
