import type { Tx } from '../../platform/db.ts';

export const TENURES = ['owner', 'concession', 'tenant'] as const;
/** owner: o estádio é do clube; concession: o clube administra o de outro; tenant: joga lá e paga aluguel por partida. */
export type Tenure = (typeof TENURES)[number];
export const SHOWS = ['national', 'international', 'festival'] as const;
export type ShowKind = (typeof SHOWS)[number];
export const REASONS = ['home', 'show', 'works', 'shared', 'chosen', 'demand', 'neutral'] as const;
/** Por que o jogo é ali: a casa; show na casa; obra no campo da casa; outro jogo na casa; escolha do clube; procura maior que a casa; campo neutro. */
export type VenueReason = (typeof REASONS)[number];

export type Rain = 'none' | 'light' | 'heavy' | 'storm';
/** Como estava o campo. Alagado: stop.at 0 é atraso no começo; depois disso, o minuto em que o jogo parou. */
export interface Weather { rain: Rain; pitch: 'dry' | 'wet' | 'flooded'; stop: { at: number; minutes: number } | null }

export interface Venue { fixtureId: string; stadiumId: string; reason: VenueReason; rentPermille: number; weather: Weather }
export async function recordVenues(tx: Tx, venues: readonly Venue[]): Promise<void> {
  if (!venues.length) return;
  await tx.query(`INSERT INTO infrastructure.venue (fixture_id, stadium_id, reason, rent_permille, rain, pitch, stopped_at, stopped_minutes)
    SELECT * FROM unnest($1::bigint[], $2::bigint[], $3::text[], $4::int[], $5::text[], $6::text[], $7::int[], $8::int[]) ON CONFLICT (fixture_id) DO NOTHING`,
    [venues.map((v) => v.fixtureId), venues.map((v) => v.stadiumId), venues.map((v) => v.reason), venues.map((v) => v.rentPermille),
      venues.map((v) => v.weather.rain), venues.map((v) => v.weather.pitch), venues.map((v) => v.weather.stop?.at ?? null), venues.map((v) => v.weather.stop?.minutes ?? null)]);
}

export const GAMES = ['regional', 'league', 'cup', 'continental', 'decisive'] as const;
/** Tipo de jogo para o preço do ingresso. decisive: de quartas de final em diante, em qualquer torneio. */
export type GameKind = (typeof GAMES)[number];
export type TicketPrices = Record<GameKind, number>;
/** Por cento do preço de costume, de cada clube que escolheu algum. */
export async function ticketPricesOf(tx: Tx, clubIds: readonly string[]): Promise<Map<string, TicketPrices>> {
  const { rows } = await tx.query<{ club: string; kind: GameKind; percent: number }>('SELECT club_id club, kind, percent FROM infrastructure.ticket_price WHERE club_id = ANY($1)', [clubIds]), out = new Map<string, TicketPrices>();
  for (const r of rows) out.set(r.club, { ...(out.get(r.club) ?? USUAL_PRICES), [r.kind]: r.percent });
  return out;
}
export const USUAL_PRICES: TicketPrices = { regional: 100, league: 100, cup: 100, continental: 100, decisive: 100 };
export async function setTicketPrices(tx: Tx, universeId: string, clubId: string, p: TicketPrices): Promise<void> {
  await tx.query(`INSERT INTO infrastructure.ticket_price (universe_id, club_id, kind, percent) SELECT $1, $2, k, p FROM unnest($3::text[], $4::int[]) x(k, p)
    ON CONFLICT (club_id, kind) DO UPDATE SET percent = excluded.percent`, [universeId, clubId, GAMES, GAMES.map((k) => p[k])]);
}

export interface NewShow {
  stadiumId: string; kind: ShowKind; startsOn: string; nights: number; answerBy: string; feeCents: bigint; clubId: string | null;
  /** Já respondida no ato; nulo espera uma pessoa. */
  answer: 'accepted' | 'declined' | null;
}
/** Repetir o mesmo estádio e dia não tem efeito. */
export async function offerShows(tx: Tx, universeId: string, day: string, shows: readonly NewShow[]): Promise<void> {
  if (!shows.length) return;
  await tx.query(`INSERT INTO infrastructure.show (universe_id, stadium_id, kind, starts_on, nights, offered_on, answer_by, fee_cents, club_id, answer, answered_on)
    SELECT $1, s, k, d, n, $2::date, b, f, c, a, CASE WHEN a IS NOT NULL THEN $2::date END FROM unnest($3::bigint[], $4::text[], $5::date[], $6::int[], $7::date[], $8::bigint[], $9::bigint[], $10::text[]) WITH ORDINALITY x(s, k, d, n, b, f, c, a, o) ORDER BY o
    ON CONFLICT (stadium_id, starts_on) DO NOTHING`,
  [universeId, day, shows.map((s) => s.stadiumId), shows.map((s) => s.kind), shows.map((s) => s.startsOn), shows.map((s) => s.nights), shows.map((s) => s.answerBy), shows.map((s) => String(s.feeCents)), shows.map((s) => s.clubId), shows.map((s) => s.answer)]);
}

/** Falso: já respondida, vencida ou de outro clube. */
export async function answerShow(tx: Tx, clubId: string, showId: string, accept: boolean, day: string): Promise<boolean> {
  return (await tx.query(`UPDATE infrastructure.show SET answer = $4, answered_on = $3 WHERE id = $1 AND club_id = $2 AND answer IS NULL AND answer_by >= $3::date`,
    [showId, clubId, day, accept ? 'accepted' : 'declined'])).rowCount === 1;
}

/** Nulo desfaz o pedido. */
export async function requestVenue(tx: Tx, fixtureId: string, stadiumId: string | null, day: string): Promise<void> {
  if (stadiumId === null) await tx.query('DELETE FROM infrastructure.venue_request WHERE fixture_id = $1', [fixtureId]);
  else await tx.query('INSERT INTO infrastructure.venue_request (fixture_id, stadium_id, requested_on) VALUES ($1,$2,$3) ON CONFLICT (fixture_id) DO UPDATE SET stadium_id = excluded.stadium_id, requested_on = excluded.requested_on', [fixtureId, stadiumId, day]);
}
