import type { Db, Tx } from '../../platform/db.ts';

/** Fim de contrato: a procura de outro clube por quem está nos últimos seis meses e o pré-contrato que pode sair dela. */
export type ApproachReason = 'wage' | 'length' | 'club_level' | 'synthetic_pitch' | 'ambition';
export interface Approach {
  id: string; universeId: string; playerId: string; fromClubId: string; toClubId: string; control: 'human' | 'ai'; madeOn: string; attempt: number;
  wageCentsMonth: string; /** Fim, exclusivo. */ contractUntil: string;
  /** listening: gostou e decide em decidesOn. */
  outcome: 'listening' | 'refused'; decidesOn: string | null; reason: ApproachReason | null; askedWageCentsMonth: string | null; askedUntil: string | null;
}
const APPROACH = `id, universe_id "universeId", player_id "playerId", from_club_id "fromClubId", to_club_id "toClubId", control, made_on::text "madeOn", attempt, wage_cents_month::text "wageCentsMonth",
  contract_until::text "contractUntil", outcome, decides_on::text "decidesOn", reason, asked_wage_cents_month::text "askedWageCentsMonth", asked_until::text "askedUntil"`;

/** Quem ia decidir `day` sobre estas procuras decide em `until`: continuam em análise. */
export async function postponeDecision(tx: Tx, universeId: string, playerId: string, day: string, until: string): Promise<void> {
  await tx.query(`UPDATE transfers.approach SET decides_on = $4 WHERE universe_id = $1 AND player_id = $2 AND outcome = 'listening' AND decides_on = $3`, [universeId, playerId, day, until]);
}

export async function recordApproach(tx: Tx, a: Omit<Approach, 'id'>): Promise<Approach> {
  return (await tx.query<Approach>(
    `INSERT INTO transfers.approach (universe_id, player_id, from_club_id, to_club_id, control, made_on, month, attempt, wage_cents_month, contract_until, outcome, decides_on, reason, asked_wage_cents_month, asked_until)
     VALUES ($1,$2,$3,$4,$5,$6::date,extract(year FROM $6::date) * 100 + extract(month FROM $6::date),$7,$8,$9,$10,$11,$12,$13,$14) RETURNING ${APPROACH}`,
    [a.universeId, a.playerId, a.fromClubId, a.toClubId, a.control, a.madeOn, a.attempt, a.wageCentsMonth, a.contractUntil, a.outcome, a.decidesOn, a.reason, a.askedWageCentsMonth, a.askedUntil])).rows[0]!;
}
/** Todas as procuras do ano no universo, ou só as que têm um destes clubes de um dos lados. */
export async function approachesOf(db: Db | Tx, universeId: string, year: number, clubId: string | null = null): Promise<Approach[]> {
  return (await db.query<Approach>(`SELECT ${APPROACH} FROM transfers.approach WHERE universe_id = $1 AND made_on BETWEEN make_date($2, 1, 1) AND make_date($2, 12, 31)
    AND ($3::bigint IS NULL OR from_club_id = $3 OR to_club_id = $3) ORDER BY made_on, id`, [universeId, year, clubId])).rows;
}

export interface PreContract { approachId: string; playerId: string; fromClubId: string; toClubId: string; signedOn: string; startsOn: string; contractUntil: string; wageCentsMonth: string }
export async function recordPreContract(tx: Tx, a: Approach, signedOn: string, startsOn: string): Promise<void> {
  await tx.query(`INSERT INTO transfers.pre_contract (approach_id, universe_id, player_id, from_club_id, to_club_id, signed_on, starts_on, contract_until, wage_cents_month) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
    [a.id, a.universeId, a.playerId, a.fromClubId, a.toClubId, signedOn, startsOn, a.contractUntil, a.wageCentsMonth]);
}
/** Os que começam no primeiro dia do ano dado. */
export async function preContractsFor(db: Db | Tx, universeId: string, startsOn: string, clubId: string | null = null): Promise<PreContract[]> {
  return (await db.query<PreContract>(
    `SELECT approach_id "approachId", player_id "playerId", from_club_id "fromClubId", to_club_id "toClubId", signed_on::text "signedOn", starts_on::text "startsOn", contract_until::text "contractUntil", wage_cents_month::text "wageCentsMonth"
     FROM transfers.pre_contract WHERE universe_id = $1 AND starts_on = $2 AND ($3::bigint IS NULL OR from_club_id = $3 OR to_club_id = $3) ORDER BY signed_on, approach_id`, [universeId, startsOn, clubId])).rows;
}
