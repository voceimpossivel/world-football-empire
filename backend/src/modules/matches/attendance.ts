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
  usualSpectators: number; usualRevenueCents: string; sectors: Record<GateSector, { seats: number; sold: number }> | null;
}
type GateSector = 'popular' | 'standard' | 'premium' | 'box';
export async function recordGates(tx: Tx, rows: GateReport[]): Promise<void> {
  if (!rows.length) return;
  await tx.query(`INSERT INTO matches.gate_report (match_id, capacity, price_percent, price_cents, revenue_cents, rent_cents, usual_spectators, usual_revenue_cents, popular, standard, premium, box, popular_seats, standard_seats, premium_seats, box_seats)
    SELECT "matchId", capacity, "pricePercent", "priceCents", "revenueCents", "rentCents", "usualSpectators", "usualRevenueCents", (sectors->'popular'->>'sold')::int, (sectors->'standard'->>'sold')::int, (sectors->'premium'->>'sold')::int, (sectors->'box'->>'sold')::int,
      (sectors->'popular'->>'seats')::int, (sectors->'standard'->>'seats')::int, (sectors->'premium'->>'seats')::int, (sectors->'box'->>'seats')::int
    FROM jsonb_to_recordset($1::jsonb) AS x("matchId" bigint, capacity int, "pricePercent" int, "priceCents" bigint, "revenueCents" bigint, "rentCents" bigint, "usualSpectators" int, "usualRevenueCents" bigint, sectors jsonb)
    ON CONFLICT (match_id) DO NOTHING`, [JSON.stringify(rows)]);
}
export async function gateOfMatch(db: Db | Tx, matchId: string): Promise<Omit<GateReport, 'matchId'> | null> {
  const row = (await db.query<Omit<GateReport, 'matchId' | 'sectors'> & Record<GateSector | `${GateSector}Seats`, number | null>>(
    `SELECT capacity, price_percent "pricePercent", price_cents::text "priceCents", revenue_cents::text "revenueCents", rent_cents::text "rentCents", usual_spectators "usualSpectators",
       usual_revenue_cents::text "usualRevenueCents", popular, standard, premium, box, popular_seats "popularSeats", standard_seats "standardSeats", premium_seats "premiumSeats", box_seats "boxSeats" FROM matches.gate_report WHERE match_id = $1`, [matchId])).rows[0];
  if (!row) return null;
  const { popular, standard, premium, box, popularSeats, standardSeats, premiumSeats, boxSeats, ...rest } = row;
  const of = (sold: number | null, seats: number | null) => ({ sold: sold!, seats: seats! });
  return { ...rest, sectors: popular === null ? null : { popular: of(popular, popularSeats), standard: of(standard, standardSeats), premium: of(premium, premiumSeats), box: of(box, boxSeats) } };
}

/** Lugares vendidos e existentes por setor nos últimos jogos em casa do time principal; nulo sem jogo com divisão. */
export async function recentSectors(db: Db | Tx, clubId: string, last: number): Promise<{ games: number; sold: Record<GateSector, number>; seats: Record<GateSector, number> } | null> {
  const r = (await db.query<{ games: number } & Record<string, number>>(`SELECT count(*)::int games, sum(popular)::int popular, sum(standard)::int standard, sum(premium)::int premium, sum(box)::int box,
      sum(popular_seats)::int "popularSeats", sum(standard_seats)::int "standardSeats", sum(premium_seats)::int "premiumSeats", sum(box_seats)::int "boxSeats"
    FROM (SELECT g.* FROM matches.gate_report g JOIN matches.match m ON m.id = g.match_id JOIN calendar.fixture f ON f.id = m.fixture_id JOIN clubs.team t ON t.id = f.home_team_id AND t.category = 'men_first'
      WHERE t.club_id = $1 AND g.popular IS NOT NULL ORDER BY f.world_day DESC, m.id DESC LIMIT $2) x`, [clubId, last])).rows[0]!;
  if (!r.games) return null;
  return { games: r.games, sold: { popular: r['popular']!, standard: r['standard']!, premium: r['premium']!, box: r['box']! }, seats: { popular: r['popularSeats']!, standard: r['standardSeats']!, premium: r['premiumSeats']!, box: r['boxSeats']! } };
}
