import type { Db, Tx } from '../../platform/db.ts';

export interface Crowd { matchId: string; capacity: number; spectators: number }

/** Público de partidas concluídas. O primeiro registro vale para sempre; repetir não tem efeito. */
export async function recordAttendance(tx: Tx, rows: Crowd[]): Promise<void> {
  if (!rows.length) return;
  await tx.query('INSERT INTO matches.attendance (match_id, capacity, spectators) SELECT * FROM unnest($1::bigint[], $2::int[], $3::int[]) ON CONFLICT (match_id) DO NOTHING',
    [rows.map((r) => r.matchId), rows.map((r) => r.capacity), rows.map((r) => r.spectators)]);
}

/** Pagantes. Nulo: a partida ainda não fechou o dia, é da base ou foi num estádio desconhecido. */
export const attendanceOf = async (db: Db | Tx, matchId: string): Promise<number | null> => (await db.query<{ n: number }>('SELECT spectators n FROM matches.attendance WHERE match_id = $1', [matchId])).rows[0]?.n ?? null;

export interface GateReport {
  matchId: string; capacity: number; pricePercent: number; priceCents: string; revenueCents: string; rentCents: string;
  usualSpectators: number; usualRevenueCents: string; sectors: { popular: number; standard: number; premium: number; box: number } | null;
}
export async function recordGates(tx: Tx, rows: GateReport[]): Promise<void> {
  if (!rows.length) return;
  await tx.query(`INSERT INTO matches.gate_report (match_id, capacity, price_percent, price_cents, revenue_cents, rent_cents, usual_spectators, usual_revenue_cents, popular, standard, premium, box)
    SELECT "matchId", capacity, "pricePercent", "priceCents", "revenueCents", "rentCents", "usualSpectators", "usualRevenueCents", (sectors->>'popular')::int, (sectors->>'standard')::int, (sectors->>'premium')::int, (sectors->>'box')::int
    FROM jsonb_to_recordset($1::jsonb) AS x("matchId" bigint, capacity int, "pricePercent" int, "priceCents" bigint, "revenueCents" bigint, "rentCents" bigint, "usualSpectators" int, "usualRevenueCents" bigint, sectors jsonb)
    ON CONFLICT (match_id) DO NOTHING`, [JSON.stringify(rows)]);
}
export async function gateOfMatch(db: Db | Tx, matchId: string): Promise<Omit<GateReport, 'matchId'> | null> {
  const row = (await db.query<Omit<GateReport, 'matchId' | 'sectors'> & { popular: number | null; standard: number; premium: number; box: number }>(
    `SELECT capacity, price_percent "pricePercent", price_cents::text "priceCents", revenue_cents::text "revenueCents", rent_cents::text "rentCents", usual_spectators "usualSpectators",
       usual_revenue_cents::text "usualRevenueCents", popular, standard, premium, box FROM matches.gate_report WHERE match_id = $1`, [matchId])).rows[0];
  if (!row) return null;
  const { popular, standard, premium, box, ...rest } = row;
  return { ...rest, sectors: popular === null ? null : { popular, standard, premium, box } };
}
