import type { Db, Tx } from '../../platform/db.ts';

/**
 * Níveis de investimento na base. cost multiplica o gasto usual do clube; growth, o ganho semanal das equipes de base; intake soma pontos de nível à
 * nova geração da virada, pela média dos doze meses; scoutError é o erro, em pontos, de quem avalia uma peneira. Valores supostos, de retorno decrescente.
 */
export const INVESTMENT = [
  { level: 1, cost: .5, growth: .95, intake: -1, scoutError: 5 },
  { level: 2, cost: 1, growth: 1, intake: 0, scoutError: 4 },
  { level: 3, cost: 1.15, growth: 1.03, intake: .7, scoutError: 3.3 },
  { level: 4, cost: 1.3, growth: 1.06, intake: 1.3, scoutError: 2.7 },
  { level: 5, cost: 1.5, growth: 1.08, intake: 1.8, scoutError: 2.3 },
] as const;
/** Pontos de teto que um ano na base do clube acrescenta, por nível de investimento, e o máximo que um atleta junta. Valores supostos. */
export const CEILING_GAIN = { perYear: [0, 0, 0.6, 1.2, 1.8], most: 8 } as const;
export const ceilingGainAt = (level: number): number => CEILING_GAIN.perYear[level - 1] ?? 0;
export const USUAL_LEVEL = 2;
export type Investment = (typeof INVESTMENT)[number];
export const investmentAt = (level: number): Investment => INVESTMENT[level - 1]!;

/** Nível de cada clube no dia; quem não aparece está no usual. */
export async function investmentsOn(tx: Tx, universeId: string, day: string): Promise<Map<string, number>> {
  const { rows } = await tx.query<{ id: string; level: number }>(
    'SELECT DISTINCT ON (club_id) club_id id, level FROM academy.investment WHERE universe_id = $1 AND starts_on <= $2::date ORDER BY club_id, starts_on DESC', [universeId, day]);
  return new Map(rows.filter((r) => r.level !== USUAL_LEVEL).map((r) => [r.id, r.level]));
}
/** Pontos de nível que cada clube ganha na nova geração: a média dos doze meses do ano, para não adiantar investir só em dezembro. */
export async function intakeOf(tx: Tx, universeId: string, year: number): Promise<Map<string, number>> {
  const { rows } = await tx.query<{ id: string; levels: number[] }>(
    `SELECT club_id id, array_agg(level ORDER BY m) levels FROM (
       SELECT c.club_id, m, coalesce((SELECT i.level FROM academy.investment i WHERE i.club_id = c.club_id AND i.starts_on <= m::date ORDER BY i.starts_on DESC LIMIT 1), $3::int) "level"
       FROM (SELECT DISTINCT club_id FROM academy.investment WHERE universe_id = $1) c, generate_series(make_date($2, 1, 1)::timestamp, make_date($2, 12, 1)::timestamp, '1 month') m) x
     GROUP BY club_id ORDER BY club_id`, [universeId, year, USUAL_LEVEL]);
  return new Map(rows.map((r) => [r.id, r.levels.reduce((n, l) => n + investmentAt(l).intake, 0) / 12]));
}
/** O nível de hoje e, se já há outro decidido, o que começa depois. */
export async function investmentOf(db: Db | Tx, clubId: string, day: string): Promise<{ level: number; next: { level: number; startsOn: string } | null }> {
  const { rows } = await db.query<{ level: number; startsOn: string }>(`SELECT level, starts_on::text "startsOn" FROM academy.investment WHERE club_id = $1 ORDER BY starts_on DESC LIMIT 2`, [clubId]);
  const level = rows.find((r) => r.startsOn <= day)?.level ?? USUAL_LEVEL, next = rows.find((r) => r.startsOn > day);
  return { level, next: next && next.level !== level ? next : null };
}
/** Os níveis que o clube já pagou, do mais antigo ao atual, cada um com o mês em que começou. */
export async function investmentHistory(db: Db | Tx, clubId: string, day: string): Promise<{ level: number; startsOn: string }[]> {
  return (await db.query<{ level: number; startsOn: string }>(`SELECT level, starts_on::text "startsOn" FROM academy.investment WHERE club_id = $1 AND starts_on <= $2::date ORDER BY starts_on`, [clubId, day])).rows;
}
/** Quem entrou no clube por uma peneira, e em que dia assinou. */
export async function scoutedOf(db: Db | Tx, clubId: string): Promise<Map<string, string>> {
  const { rows } = await db.query<{ player: string; day: string }>(
    `SELECT c.player_id player, c.signed_on::text "day" FROM academy.tryout_candidate c JOIN academy.tryout t ON t.id = c.tryout_id WHERE t.club_id = $1 AND c.player_id IS NOT NULL`, [clubId]);
  return new Map(rows.map((r) => [r.player, r.day]));
}
export async function setInvestment(tx: Tx, p: { universeId: string; clubId: string; startsOn: string; level: number }): Promise<void> {
  await tx.query(`INSERT INTO academy.investment (universe_id, club_id, starts_on, level) VALUES ($1,$2,$3,$4) ON CONFLICT (club_id, starts_on) DO UPDATE SET level = excluded.level`,
    [p.universeId, p.clubId, p.startsOn, p.level]);
}

