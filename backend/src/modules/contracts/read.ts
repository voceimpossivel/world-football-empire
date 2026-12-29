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