export const TRYOUT_FOCUS = ['any', 'goalkeeper', 'defence', 'midfield', 'attack'] as const;
export type TryoutFocus = (typeof TRYOUT_FOCUS)[number];
export const TRYOUT_REACH = ['local', 'regional', 'national'] as const;
export type TryoutReach = (typeof TRYOUT_REACH)[number];
export interface TryoutDraft {
  fullName: string; birthDate: string; foot: 'left' | 'right' | 'both'; heightCm: number; position: string; secondary: string[]; attributes: Record<string, number>;
}
export interface Candidate {
  number: number; draft: TryoutDraft; levelLow: number; levelHigh: number; potentialLow: number; potentialHigh: number; confidence: number; wageCentsMonth: string; playerId: string | null;
}
export interface Tryout { id: string; heldOn: string; closesOn: string; focus: TryoutFocus; reach: TryoutReach; costCents: string; candidates: Candidate[] }

/** Da mais nova para a mais antiga. */
export async function tryoutsOf(db: Db | Tx, clubId: string, limit: number): Promise<Tryout[]> {
  const { rows } = await db.query<Omit<Tryout, 'candidates'>>(
    `SELECT id, held_on::text "heldOn", closes_on::text "closesOn", focus, reach, cost_cents::text "costCents" FROM academy.tryout WHERE club_id = $1 ORDER BY held_on DESC LIMIT $2`, [clubId, limit]);
  const people = (await db.query<Candidate & { tryoutId: string }>(
    `SELECT tryout_id "tryoutId", number, draft, level_low "levelLow", level_high "levelHigh", potential_low "potentialLow", potential_high "potentialHigh", confidence::float8 confidence,
       wage_cents_month::text "wageCentsMonth", player_id "playerId" FROM academy.tryout_candidate WHERE tryout_id = ANY($1) ORDER BY tryout_id, number`, [rows.map((r) => r.id)])).rows;
  return rows.map((t) => ({ ...t, candidates: people.filter((c) => c.tryoutId === t.id).map(({ tryoutId: _, ...c }) => c) }));
}
export async function recordTryout(tx: Tx, universeId: string, clubId: string, t: Omit<Tryout, 'id' | 'candidates'>, candidates: readonly Omit<Candidate, 'playerId'>[]): Promise<string> {
  const id = (await tx.query<{ id: string }>('INSERT INTO academy.tryout (universe_id, club_id, held_on, closes_on, focus, cost_cents, reach) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id',
    [universeId, clubId, t.heldOn, t.closesOn, t.focus, t.costCents, t.reach])).rows[0]!.id;
  await tx.query(
    `INSERT INTO academy.tryout_candidate (tryout_id, universe_id, number, draft, level_low, level_high, potential_low, potential_high, confidence, wage_cents_month)
     SELECT $1, $2, x.number, x.draft, x."levelLow", x."levelHigh", x."potentialLow", x."potentialHigh", x.confidence, x."wageCentsMonth"
     FROM jsonb_to_recordset($3::jsonb) x (number int, draft jsonb, "levelLow" int, "levelHigh" int, "potentialLow" int, "potentialHigh" int, confidence real, "wageCentsMonth" bigint)`, [id, universeId, JSON.stringify(candidates)]);
  return id;
}
/** Falso se o garoto já assinou. */
export async function markSigned(tx: Tx, tryoutId: string, number: number, playerId: string, day: string): Promise<boolean> {
  return (await tx.query('UPDATE academy.tryout_candidate SET player_id = $3, signed_on = $4 WHERE tryout_id = $1 AND number = $2 AND player_id IS NULL', [tryoutId, number, playerId, day])).rowCount === 1;
}
/** Nomes já usados em peneiras do universo, assinados ou não. */
export async function tryoutNames(tx: Tx, universeId: string): Promise<string[]> {
  return (await tx.query<{ n: string }>(`SELECT DISTINCT draft->>'fullName' n FROM academy.tryout_candidate WHERE universe_id = $1`, [universeId])).rows.map((r) => r.n);
}
